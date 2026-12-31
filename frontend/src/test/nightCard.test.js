import { describe, it, expect } from 'vitest';
import {
  nightBlock, nightFactsFor, nightHeadline, nightLines, nightListCard, rankedAstroPreview, rankedAstroRows, tierNightRows,
} from '../utils/nightCard.js';
import { auroraBlock, darkSkyBlock, night } from './nightFixtures.js';

const DATE = '2026-12-31';
const astroRow = (n, over = {}) => ({
  id: `night:${n.date}`, eventType: 'ASTRO', night: n, label: 'Tonight', time: '18:00', ...over,
});

describe('nightBlock and nightFactsFor', () => {
  it('reads the block of the layer on screen, and null with no night', () => {
    const n = night(DATE, { aurora: auroraBlock() });
    expect(nightBlock(n, 'AURORA')).toBe(n.aurora);
    expect(nightBlock(n, 'ASTRO')).toBe(n.darkSky);
    expect(nightBlock(null, 'ASTRO')).toBeNull();
  });

  it('says whether the night on screen is an aurora night, where the Pro door stands', () => {
    const aurora = night(DATE, { aurora: auroraBlock() });
    expect(nightFactsFor(aurora, 'ASTRO', DATE).auroraEventOnScreen).toBe(true);
    expect(nightFactsFor(night(DATE), 'ASTRO', DATE).auroraEventOnScreen).toBe(false);
    expect(nightFactsFor(aurora, 'SUNSET', DATE).auroraEventOnScreen).toBe(false);
  });

  it('hides the key for a night not scored, and for Night with no night', () => {
    const unscored = night(DATE, { darkSky: darkSkyBlock({ scored: false }) });
    expect(nightFactsFor(unscored, 'ASTRO', DATE)).toMatchObject({ notScored: true, empty: false, hidden: true });
    expect(nightFactsFor(null, 'ASTRO', null)).toMatchObject({ notScored: false, empty: true, hidden: true });
    expect(nightFactsFor(night(DATE), 'ASTRO', DATE)).toMatchObject({ notScored: false, empty: false, hidden: false });
    expect(nightFactsFor(null, 'SUNSET', null)).toMatchObject({ notScored: false, empty: false, hidden: false });
  });
});

describe('rankedAstroRows and rankedAstroPreview', () => {
  const rows = {
    Kept: { locationId: 1, stars: 4 }, Old: { locationId: 9, stars: 5 }, Gated: { locationId: 8, gated: true },
  };

  it('drops a place the latest run did not rank, keeping a gated row', () => {
    expect(Object.keys(rankedAstroRows(rows, night(DATE)))).toEqual(['Kept', 'Gated']);
    expect(Object.keys(rankedAstroRows(rows, night(DATE, { darkSky: darkSkyBlock({ scored: false }) }))))
      .toEqual(['Gated']);
    expect(rankedAstroRows(rows, null)).toBe(rows);
  });

  it('narrows the preview map for each served night and leaves other dates alone', () => {
    const byDate = new Map([[DATE, Object.values(rows)], ['2027-01-05', [{ locationId: 9 }]]]);
    const got = rankedAstroPreview(byDate, [night(DATE), night('2027-01-01')]);
    expect(got.get(DATE).map((r) => r.locationId)).toEqual([1, 8]);
    expect(got.get('2027-01-05')).toEqual([{ locationId: 9 }]);
    expect(rankedAstroPreview(byDate, null)).toBe(byDate);
  });
});

describe('nightHeadline', () => {
  const darkSky = {
    ...darkSkyBlock({ rating: 3, verdict: 'MAYBE' }),
    byTier: {
      45: { verdict: null, best: null },
      90: { verdict: 'WORTH_IT', best: { locationId: 3, name: 'Near', rating: 5 } },
    },
  };
  const row = astroRow(night(DATE, { darkSky }));

  it('reads verdict and best together from the drive tier', () => {
    expect(nightHeadline(row, '90')).toEqual({
      verdictLabel: 'Worth it', best: { locationId: 3, name: 'Near', rating: 5 }, unscored: false, withinMinutes: 90,
    });
    expect(nightHeadline(row, '45')).toEqual({
      verdictLabel: null, best: null, unscored: false, withinMinutes: 45,
    });
  });

  it('falls back to the top level for Any, unmeasured and Lite', () => {
    expect(nightHeadline(row, 'any')).toMatchObject({ verdictLabel: 'Maybe', best: { name: 'Kielder' } });
    expect(nightHeadline(row, undefined)).toMatchObject({ verdictLabel: 'Maybe' });
  });

  it('says a night not scored is not scored', () => {
    const unscored = astroRow(night(DATE, { darkSky: darkSkyBlock({ scored: false }) }));
    expect(nightHeadline(unscored, 'any')).toEqual({
      verdictLabel: 'Not scored yet', best: null, unscored: true, withinMinutes: null,
    });
    const aurora = astroRow(
      night(DATE, { aurora: { ...auroraBlock(), scored: false } }), { eventType: 'AURORA' },
    );
    expect(nightHeadline(aurora, 'any').verdictLabel).toBe('Not rated yet');
  });
});

