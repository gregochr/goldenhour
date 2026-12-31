import { describe, it, expect } from 'vitest';
import { DARK_PALETTE, topicStyle } from './topicHost.js';
import { contrast, deltaE76, CVD_DEFICIENT, VISIONS } from './colourContrast.js';
import { paletteFor } from '../utils/palette.js';
import { topicIconKey } from '../components/map/TopicIcon.jsx';

const SWATCH_COLOR = DARK_PALETTE.topicSwatch;
const DEFAULT_SWATCH_COLOR = DARK_PALETTE.topicFallback;

/**
 * The one hot-topic palette (hot-topics-by-day-plan §1.7). This file holds its OWN literal copy of
 * the backend's twenty types — the {@code windowFirstTopics.test.js} precedent — so adding a name
 * to the module cannot satisfy the test on its own, and neither can adding it to this list.
 */
const ALL_TYPES = [
  'KING_TIDE', 'SPRING_TIDE', 'STORM_SURGE', 'INVERSION', 'MIST', 'SEA_MIST', 'FROST_MIST', 'DUST',
  'SNOW_TOPS', 'SNOW_MIST', 'SNOW_FRESH', 'SNOW_POSSIBLE', 'CLEARANCE',
  'AURORA', 'NLC', 'METEOR', 'SUPERMOON', 'EQUINOX', 'ECLIPSE', 'LUNAR_ECLIPSE',
];

