import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useMapField } from '../hooks/useMapField.js';
import { fadeAt } from '../utils/heatHandover.js';
import { EMPTY_POINTS } from '../utils/mapViewModel.js';

const DATE = '2026-01-15';
const KEY = `${DATE}:SUNSET`;
const spot = (id, name, bortleClass) => ({ id, name, lat: id, lng: -id, rid: 'r', regionName: 'r', bortleClass });
const SPOTS = [spot(1, 'Dark', 2), spot(2, 'Bright', 7)];
const pointOf = (s, score) => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, rid: s.rid, r: [score] });
const HEAT = {
  enabled: true,
  spots: SPOTS,
  windows: [{ key: KEY, bestRating: 4 }],
  pointsByKey: new Map([[KEY, [pointOf(SPOTS[0], 4), pointOf(SPOTS[1], 3)]]]),
  windowStates: new Map([[KEY, { unrated: [SPOTS[1]], stood: [], states: new Map([['#1', 'rated']]) }]]),
};
const RAMP = { gradientCss: 'solar' };

const base = {
  heat: HEAT, date: DATE, eventType: 'SUNSET', activeWindowPast: false, darkSkyFilter: false, focusLensNames: null,
  isAstroMode: false, isAuroraMode: false, astroScores: { Bright: { stars: 2 } }, liveAuroraOnScreen: true,
  auroraScores: { Dark: { stars: 5 } }, storedAuroraResults: {}, nightDate: DATE, mapTodayStr: DATE,
  regionVerdictIndex: null, ramp: RAMP, zoom: 9,
};
const field = (over = {}) => renderHook((props) => useMapField(props), { initialProps: { ...base, ...over } });
const names = (points) => points.map((p) => p.name);

describe('useMapField', () => {
  it('hands a solar window its own points', () => {
    const { result } = field();
    expect(names(result.current.heatPoints)).toEqual(['Dark', 'Bright']);
  });

  it('hatches the unrated places of the window', () => {
    expect(names(field().result.current.unratedPoints)).toEqual(['Bright']);
  });

  it('narrows the field to the places a door named', () => {
    const { result } = field({ focusLensNames: new Set(['Bright']) });
    expect(names(result.current.heatPoints)).toEqual(['Bright']);
  });

  it('paints the astro stars in astro mode', () => {
    const { result } = field({ isAstroMode: true, eventType: 'ASTRO' });
    expect([names(result.current.heatPoints), result.current.astroConfidenceScalar !== null]).toEqual([['Bright'], true]);
  });

  it('paints the aurora stars in aurora mode', () => {
    const { result } = field({ isAuroraMode: true, eventType: 'AURORA' });
    expect([names(result.current.heatPoints), result.current.auroraConfidenceScalar !== null]).toEqual([['Dark'], true]);
  });

  it('hands the legend the handover fraction of the zoom', () => {
    expect(field({ zoom: 13 }).result.current.legendHandoverFraction).toBe(fadeAt(13).markers);
  });

  it('keys no handover while no field is offered', () => {
    expect(field({ heat: null, zoom: 13 }).result.current.legendHandoverFraction).toBe(0);
  });

  it('asks a shaped body about its own places rather than the best star', () => {
    const heat = { ...HEAT, shaped: true, windows: [{ key: KEY, bestRating: null }] };
    const { result } = field({ heat });
    expect([result.current.shaped, result.current.windowUnscored]).toEqual([true, false]);
  });

  it('offers nothing without a heat prop', () => {
    const { result } = field({ heat: null });
    expect([result.current.heatOffered, result.current.heatPoints, result.current.windowUnscored])
      .toEqual([false, EMPTY_POINTS, false]);
  });

  it('keeps its point arrays across a render that changes nothing', () => {
    const { result, rerender } = field();
    const first = result.current;
    rerender({ ...base, zoom: 10 });
    expect(result.current.heatPoints).toBe(first.heatPoints);
  });

  it('follows the dark-sky filter on the next render', () => {
    const { result, rerender } = field();
    rerender({ ...base, darkSkyFilter: true });
    expect(names(result.current.heatPoints)).toEqual(['Dark']);
  });
});
