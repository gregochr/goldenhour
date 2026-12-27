// Removes propTypes from the production bundle (React 19 ignores them), used by vite.config.js. Pure transform plus
// a small Vite plugin, kept apart from the config so a unit test can drive both. Dev and Vitest keep propTypes: the
// plugin is `apply: 'build'`.
//
// What is removed, per module under src/:
//   - top-level `Identifier.propTypes = ...;` statements;
//   - top-level `const`s built from PropTypes (directly, or from another such const) that no surviving code reads: a
//     private one goes entirely, an exported one keeps its export with `undefined` as the value;
//   - the `prop-types` import, when nothing left reads it.
// Removed text is overwritten with spaces, newlines kept, so every surviving line and column is where it was and the
// sourcemap stays valid (the transform returns `map: null`, "unchanged").
//
// Two things would ship `undefined` into runtime code and so FAIL the build: a surviving read of `.propTypes`, and
// an import (or re-export) of a blanked const that the importing module still reads.

/** A statement's text replaced by spaces, keeping newlines; the leading `;` guards automatic semicolon insertion. */
const blank = (text) => text.replace(/[^\n\r\u2028\u2029]/g, ' ');

const isNode = (value) => value !== null && typeof value === 'object' && typeof value.type === 'string';

/** Whether `key` of `parent` holds a name that is not a reference (a property name, a label, an import name). */
function isNonReference(parent, key) {
  if (parent.type === 'MemberExpression') return key === 'property' && !parent.computed;
  if (['Property', 'MethodDefinition', 'PropertyDefinition'].includes(parent.type)) {
    return key === 'key' && !parent.computed;
  }
  if (parent.type === 'VariableDeclarator') return key === 'id';
  return key === 'label';
}

/** The property name a member expression reads, or null when it is computed from a value. */
function memberName(node) {
  if (!node.computed) return node.property.name ?? null;
  return node.property.type === 'Literal' ? node.property.value : null;
}

/** Whether this node reads a `.propTypes` member (assigning to it is not a read) or destructures one. */
function readsPropTypes(node, parent, key) {
  if (node.type === 'MemberExpression') {
    const assigned = parent?.type === 'AssignmentExpression' && key === 'left';
    return memberName(node) === 'propTypes' && !assigned;
  }
  return node.type === 'Property' && parent?.type === 'ObjectPattern' && node.key.name === 'propTypes';
}

/**
 * Walks a subtree.
 *
 * @returns {{refs: Set<string>, propTypesRead: ?number, hasFunction: boolean}} the names referenced, the offset of the
 *     first `.propTypes` read, and whether the subtree holds a function or class
 */
function scan(root) {
  const refs = new Set();
  let propTypesRead = null;
  let hasFunction = false;
  const visit = (node, parent, key) => {
    if (/Function|^Class/.test(node.type)) hasFunction = true;
    if (propTypesRead === null && readsPropTypes(node, parent, key)) propTypesRead = node.start;
    if (node.type === 'Identifier' || node.type === 'JSXIdentifier') {
      if (!parent || !isNonReference(parent, key)) refs.add(node.name);
      return;
    }
    for (const [childKey, value] of Object.entries(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (isNode(child)) visit(child, node, childKey);
      }
    }
  };
  visit(root, null, null);
  return { refs, propTypesRead, hasFunction };
}

/** Whether a top-level statement is `Identifier.propTypes = ...`. */
function isPropTypesAssignment(statement) {
  const expression = statement.type === 'ExpressionStatement' ? statement.expression : null;
  return expression?.type === 'AssignmentExpression' && expression.operator === '='
    && expression.left.type === 'MemberExpression' && !expression.left.computed
    && expression.left.object.type === 'Identifier' && expression.left.property.name === 'propTypes';
}

/** The `const` declaration a top-level statement holds, exported or not. */
function constDeclaration(statement) {
  const declaration = statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;
  return declaration?.type === 'VariableDeclaration' && declaration.kind === 'const' ? declaration : null;
}

