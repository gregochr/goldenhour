// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import { parseAst } from 'vite';
import { stripPropTypes, stripPropTypesPlugin } from '../../scripts/stripPropTypes.mjs';

const strip = (code) => stripPropTypes(code, parseAst(code));
const lines = (code) => code.split('\n').length;
const IMPORT = "import PropTypes from 'prop-types';\n";

describe('stripPropTypes', () => {
  it('removes a top-level assignment and the prop-types import, keeping every line and column', () => {
    const code = `${IMPORT}function A() {}\nA.propTypes = {\n  a: PropTypes.string,\n  b: PropTypes.shape({ c: PropTypes.number }),\n};\nexport default A; // é 𝓧\nA.displayName = 'A';`;
    const out = strip(code).code;
    expect(out).not.toMatch(/PropTypes|propTypes|prop-types/);
    expect(lines(out)).toBe(lines(code));
    expect(out.length).toBe(code.length);
    expect(out.indexOf('export default A')).toBe(code.indexOf('export default A'));
    expect(out.indexOf("A.displayName")).toBe(code.indexOf("A.displayName"));
  });

  it('leaves no automatic-semicolon trap where the statement was', () => {
    const code = `${IMPORT}const run = () => {}\nrun()\nrun.propTypes = {}\n;[1].forEach(run)`;
    expect(() => parseAst(strip(code).code)).not.toThrow();
    expect(strip(code).code).toContain('run()\n;');
  });

  it('leaves nested and conditional assignments and strings alone', () => {
    const code = [
      'function A() {}',
      'if (globalThis.x) { A.propTypes = { a: 1 }; }',
      'const f = () => { A.propTypes = {}; };',
      "const s = 'A.propTypes = {}';",
      'export { A, f, s };',
    ].join('\n');
    expect(strip(code).code).toBe(code);
  });

  it('removes a spread of another component\'s propTypes along with the statement holding it', () => {
    const code = `${IMPORT}function A() {}\nfunction B() {}\nA.propTypes = { a: PropTypes.string };\nB.propTypes = { ...A.propTypes, x: A.propTypes.a };\nexport { A, B };`;
    const out = strip(code).code;
    expect(out).not.toContain('propTypes');
    expect(out).toContain('export { A, B };');
  });

  it('removes a private constant only propTypes read, and the chain it was built from', () => {
    const code = `${IMPORT}const REF = PropTypes.shape({ current: PropTypes.any });\nconst ROW = {\n  ref: REF,\n};\nfunction A() {}\nA.propTypes = { row: PropTypes.shape(ROW) };\nexport default A;`;
    const out = strip(code).code;
    expect(out).not.toMatch(/REF|ROW|PropTypes/);
    expect(lines(out)).toBe(lines(code));
  });

  it('blanks the value of an exported constant, inline or by specifier, and names it', () => {
    const code = `${IMPORT}export const shapeA = PropTypes.shape({\n  a: PropTypes.bool,\n});\nconst shapeB = { b: shapeA };\nexport { shapeB as B };`;
    const result = strip(code);
    expect(result.code).toContain('export const shapeA = undefined');
    expect(result.code).toContain('const shapeB = undefined');
    expect(result.code).toContain('export { shapeB as B };');
    expect(result.blankedExports.sort()).toEqual(['B', 'shapeA']);
    expect(lines(result.code)).toBe(lines(code));
    expect(() => parseAst(result.code)).not.toThrow();
  });

  it('keeps a constant surviving code reads, with what it is built from and the import', () => {
    const code = `${IMPORT}const BASE = PropTypes.string;\nexport const FIELDS = { a: BASE };\nconst GONE = PropTypes.number;\nfunction A() { return Object.keys(FIELDS); }\nA.propTypes = { g: GONE };\nexport default A;`;
    const result = strip(code);
    expect(result.code).toContain("import PropTypes from 'prop-types';");
    expect(result.code).toContain('const BASE = PropTypes.string;');
    expect(result.code).toContain('export const FIELDS = { a: BASE };');
    expect(result.code).not.toContain('GONE');
    expect(result.blankedExports).toEqual([]);
  });

  it('never treats a function as a PropTypes constant', () => {
    const code = `${IMPORT}export const check = () => PropTypes.string;`;
    expect(strip(code).code).toBe(code);
  });

  it('reports what surviving code imports and re-exports, but not what only propTypes read', () => {
    const code = [
      "import { used, onlyTypes } from './shapes.js';",
      "import * as all from './all.js';",
      "export { again } from './more.js';",
      "export * from './star.js';",
      'export function A() { return [used, all]; }',
      'A.propTypes = { x: onlyTypes };',
    ].join('\n');
    expect(strip(code).liveImports).toEqual([
      { source: './more.js', name: 'again' },
      { source: './star.js', name: '*' },
      { source: './shapes.js', name: 'used' },
      { source: './all.js', name: '*' },
    ]);
  });

  it.each([
    ['a member read', 'export const k = Object.keys(A.propTypes);'],
    ['a computed read', "export const k = A['propTypes'];"],
    ['a destructure', 'export const { propTypes } = A;'],
    ['a write through it', 'A.propTypes.extra = 1;'],
    ['a nested read', 'export function f() { return A.propTypes; }'],
  ])('fails on %s that survives the strip', (label, statement) => {
    expect(() => strip(`function A() {}\n${statement}`)).toThrow(/runtime read of \.propTypes.*line 2/);
  });
});

