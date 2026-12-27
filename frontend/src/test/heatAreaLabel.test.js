import {
  afterEach, beforeAll, describe, it, expect, vi,
} from 'vitest';

let AREA_FULL;
let AREA_TINY;
let TINY_NAME_WIDTH;
let areaLabel;
let plainName;

beforeAll(async () => {
  // A fresh load, so the module-level regexes and tables are evaluated under test (the mutation
  // config ignores static initialisers; a fresh import is what exercises them).
  vi.resetModules();
  ({
    AREA_FULL, AREA_TINY, TINY_NAME_WIDTH, areaLabel, plainName,
  } = await import('../utils/heatAreaLabel.js'));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('heatAreaLabel tables', () => {
  it('carries the curated tables exactly', async () => {
    // Module-level tables are static; a fresh load proves the values as shipped.
    vi.resetModules();
    const fresh = await import('../utils/heatAreaLabel.js');
    expect(fresh.AREA_FULL).toEqual({
      Northumberland: 'Northumberland',
      'North Pennines': 'North Pennines',
      'North York Moors': 'North York Moors',
      'Lake District': 'Lake District',
      'Yorkshire Dales': 'Yorkshire Dales',
      Borders: 'Borders',
      'Peak District': 'Peak District',
    });
    expect(fresh.AREA_TINY).toEqual({
      Northumberland: 'Northumb.',
      'North Pennines': 'Pennines',
      'North York Moors': 'N Y Moors',
      'Lake District': 'Lakes',
      'Yorkshire Dales': 'Dales',
      Borders: 'Borders',
      'Peak District': 'Peak',
    });
    expect(fresh.TINY_NAME_WIDTH).toBe(215);
  });

  it('exports the same objects the module uses', () => {
    expect(AREA_FULL['Lake District']).toBe('Lake District');
    expect(AREA_TINY['Lake District']).toBe('Lakes');
    expect(TINY_NAME_WIDTH).toBe(215);
  });
});

describe('plainName — what the trailing-conjunct pattern accepts', () => {
  it.each([
    ['Moors & Coast', 'Moors'],
    ['Moors and Coast', 'Moors'],
    ['Moors AND Coast', 'Moors'],
    ['Moors   &   Coast', 'Moors'],
    ['Moors \t\n and \t Coast', 'Moors'],
    ['Moors\u00a0&\u00a0Coast', 'Moors'],
    ['North Moors   & Coast', 'North Moors'],
    ['Dales & Moors and Coast', 'Dales'],
    ['Moors & and Coast', 'Moors'],
  ])('drops the conjunct from %j', (name, expected) => {
    expect(plainName(name)).toBe(expected);
  });

  it.each([
    'Moors &Coast',
    'Moors& Coast',
    'Moors andCoast',
    'Moorsand Coast',
    'Sand Hills',
    'Andover Vale',
    'Moors + Coast',
    'Moors &',
    'Moors and',
    '& Coast',
    'and Coast',
  ])('leaves %j alone', (name) => {
    expect(plainName(name)).toBe(name);
  });
});

describe('plainName', () => {
  it('drops a leading article', () => {
    expect(plainName('The Lake District')).toBe('Lake District');
  });

  it('drops the article case-insensitively', () => {
    expect(plainName('THE Yorkshire Dales')).toBe('Yorkshire Dales');
  });

  it('keeps a name that is only the article', () => {
    expect(plainName('The')).toBe('The');
  });

  it('only drops "the", not other leading words', () => {
    expect(plainName('Then Hills')).toBe('Then Hills');
    expect(plainName('A Place')).toBe('A Place');
  });

  it('drops a trailing "& ..." conjunct', () => {
    expect(plainName('North York Moors & Coast')).toBe('North York Moors');
  });

  it('drops a trailing "and ..." conjunct including everything after it', () => {
    expect(plainName('Northumberland and Tyneside Coast')).toBe('Northumberland');
  });

  it('drops the article and the conjunct together', () => {
    expect(plainName('The Peak and Dark District')).toBe('Peak');
  });

  it('does not reduce a leading " & Coast" to the empty string', () => {
    expect(plainName(' & Coast')).toBe('& Coast');
  });

  it('collapses inner whitespace', () => {
    expect(plainName('  North   Pennines ')).toBe('North Pennines');
  });

  it('does not treat "and" inside a word as a conjunct', () => {
    expect(plainName('Sandy Hills')).toBe('Sandy Hills');
    expect(plainName('Borders Android')).toBe('Borders Android');
  });

  it.each([[null], [undefined], ['']])('returns an empty string for %s', (value) => {
    expect(plainName(value)).toBe('');
  });
});

describe('areaLabel — hits', () => {
  it('uses the full table for a served name at full width', () => {
    expect(areaLabel('Lake District', false)).toBe('Lake District');
  });

  it('uses the tiny table for a served name when tiny', () => {
    expect(areaLabel('Lake District', true)).toBe('Lakes');
  });

  it('reaches the curated tiny name through the plain form', () => {
    expect(areaLabel('The Lake District', true)).toBe('Lakes');
    expect(areaLabel('The Yorkshire Dales', true)).toBe('Dales');
    expect(areaLabel('North York Moors & Coast', true)).toBe('N Y Moors');
    expect(areaLabel('Northumberland & Tyneside', true)).toBe('Northumb.');
  });

  it('does NOT reach the plain form at full width, so the served name stays whole', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel('Northumberland & Tyneside', false)).toBe('Northumberland & Tyneside');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('does not warn on a table hit', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    areaLabel('Borders', false);
    areaLabel('Borders', true);
    areaLabel('The Lake District', true);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('areaLabel — fallbacks', () => {
  it('keeps the served name at full width', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel('Cheviot Hills', false)).toBe('Cheviot Hills');
  });

  it('keeps the first word of an unmapped name when tiny', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel('Cheviot Hills', true)).toBe('Cheviot');
  });

  it('drops leading directionals, looping, when tiny', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel('North West Highlands', true)).toBe('Highlands');
    expect(areaLabel('south east Kent', true)).toBe('Kent');
  });

  it('keeps a lone directional', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel('North', true)).toBe('North');
  });

  it('only drops a whole-word directional', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel('Northern Lights', true)).toBe('Northern');
  });

  it('drops the article before taking the first word when tiny', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel('The Cotswolds', true)).toBe('Cotswolds');
  });

  it('returns an empty string for a null name when tiny', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel(null, true)).toBe('');
  });

  it('returns an empty string for a null name at full width', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel(null, false)).toBe('');
    expect(areaLabel(undefined, false)).toBe('');
  });

  it('never resolves an inherited Object member as a table entry', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel('constructor', false)).toBe('constructor');
    expect(areaLabel('constructor', true)).toBe('constructor');
    expect(areaLabel('toString', true)).toBe('toString');
  });

  it('stays silent outside dev', () => {
    vi.stubEnv('DEV', false);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(areaLabel('Cheviot Hills', false)).toBe('Cheviot Hills');
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not strip an article-like or directional-like suffix or prefix inside a word', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(plainName('Bathe')).toBe('Bathe');
    expect(plainName('Then Moors')).toBe('Then Moors');
    expect(plainName('Bathe Hills')).toBe('Bathe Hills');
    expect(areaLabel('Northern Moors', true)).toBe('Northern');
    expect(areaLabel('Wild North', true)).toBe('Wild');
    expect(areaLabel('Southeast Moors', true)).toBe('Southeast');
  });

  it('drops a conjunct through to the very end of the name, over any characters', () => {
    expect(plainName('Moors & Coast\nand more')).toBe('Moors');
    expect(plainName('Moors   &   Coast and Hills')).toBe('Moors');
    expect(plainName('Moors AND Coast')).toBe('Moors');
    expect(plainName('Moors &Coast')).toBe('Moors &Coast');
    expect(plainName('Moors&Coast')).toBe('Moors&Coast');
    expect(plainName('Sand Hills')).toBe('Sand Hills');
    expect(plainName('Moors & ')).toBe('Moors &');
  });

  it('warns once per miss in dev with the exact message', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    areaLabel('The Cheviot & Coast', true);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      'WindowFirstHeatStrip: no area-name mapping for region "The Cheviot & Coast" (nor for its plain '
      + 'form "Cheviot") — falling back. Regions are DB-managed and renamed routinely; this '
      + 'table is a styling nicety, not a registry (field-geography plan §2.4).',
    );
  });
});
