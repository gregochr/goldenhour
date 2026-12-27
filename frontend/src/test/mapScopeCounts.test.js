import { describe, it, expect } from 'vitest';
import { buildMarkerGeometry, buildScopeCounts, buildLegendCountsProps } from '../utils/mapScopeCounts.js';
import { GATED_STATE } from '../utils/pickScope.js';

const NEAR = { id: 1, name: 'Kelso' };
const FAR = { id: 2, name: 'Alnwick' };

describe('buildMarkerGeometry', () => {
  const day = { sunrise: { azimuthDeg: 61 }, sunset: { azimuthDeg: 299 } };
  const loc = { lat: 55.6, lon: -2.4, forecastsByDate: new Map([['2026-01-15', day]]) };

  it('lists every place position for the camera bounds', () => {
    const { bounds } = buildMarkerGeometry({ locations: [loc, { lat: 1, lon: 2 }], selectedLoc: null, date: '2026-01-15' });
    expect(bounds).toEqual([[55.6, -2.4], [1, 2]]);
  });

  it('reads both azimuths of the selected place on the date', () => {
    const got = buildMarkerGeometry({ locations: [], selectedLoc: loc, date: '2026-01-15' });
    expect([got.sunriseAzimuth, got.sunsetAzimuth]).toEqual([61, 299]);
  });

  it('gives no azimuth for a date the place has no forecast for', () => {
    const got = buildMarkerGeometry({ locations: [], selectedLoc: loc, date: '2026-01-16' });
    expect([got.sunriseAzimuth, got.sunsetAzimuth]).toEqual([null, null]);
  });
});

describe('buildScopeCounts', () => {
  const heat = { spots: [NEAR, FAR], areaSpots: [NEAR], beyondRegionNames: ['Borders', 'Fife'] };
  const counts = (over = {}) => buildScopeCounts({
    heatOffered: true, heatArea: true, heat, activeStates: null, standGround: {}, ...over,
  });

  it('counts the area pool in My area', () => {
    expect(counts().scopeOwnCount).toBe(1);
  });

  it('counts the whole catalogue outside My area', () => {
    expect(counts({ heatArea: false }).scopeOwnCount).toBe(2);
  });

  it('counts nothing where there is no heat model', () => {
    expect(counts({ heatOffered: false }).scopeOwnCount).toBe(0);
  });

  it('leaves a place outside the picks out of the count', () => {
    expect(counts({ heatArea: false, activeStates: new Map([['#2', GATED_STATE]]) }).scopeOwnCount).toBe(1);
  });

  it('counts the pool places this window stood down for the weather', () => {
    const stood = [{ key: '#1', reason: 'CLOUD' }, { key: '#2', reason: 'CLOUD' }];
    expect(counts({ standGround: { entry: { stood } } }).standFooterCount).toBe(1);
  });

  it('names the regions beyond the usual drive in My area', () => {
    expect(counts().countsSecondLine).toBe('Beyond 3h: Borders · Fife');
  });

  it('has no second line in My area with nothing beyond it', () => {
    expect(counts({ heat: { ...heat, beyondRegionNames: [] } }).countsSecondLine).toBeNull();
  });

  it('says the whole catalogue is included outside My area', () => {
    expect(counts({ heatArea: false }).countsSecondLine).toBe('Everywhere — including regions beyond your usual drive');
  });

  it('has no second line where there is no heat model', () => {
    expect(counts({ heatOffered: false, heatArea: false }).countsSecondLine).toBeNull();
  });
});

describe('buildLegendCountsProps', () => {
  it('passes each figure through under the legend names', () => {
    const activeMapEvent = { id: 'x' };
    expect(buildLegendCountsProps({
      activeMapEvent, bigSeasChips: [1, 2], filterActiveCountWithDoor: 3, noPicks: true, scopedOwnCount: 4,
      scopeOwnCount: 5, scopedRatedCount: 6, standFooterCount: 7, countsSecondLine: 'line',
    })).toEqual({
      activeMapEvent,
      bigSeasCount: 2,
      filterActiveCount: 3,
      counts: { noPicks: true, scopedOwnCount: 4, scopeOwnCount: 5, scopedRatedCount: 6, standFooterCount: 7 },
      secondLine: 'line',
    });
  });
});