/** Sorts the top-level statements into removable propTypes, imports, const declarators and everything else. */
function classify(body) {
  const parts = { assignments: [], imports: [], declarators: [], live: [], specifiers: [], reexports: [] };
  for (const statement of body) {
    const declaration = constDeclaration(statement);
    if (isPropTypesAssignment(statement)) parts.assignments.push(statement);
    else if (statement.type === 'ImportDeclaration') parts.imports.push(statement);
    else if (statement.type === 'ExportAllDeclaration') parts.reexports.push({ source: statement.source.value, name: '*' });
    else if (statement.type === 'ExportNamedDeclaration' && !statement.declaration) {
      for (const specifier of statement.specifiers) {
        const local = specifier.local.name ?? specifier.local.value;
        const exported = specifier.exported.name ?? specifier.exported.value;
        if (statement.source) parts.reexports.push({ source: statement.source.value, name: local });
        else parts.specifiers.push({ local, exported });
      }
    } else if (declaration) {
      for (const node of declaration.declarations) {
        if (node.id.type === 'Identifier' && node.init) {
          parts.declarators.push({ node, statement, declaration, name: node.id.name, ...scan(node.init) });
        } else parts.live.push(node);
      }
    } else parts.live.push(statement);
  }
  return parts;
}

/** The declarators built from PropTypes, directly or through each other. Functions and classes never count. */
function candidatesOf(declarators, propTypesLocals) {
  const names = new Set(propTypesLocals);
  const candidates = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    for (const declarator of declarators) {
      if (candidates.has(declarator) || declarator.hasFunction) continue;
      if ([...declarator.refs].some((ref) => names.has(ref))) {
        candidates.add(declarator);
        names.add(declarator.name);
        grew = true;
      }
    }
  }
  return candidates;
}

/** Every name surviving code reads, promoting a candidate back to surviving when that code reads it. */
function liveNames(liveRoots, candidates) {
  const names = new Set();
  const dead = new Set(candidates);
  const pending = [...liveRoots];
  while (pending.length) {
    for (const ref of pending.pop()) names.add(ref);
    for (const declarator of dead) {
      if (names.has(declarator.name)) {
        dead.delete(declarator);
        pending.push(declarator.refs);
      }
    }
  }
  return { names, dead };
}

/** The `[start, end, replacement]` edits for the dead declarators: whole statements, or just the value. */
function declaratorEdits(code, parts, dead, exportedBy) {
  const edits = [];
  const blankedExports = [];
  const byStatement = new Map();
  for (const declarator of parts.declarators) {
    if (!dead.has(declarator)) continue;
    const list = byStatement.get(declarator.statement) ?? [];
    byStatement.set(declarator.statement, [...list, declarator]);
  }
  for (const [statement, list] of byStatement) {
    const inline = statement.type === 'ExportNamedDeclaration';
    const private_ = !inline && list.every((d) => !exportedBy.has(d.name));
    if (private_ && list.length === list[0].declaration.declarations.length) {
      edits.push([statement.start, statement.end, `;${blank(code.slice(statement.start, statement.end)).slice(1)}`]);
      continue;
    }
    for (const { name, node } of list) {
      const { start, end } = node.init;
      const spaces = blank(code.slice(start, end));
      const lineEnd = spaces.search(/[\n\r\u2028\u2029]/);
      const firstLine = lineEnd === -1 ? spaces.length : lineEnd;
      edits.push([start, end, `undefined${spaces.slice(Math.min('undefined'.length, firstLine))}`]);
      if (inline) blankedExports.push(name);
      blankedExports.push(...(exportedBy.get(name) ?? []));
    }
  }
  return { edits, blankedExports };
}

/**
 * Strips one module.
 *
 * @param {string} code the module's compiled JavaScript (no JSX)
 * @param {object} ast its ESTree program, with offsets into `code`
 * @returns {{code: string, blankedExports: string[], liveImports: Array<{source: string, name: string}>}} the new
 *     code, the export names whose value is now `undefined`, and what surviving code still reads from other modules
 *     (name `'*'` for a namespace or `export *`)
 * @throws {Error} when surviving code reads `.propTypes`
 */
