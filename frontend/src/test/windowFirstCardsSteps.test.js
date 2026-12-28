import { describe, it, expect, vi } from 'vitest';
import {
  buildWindowCards,
  cardConfidenceOf,
  cardMovementOf,
  dropOrphanAlsos,
  findEventSummary,
  pickTopEligibleRegion,
  leadAndKicker,
  readLensContext,
  removedRatedCountsOf,
  servedHotRegionNameOf,
  servedPickOf,
  servedVerdictOf,
  spotPopulationsOf,
  windowTopMeanOf,
  wornVerdictOf,
} from '../utils/windowFirstCards.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';

/**
 * The named steps behind {@code buildWindowCards}, each with one case per branch.
 *
 * <p><b>What breaks if these fail:</b> a card wears the wrong verdict word, mean, confidence, pick or count for
 * the lens the reader has set, which the whole-card tests would only notice for the fixtures they happen to build.
 */

function region(overrides = {}) {
  return { regionName: 'Cumbria', meanRating: 3.5, slots: [], ...overrides };
}

function slot(id, overrides = {}) {
  return { locationId: id, locationName: `Place ${id}`, claudeRating: null, canopy: false, ...overrides };
}

function summary(regions, window = {}) {
  return { targetType: 'SUNSET', regions, window };
}

describe('readLensContext', () => {
  it('reads every field as null and measured false for a null lens and no reach map', () => {
    expect(readLensContext(null, null)).toStrictEqual({
      limitMinutes: null,
      minRating: null,
      origin: null,
      defaultLimitMinutes: null,
      measured: false,
      scopedWindows: null,
      allowedIds: null,
      picksInScope: false,
    });
  });

  it('carries the lens thresholds, origin and a served allowed-id Set through unchanged', () => {
    const origin = { name: 'Cumbria', baseName: 'Keswick' };
    const allowedIds = new Set([1, 2]);
    const ctx = readLensContext({
      limitMinutes: 45, minRating: 3, origin, defaultLimitMinutes: 60, reachMeasured: true, allowedIds,
    }, null);
    expect(ctx.limitMinutes).toBe(45);
    expect(ctx.minRating).toBe(3);
    expect(ctx.origin).toBe(origin);
    expect(ctx.defaultLimitMinutes).toBe(60);
    expect(ctx.measured).toBe(true);
    expect(ctx.allowedIds).toBe(allowedIds);
  });

  it('reads a full lens into one exact context, tier index included', () => {
    const origin = { name: 'Cumbria', baseName: 'Keswick' };
    const allowedIds = new Set([1, 2]);
    const entry = { date: '2026-08-04', targetType: 'SUNSET', displayVerdict: 'MAYBE' };
    expect(readLensContext({
      limitMinutes: 45,
      minRating: 3,
      origin,
      defaultLimitMinutes: 60,
      reachMeasured: true,
      allowedIds,
      reachVerdicts: { 45: [entry] },
    }, null)).toStrictEqual({
      limitMinutes: 45,
      minRating: 3,
      origin,
      defaultLimitMinutes: 60,
      measured: true,
      scopedWindows: new Map([['2026-08-04:SUNSET', entry]]),
      allowedIds,
      picksInScope: false,
    });
  });

  it('holds a pick in scope at home with any allowed id, and away only where the origin gate keeps one', () => {
    const allowedIds = new Set([1]);
    const locations = [{ id: 1, regionName: 'North East' }, { id: 2, regionName: 'Cumbria' }];
    const scope = (origin) => readLensContext({ allowedIds, origin, locations }, null).picksInScope;

    expect(scope(null)).toBe(true);
    expect(scope({ name: 'North East' })).toBe(true);
    expect(scope({ name: 'Cumbria' })).toBe(false);
    expect(readLensContext({ allowedIds: new Set(), locations }, null).picksInScope).toBe(false);
  });

  it('ignores an allowed-id list that is not a Set', () => {
    expect(readLensContext({ allowedIds: [1, 2] }, null).allowedIds).toBeNull();
  });

  it('asks the reach map when the lens does not say whether drives are measured', () => {
    const measuredMap = new Map([[1, { driveMinutes: 20 }]]);
    const unmeasuredMap = new Map([[1, { driveMinutes: null }]]);
    expect(readLensContext({}, measuredMap).measured).toBe(true);
    expect(readLensContext({}, unmeasuredMap).measured).toBe(false);
  });

  it('lets an explicit reachMeasured false override a measured reach map', () => {
    const measuredMap = new Map([[1, { driveMinutes: 20 }]]);
    expect(readLensContext({ reachMeasured: false }, measuredMap).measured).toBe(false);
  });

  it('indexes the active tier\'s windows by date:targetType and nothing else', () => {
    const entry = { date: '2026-08-04', targetType: 'SUNSET', displayVerdict: 'MAYBE' };
    const ctx = readLensContext({
      limitMinutes: 45, reachMeasured: true, reachVerdicts: { 45: [entry], 60: [] },
    }, null);
    expect([...ctx.scopedWindows.keys()]).toStrictEqual(['2026-08-04:SUNSET']);
    expect(ctx.scopedWindows.get('2026-08-04:SUNSET')).toBe(entry);
  });

  it('holds no scoped windows under the Any tier, or for an unmeasured reader', () => {
    const tiers = { 45: [{ date: 'd', targetType: 'SUNSET' }] };
    expect(readLensContext({ limitMinutes: null, reachMeasured: true, reachVerdicts: tiers }, null).scopedWindows)
      .toBeNull();
    expect(readLensContext({ limitMinutes: 45, reachMeasured: false, reachVerdicts: tiers }, null).scopedWindows)
      .toBeNull();
  });
});

