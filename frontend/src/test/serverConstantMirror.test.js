import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DISPLAY_TYPES, LOCATION_TYPE_META } from '../utils/locationTypes.js';
import { MAX_PAST_DAYS } from '../utils/mapOlderDay.js';
import { SKY_ORDER } from '../utils/skyCondition.js';
import { NEIGHBOUR_NAMED_FLOOR } from '../utils/windowFirstCards.js';

/**
 * Client constants that mirror the backend by hand. Each is read from the Java source, so a change on either side alone
 * fails here (the pattern of `evaluationModelMirror.test.js`).
 */

// `import.meta.dirname`: an `import.meta.url` File URL is rewritten by Vite for paths outside the project root.
const JAVA = path.resolve(import.meta.dirname, '../../../backend/src/main/java/com/gregochr/goldenhour');

/** A Java source with its comments removed. */
const source = (file) => readFileSync(path.join(JAVA, file), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** The value of a `public static final int` declaration; fails rather than passes when there is none. */
function intConstant(src, name) {
  const match = src.match(new RegExp(`public static final int ${name}\\s*=\\s*(\\d+)\\s*;`));
  if (!match) throw new Error(`int ${name} not found: has it been renamed or moved?`);
  return Number(match[1]);
}

/** The constants of an enum with no constructor arguments, in declaration order; every entry must be a plain name. */
function enumConstants(src, name) {
  const header = src.match(new RegExp(`public enum ${name}\\s*\\{`));
  if (!header) throw new Error(`enum ${name} not found: has it been renamed or moved?`);
  const list = src.slice(header.index + header[0].length).split(/[;}]/)[0];
  const constants = list.split(',').map((entry) => entry.trim()).filter(Boolean);
  const odd = constants.find((entry) => !/^[A-Z][A-Z0-9_]*$/.test(entry));
  if (odd || constants.length === 0) throw new Error(`cannot parse the constants of ${name}: ${odd ?? 'none'}`);
  return constants;
}

describe('server constants mirrored by the client', () => {
  it('MAX_PAST_DAYS is ForecastHorizon.MAX_PAST_DAYS', () => {
    expect(MAX_PAST_DAYS).toBe(intConstant(source('util/ForecastHorizon.java'), 'MAX_PAST_DAYS'));
  });

  it('NEIGHBOUR_NAMED_FLOOR is NeighbourOutlierGuard.NAMED_FLOOR', () => {
    expect(NEIGHBOUR_NAMED_FLOOR).toBe(intConstant(source('service/NeighbourOutlierGuard.java'), 'NAMED_FLOOR'));
  });

  it('SKY_ORDER is SkyCondition, in declaration order', () => {
    expect(SKY_ORDER).toEqual(enumConstants(source('model/SkyCondition.java'), 'SkyCondition'));
  });

  it('the client knows exactly the LocationType constants', () => {
    // Sets, not order: the client's order is its display order.
    const types = enumConstants(source('entity/LocationType.java'), 'LocationType').sort();
    expect(Object.keys(LOCATION_TYPE_META).sort()).toEqual(types);
    expect([...DISPLAY_TYPES].sort()).toEqual(types);
  });

  it('fails rather than passes when it cannot read a constant', () => {
    expect(() => intConstant('int OTHER = 1;', 'MAX_PAST_DAYS')).toThrow('not found');
    expect(() => enumConstants('public enum Other { A }', 'SkyCondition')).toThrow('not found');
    expect(() => enumConstants('public enum SkyCondition { }', 'SkyCondition')).toThrow('none');
    expect(() => enumConstants('public enum SkyCondition { A("a"), B }', 'SkyCondition')).toThrow('A("a")');
  });
});