describe('tierNightRows', () => {
  const darkSky = {
    ...darkSkyBlock({ rating: 3, verdict: 'MAYBE' }),
    byTier: { 45: { verdict: null, best: null }, 90: { verdict: 'WORTH_IT', best: { locationId: 3, name: 'Near', rating: 5 } } },
  };
  const row = astroRow(night(DATE, { darkSky }), { verdict: 'MAYBE', bestRating: 3, scored: true });
  const solar = { id: 'solar', verdict: 'STAND_DOWN' };

  it('reads each night\'s verdict and best at the tier, and leaves every other row as it was', () => {
    const [sun, at90] = tierNightRows([solar, row], '90');
    expect(sun).toBe(solar);
    expect(at90).toMatchObject({ verdict: 'WORTH_IT', bestRating: 5, best: { name: 'Near' }, scored: true });
    expect(tierNightRows([row], '45')[0]).toMatchObject({ verdict: null, bestRating: null, scored: true });
    expect(tierNightRows([row], 'any')[0]).toBe(row);
    expect(tierNightRows([row], undefined)[0]).toBe(row);
  });
});

describe('nightListCard', () => {
  it('is withheld while a scored night has no rows yet', () => {
    const empty = { row: astroRow(night(DATE)), astroScores: {}, locations: [], reachMap: null };
    expect(nightListCard(empty)).toBeNull();
  });

  const locations = [
    { id: 1, name: 'Far', regionName: 'A' }, { id: 2, name: 'Near' }, { id: 3, name: 'Gated' },
  ];
  const darkSky = { ...darkSkyBlock(), order: [2, 1, 99] };
  const row = astroRow(night(DATE, { darkSky }));
  const rows = { Near: { stars: 4 }, Far: { stars: 9 }, Gated: { gated: true } };
  const reachMap = new Map([[1, { driveMinutes: 200, driveStatus: 'MEASURED' }]]);
  const ask = (over = {}) => nightListCard({
    row, astroScores: rows, locations, reachMap, reachMeasured: true, ...over,
  });

  it('lists the served order with the rows\' ratings and the active drive times, gated places last', () => {
    const card = ask();
    expect(card).toMatchObject({
      isNight: true, key: `night:${DATE}`, eventType: 'ASTRO', when: 'Tonight', kicker: 'Dark sky', time: '18:00',
      reachMeasured: true,
    });
    expect(card.allSpots.map((s) => [s.locationName, s.rating, s.serverRank, s.gated])).toEqual([
      ['Near', 4, 0, undefined], ['Far', null, 1, undefined], ['Gated', null, undefined, true],
    ]);
    expect(card.allSpots[1]).toMatchObject({ driveMinutes: 200, far: true, regionName: 'A', solarEventTime: null });
  });

  it('takes an aurora night\'s stored rating first, and the live one only where nothing is stored tonight', () => {
    const aurora = astroRow(night(DATE, { aurora: { ...auroraBlock(), order: [2, 1] } }), { eventType: 'AURORA' });
    const stored = { Near: { stars: 2 } };
    const live = { Near: { stars: 5 }, Far: { stars: 4 } };
    const ratings = (liveAuroraOnScreen) => ask({
      row: aurora, storedAuroraResults: stored, auroraScores: live, liveAuroraOnScreen,
    }).allSpots.filter((s) => !s.gated).map((s) => s.rating);
    expect(ratings(true)).toEqual([2, 4]);
    expect(ratings(false)).toEqual([2, null]);
  });

  it('names the aurora layer, and works with no reach map or time', () => {
    const aurora = astroRow(night(DATE, { aurora: auroraBlock() }), { eventType: 'AURORA', time: null });
    const card = ask({ row: aurora, reachMap: null, storedAuroraResults: rows });
    expect(card.kicker).toBe('Aurora');
    expect(card.time).toBeUndefined();
    expect(card.allSpots[0]).toMatchObject({ locationName: 'Near', driveMinutes: null });
  });

  it('is null for a solar row and for a night not scored', () => {
    expect(ask({ row: { eventType: 'SUNSET' } })).toBeNull();
    expect(ask({ row: null })).toBeNull();
    expect(ask({ row: astroRow(night(DATE, { darkSky: darkSkyBlock({ scored: false }) })) })).toBeNull();
  });
});

describe('nightLines', () => {
  const meteor = {
    type: 'METEOR', date: DATE, showerName: 'Quadrantids', glance: { value: '~80 at peak' },
  };
  const aurora = { type: 'AURORA', date: DATE, glance: { value: 'Kp 6' } };
  const assumed = night(DATE, { aurora: { ...auroraBlock(), cloudAssumed: true } });

  it('prints the shower on either layer and the aurora on the Aurora layer only', () => {
    const hotTopics = [meteor, aurora];
    expect(nightLines({ night: night(DATE), eventType: 'ASTRO', hotTopics }).map((l) => l.text))
      .toEqual(['Quadrantids · ~80 at peak']);
    expect(nightLines({ night: assumed, eventType: 'AURORA', hotTopics }).map((l) => l.text)).toEqual([
      'Quadrantids · ~80 at peak', 'Aurora · Kp 6 · cloud not forecast yet, rated as half cloud',
    ]);
    expect(nightLines({ night: night(DATE, { aurora: auroraBlock() }), eventType: 'AURORA', hotTopics })[1].text)
      .toBe('Aurora · Kp 6');
  });

  it('prints no line with no served short line, no shower name, another date or no night', () => {
    const hotTopics = [{ ...meteor, showerName: undefined }, { ...aurora, glance: {} }];
    expect(nightLines({ night: assumed, eventType: 'AURORA', hotTopics })).toEqual([]);
    expect(nightLines({ night: night('2027-01-01'), eventType: 'AURORA', hotTopics: [meteor, aurora] })).toEqual([]);
    expect(nightLines({ night: null, eventType: 'ASTRO', hotTopics: [meteor] })).toEqual([]);
    expect(nightLines({ night: night(DATE), eventType: 'ASTRO', hotTopics: undefined })).toEqual([]);
  });
});
