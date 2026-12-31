/**
 * `WindowFirstBriefingProvider` — the rating rows it publishes, the name-keyed map built from them, and the
 * heat field's join.
 *
 * <p>Pinned across the role (locked, unlocked and changing), the order the briefing and the ratings arrive in,
 * a change of session with a request out, the UK day turning over (both clock changes) and StrictMode. The
 * map and the heat strip are memoised on these objects, so their identity is asserted beside their content.
 */
import React, { useLayoutEffect } from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { focusPastGap } from './pollGap.js';
import {
  markedBriefing, markedScores, NOON, PLACES, REGION_NAME, TODAY,
} from './briefingSentinels.js';
import { WindowFirstBriefingProvider, useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { setRewind } from '../utils/rewind.js';
import { clearSwrCache, writeSwrCache } from '../utils/swrCache.js';

const net = vi.hoisted(() => ({
  log: [], answers: {}, auth: { role: 'PRO_USER', username: 'reader' }, dayPerRead: false, reads: 0,
}));
/** Logs the request and answers with what the test queued: a value, or a function making its own promise. */
const answer = vi.hoisted(() => (name) => () => {
  net.log.push(name);
  const queued = net.answers[name];
  return typeof queued === 'function' ? queued() : Promise.resolve(queued);
});

// Own mocks, not `briefingProviderMocks.js`: every read here is answered by this suite's own network stand-in.
vi.mock('../api/briefingApi.js', async () => ({ getDailyBriefing: answer('briefing') }));
vi.mock('../api/briefingEvaluationApi.js', async () => ({ getAllEvaluationScores: answer('scores') }));
vi.mock('../api/travelDayApi.js', async () => ({ fetchTravelDayRanges: answer('travel') }));
vi.mock('../api/settingsApi.js', async () => ({ getReach: answer('reach'), getReachVerdicts: answer('verdicts') }));
vi.mock('../api/regionApi.js', async () => ({
  fetchRegions: answer('regions'), fetchRegionDriveTimes: answer('matrix'),
}));
vi.mock('../api/lightApi.js', async () => ({ getTodaysLight: answer('light') }));
vi.mock('../api/subRegionApi.js', async () => ({ getSubRegions: answer('subRegions') }));
vi.mock('../api/nightsApi.js', async () => ({ getNights: answer('nights') }));
vi.mock('../context/AuthContext.jsx', async () => ({ useAuth: () => net.auth }));
// With `dayPerRead` set, every read of the clock lands a day after the one before: the widest straddle of midnight.
vi.mock('../utils/rewind.js', async (original) => {
  const real = await original();
  return {
    ...real,
    appNow: () => {
      if (!net.dayPerRead) return real.appNow();
      net.reads += 1;
      return new Date(Date.UTC(2026, 7, 4 + net.reads, 12));
    },
  };
});

const WOOD = {
  id: 11, name: 'Allen Banks', lat: 54.9, lon: -2.3, regionName: REGION_NAME, locationType: ['WOODLAND'],
};
const NOROW = {
  id: 12, name: 'Dunstanburgh', lat: 55.49, lon: -1.59, regionName: REGION_NAME, locationType: ['SEASCAPE'],
};
const NO_REGION = {
  id: 13, name: 'Loose End', lat: 55.1, lon: -1.9, regionName: null, locationType: ['SEASCAPE'],
};
const ROSTER = [...PLACES, WOOD, NOROW, NO_REGION];
const KEY = `${TODAY}:SUNSET`;

/**
 * The marked rows, plus a row with no location, one for a place not in the roster (a disabled location is not
 * sent to the provider) and a weather stand-down.
 */
function rows() {
  return [
    ...markedScores(),
    {
      locationId: 7, date: TODAY, targetType: 'SUNRISE', rating: 2,
    },
    {
      locationId: 99, locationName: 'Disabled Point', regionName: REGION_NAME, date: TODAY, targetType: 'SUNSET', rating: 5,
    },
    {
      locationId: 9, locationName: 'Holy Island', regionName: REGION_NAME, date: TODAY, targetType: 'SUNSET', rating: null,
      triageReason: 'HIGH_CLOUD', triageMessage: 'Thick cloud',
    },
  ];
}

const seen = [];
function Probe() {
  const value = useWindowFirstBriefing();
  useLayoutEffect(() => { seen.push(value); });
  return null;
}

const tree = (props = {}) => (
  <WindowFirstBriefingProvider locations={ROSTER} {...props}>
    <Probe />
  </WindowFirstBriefingProvider>
);
const last = () => seen.at(-1);

async function settle(change = () => {}) {
  await act(async () => { change(); });
}

async function mount(element = tree()) {
  let view;
  await act(async () => { view = render(element); });
  return view;
}

/** A queued answer the test lands itself. */
function held() {
  const gates = [];
  const make = () => new Promise((resolve, reject) => { gates.push({ resolve, reject }); });
  return { make, gates };
}

/** The value a consumer gets with no provider: the shared empties. */
async function providerless() {
  seen.length = 0;
  await mount(<Probe />);
  const value = last();
  cleanup();
  seen.length = 0;
  return value;
}

const count = (points) => points.length;
/** How many places the window's colour, hatch and stood sets hold. */
const setSizes = () => [last().heatPointSets, last().heatUnratedSets, last().heatStoodSets]
  .map((sets) => count(sets.get(KEY)));
const spot = (name) => last().heatSpots.find((s) => s.name === name);
const PRO_ROW_FIELDS = ['fierySkyPotential', 'goldenHourPotential', 'summary'];
const changed = (before, after) => Object.keys(after).filter((k) => !Object.is(before[k], after[k])).sort();

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOON);
  clearSwrCache();
  localStorage.clear();
  seen.length = 0;
  net.log.length = 0;
  net.dayPerRead = false;
  net.auth = { role: 'PRO_USER', username: 'reader' };
  net.answers = {
    briefing: markedBriefing(),
    scores: rows(),
    travel: [],
    reach: [],
    verdicts: { measured: false },
    regions: [],
    matrix: {},
    light: null,
    subRegions: null,
    nights: { nights: [], currentNightEndsAt: null },
  };
});