describe('findEventSummary', () => {
  const sunset = { targetType: 'SUNSET', tag: 'set' };
  const sunrise = { targetType: 'SUNRISE', tag: 'rise' };
  const days = [
    { date: '2026-08-04', eventSummaries: [sunrise, sunset] },
    { date: '2026-08-05' },
  ];

  it('returns the summary matching both the date and the event', () => {
    expect(findEventSummary(days, '2026-08-04', 'SUNSET')).toBe(sunset);
    expect(findEventSummary(days, '2026-08-04', 'SUNRISE')).toBe(sunrise);
  });

  it('returns undefined for an unknown date, an unknown event, a day with no summaries or no days', () => {
    expect(findEventSummary(days, '2026-08-09', 'SUNSET')).toBeUndefined();
    expect(findEventSummary([{ date: '2026-08-04', eventSummaries: [sunrise] }], '2026-08-04', 'SUNSET'))
      .toBeUndefined();
    expect(findEventSummary(days, '2026-08-05', 'SUNSET')).toBeUndefined();
    expect(findEventSummary(null, '2026-08-04', 'SUNSET')).toBeUndefined();
  });
});

describe('leadAndKicker', () => {
  it('leads and says Tonight for the first card when it is today\'s sunset', () => {
    expect(leadAndKicker(0, '2026-08-04', 'SUNSET', '2026-08-04')).toStrictEqual({ lead: true, kicker: 'Tonight' });
  });

  it('leads without a kicker when the first card is today\'s sunrise', () => {
    expect(leadAndKicker(0, '2026-08-04', 'SUNRISE', '2026-08-04')).toStrictEqual({ lead: true, kicker: null });
  });

  it('does not lead on today\'s second card, which is the sunset after a pre-dawn sunrise', () => {
    expect(leadAndKicker(1, '2026-08-04', 'SUNSET', '2026-08-04')).toStrictEqual({ lead: false, kicker: null });
  });

  it('does not lead on tomorrow\'s first card once today\'s last event has passed', () => {
    expect(leadAndKicker(0, '2026-08-05', 'SUNSET', '2026-08-04')).toStrictEqual({ lead: false, kicker: null });
  });
});

describe('servedVerdictOf', () => {
  it('wears the origin region\'s served displayVerdict over the window\'s', () => {
    expect(servedVerdictOf({ displayVerdict: 'MAYBE' }, { verdict: 'WORTH_IT' })).toBe('MAYBE');
  });

  it('maps a legacy triage verdict on the origin region through the shared resolver', () => {
    expect(servedVerdictOf({ verdict: 'GO' }, { verdict: 'STAND_DOWN' })).toBe('WORTH_IT');
  });

  it('says AWAITING for an origin region with no verdict rather than borrowing the window\'s word', () => {
    expect(servedVerdictOf({ regionName: 'Cumbria' }, { verdict: 'WORTH_IT' })).toBe('AWAITING');
  });

  it('wears the window\'s verdict when no origin region is scoped', () => {
    expect(servedVerdictOf(null, { verdict: 'STAND_DOWN' })).toBe('STAND_DOWN');
  });

  it('says AWAITING when there is neither an origin region nor a window verdict', () => {
    expect(servedVerdictOf(null, {})).toBe('AWAITING');
    expect(servedVerdictOf(null, undefined)).toBe('AWAITING');
  });
});

