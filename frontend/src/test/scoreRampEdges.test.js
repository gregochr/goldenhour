import { describe, it, expect, vi } from 'vitest';
import {
  ANCHORS, rampFor, starFromScore,
} from '../utils/scoreRamp.js';
import { STOPS_DARK } from '../utils/palette.js';

const rampHex = rampFor('dark').hex;
const rampRgb = rampFor('dark').rgb;

const DARK_STOPS = [
  { score: 1, hex: '#2B3A4B' },
  { score: 2.2, hex: '#34495F' },
  { score: 2.8, hex: '#4F6177' },
  { score: 3, hex: '#B0743A' },
  { score: 3.2, hex: '#BC7B3B' },
  { score: 3.9, hex: '#E8963F' },
  { score: 4.3, hex: '#F3AA58' },
  { score: 5, hex: '#FFC98E' },
];

describe('scoreRamp tables and parsing — edge by edge', () => {
  it('holds the eight stops exactly, uneven spacing included', () => {
    expect(STOPS_DARK).toEqual(DARK_STOPS);
  });

  it('returns each stop\'s own hex and rgb at its score', () => {
    for (const stop of DARK_STOPS) {
      expect(rampHex(stop.score)).toBe(stop.hex);
    }
    expect(rampRgb(1)).toEqual([0x2b, 0x3a, 0x4b]);
    expect(rampRgb(5)).toEqual([0xff, 0xc9, 0x8e]);
  });

  it('interpolates between two stops channel by channel', () => {
    // Halfway between 1 (#2B3A4B) and 2.2 (#34495F) is score 1.6.
    expect(rampRgb(1.6)).toEqual([Math.round((0x2b + 0x34) / 2), Math.round((0x3a + 0x49) / 2), Math.round((0x4b + 0x5f) / 2)]);
  });

  it('clamps scores outside 1 to 5 and sends a non-finite score to the bottom stop', () => {
    expect(rampHex(0)).toBe('#2B3A4B');
    expect(rampHex(9)).toBe('#FFC98E');
    expect(rampHex(NaN)).toBe('#2B3A4B');
    expect(rampHex(Infinity)).toBe('#2B3A4B');
  });
});

describe('scoreRamp anchors — frozen tables', () => {
  it('holds both anchor tables exactly', () => {
    expect(ANCHORS).toEqual({
      fiery: [[0, 1], [20, 1.9], [35, 2.4], [50, 2.8], [60, 3.2], [72, 4], [85, 4.7], [100, 5]],
      golden: [[0, 1], [25, 1.9], [40, 2.4], [55, 3], [70, 3.8], [85, 4.6], [100, 5]],
    });
    expect(Object.keys(ANCHORS)).toEqual(['fiery', 'golden']);
  });

  it.each([
    ['fiery', 0, 1], ['fiery', 20, 1.9], ['fiery', 35, 2.4], ['fiery', 50, 2.8], ['fiery', 60, 3.2],
    ['fiery', 72, 4], ['fiery', 85, 4.7], ['fiery', 100, 5],
    ['golden', 0, 1], ['golden', 25, 1.9], ['golden', 40, 2.4], ['golden', 55, 3], ['golden', 70, 3.8],
    ['golden', 85, 4.6], ['golden', 100, 5],
  ])('%s at its anchor %s gives exactly %s', (metric, value, stars) => {
    expect(starFromScore(value, metric)).toBe(stars);
  });

  it('interpolates inside a segment and clamps outside 0 to 100', () => {
    expect(starFromScore(10, 'fiery')).toBeCloseTo(1.45, 10);
    expect(starFromScore(80, 'fiery')).toBeCloseTo(4.4308, 3);
    expect(starFromScore(80, 'golden')).toBeCloseTo(4.3333, 3);
    expect(starFromScore(-10, 'fiery')).toBe(1);
    expect(starFromScore(150, 'golden')).toBe(5);
    expect(starFromScore(NaN, 'golden')).toBe(1);
  });

  it('throws for an unknown metric, including a prototype member name', () => {
    expect(() => starFromScore(50, 'toString')).toThrow("unknown metric 'toString'");
    expect(() => starFromScore(50, 'nope')).toThrow("unknown metric 'nope'");
  });
});

describe('scoreRamp module-level tables, read from a freshly evaluated module', () => {
  it('evaluates STOPS_DARK and its parsed rgb triples at load', async () => {
    vi.resetModules();
    const fresh = await import('../utils/scoreRamp.js');
    const palette = await import('../utils/palette.js');
    expect(palette.STOPS_DARK).toEqual(DARK_STOPS);
    expect(fresh.rampFor('dark').rgb(2.2)).toEqual([0x34, 0x49, 0x5f]);
    expect(fresh.rampFor('dark').rgb(3.9)).toEqual([0xe8, 0x96, 0x3f]);
    expect(fresh.rampFor('dark').hex(5)).toBe('#FFC98E');
  });

  it('evaluates both ANCHORS tables at load', async () => {
    vi.resetModules();
    const fresh = await import('../utils/scoreRamp.js');
    expect(fresh.ANCHORS).toEqual({
      fiery: [[0, 1], [20, 1.9], [35, 2.4], [50, 2.8], [60, 3.2], [72, 4], [85, 4.7], [100, 5]],
      golden: [[0, 1], [25, 1.9], [40, 2.4], [55, 3], [70, 3.8], [85, 4.6], [100, 5]],
    });
    expect(fresh.starFromScore(50, 'fiery')).toBe(2.8);
    expect(fresh.starFromScore(55, 'golden')).toBe(3);
    expect(fresh.starFromScore(10, 'fiery')).toBeCloseTo(1.45, 10);
    expect(fresh.starFromScore(62.5, 'golden')).toBeCloseTo(3.4, 10);
  });
});