afterEach(() => {
  cleanup();
  setRewind(null);
  vi.useRealTimers();
});

describe('the rows and the name-keyed map', () => {
  it('publishes an unlocked reader the fetched rows themselves, and maps each row that names both', async () => {
    const fetched = net.answers.scores;
    await mount();
    expect(last().scoreRows).toBe(fetched);
    expect([...last().evaluationScores.keys()]).toEqual([
      `${REGION_NAME}|${TODAY}|SUNSET|Bamburgh`,
      `${REGION_NAME}|${TODAY}|SUNSET|Disabled Point`,
      `${REGION_NAME}|${TODAY}|SUNSET|Holy Island`,
    ]);
    expect(last().evaluationScores.get(`${REGION_NAME}|${TODAY}|SUNSET|Holy Island`)).toStrictEqual({
      locationName: 'Holy Island',
      rating: null,
      fierySkyPotential: undefined,
      goldenHourPotential: undefined,
      summary: undefined,
      triageReason: 'HIGH_CLOUD',
      triageMessage: 'Thick cloud',
    });
    expect(Object.keys(last().evaluationScores.get(`${REGION_NAME}|${TODAY}|SUNSET|Bamburgh`))).toEqual([
      'locationName', 'rating', ...PRO_ROW_FIELDS, 'triageReason', 'triageMessage',
    ]);
    expect(last().evaluationScores.get(`${REGION_NAME}|${TODAY}|SUNSET|Bamburgh`).summary).toBe('PRO-ONLY:row.summary');
  });

  it('hands a Lite reader copies without the Pro fields, and a promotion the fetched rows again', async () => {
    const fetched = net.answers.scores;
    net.auth = { role: 'LITE_USER', username: 'reader' };
    const view = await mount();
    expect(last().scoreRows).not.toBe(fetched);
    expect(last().scoreRows.map((r) => r.locationName)).toEqual(fetched.map((r) => r.locationName));
    for (const row of last().scoreRows) {
      expect(PRO_ROW_FIELDS.filter((f) => f in row)).toEqual([]);
    }
    expect(last().evaluationScores.get(`${REGION_NAME}|${TODAY}|SUNSET|Bamburgh`)).toMatchObject({ rating: 4 });
    expect(JSON.stringify([...last().evaluationScores.values()])).not.toContain('PRO-ONLY');

    const lite = last();
    await settle(() => view.rerender(tree()));
    expect(changed(lite, last())).toEqual([]);

    net.answers.scores = () => new Promise(() => {});
    net.auth = { role: 'PRO_USER', username: 'reader' };
    await settle(() => view.rerender(tree()));
    expect(last().scoreRows).toBe(fetched);
    expect(last().evaluationScores).not.toBe(lite.evaluationScores);
    expect(last().evaluationScores.get(`${REGION_NAME}|${TODAY}|SUNSET|Bamburgh`).summary).toBe('PRO-ONLY:row.summary');
  });
});