describe('wornVerdictOf', () => {
  it('wears the tier\'s word when one is held', () => {
    expect(wornVerdictOf({ displayVerdict: 'UNRATED' }, 'WORTH_IT')).toBe('UNRATED');
  });

  it('says AWAITING for a tier entry with no word', () => {
    expect(wornVerdictOf({ displayVerdict: null }, 'WORTH_IT')).toBe('AWAITING');
  });

  it('keeps the served word when no tier entry is held', () => {
    expect(wornVerdictOf(null, 'MAYBE')).toBe('MAYBE');
  });
});

describe('spotPopulationsOf', () => {
  const es = summary([
    region({
      regionName: 'Cumbria',
      slots: [slot(1, { claudeRating: 5 }), slot(2, { claudeRating: 2 }), slot(3, { claudeRating: 4, gated: true })],
    }),
    region({ regionName: 'Northumberland', slots: [slot(4, { claudeRating: 4 })] }),
  ]);
  const reach = new Map([
    [1, { driveMinutes: 20, distanceMiles: 8, driveStatus: 'MEASURED' }],
    [2, { driveMinutes: 90, distanceMiles: 60, driveStatus: 'MEASURED' }],
    [4, { driveMinutes: 30, distanceMiles: 12, driveStatus: 'MEASURED' }],
  ]);
  const ctxOf = (overrides) => ({
    limitMinutes: null, minRating: null, origin: null, defaultLimitMinutes: null, measured: true, allowedIds: null,
    ...overrides,
  });
  const ids = (spots) => spots.map((s) => s.locationId);

  it('keeps every place in every population when the lens gates nothing, the gated one outside the pool', () => {
    const pops = spotPopulationsOf(es, reach, ctxOf({}));
    expect(ids(pops.windowSpots)).toStrictEqual([1, 4, 2, 3]);
    expect(ids(pops.allSpots)).toStrictEqual([1, 4, 2, 3]);
    expect(ids(pops.spots)).toStrictEqual([1, 4, 2, 3]);
    expect(ids(pops.pool)).toStrictEqual([1, 4, 2]);
    expect(ids(pops.ownSpots)).toStrictEqual([1, 4, 2]);
  });

  it('narrows to the origin region before either gate, leaving windowSpots whole', () => {
    const pops = spotPopulationsOf(es, reach, ctxOf({ origin: { name: 'Northumberland' } }));
    expect(ids(pops.windowSpots)).toStrictEqual([1, 4, 2, 3]);
    expect(ids(pops.allSpots)).toStrictEqual([4]);
    expect(ids(pops.spots)).toStrictEqual([4]);
    expect(ids(pops.pool)).toStrictEqual([4]);
    expect(ids(pops.ownSpots)).toStrictEqual([4]);
  });

  it('applies the reach tier to the pool and the rating floor only to the drawn spots', () => {
    const pops = spotPopulationsOf(es, reach, ctxOf({ limitMinutes: 60, minRating: 5 }));
    expect(ids(pops.pool)).toStrictEqual([1, 4]);
    expect(ids(pops.spots)).toStrictEqual([1]);
    expect(ids(pops.allSpots)).toStrictEqual([1, 4, 2, 3]);
  });

  it('marks a place outside a shaped body\'s allowed ids as gated and takes it out of the pool', () => {
    const pops = spotPopulationsOf(es, reach, ctxOf({ allowedIds: new Set([1]) }));
    expect(ids(pops.pool)).toStrictEqual([1]);
    expect(ids(pops.ownSpots)).toStrictEqual([1]);
    expect(ids(pops.spots)).toStrictEqual([1, 4, 2, 3]);
    expect(ids(pops.allSpots)).toStrictEqual([1, 4, 2, 3]);
  });
});

