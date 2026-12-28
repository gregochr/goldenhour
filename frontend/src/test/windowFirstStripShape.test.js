import { describe, it, expect } from 'vitest';
import { buildHeatStripCards } from '../utils/windowFirstStrip.js';

/**
 * The whole shape of a thumbnail descriptor: every key, in order, with its value. The behaviour of
 * single fields is pinned in {@code windowFirstStrip.test.js}; this pins that nothing is added,
 * dropped, reordered or turned from null into undefined.
 */

const DATE = '2026-08-05';
const KEY = `${DATE}:SUNSET`;
const EVENTS = [{ date: DATE, targetType: 'SUNSET' }];
const AWAY = new Set([DATE]);
const DAYS = [{ date: DATE, eventSummaries: [{ targetType: 'SUNSET', solarEventTime: '2026-08-05T19:30:00' }] }];

const POOL = [{ key: '1' }];
const MOVEMENT = { delta: 1 };
const BADGES = ['aurora'];
const BEST_REACH = { key: '2' };
const TIDE = { state: 'HIGH' };
const WARNING_IDS = ['w1'];
const PLACE_IDS = [3];

const FULL_CARD = {
  key: KEY,
  kicker: 'Tonight',
  when: 'Tomorrow sunset',
  time: '20:41',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  bestRating: 5,
  topMeanRating: 3.5,
  verdictMean: 3.4,
  worthItCount: 23,
  placeCount: 38,
  countRegion: 'North',
  blankedReason: 'CLOUD',
  blankedSky: 'OVERCAST',
  pick: {
    kind: 'BEST', regionName: 'Lakes', locationId: 7, locationName: 'Buttermere', rating: 4,
  },
  earlyPromise: true,
  verdictScope: 'REACH',
  regionVerdict: 'MAYBE',
  regionVerdictMean: 2.5,
  regionHotRegionName: 'Dales',
  confidence: 'high',
  movement: MOVEMENT,
  pool: POOL,
  eventIso: '2026-08-05T19:41:00',
  warningIds: WARNING_IDS,
  placeIds: PLACE_IDS,
  picksScoped: true,
  emptyPicksRow: true,
  outsideCount: 4,
  reachMeasured: true,
  reachLimitMinutes: 45,
  reachUnroutableRemoved: 1,
  reachFarRemoved: 2,
  reachTotal: 9,
  reachOriginName: 'Keswick',
  bestReach: BEST_REACH,
  bestReachWithheld: true,
  allBadges: BADGES,
  hotRegionName: 'Borders',
  tide: TIDE,
};

const HEAD = {
  key: KEY, date: DATE, targetType: 'SUNSET', dow: 'Wed', sunrise: false,
};

const FULL = {
  ...HEAD,
  label: 'Tonight sunset',
  time: '20:41',
  verdict: 'WORTH_IT',
  verdictLabel: 'Worth it',
  bestRating: 5,
  topMeanRating: 3.5,
  verdictMean: 3.4,
  worthItCount: 23,
  placeCount: 38,
  countRegion: 'North',
  blankedReason: 'CLOUD',
  blankedSky: 'OVERCAST',
  pickKind: 'BEST',
  earlyPromise: true,
  pickRegion: 'Lakes',
  pickLocationId: 7,
  pickLocationName: 'Buttermere',
  pickRating: 4,
  away: false,
  verdictScope: 'REACH',
  regionVerdict: 'MAYBE',
  regionVerdictMean: 2.5,
  regionHotRegionName: 'Dales',
  confidence: 'high',
  movement: MOVEMENT,
  pool: POOL,
  eventIso: '2026-08-05T19:41:00',
  warningIds: WARNING_IDS,
  placeIds: PLACE_IDS,
  picksScoped: true,
  emptyPicksRow: true,
  outsideCount: 4,
  reachMeasured: true,
  reachLimitMinutes: 45,
  reachUnroutableRemoved: 1,
  reachFarRemoved: 2,
  reachTotal: 9,
  reachOriginName: 'Keswick',
  bestReach: BEST_REACH,
  bestReachWithheld: true,
  badges: BADGES,
  hotRegionName: 'Borders',
  tide: TIDE,
};