describe('the heat join', () => {
  it('joins the roster by id, keeping a place with no row and dropping one with no region or not in the roster', async () => {
    await mount();
    expect(last().heatSpots.map((s) => s.name)).toEqual(['Bamburgh', 'Holy Island', 'Allen Banks', 'Dunstanburgh']);
    expect(spot('Bamburgh')).toMatchObject({ scores: [4], states: ['rated'] });
    expect(spot('Holy Island')).toMatchObject({ states: ['stood'], reasons: ['HIGH_CLOUD'] });
    expect(spot('Allen Banks').states).toEqual(['na']);
    expect(spot('Dunstanburgh').states).toEqual(['unrated']);
    expect(setSizes()).toEqual([1, 1, 1]);
  });

  it('gives no ground sets to a body that was not shaped', async () => {
    const empty = await providerless();
    await mount();
    expect(last().heatGroundSets).toBe(empty.heatGroundSets);
  });

  it('splits the ground by a shaped reader\'s picks, and again when the picks change', async () => {
    net.auth = { role: 'LITE_USER', username: 'reader' };
    net.answers.briefing = markedBriefing({ allowedLocationIds: [7] });
    await mount();
    const before = last();
    expect(count(before.heatGroundSets.get(KEY).allowed)).toBe(1);
    expect(before.heatGroundSets.get(KEY).rated).toBe(true);
    expect(spot('Holy Island').states).toEqual(['gated']);
    net.answers.briefing = markedBriefing({ allowedLocationIds: [7, 9, 12] });
    await settle(focusPastGap);
    expect(count(last().heatGroundSets.get(KEY).allowed)).toBe(3);
    expect(spot('Holy Island').states).toEqual(['stood']);
    expect(changed(before, last())).toEqual(expect.arrayContaining(['heatSpots', 'heatGroundSets']));
  });

  it('rebuilds the join for a new roster, and leaves every value alone on a render that changes nothing', async () => {
    const view = await mount();
    const first = last();
    await settle(() => view.rerender(tree()));
    expect(changed(first, last())).toEqual([]);
    await settle(() => view.rerender(tree({ locations: [...ROSTER, { ...NOROW, id: 14, name: 'New' }] })));
    expect(last().heatSpots.map((s) => s.name)).toContain('New');
    expect(changed(first, last())).not.toContain('scoreRows');
    expect(changed(first, last())).not.toContain('evaluationScores');
    expect(changed(first, last())).toContain('heatPointSets');
  });

  it('keeps every value on a poll that answers the same objects, for a shaped Lite reader', async () => {
    net.auth = { role: 'LITE_USER', username: 'reader' };
    net.answers.briefing = markedBriefing({ allowedLocationIds: [7] });
    await mount();
    const before = last();
    await settle(focusPastGap);
    expect(changed(before, last())).toEqual([]);
  });
});

/** A Lite reader's page with a shaped briefing on it and the ratings still out. */
async function mountShapedAwaitingRatings() {
  const scores = held();
  net.answers.scores = scores.make;
  net.auth = { role: 'LITE_USER', username: 'reader' };
  net.answers.briefing = markedBriefing({ allowedLocationIds: [7] });
  await mount();
  return scores;
}