describe('removedRatedCountsOf', () => {
  const spot = (rating, driveMinutes, driveStatus = 'MEASURED') => ({ rating, driveMinutes, driveStatus });

  it('counts a rated unroutable place as unroutable and a rated far place as far, ignoring unrated ones', () => {
    const own = [
      spot(5, 20), spot(4, 90), spot(3, 120), spot(2, null, 'UNROUTABLE'), spot(null, null, 'UNROUTABLE'),
      spot(null, 200), spot(null, 30),
    ];
    const pool = [own[0], own[6]];
    expect(removedRatedCountsOf(own, pool, { limitMinutes: 60, measured: true }))
      .toStrictEqual({ unroutableRated: 1, farRated: 2 });
  });

  it('removes nothing under the Any tier', () => {
    const own = [spot(5, 20), spot(4, null, 'UNROUTABLE')];
    expect(removedRatedCountsOf(own, own, { limitMinutes: null, measured: true }))
      .toStrictEqual({ unroutableRated: 0, farRated: 0 });
  });

  it('does not call a place unroutable for a reader with no measured drive', () => {
    const own = [spot(4, null, 'UNROUTABLE')];
    expect(removedRatedCountsOf(own, own, { limitMinutes: 60, measured: false }))
      .toStrictEqual({ unroutableRated: 0, farRated: 0 });
  });
});

describe('servedHotRegionNameOf', () => {
  it('names the origin region when its mean is finite', () => {
    expect(servedHotRegionNameOf(region({ regionName: 'Lakes', meanRating: 3 }), null)).toBe('Lakes');
  });

  it('names nothing for an origin region with no finite mean', () => {
    expect(servedHotRegionNameOf(region({ meanRating: null }), null)).toBeNull();
    expect(servedHotRegionNameOf(region({ meanRating: NaN }), null)).toBeNull();
  });

  it('reads null rather than undefined for a nameless origin region with a mean', () => {
    expect(servedHotRegionNameOf({ meanRating: 2 }, null)).toBeNull();
  });

  it('names the window\'s top region when no origin region is scoped', () => {
    const es = summary([
      region({ regionName: 'Low', meanRating: 2, slots: [slot(1)] }),
      region({ regionName: 'High', meanRating: 4, slots: [slot(2)] }),
    ]);
    expect(servedHotRegionNameOf(null, es)).toBe('High');
  });

  it('names nothing for a window with no region carrying a mean', () => {
    expect(servedHotRegionNameOf(null, summary([region({ meanRating: null })]))).toBeNull();
    expect(servedHotRegionNameOf(null, undefined)).toBeNull();
  });
});

describe('servedPickOf', () => {
  const es = summary([region({ regionName: 'Cumbria', slots: [slot(7, { claudeRating: 4 })] })]);
  const win = {
    pick: {
      kind: 'BEST', regionName: 'Cumbria', headline: 'Fiery', detail: 'Open sky', locationName: 'Place 7', locationId: 7,
    },
  };
  const card = {
    kind: 'best',
    regionName: 'Cumbria',
    headline: 'Fiery',
    detail: 'Open sky',
    locationName: 'Place 7',
    locationId: 7,
    rating: 4,
  };

  it('carries the served pick in card shape, with its own slot\'s rating, when nothing withholds it', () => {
    expect(servedPickOf(win, es, null, false)).toStrictEqual(card);
  });

  it('is null for a reader without best bets', () => {
    expect(servedPickOf(win, es, null, true)).toBeNull();
  });

  it('is null when the window has no pick', () => {
    expect(servedPickOf({ pick: null }, es, null, false)).toBeNull();
    expect(servedPickOf(undefined, es, null, false)).toBeNull();
  });

  it('is null when the pick names a region the origin has scoped away', () => {
    expect(servedPickOf(win, es, { name: 'Northumberland' }, false)).toBeNull();
  });

  it('keeps the pick when it names the origin\'s own region', () => {
    expect(servedPickOf(win, es, { name: 'Cumbria' }, false)).toStrictEqual(card);
  });
});

describe('windowTopMeanOf', () => {
  const es = summary([region({ regionName: 'High', meanRating: 4.2, slots: [slot(1)] })]);

  it('reads the tier\'s top mean when a scoped headline is held', () => {
    expect(windowTopMeanOf({ topMeanRating: 3.1 }, region({ meanRating: 5 }), es)).toBe(3.1);
  });

  it('says null for a tier entry with no top mean, never the served one', () => {
    expect(windowTopMeanOf({}, null, es)).toBeNull();
  });

  it('reads the origin region\'s own mean when it is finite', () => {
    expect(windowTopMeanOf(null, region({ meanRating: 2.5 }), es)).toBe(2.5);
  });

  it('says null for an origin region whose mean is missing or not finite', () => {
    expect(windowTopMeanOf(null, region({ meanRating: null }), es)).toBeNull();
    expect(windowTopMeanOf(null, region({ meanRating: Infinity }), es)).toBeNull();
  });

  it('reads the window\'s best region mean when nothing is scoped', () => {
    expect(windowTopMeanOf(null, null, es)).toBe(4.2);
  });

  it('says null for a window with no region carrying a mean', () => {
    expect(windowTopMeanOf(null, null, summary([region({ meanRating: null })]))).toBeNull();
  });
});