describe('topicStyle', () => {
  it('has an explicit entry for every one of the twenty types, and no others', () => {
    expect(ALL_TYPES).toHaveLength(20);
    expect(Object.keys(SWATCH_COLOR).sort()).toEqual([...ALL_TYPES].sort());
  });

  it.each(ALL_TYPES)('%s has a real colour and name — never the fallback', (type) => {
    const style = topicStyle(type);
    expect(style.colour).toBe(SWATCH_COLOR[type]);
    expect(style.colour).toMatch(/^#[0-9a-fA-F]{6}$/);
    expect(style).not.toHaveProperty('glyph');
    expect(style.name).toBeTruthy();
    expect(style).not.toHaveProperty('shortName');
  });

  it('uses the names the plan gives', () => {
    expect(topicStyle('AURORA')).toMatchObject({ name: 'Aurora' });
    expect(topicStyle('NLC')).toMatchObject({ name: 'NLC' });
    expect(topicStyle('KING_TIDE')).toMatchObject({ name: 'King tide' });
    expect(topicStyle('SPRING_TIDE')).toMatchObject({ name: 'Spring tide' });
    expect(topicStyle('INVERSION')).toMatchObject({ name: 'Inversion' });
    expect(topicStyle('DUST')).toMatchObject({ name: 'Dust' });
    expect(topicStyle('MIST').name).toBe('Mist');
    expect(topicStyle('STORM_SURGE').name).toBe('Storm surge');
  });

  it('gives placeNoun "coastal" to the tide and surge types, and no other type one', () => {
    const coastal = ALL_TYPES.filter((type) => topicStyle(type).placeNoun === 'coastal');
    expect(coastal.sort()).toEqual(['KING_TIDE', 'SPRING_TIDE', 'STORM_SURGE']);
    expect(topicStyle('AURORA').placeNoun).toBeUndefined();
  });

  it('keeps the live swatch colours — the app\'s, not either mock\'s', () => {
    expect(topicStyle('AURORA').colour).toBe('#8E86D6');
    expect(topicStyle('KING_TIDE').colour).toBe('#6CC3E0');
    expect(topicStyle('DUST').colour).toBe('#f97316');
  });

  it('draws a stored BLUEBELL topic, a type since retired, as an unknown one', () => {
    expect(topicStyle('BLUEBELL', 'Bluebell conditions')).toEqual({
      colour: DEFAULT_SWATCH_COLOR, name: 'Bluebell conditions',
    });
    expect(topicIconKey('BLUEBELL')).toBe('dot');
  });

  it('shows an unknown type with the fallback colour and its served label', () => {
    expect(topicStyle('SOLAR_HALO', 'Solar halo')).toEqual({
      colour: DEFAULT_SWATCH_COLOR, name: 'Solar halo',
    });
    expect(topicStyle('SOLAR_HALO').name).toBe('SOLAR_HALO');
  });

  it.each([null, undefined, ''])('names a topic with no type "Topic" when it has no label either (%s)', (type) => {
    expect(topicStyle(type)).toEqual({
      colour: DEFAULT_SWATCH_COLOR, name: 'Topic',
    });
  });

  it('uses the served label for a missing type', () => {
    expect(topicStyle(null, 'Mystery').name).toBe('Mystery');
  });

  it('is case-insensitive on the type, as the scope helpers are', () => {
    expect(topicStyle('aurora').name).toBe('Aurora');
  });
});

describe('the live swatch colours survive the move from comingUpHandoff', () => {
  it('gives LUNAR_ECLIPSE the same colour as ECLIPSE — one channel, two types', () => {
    expect(topicStyle('LUNAR_ECLIPSE').colour).toBe('#CC8088');
    expect(topicStyle('LUNAR_ECLIPSE').colour).toBe(topicStyle('ECLIPSE').colour);
  });

  it('gives sea mist its own name, colour and chip, distinct from valley mist, and no placeNoun', () => {
    const sea = topicStyle('SEA_MIST');
    expect(sea.name).toBe('Sea mist');
    expect(sea.colour).not.toBe(topicStyle('MIST').colour);
    expect(sea.colour).not.toBe(DEFAULT_SWATCH_COLOR);
    expect(sea.placeNoun).toBeUndefined();
  });

  it('gives valley mist its own air-family colour, not the unrecognised-type default', () => {
    expect(topicStyle('MIST').colour).toBe('#8FA3B8');
    expect(topicStyle('MIST').colour).not.toBe(DEFAULT_SWATCH_COLOR);
  });
});

describe('the Map\'s topic strip name', () => {
  it('is the full name, with no shortName key', () => {
    expect(topicStyle('SPRING_TIDE').name).toBe('Spring tide');
    expect(topicStyle('STORM_SURGE').name).toBe('Storm surge');
    expect(topicStyle('LUNAR_ECLIPSE').name).toBe('Lunar eclipse');
    expect(topicStyle('CLEARANCE').name).toBe('Clearance');
    expect(topicStyle('SNOW_TOPS').name).toBe('Snow on the tops');
    expect(topicStyle('SNOW_MIST').name).toBe('Snow and mist');
    expect(topicStyle('SNOW_FRESH').name).toBe('Snow lying');
    expect(topicStyle('SNOW_POSSIBLE').name).toBe('Snow possible');
    expect(topicStyle('SPRING_TIDE')).not.toHaveProperty('shortName');
    expect(topicStyle('WEIRD', 'Weird')).not.toHaveProperty('shortName');
  });

  it('carries no phone-only chipName key', () => {
    for (const type of ALL_TYPES) {
      expect(topicStyle(type), type).not.toHaveProperty('chipName');
    }
    expect(topicStyle('WEIRD')).not.toHaveProperty('chipName');
  });
});

// --- Colour-vision check: the Map's rings are colour-only, so SEA_MIST must stay apart under deficiency. ---
// Machado 2009 matrices and delta-E76 are the shared helpers of colourContrast.js.
const CVD = CVD_DEFICIENT;

describe('SEA_MIST swatch', () => {
  const NEIGHBOURS = {
    BIG_SEAS: '#92D6EC', MIST: '#8FA3B8', TIDE_TEAL: '#6CC3E0', PLEX_DAWN: '#8FA8C4',
    // The pre-F3a tide swatches, kept so the separation holds against the colours a reader may remember.
    OLD_BIG_SEAS: '#8FC0C7', OLD_TIDE_TEAL: '#6FA8B0',
  };

  it.each(Object.entries(NEIGHBOURS))('stays at least 10 delta-E from %s under deuteranopia and protanopia', (name, hex) => {
    for (const [vision, matrix] of Object.entries(CVD)) {
      expect(deltaE76(SWATCH_COLOR.SEA_MIST, hex, matrix), `${name} ${vision}`).toBeGreaterThanOrEqual(10);
    }
  });

  it('reads on the dark background at 4.5:1 or better', () => {
    expect(contrast(SWATCH_COLOR.SEA_MIST, '#0E141B')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('FROST_MIST swatch', () => {
  const OTHERS = Object.entries(SWATCH_COLOR).filter(([type]) => type !== 'FROST_MIST');

  it('is not the colour of any other topic', () => {
    expect(OTHERS.map(([, hex]) => hex.toLowerCase())).not.toContain(SWATCH_COLOR.FROST_MIST.toLowerCase());
  });

  it.each(OTHERS)('stays at least 10 delta-E from %s under normal vision, deuteranopia and protanopia', (type, hex) => {
    for (const [vision, matrix] of Object.entries(VISIONS)) {
      expect(deltaE76(SWATCH_COLOR.FROST_MIST, hex, matrix), `${type} ${vision}`).toBeGreaterThanOrEqual(10);
    }
  });

  it('reads on the dark background at 4.5:1 or better', () => {
    expect(contrast(SWATCH_COLOR.FROST_MIST, '#0E141B')).toBeGreaterThanOrEqual(4.5);
  });

  it('has the planned name', () => {
    expect(topicStyle('FROST_MIST').name).toBe('Frost and mist');
  });
});

// Snow that has not fallen must not be drawn as snow that has: a colour of its own in both themes.
describe.each(['dark', 'light'])('SNOW_POSSIBLE swatch, %s theme', (theme) => {
  const swatches = paletteFor(theme).topicSwatch;
  const others = Object.entries(swatches).filter(([type]) => type !== 'SNOW_POSSIBLE');

  it.each(others)('stays at least 10 delta-E from %s under all three visions', (type, hex) => {
    for (const [vision, matrix] of Object.entries(VISIONS)) {
      expect(deltaE76(swatches.SNOW_POSSIBLE, hex, matrix), `${type} ${vision}`).toBeGreaterThanOrEqual(10);
    }
  });
});