describe('stripPropTypesPlugin', () => {
  const context = () => ({
    parse: parseAst,
    resolve: vi.fn(async (source) => ({ id: `/app/src/${source.slice(2)}` })),
    error: (message) => { throw new Error(message); },
  });
  const plugin = () => {
    const p = stripPropTypesPlugin({ srcDir: '/app/src' });
    p.buildStart();
    return p;
  };
  const SHAPES = `${IMPORT}export const shape = PropTypes.shape({});`;

  it('runs only in vite build, after the other transforms', () => {
    expect(plugin().apply).toBe('build');
    expect(plugin().enforce).toBe('post');
  });

  it('transforms only modules under src, and returns map null for those it changes', async () => {
    const p = plugin();
    const ctx = context();
    await expect(p.transform.call(ctx, SHAPES, '/app/node_modules/x/index.js')).resolves.toBeNull();
    await expect(p.transform.call(ctx, SHAPES, '/app/src/styles.css')).resolves.toBeNull();
    await expect(p.transform.call(ctx, 'export const a = 1;', '/app/src/a.js')).resolves.toBeNull();
    const result = await p.transform.call(ctx, SHAPES, '/app/src/shapes.js');
    expect(result.map).toBeNull();
    expect(result.code).toContain('undefined');
  });

  it('fails the build when another module still reads a blanked constant, whatever the order', async () => {
    const p = plugin();
    const ctx = context();
    await p.transform.call(ctx, "import { shape } from './shapes.js';\nexport const s = shape.isRequired;", '/app/src/a.js');
    await p.transform.call(ctx, SHAPES, '/app/src/shapes.js');
    expect(() => p.renderStart.call(ctx)).toThrow(/a\.js reads shape from .*shapes\.js/);
  });

  it('passes when only propTypes read the constant, and forgets an earlier build', async () => {
    const p = plugin();
    const ctx = context();
    await p.transform.call(ctx, "import { shape } from './shapes.js';\nexport const s = shape;", '/app/src/a.js');
    p.buildStart();
    await p.transform.call(ctx, SHAPES, '/app/src/shapes.js');
    await p.transform.call(ctx, "import { shape } from './shapes.js';\nfunction A() {}\nA.propTypes = { s: shape };\nexport default A;", '/app/src/b.js');
    expect(() => p.renderStart.call(ctx)).not.toThrow();
  });

  it('names the file when a module reads .propTypes', async () => {
    const ctx = context();
    await expect(plugin().transform.call(ctx, 'export const k = A.propTypes;', '/app/src/a.js'))
      .rejects.toThrow(/\/app\/src\/a\.js: a runtime read/);
  });
});