describe('cardMovementOf', () => {
  const es = summary([
    region({ regionName: 'Top', meanRating: 4, meanRatingDelta: -0.4, slots: [slot(1)] }),
  ]);

  it('is silent while a scoped headline is worn', () => {
    expect(cardMovementOf({ displayVerdict: 'MAYBE' }, region({ meanRatingDelta: 0.5 }), es)).toBeNull();
  });

  it('reports the origin region\'s own movement', () => {
    expect(cardMovementOf(null, region({ regionName: 'Lakes', meanRatingDelta: 0.5 }), es))
      .toStrictEqual({ regionName: 'Lakes', delta: 0.5 });
  });

  it('keeps a measured zero as a movement rather than silence', () => {
    expect(cardMovementOf(null, region({ regionName: 'Lakes', meanRatingDelta: 0 }), es))
      .toStrictEqual({ regionName: 'Lakes', delta: 0 });
  });

  it('is null for an origin region with no delta', () => {
    expect(cardMovementOf(null, region({ meanRatingDelta: null }), es)).toBeNull();
  });

  it('reports the window\'s top region movement when nothing is scoped', () => {
    expect(cardMovementOf(null, null, es)).toStrictEqual({ regionName: 'Top', delta: -0.4 });
  });
});

describe('cardConfidenceOf', () => {
  it('is null for a verdict that carries no confidence, whatever the tiers say', () => {
    expect(cardConfidenceOf('STAND_DOWN', { confidence: 'high' }, 'high')).toBeNull();
    expect(cardConfidenceOf('AWAITING', null, 'high')).toBeNull();
  });

  it('reads the tier\'s confidence for a recommendation when a scoped headline is held', () => {
    expect(cardConfidenceOf('WORTH_IT', { confidence: 'low' }, 'high')).toBe('low');
  });

  it('says null for a tier entry with no confidence, not the served tier', () => {
    expect(cardConfidenceOf('MAYBE', {}, 'high')).toBeNull();
  });

  it('keeps the server\'s tier for an UNRATED word, the haze being a different channel from the badge', () => {
    expect(cardConfidenceOf('UNRATED', null, 'low')).toBe('low');
  });

  it('reads the served tier when nothing is scoped', () => {
    expect(cardConfidenceOf('WORTH_IT', null, 'medium')).toBe('medium');
    expect(cardConfidenceOf('WORTH_IT', null, null)).toBeNull();
  });
});

describe('dropOrphanAlsos', () => {
  const best = { key: 'a', pick: { kind: 'best' } };
  const also = { key: 'b', pick: { kind: 'also' } };
  const bare = { key: 'c', pick: null };

  it('returns the very same array when a Best survives', () => {
    const cards = [best, also, bare];
    expect(dropOrphanAlsos(cards)).toBe(cards);
  });

  it('nulls every Also\'s pick when no Best survived, leaving other cards as they were', () => {
    const out = dropOrphanAlsos([also, bare]);
    expect(also.pick.kind).toBe('also');
    expect(out).toStrictEqual([{ key: 'b', pick: null }, bare]);
    expect(out[1]).toBe(bare);
  });

  it('returns an empty list for no cards', () => {
    expect(dropOrphanAlsos([])).toStrictEqual([]);
  });
});

describe('non-finite and non-number means', () => {
  it('never ranks a region whose mean is a string', () => {
    expect(pickTopEligibleRegion([{ regionName: 'A', meanRating: '3.5' }])).toBeNull();
  });

  it('reports no movement for a string delta', () => {
    expect(cardMovementOf(null, region({ meanRatingDelta: '0.5' }), summary([]))).toBeNull();
  });

  it('reads no top mean from an origin region whose mean is a string', () => {
    expect(windowTopMeanOf(null, region({ meanRating: '3.5' }), summary([]))).toBeNull();
  });
});

describe('readLensContext tier key', () => {
  it('does not index a tier stored under the key "null" for the Any tier', () => {
    const tiers = { null: [{ date: 'd', targetType: 'SUNSET' }] };
    expect(readLensContext({ limitMinutes: null, reachMeasured: true, reachVerdicts: tiers }, null).scopedWindows)
      .toBeNull();
  });
});