describe('the order the briefing and the ratings arrive in', () => {
  it('holds back the unrated and stood sets until the ratings land, after the briefing', async () => {
    const scores = held();
    net.answers.scores = scores.make;
    const empty = await providerless();
    await mount();
    expect(last().scoresLoaded).toBe(false);
    expect(last().scoreRows).toBe(empty.heatSpots);
    expect(last().evaluationScores).toBe(empty.evaluationScores);
    expect(last().heatUnratedSets).toBe(empty.heatUnratedSets);
    expect(last().heatStoodSets).toBe(empty.heatStoodSets);
    expect(spot('Bamburgh').states).toEqual(['unrated']);
    expect(last().heatPointSets.get(KEY)).toEqual([]);
    await settle(() => scores.gates[0].resolve(rows()));
    expect(last().scoresLoaded).toBe(true);
    expect(spot('Bamburgh').states).toEqual(['rated']);
    expect(setSizes()).toEqual([1, 1, 1]);
  });

  it('marks a shaped body\'s ground as not yet rated until the ratings land', async () => {
    const scores = await mountShapedAwaitingRatings();
    expect(last().heatGroundSets.get(KEY).rated).toBeNull();
    await settle(() => scores.gates[0].resolve(rows()));
    expect(last().heatGroundSets.get(KEY).rated).toBe(true);
  });

  it('joins rows that arrived first once the briefing names the windows', async () => {
    const briefing = held();
    net.answers.briefing = briefing.make;
    await mount();
    expect(last().scoresLoaded).toBe(true);
    expect(spot('Bamburgh').states).toEqual([]);
    expect(last().heatPointSets.size).toBe(0);
    await settle(() => briefing.gates[0].resolve(markedBriefing()));
    expect(spot('Bamburgh').states).toEqual(['rated']);
  });

  it('builds the hatch and ground sets when an empty answer lands after the briefing', async () => {
    const scores = await mountShapedAwaitingRatings();
    expect(last().heatUnratedSets.has(KEY)).toBe(false);
    await settle(() => scores.gates[0].resolve([]));
    expect(last().heatUnratedSets.has(KEY)).toBe(true);
    expect(last().heatStoodSets.size).toBe(0);
    expect(last().heatGroundSets.get(KEY).rated).toBe(false);
  });

  it.each([
    ['an empty answer', []],
    ['a null answer', null],
  ])('says the ratings are loaded on %s, with no rows', async (_what, body) => {
    net.answers.scores = body;
    const empty = await providerless();
    await mount();
    expect(last().scoresLoaded).toBe(true);
    expect(last().scoreRows).toBe(empty.heatSpots);
    expect(last().evaluationScores).toBe(empty.evaluationScores);
    // Loaded, so the sets are built; nothing is rated or stood, so the window has no evidence to hatch.
    expect(last().heatUnratedSets).not.toBe(empty.heatUnratedSets);
    expect(last().heatUnratedSets.get(KEY)).toEqual([]);
  });

  it('claims nothing when the ratings are refused', async () => {
    net.answers.scores = () => Promise.reject(new Error('403'));
    const empty = await providerless();
    await mount();
    expect(last().scoresLoaded).toBe(false);
    expect(last().heatUnratedSets).toBe(empty.heatUnratedSets);
  });
});

describe('a change of session with a request out', () => {
  it('asks again for the new role, and keeps an older answer from landing over the newer one', async () => {
    const briefing = held();
    const scores = held();
    net.answers.briefing = briefing.make;
    net.answers.scores = scores.make;
    const view = await mount();
    net.log.length = 0;
    net.auth = { role: 'LITE_USER', username: 'other' };
    await settle(() => view.rerender(tree()));
    expect(net.log).toEqual(['briefing', 'scores']);
    const newer = rows();
    await settle(() => scores.gates[1].resolve(newer));
    await settle(() => briefing.gates[1].resolve(markedBriefing({ briefingVersion: 'newer' })));
    await settle(() => scores.gates[0].resolve(rows().slice(0, 1)));
    await settle(() => briefing.gates[0].resolve(markedBriefing({ briefingVersion: 'older' })));
    expect(last().briefing.briefingVersion).toBe('newer');
    expect(last().scoreRows).toHaveLength(newer.length);
    expect(PRO_ROW_FIELDS.filter((f) => f in last().scoreRows[0])).toEqual([]);
  });

  it('asks only for the verdicts again when the username alone changes', async () => {
    net.answers.reach = [{ locationId: 7, driveMinutes: 30, distanceMiles: 20, driveStatus: 'MEASURED' }];
    const view = await mount();
    net.log.length = 0;
    net.auth = { role: 'PRO_USER', username: 'other' };
    await settle(() => view.rerender(tree()));
    expect(net.log).toEqual(['verdicts']);
  });

  it('asks a signed-out page for the briefing and ratings with the Pro fields gone', async () => {
    const view = await mount();
    net.log.length = 0;
    net.auth = { role: null, username: null };
    await settle(() => view.rerender(tree()));
    expect(net.log).toEqual(['briefing', 'scores', 'nights']);
    expect(PRO_ROW_FIELDS.filter((f) => f in last().scoreRows[0])).toEqual([]);
  });
});

