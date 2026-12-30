import { describe, it, expect } from 'vitest';
import { buildPanelRegionRows, buildRegionLocationRows, windowPanelNote } from '../utils/mapDrilldown.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

/** The drilldown's rows and notes compared whole: key order, sort ties and the keys that must be absent. */
const DATE = '2026-10-23';
const key = (name) => `${DATE}|SUNSET|${name}`;
const region = (extra = {}) => ({
  displayVerdict: 'MAYBE', meanRating: 3, bestRating: 4, sampleSufficient: true, ...extra,
});
const spots = [
  { id: 1, regionName: 'Alpha' },
  { id: 2, regionName: 'Beta' },
  { id: 3, regionName: 'Beta', skySubject: false },
  { id: 4, regionName: null },
];
const points = [
  { id: 1, rid: 'Alpha', r: [4] }, { id: 2, rid: 'Beta', r: [3.9] },
  { id: 9, rid: 'Gamma', r: [5] }, { id: 8, rid: null, r: [5] }, { id: 7, rid: 'Alpha', r: ['5'] },
];
const driveMap = new Map([[1, { driveMinutes: 75 }], [3, { driveMinutes: 1 }]]);
const index = new Map([[key('Beta'), region()], [key('Alpha'), region()], [key('Gamma'), region()]]);
const base = {
  index, date: DATE, targetType: 'SUNSET', regionsInScope: ['Beta', 'Alpha', 'Empty', null], points, driveMap, spots,
};

describe('buildPanelRegionRows: whole rows', () => {
  it('counts the sky places and strong scores, ranking a tie by name', () => {
    const rows = buildPanelRegionRows(base);
    expect(rows).toStrictEqual([
      {
        name: 'Alpha', tier: 'MAYBE', verdictLabel: VERDICT_WORDS.MAYBE, meanRating: 3, bestRating: 4, verdictEligible: true,
        driveMinutes: 75, driveLabel: '1h 15min', placeCount: 1, atFourPlus: 1,
      },
      {
        name: 'Beta', tier: 'MAYBE', verdictLabel: VERDICT_WORDS.MAYBE, meanRating: 3, bestRating: 4, verdictEligible: true,
        driveMinutes: null, driveLabel: null, placeCount: 1, atFourPlus: 0,
      },
    ]);
    expect(Object.keys(rows[0])).toEqual([
      'name', 'tier', 'verdictLabel', 'meanRating', 'bestRating', 'verdictEligible', 'driveMinutes', 'driveLabel',
      'placeCount', 'atFourPlus',
    ]);
  });

  it('appends the shaped fields, pick regions first', () => {
    const rows = buildPanelRegionRows({
      ...base,
      index: new Map([[key('Alpha'), region()], [key('Beta'), region({ picksBestRating: 5 })]]),
      regionPicks: new Map([['Beta', { places: 2, allowedPlaces: 1 }]]),
    });
    expect(rows.map((r) => r.name)).toEqual(['Beta', 'Alpha']);
    expect(Object.keys(rows[0]).slice(-4)).toEqual(['atFourPlus', 'shaped', 'hasPicks', 'outsideCount']);
    expect([rows[0].hasPicks, rows[0].outsideCount, rows[0].bestRating]).toStrictEqual([true, 1, 5]);
    expect([rows[1].hasPicks, rows[1].outsideCount, rows[1].bestRating]).toStrictEqual([false, 0, null]);
  });

  it('has no rows without an index, date or type, and skips a region missing from the index', () => {
    expect(buildPanelRegionRows({ ...base, index: null })).toEqual([]);
    expect(buildPanelRegionRows({ ...base, date: null })).toEqual([]);
    expect(buildPanelRegionRows({ ...base, targetType: undefined })).toEqual([]);
    expect(buildPanelRegionRows({ ...base, points: null, spots: null, regionsInScope: ['Alpha'] })[0])
      .toMatchObject({ placeCount: 0, atFourPlus: 0, driveMinutes: null });
  });
});