describe('the verdict tables, loaded fresh', () => {
  it('holds exactly the served words and the confidence-carrying verdicts', async () => {
    // A fresh module load: the tables are built at import time, so a cached import would not re-run them.
    vi.resetModules();
    const fresh = await import('../utils/windowFirstCards.js');
    expect(fresh.VERDICT_LABEL).toStrictEqual({
      WORTH_IT: VERDICT_WORDS.WORTH_IT, MAYBE: VERDICT_WORDS.MAYBE, STAND_DOWN: VERDICT_WORDS.STAND_DOWN, UNRATED: 'Too few rated', AWAITING: 'Not scored',
    });
    expect(fresh.VERDICT_LABEL_SHORT).toStrictEqual({
      WORTH_IT: VERDICT_WORDS.WORTH_IT, MAYBE: VERDICT_WORDS.MAYBE, STAND_DOWN: VERDICT_WORDS.STAND_DOWN, UNRATED: 'Too few', AWAITING: 'Not scored',
    });
    expect(fresh.SLOT_VERDICT_LABEL).toStrictEqual({
      WORTH_IT: VERDICT_WORDS.WORTH_IT, MAYBE: VERDICT_WORDS.MAYBE, STAND_DOWN: VERDICT_WORDS.STAND_DOWN, UNRATED: 'Not rated', AWAITING: 'Not scored',
    });
    expect(fresh.BLANKED_REASON_WORDS).toStrictEqual({
      STOOD_DOWN: { visible: 'unsettled', spoken: 'Too unsettled to forecast' },
      FOG: { visible: 'fog', spoken: 'Fog forecast' },
      NOT_ATTEMPTED: { visible: 'too far out', spoken: 'Not scored at this range' },
      CHANGEABLE: { visible: 'undecided', spoken: 'Undecided, not rated yet' },
      FAILED: { visible: 'run failed', spoken: 'Forecast unavailable' },
    });
    expect([...fresh.CONFIDENCE_VERDICTS]).toStrictEqual(['WORTH_IT', 'MAYBE']);
    expect(['WORTH_IT', 'MAYBE', 'UNRATED', 'STAND_DOWN', 'AWAITING']
      .map((verdict) => fresh.cardConfidenceOf(verdict, null, 'high')))
      .toStrictEqual(['high', 'high', 'high', null, null]);
  });
});

describe('buildWindowCards details', () => {
  const TODAY = '2026-08-04';

  function cardsFor(regions, window, lens) {
    const days = [{ date: TODAY, eventSummaries: [{ targetType: 'SUNSET', regions, window }] }];
    return buildWindowCards(
      [{ date: TODAY, targetType: 'SUNSET' }], days, TODAY, '2026-08-05', new Set(), new Map(), lens,
    );
  }

  function pickOf(overrides) {
    return {
      kind: 'BEST', regionName: 'Cumbria', headline: 'h', detail: null, locationName: null, locationId: null,
      ...overrides,
    };
  }

  it('says no rating for a pick naming no place at all, even beside a slot with no name and no id', () => {
    const regions = [region({ slots: [slot(null, { locationName: null, claudeRating: 4 })] })];
    const [card] = cardsFor(regions, { pick: pickOf({ locationName: null, locationId: null }) });
    expect(card.pick.rating).toBeNull();
  });

  it('says no rating for a pick with an empty name and no id, even beside a slot with an empty name', () => {
    const regions = [region({ slots: [slot(9, { locationName: '', claudeRating: 4 })] })];
    const [card] = cardsFor(regions, { pick: pickOf({ locationName: '', locationId: null }) });
    expect(card.pick.rating).toBeNull();
  });

  it('reads the pick place rating by id when the pick carries an id but no name', () => {
    const regions = [region({ slots: [slot(3, { claudeRating: 4 }), slot(4, { claudeRating: 2 })] })];
    const [card] = cardsFor(regions, { pick: pickOf({ locationName: null, locationId: 3 }) });
    expect(card.pick.rating).toBe(4);
  });

  it('reads the pick place rating by id zero', () => {
    const regions = [region({ slots: [slot(0, { claudeRating: 5 }), slot(1, { claudeRating: 2 })] })];
    const [card] = cardsFor(regions, { pick: pickOf({ locationName: 'Place 0', locationId: 0 }) });
    expect(card.pick.rating).toBe(5);
  });

  it('reads the pick place rating by name when the pick carries no id', () => {
    const regions = [region({ slots: [slot(3, { claudeRating: 4 }), slot(4, { claudeRating: 2 })] })];
    const [card] = cardsFor(regions, { pick: pickOf({ locationName: 'Place 4', locationId: null }) });
    expect(card.pick.rating).toBe(2);
  });

  it('lists only the places that have an id in placeIds', () => {
    const regions = [region({ slots: [slot(1), slot(null, { locationName: 'Nameless' }), slot(2)] })];
    const [card] = cardsFor(regions, {});
    expect(card.placeIds).toStrictEqual([1, 2]);
  });

  it('prints no mean beside an origin region whose mean is a string', () => {
    const regions = [region({ meanRating: '3.5', sampleSufficient: true, displayVerdict: 'WORTH_IT' })];
    const [card] = cardsFor(regions, {}, { origin: { name: 'Cumbria' } });
    expect(card.verdictMean).toBeNull();
    expect(card.verdict).toBe('WORTH_IT');
  });

  it('carries the tier pick with no rating when the briefing holds no summary for that window', () => {
    const entry = {
      date: TODAY,
      targetType: 'SUNSET',
      displayVerdict: 'MAYBE',
      pick: pickOf({ locationName: 'Beach', locationId: 1 }),
    };
    const [card] = buildWindowCards(
      [{ date: TODAY, targetType: 'SUNSET' }], [], TODAY, '2026-08-05', new Set(), new Map(),
      { limitMinutes: 45, reachMeasured: true, reachVerdicts: { 45: [entry] } },
    );
    expect(card.pick).toStrictEqual({
      kind: 'best', regionName: 'Cumbria', headline: 'h', detail: null, locationName: 'Beach', locationId: 1,
      rating: null,
    });
  });
});