describe('what else the value says about the reader', () => {
  const LOCKS = ['driveLocked', 'tideLocked', 'scoresLocked', 'picksLocked'];

  it.each([['ADMIN', false], ['PRO_USER', false], ['LITE_USER', true], [null, true]])(
    'locks every Pro surface for %s only when not positively Pro or Admin', async (role, locked) => {
      net.auth = { role, username: 'reader' };
      await mount();
      expect([last().isPro, ...LOCKS.map((k) => last()[k])]).toEqual([!locked, locked, locked, locked, locked]);
    },
  );

  it('paints a signed-out page from the anonymous cache entry', async () => {
    writeSwrCache('briefing:anon', markedBriefing({ briefingVersion: 'cached' }));
    net.auth = { role: null, username: null };
    net.answers.briefing = () => new Promise(() => {});
    await mount();
    expect(last().briefing.briefingVersion).toBe('cached');
  });

  it('reads home\'s light as the base at home, with no away light', async () => {
    const homeLight = { days: [{ date: TODAY, sunset: '21:07' }] };
    await mount(tree({ homeLight }));
    expect(last().baseLight.light).toBe(homeLight);
    expect(last().awayLight).toBeUndefined();
    expect(net.log).not.toContain('light');
  });
});

describe('the UK day', () => {
  it.each([
    ['one second before midnight in summer', '2026-08-04T22:59:59Z', '2026-08-04', '2026-08-05'],
    ['midnight in summer', '2026-08-04T23:00:00Z', '2026-08-05', '2026-08-06'],
    ['the night the clocks go forward', '2026-03-28T23:30:00Z', '2026-03-28', '2026-03-29'],
    ['the day after the clocks went forward', '2026-03-29T23:30:00Z', '2026-03-30', '2026-03-31'],
    ['the night the clocks go back', '2026-10-24T23:30:00Z', '2026-10-25', '2026-10-26'],
    ['the evening after the clocks went back', '2026-10-25T23:30:00Z', '2026-10-25', '2026-10-26'],
  ])('reads today and tomorrow at %s', async (_what, instant, today, tomorrow) => {
    vi.setSystemTime(new Date(instant));
    await mount();
    expect([last().todayStr, last().tomorrowStr]).toEqual([today, tomorrow]);
  });

  it('reads the app\'s clock, so a rewind moves today and tomorrow', async () => {
    setRewind('2026-08-01T03:00:00Z');
    await mount();
    expect([last().todayStr, last().tomorrowStr]).toEqual(['2026-08-01', '2026-08-02']);
  });

  it('reads the clock once for the pair, so tomorrow is the day after today however the reads fall', async () => {
    net.dayPerRead = true;
    await mount();
    for (const { todayStr, tomorrowStr } of seen) {
      expect(new Date(`${tomorrowStr}T12:00:00Z`) - new Date(`${todayStr}T12:00:00Z`)).toBe(24 * 60 * 60 * 1000);
    }
  });
});

describe('StrictMode', () => {
  it('asks twice for each mount read and publishes the same join', async () => {
    await mount(<React.StrictMode>{tree()}</React.StrictMode>);
    const asked = (name) => net.log.filter((n) => n === name).length;
    expect([asked('briefing'), asked('scores'), asked('travel'), asked('regions'), asked('reach')])
      .toEqual([2, 2, 2, 2, 2]);
    expect(last().scoreRows).toHaveLength(4);
    expect(last().heatSpots).toHaveLength(4);
    expect(last().evaluationScores.size).toBe(3);
  });
});