describe('buildRegionLocationRows: whole rows', () => {
  const base2 = { regionName: 'Alpha', driveMap, scoreIndex: null, tideIndex: null, date: DATE, targetType: 'SUNSET' };

  it('keeps the key order, with nulls where there is nothing', () => {
    const rows = buildRegionLocationRows({ ...base2, points: [{ id: undefined, rid: 'Alpha', r: [4] }] });
    expect(rows).toStrictEqual([{
      id: null, name: '', rating: 4, driveMinutes: null, driveLabel: null, leaveTime: null, leaveDayWord: null,
      tideTier: null, tideShortfall: null, tideState: null, tideTimed: false,
    }]);
    expect(Object.keys(rows[0])).toEqual([
      'id', 'name', 'rating', 'driveMinutes', 'driveLabel', 'leaveTime', 'leaveDayWord', 'tideTier',
      'tideShortfall', 'tideState', 'tideTimed',
    ]);
  });

  it('breaks a tie on stars by drive, then name, and reads the looked-up facts', () => {
    const scoreIndex = { byId: new Map([[`5|${DATE}|SUNSET`, { goldenHourEnd: '2026-10-23T17:00:00' }]]) };
    const tideIndex = { byId: new Map([[`5|${DATE}|SUNSET`, { aligned: false, good: false, shortfall: 'x', state: 'HIGH' }]]) };
    const rows = buildRegionLocationRows({
      ...base2,
      scoreIndex,
      tideIndex,
      driveMap: new Map([[5, { driveMinutes: 30 }], [6, { driveMinutes: 30 }]]),
      points: [
        { id: 4, name: 'far', rid: 'Alpha', r: [4] }, { id: 6, name: 'b', rid: 'Alpha', r: [4] },
        { id: 5, name: 'a', rid: 'Alpha', r: [4] },
      ],
    });
    expect(rows.map((r) => r.name)).toEqual(['a', 'b', 'far']);
    expect(rows[0]).toMatchObject({ leaveDayWord: null, tideTier: 'miss', tideShortfall: 'x', tideState: 'HIGH' });
    expect(rows[0].leaveTime).toMatch(/^\d\d:\d\d$/);
  });
});

describe('windowPanelNote: every branch, whole', () => {
  const verdict = (extra) => ({ tier: 'MAYBE', sharingCount: 0, allInScope: false, scopedRegionCount: 3, ...extra });
  const scope = { tierMinutes: 45 };
  const note = (v, extra = {}) => windowPanelNote({ verdict: v, isSolar: true, ...extra });
  const ranking = 'Verdict is the strongest region’s average. Regions rank on that average, not on their ceiling, '
    + 'and a region too thinly rated for a verdict ranks last — the reach filter only decides what the map draws.';
  const whole = 'The rows below show each region as a whole, ranked on its average, best first; a region too thinly '
    + 'rated for a verdict ranks last.';
  const lone = 'Too few rated to call: the regions here passed the weather screen but too few places are rated to say '
    + 'more. Rows are ranked by average, best first.';
  const tail = ' — the weather does not rule them out, but nothing has called them. Rows are ranked by average, '
    + 'best first.';

  it('answers night, empty scope and no verdict', () => {
    expect(windowPanelNote({ verdict: null, isSolar: false })).toMatch(/^A night event/);
    expect(note(null)).toBe(ranking);
    expect(note(null, { emptyScope: scope })).toBe(`Nothing rated within a 45 min drive. ${whole}`);
  });

  it('answers a lone verdict, scoped or not', () => {
    expect(note(verdict())).toBe(ranking);
    expect(note(verdict({ scope }))).toBe(
      `Verdict is the strongest region’s average over its places within a 45 min drive. ${whole}`,
    );
    expect(note(verdict({ tier: 'UNRATED' }))).toBe(lone);
    expect(note(verdict({ tier: 'UNRATED', scope })))
      .toBe(lone.replace('call:', 'call within a 45 min drive:'));
  });

  it('answers several unrated regions', () => {
    expect(note(verdict({ tier: 'UNRATED', allInScope: true }))).toBe(
      `No region in your area has enough ratings for a verdict on this window${tail}`,
    );
    expect(note(verdict({ tier: 'UNRATED', allInScope: true }), { scopeIsArea: false })).toBe(
      `No region has enough ratings for a verdict on this window${tail}`,
    );
    expect(note(verdict({ tier: 'UNRATED', sharingCount: 1, scope }))).toBe(
      `2 regions have too few ratings within a 45 min drive for a verdict on this window${tail}`,
    );
  });

  it('answers Poor everywhere, several Poor, and several of one word', () => {
    expect(note(verdict({ tier: 'STAND_DOWN', allInScope: true }))).toBe(
      `${VERDICT_WORDS.STAND_DOWN} in all 3 regions in your area — nothing here is worth the drive on this window. Rows are ranked by `
      + 'average, best first; a region too thinly rated for a verdict ranks last.',
    );
    expect(note(verdict({ tier: 'STAND_DOWN', sharingCount: 1 }))).toBe(
      `2 regions are ${VERDICT_WORDS.STAND_DOWN.toLowerCase()} for this window — nothing there is worth the drive. Rows are ranked by average, best `
      + 'first; a region too thinly rated for a verdict ranks last.',
    );
    expect(note(verdict({ sharingCount: 2 }))).toBe(
      `3 regions are ${VERDICT_WORDS.MAYBE.toLowerCase()} for this window, so the choice between them is drive time. ${ranking}`,
    );
    expect(note(verdict({ tier: 'NONSENSE', sharingCount: 1 }))).toBe(
      `2 regions are ${'Not scored'.toLowerCase()} for this window, so the choice between them is drive time. ${ranking}`,
    );
  });
});
