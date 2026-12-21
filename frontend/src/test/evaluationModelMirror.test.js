import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { batchDescriptionFor, modelInfoFor } from '../components/ModelSelectionView.jsx';
import { modelLabel } from '../utils/modelLabels.js';
import { MODEL_COLOURS, SWATCH_CLASS } from '../utils/skyEval.js';

/**
 * The frontend's model tables are static on purpose, so a new EvaluationModel constant needs an entry
 * in each. This reads the backend enum and fails, naming the constant, for any table that lacks one
 * (the drift-canary pattern of `windowFirstTopics.test.js`).
 */

// `import.meta.dirname`: an `import.meta.url` File URL is rewritten by Vite for paths outside the project root.
const ENUM_FILE = path.resolve(import.meta.dirname,
  '../../../backend/src/main/java/com/gregochr/goldenhour/entity/EvaluationModel.java');
const CSS_FILE = path.resolve(import.meta.dirname, '../index.css');

const BLOCK_COMMENTS = /\/\*[\s\S]*?\*\//g;

/**
 * The constants declared by the enum source. Every declaration up to the constant list's closing `;` must be
 * read, so a constant the pattern cannot parse fails the guard and is never skipped.
 */
function parseConstants(source) {
  const src = source.replace(BLOCK_COMMENTS, '').replace(/^\s*\/\/.*$/gm, '');
  const header = src.match(/public enum EvaluationModel\s*\{/);
  if (!header) throw new Error('enum EvaluationModel not found: has it been renamed or moved?');
  let rest = src.slice(header.index + header[0].length);
  const declaration = /^\s*([A-Z][A-Z0-9_]*)\s*\(((?:"[^"]*"|[^()"])*)\)\s*([,;])/;
  const constants = [];
  let terminator = ',';
  while (terminator === ',') {
    const match = rest.match(declaration);
    if (!match) {
      if (constants.length === 0) throw new Error('parsed no constants from EvaluationModel.java');
      throw new Error(`cannot parse the constant after ${constants.at(-1).name}`);
    }
    const [whole, name, args, end] = match;
    const fields = args.match(/^\s*"([^"]*)"\s*,\s*(?:"[^"]*"|null)\s*,\s*(?:Model\.\w+|null)\s*,\s*(true|false)\s*,/);
    if (!fields) throw new Error(`cannot parse the arguments of ${name}`);
    constants.push({ name, label: fields[1], selectable: fields[2] === 'true' });
    rest = rest.slice(whole.length);
    terminator = end;
  }
  return constants;
}

/** The bodies of the CSS blocks that declare the fallback model colour: one per theme. */
function themeBlocks(css) {
  return [...css.replace(BLOCK_COMMENTS, '').matchAll(/\{([^{}]*)\}/g)]
    .map((m) => m[1])
    .filter((body) => body.includes('--color-model-other:'));
}

/** What each frontend table lacks for one constant, each line naming it. */
function problemsFor({ name, label, selectable }, blocks) {
  const problems = [];
  if (modelLabel(name) !== label) {
    problems.push(`${name}: modelLabels.js says "${modelLabel(name)}", the enum says "${label}"`);
  }
  const colour = MODEL_COLOURS[name];
  const token = colour?.match(/^var\((--color-model-[a-z0-9-]+)\)$/)?.[1];
  if (!token) problems.push(`${name}: no MODEL_COLOURS entry in skyEval.js`);
  if (!SWATCH_CLASS[name]) problems.push(`${name}: no SWATCH_CLASS entry in skyEval.js`);
  if (token && SWATCH_CLASS[name] && SWATCH_CLASS[name] !== `bg-${token.slice('--color-'.length)}`) {
    problems.push(`${name}: SWATCH_CLASS ${SWATCH_CLASS[name]} does not use ${token}`);
  }
  if (token && !blocks.every((body) => body.includes(`${token}:`))) {
    problems.push(`${name}: ${token} is not declared in every theme block of index.css`);
  }
  if (selectable) {
    // Compared with what an unknown model gets, so the fallback wording is not copied here.
    if (modelInfoFor(name).speed === modelInfoFor('NOT_A_MODEL').speed) {
      problems.push(`${name}: no speed in ModelSelectionView`);
    }
    if (batchDescriptionFor(name) === batchDescriptionFor('NOT_A_MODEL')) {
      problems.push(`${name}: no batch description in ModelSelectionView`);
    }
  }
  return problems;
}

describe('EvaluationModel — the frontend mirror', () => {
  const constants = parseConstants(readFileSync(ENUM_FILE, 'utf8'));
  const blocks = themeBlocks(readFileSync(CSS_FILE, 'utf8'));

  it('reads the enum and the theme blocks', () => {
    expect(constants.map((c) => c.name)).toContain('HAIKU');
    expect(constants.some((c) => c.selectable)).toBe(true);
    expect(blocks.length).toBeGreaterThan(0);
  });

  it('has a label, a colour, a swatch and a token for every model, and card text for selectable ones', () => {
    const problems = constants
      .filter((c) => c.name !== 'WILDLIFE')
      .flatMap((c) => problemsFor(c, blocks));
    expect(problems).toEqual([]);
  });

  it('names a constant that has no frontend entry', () => {
    const problems = problemsFor({ name: 'NEW_MODEL', label: 'New 1', selectable: true }, blocks);
    expect(problems).toHaveLength(5);
    expect(problems.every((p) => p.startsWith('NEW_MODEL:'))).toBe(true);
  });

  it('fails rather than passes when it parses nothing or cannot parse a constant', () => {
    expect(() => parseConstants('public enum EvaluationModel {\n;\n}')).toThrow('parsed no constants');
    expect(() => parseConstants('public enum Other { A("a"); }')).toThrow('not found');
    expect(() => parseConstants('public enum EvaluationModel { A("A", "1", null, true, x), B; }'))
      .toThrow('cannot parse the constant after A');
    expect(() => parseConstants('public enum EvaluationModel { A(1); }')).toThrow('cannot parse the arguments of A');
  });
});