describe('whole cards through buildWindowCards', () => {
  const TODAY = '2026-08-04';
  const SPOT_1 = {
    key: '1',
    locationId: 1,
    locationName: 'Place 1',
    regionName: 'Cumbria',
    solarEventTime: null,
    rating: 4,
    sky: null,
    driveMinutes: 20,
    distanceMiles: 8,
    driveStatus: 'MEASURED',
    far: false,
    tideState: null,
    tideAligned: null,
    tideGood: null,
    tideQuality: null,
  };
  const PICK = {
    kind: 'best',
    regionName: 'Cumbria',
    headline: 'Fiery',
    detail: 'Open sky',
    locationName: 'Place 1',
    locationId: 1,
    rating: 4,
  };
  const BASE_KEYS = [
    'key', 'date', 'targetType', 'lead', 'kicker', 'when', 'time', 'verdict', 'verdictLabel', 'bestRating',
    'topMeanRating', 'verdictMean', 'worthItCount', 'placeCount', 'countRegion',
    'blankedReason', 'blankedSky', 'movement', 'hotRegionName', 'confidence', 'spots', 'allSpots',
    'eventIso', 'placeIds', 'warningIds', 'reachMeasured', 'reachUnroutableRemoved', 'reachFarRemoved',
    'reachOriginName', 'reachLimitMinutes', 'pool',
  ];

  function served() {
    const regionRecord = {
      regionName: 'Cumbria',
      meanRating: 3.5,
      meanRatingDelta: 0.5,
      sampleSufficient: true,
      displayVerdict: 'WORTH_IT',
      confidence: 'high',
      bestRating: 4,
      slots: [{ locationId: 1, locationName: 'Place 1', claudeRating: 4, canopy: false }],
    };
    const window = {
      verdict: 'WORTH_IT',
      confidence: 'high',
      bestRating: 4,
      eventTime: '2026-08-04T20:11:00',
      badges: [{ type: 'TIDE' }],
      pick: {
        kind: 'BEST', regionName: 'Cumbria', headline: 'Fiery', detail: 'Open sky', locationName: 'Place 1',
        locationId: 1,
      },
      warningIds: [7],
    };
    return [{ date: TODAY, eventSummaries: [{ targetType: 'SUNSET', regions: [regionRecord], window }] }];
  }

  const REACH = new Map([[1, { driveMinutes: 20, distanceMiles: 8, driveStatus: 'MEASURED' }]]);

  function build(lens) {
    return buildWindowCards(
      [{ date: TODAY, targetType: 'SUNSET' }], served(), TODAY, '2026-08-05', new Set(), REACH, lens,
    );
  }

  it('builds an unscoped card with no region fields, outsideCount or picksScoped keys at all', () => {
    const [card] = build({ limitMinutes: null, defaultLimitMinutes: null });
    expect(card).toStrictEqual({
      key: '2026-08-04:SUNSET',
      date: '2026-08-04',
      targetType: 'SUNSET',
      lead: true,
      kicker: 'Tonight',
      when: 'Sunset',
      time: '21:11',
      verdict: 'WORTH_IT',
      verdictLabel: VERDICT_WORDS.WORTH_IT,
      bestRating: 4,
      topMeanRating: 3.5,
      verdictMean: 3.5,
      blankedReason: null,
      blankedSky: null,
      worthItCount: null,
      placeCount: null,
      countRegion: 'Cumbria',
      movement: { regionName: 'Cumbria', delta: 0.5 },
      hotRegionName: 'Cumbria',
      confidence: 'high',
      spots: [SPOT_1],
      allSpots: [SPOT_1],
      eventIso: '2026-08-04T20:11:00',
      placeIds: [1],
      warningIds: [7],
      reachMeasured: true,
      reachUnroutableRemoved: 0,
      reachFarRemoved: 0,
      reachOriginName: null,
      reachLimitMinutes: null,
      pool: [SPOT_1],
      bestReach: SPOT_1,
      bestReachWithheld: false,
      reachTotal: 1,
      earlyPromise: false,
      tide: null,
      allBadges: [{ type: 'TIDE' }],
      pick: PICK,
    });
    expect(Object.keys(card)).toStrictEqual([
      ...BASE_KEYS, 'bestReach', 'bestReachWithheld', 'reachTotal', 'earlyPromise', 'tide', 'allBadges', 'pick',
    ]);
  });

  it('builds a scoped, shaped card with the shaped-body keys and the served figures beside the tier\'s', () => {
    const entry = {
      date: TODAY,
      targetType: 'SUNSET',
      displayVerdict: 'MAYBE',
      meanRating: 2.5,
      topMeanRating: 2.8,
      worthItCount: 8,
      placeCount: 38,
      topRegionName: 'Cumbria',
      confidence: 'low',
      pick: {
        kind: 'BEST', regionName: 'Cumbria', headline: 'Fiery', detail: 'Open sky', locationName: 'Place 1',
        locationId: 1,
      },
    };
    const [card] = build({
      limitMinutes: 45,
      defaultLimitMinutes: 60,
      reachMeasured: true,
      allowedIds: new Set([1]),
      reachVerdicts: { 45: [entry] },
    });
    expect(card).toStrictEqual({
      key: '2026-08-04:SUNSET',
      date: '2026-08-04',
      targetType: 'SUNSET',
      lead: true,
      kicker: 'Tonight',
      when: 'Sunset',
      time: '21:11',
      verdict: 'MAYBE',
      verdictLabel: VERDICT_WORDS.MAYBE,
      bestRating: 4,
      topMeanRating: 2.8,
      verdictMean: 2.5,
      worthItCount: 8,
      placeCount: 38,
      countRegion: 'Cumbria',
      blankedReason: null,
      blankedSky: null,
      movement: null,
      hotRegionName: 'Cumbria',
      confidence: 'low',
      spots: [SPOT_1],
      allSpots: [SPOT_1],
      eventIso: '2026-08-04T20:11:00',
      placeIds: [1],
      warningIds: [7],
      reachMeasured: true,
      reachUnroutableRemoved: 0,
      reachFarRemoved: 0,
      reachOriginName: null,
      reachLimitMinutes: 45,
      pool: [SPOT_1],
      outsideCount: 0,
      picksScoped: true,
      emptyPicksRow: true,
      bestReach: SPOT_1,
      bestReachWithheld: false,
      reachTotal: 1,
      earlyPromise: false,
      tide: null,
      allBadges: [{ type: 'TIDE' }],
      pick: PICK,
      verdictScope: { tierMinutes: 45 },
      regionVerdict: 'WORTH_IT',
      regionVerdictMean: 3.5,
      regionHotRegionName: 'Cumbria',
      regionConfidence: 'high',
      regionPick: PICK,
    });
    expect(Object.keys(card)).toStrictEqual([
      ...BASE_KEYS, 'outsideCount', 'picksScoped', 'emptyPicksRow', 'bestReach', 'bestReachWithheld', 'reachTotal', 'earlyPromise', 'tide',
      'allBadges', 'pick', 'verdictScope', 'regionVerdict', 'regionVerdictMean', 'regionHotRegionName',
      'regionConfidence', 'regionPick',
    ]);
  });
});
