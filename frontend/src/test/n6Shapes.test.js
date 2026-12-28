/**
 * The exact shape of what the origin, picks and heat-spot builders return — key order, keys that are
 * absent, insertion order — and which results are the same object between calls (MapView is memoised).
 */
import { describe, it, expect } from 'vitest';
import { originReachMap, gateSpotsByOrigin } from '../utils/planOrigin.js';
import { regionPickSummaries } from '../utils/pickGeography.js';
import { buildHeatSpots } from '../utils/heatSpots.js';

const ORIGIN = { id: 7, name: 'Lakes', baseName: 'Keswick' };

const ROSTER = [
  { id: 13, driveTargetChangedAt: null },
  { id: '11', drivePointName: 'Glenridding' },
  { id: 'x', drivePointName: 'Nowhere' },
];

describe('originReachMap shape', () => {
  const build = () => originReachMap(ORIGIN, { 7: { 11: 80, 12: 40 } }, { locations: ROSTER });

  it('holds the matrix rows first, then the roster places the matrix has no row for', () => {
    expect([...build().keys()]).toStrictEqual([11, 12, 13]);
  });

  it('adds driveTo last and only where the place has a drive point', () => {
    const map = build();
    expect(Object.keys(map.get(11))).toStrictEqual(['driveMinutes', 'distanceMiles', 'driveStatus', 'driveTo']);
    expect(Object.keys(map.get(12))).toStrictEqual(['driveMinutes', 'distanceMiles', 'driveStatus']);
    expect(map.get(13)).toStrictEqual({ driveMinutes: null, distanceMiles: null, driveStatus: 'PENDING' });
  });

  it('is a new map every call, an empty one too', () => {
    expect(build()).not.toBe(build());
    expect(originReachMap(ORIGIN, null)).not.toBe(originReachMap(ORIGIN, null));
  });

  it('hands a frozen list back by identity at home', () => {
    const frozen = Object.freeze([]);
    expect(gateSpotsByOrigin(frozen, null)).toBe(frozen);
  });
});

const PICK_SPOTS = [
  { id: 1, name: 'b', regionName: 'R', subRegionId: 2, subRegionName: 'coast' },
  { id: null, name: 'a', regionName: 'R', subRegionName: 'Coast' },
  { id: 3, name: 'A', regionName: 'R' },
];

describe('regionPickSummaries shape', () => {
  it('keeps first-seen order through a sort tie, with its keys in order', () => {
    const facts = regionPickSummaries(PICK_SPOTS, [1, null]).get('R');
    expect(Object.keys(facts)).toStrictEqual([
      'places', 'allowedPlaces', 'skyOutside', 'outsidePlaces', 'subRegions', 'pickedNames',
    ]);
    expect(facts.outsidePlaces).toStrictEqual([
      { id: null, name: 'a', subRegionId: null, subRegionName: 'Coast' },
      { id: 3, name: 'A', subRegionId: null, subRegionName: null },
    ]);
    expect(Object.keys(facts.outsidePlaces[0])).toStrictEqual(['id', 'name', 'subRegionId', 'subRegionName']);
    expect(facts.subRegions).toStrictEqual([
      { key: '2', name: 'coast', places: 1, picked: true },
      { key: 'Coast', name: 'Coast', places: 1, picked: false },
    ]);
  });

  it('is a new map every call, an empty one too', () => {
    expect(regionPickSummaries([], [])).not.toBe(regionPickSummaries([], []));
  });
});

const EVENTS = [{ date: '2026-08-19', targetType: 'SUNSET' }, { date: '2026-08-20', targetType: 'SUNRISE' }];
const PLACE = { name: 'Bamburgh', lat: 55.6, lon: -1.7, regionName: 'NE' };

describe('buildHeatSpots shape', () => {
  const rows = [
    { locationId: 1, date: '2026-08-19', targetType: 'SUNSET', rating: 4, triageReason: 'HIGH_CLOUD' },
    { locationName: 'Bamburgh', date: '2026-08-20', targetType: 'SUNRISE', triageReason: 'HIGH_CLOUD' },
  ];

  it('writes a spot with its keys in order and one entry per window in each list', () => {
    const [spot] = buildHeatSpots([{ id: 1, ...PLACE }], rows, EVENTS);
    expect(Object.keys(spot)).toStrictEqual([
      'id', 'name', 'lat', 'lng', 'regionName', 'rid', 'skySubject', 'solarEventType', 'bortleClass',
      'subRegionId',
      'subRegionName', 'scores', 'states', 'reasons',
    ]);
    expect([spot.scores, spot.states, spot.reasons]).toStrictEqual([
      [4, null], ['rated', 'stood'], [null, 'HIGH_CLOUD'],
    ]);
  });

  it('gates every window of a place outside the picks, and of one with no id', () => {
    const spots = buildHeatSpots([{ id: 1, ...PLACE }, { ...PLACE }], rows, EVENTS, new Set([2]));
    for (const spot of spots) {
      expect([spot.scores, spot.states, spot.reasons]).toStrictEqual([
        [null, null], ['gated', 'gated'], [null, null],
      ]);
    }
  });

  it('calls a wood gated where the server marked its row, not na', () => {
    const [spot] = buildHeatSpots(
      [{ id: 1, ...PLACE, locationType: ['WOODLAND'] }], [{ ...rows[0], gated: true }], EVENTS,
    );
    expect(spot.skySubject).toBe(false);
    expect([spot.scores, spot.states]).toStrictEqual([[null, null], ['gated', 'na']]);
  });

  it('returns new arrays every call, the empty ones too', () => {
    expect(buildHeatSpots([], [], [])).not.toBe(buildHeatSpots([], [], []));
    const [first, second] = buildHeatSpots([{ id: 1, ...PLACE }, { id: 2, ...PLACE }], [], []);
    expect(first.scores).not.toBe(second.scores);
    expect(first.states).not.toBe(second.states);
  });
});