export function stripPropTypes(code, ast) {
  const parts = classify(ast.body);
  const scans = parts.live.map(scan);
  const offending = [...scans, ...parts.declarators].find((s) => s.propTypesRead !== null);
  if (offending) {
    const line = code.slice(0, offending.propTypesRead).split('\n').length;
    throw new Error(`a runtime read of .propTypes would see undefined once propTypes are stripped (line ${line})`);
  }

  const propTypesImports = parts.imports.filter((node) => node.source.value === 'prop-types');
  const propTypesLocals = propTypesImports.flatMap((node) => node.specifiers.map((s) => s.local.name));
  const candidates = candidatesOf(parts.declarators, propTypesLocals);
  const exportedBy = new Map();
  for (const { local, exported } of parts.specifiers) exportedBy.set(local, [...(exportedBy.get(local) ?? []), exported]);
  const roots = [
    ...scans.map((s) => s.refs),
    ...parts.declarators.filter((d) => !candidates.has(d)).map((d) => d.refs),
  ];
  const { names, dead } = liveNames(roots, candidates);

  const { edits, blankedExports } = declaratorEdits(code, parts, dead, exportedBy);
  const removed = [...parts.assignments, ...propTypesImports.filter(
    (node) => node.specifiers.every((s) => !names.has(s.local.name) && !exportedBy.has(s.local.name)),
  )];
  for (const { start, end } of removed) edits.push([start, end, `;${blank(code.slice(start, end)).slice(1)}`]);

  let out = code;
  for (const [start, end, text] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + text + out.slice(end);

  const liveImports = [...parts.reexports];
  for (const node of parts.imports) {
    for (const specifier of node.specifiers) {
      const local = specifier.local.name;
      if (!names.has(local) && !exportedBy.has(local)) continue;
      const name = specifier.type === 'ImportDefaultSpecifier' ? 'default'
        : specifier.type === 'ImportNamespaceSpecifier' ? '*'
          : specifier.imported.name ?? specifier.imported.value;
      liveImports.push({ source: node.source.value, name });
    }
  }
  return { code: out, blankedExports, liveImports };
}

/**
 * The Vite plugin: strips every `.js`/`.jsx` module under `srcDir` in `vite build`, after JSX has been compiled.
 *
 * @param {{srcDir: string}} options absolute path of the source directory
 * @returns {import('vite').Plugin}
 */
export function stripPropTypesPlugin({ srcDir }) {
  const root = `${srcDir.replace(/\\/g, '/').replace(/\/$/, '')}/`;
  const blanked = new Map(); // module id -> export names
  const reads = []; // { importer, id, name }
  return {
    name: 'strip-prop-types',
    apply: 'build',
    enforce: 'post',
    buildStart() {
      blanked.clear();
      reads.length = 0;
    },
    async transform(code, id) {
      const path = id.split('?')[0].replace(/\\/g, '/');
      if (!path.startsWith(root) || !/\.jsx?$/.test(path)) return null;
      let result;
      try {
        result = stripPropTypes(code, this.parse(code));
      } catch (error) {
        this.error(`${path}: ${error.message}`);
      }
      if (result.blankedExports.length) blanked.set(id, new Set(result.blankedExports));
      for (const { source, name } of result.liveImports) {
        if (!source.startsWith('.')) continue;
        const resolved = await this.resolve(source, id);
        if (resolved) reads.push({ importer: path, id: resolved.id, name });
      }
      return result.code === code ? null : { code: result.code, map: null };
    },
    // Checked once every module has been transformed, and in renderStart rather than buildEnd so that the error
    // reaches vite.config.js's bundle error recorder and is not replaced by the precache step's message.
    renderStart() {
      const broken = reads.filter(({ id, name }) => (name === '*' ? blanked.has(id) : blanked.get(id)?.has(name)));
      if (broken.length) {
        const list = broken.map(({ importer, id, name }) => `  ${importer} reads ${name} from ${id}`).join('\n');
        this.error(`propTypes constants stripped to undefined are still read at runtime:\n${list}`);
      }
    },
  };
}