/** What every field falls back to when the card carries nothing (or there is no card). */
const EMPTY_FIELDS = {
  bestRating: null,
  topMeanRating: null,
  verdictMean: null,
  worthItCount: null,
  placeCount: null,
  countRegion: null,
  blankedReason: null,
  blankedSky: null,
  pickKind: null,
  earlyPromise: false,
  pickRegion: null,
  pickLocationId: null,
  pickLocationName: null,
  pickRating: null,
};

const EMPTY_TAIL = {
  reachMeasured: false,
  reachLimitMinutes: null,
  reachUnroutableRemoved: 0,
  reachFarRemoved: 0,
  reachTotal: 0,
  reachOriginName: null,
  bestReach: null,
  bestReachWithheld: false,
  badges: [],
  hotRegionName: null,
  tide: null,
};

/** The middle of a descriptor when nothing is served: from the verdict figures to the pool. */
const NOTHING_SERVED = {
  ...EMPTY_FIELDS, away: false, confidence: null, movement: null, pool: [],
};

/** A window that has no card: named and timed from the day summary, whose instant rides as awayEventIso. */
const UNCARDED = {
  ...HEAD,
  label: 'Tomorrow sunset',
  time: '20:30',
  verdict: 'AWAITING',
  verdictLabel: 'Not scored',
  ...NOTHING_SERVED,
  awayEventIso: '2026-08-05T19:30:00',
  ...EMPTY_TAIL,
};

const build = (cards, travel = new Set()) => buildHeatStripCards(
  EVENTS, cards, travel, DAYS, '2026-08-04',
)[0];

/** Equal in every value (absent and undefined are different) and in key order. */
function expectExactly(actual, expected) {
  expect(actual).toStrictEqual(expected);
  expect(Object.keys(actual)).toEqual(Object.keys(expected));
}

describe('buildHeatStripCards — the whole descriptor', () => {
  it('copies every field of a full card', () => {
    expectExactly(build([FULL_CARD]), FULL);
  });

  it('keeps the card pool, badges and tide by identity', () => {
    const only = build([FULL_CARD]);

    expect(only.pool).toBe(POOL);
    expect(only.badges).toBe(BADGES);
    expect(only.tide).toBe(TIDE);
  });

  it('answers null, not undefined, for a card that carries nothing', () => {
    expectExactly(build([{ key: KEY }]), {
      ...HEAD,
      label: undefined,
      time: undefined,
      verdict: 'AWAITING',
      verdictLabel: 'Not scored',
      ...NOTHING_SERVED,
      eventIso: null,
      warningIds: [],
      placeIds: [],
      ...EMPTY_TAIL,
    });
  });

  it('describes a window with no card from the day summary', () => {
    expectExactly(build([]), UNCARDED);
  });

  it('blanks verdict, reason, sky, early promise and movement on an away day even with a card', () => {
    expectExactly(build([FULL_CARD], AWAY), {
      ...FULL,
      verdict: null,
      verdictLabel: 'Not forecast',
      blankedReason: null,
      blankedSky: null,
      earlyPromise: false,
      away: true,
      movement: null,
    });
  });

  it('gives an away day with no card only the away instant', () => {
    expectExactly(build([], AWAY), {
      ...UNCARDED, verdict: null, verdictLabel: 'Not forecast', away: true,
    });
  });

  it('adds no scope or picks key for a card without them', () => {
    const only = build([{ ...FULL_CARD, verdictScope: undefined, picksScoped: false }]);
    const keys = Object.keys(only);

    expect(keys).not.toContain('verdictScope');
    expect(keys).not.toContain('regionVerdict');
    expect(keys).not.toContain('picksScoped');
    expect(keys).not.toContain('outsideCount');
  });

  it('defaults a scoped card\'s missing region facts', () => {
    const only = build([{ key: KEY, verdictScope: 'REACH', picksScoped: true }]);

    expect(only).toMatchObject({
      regionVerdict: null,
      regionVerdictMean: null,
      regionHotRegionName: null,
      emptyPicksRow: false,
      outsideCount: 0,
    });
  });
});
