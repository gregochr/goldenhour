/**
 * `WindowFirstBriefingProvider` — the ORDER its requests leave the page in, and what its fetching hooks keep.
 *
 * <p>The order of the provider's hooks is the order of its effects, and so of its requests
 * (docs/engineering/frontend-debt-plan.md §4 trap 2). Nothing on screen shows it, so it is pinned here: on
 * mount, on an upgrade of role, on a poll, on a focus, on a settings change and on a change of origin. Every
 * API module pushes its name into one log. The later blocks pin the origin's reach map and the two caches
 * the hooks read and write.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, render } from '@testing-library/react';
import { PAST_POLL_GAP_MS, focusPastGap } from './pollGap.js';
import { WindowFirstBriefingProvider, useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { clearSwrCache, readSwrCache, writeSwrCache } from '../utils/swrCache.js';

const { log, answers } = vi.hoisted(() => ({ log: [], answers: {} }));

/** A request double: logs its name (and argument) and resolves whatever the test queued for it. */
const request = vi.hoisted(() => (name) => vi.fn((...args) => {
  log.push(args[0] === undefined ? name : `${name}(${args[0]})`);
  return Promise.resolve(answers[name]);
}));

// Own mocks, not `briefingProviderMocks.js`: every read here is a hand-held request the test settles.
vi.mock('../api/briefingApi.js', () => ({ getDailyBriefing: request('briefing') }));
vi.mock('../api/briefingEvaluationApi.js', () => ({ getAllEvaluationScores: request('scores') }));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: request('travel') }));
vi.mock('../api/settingsApi.js', () => ({
  getReach: request('reach'),
  getReachVerdicts: request('reachVerdicts'),
}));
vi.mock('../api/regionApi.js', () => ({
  fetchRegions: request('regions'),
  fetchRegionDriveTimes: request('matrix'),
}));
vi.mock('../api/lightApi.js', () => ({ getTodaysLight: request('light') }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: request('subRegions') }));
vi.mock('../api/nightsApi.js', () => ({ getNights: request('nights') }));

let mockRole = 'PRO_USER';
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: mockRole, username: 'reader' }) }));

/** The provider's poll. Not exported by it. */
const POLL_INTERVAL_MS = 10 * 60 * 1000;
const NOW = new Date('2026-08-04T09:00:00Z');
const TODAY = '2026-08-04';

const REGION = {
  id: 3, name: 'The Lake District', enabled: true,
  baseName: 'Keswick', baseLat: 54.6013, baseLon: -3.1347,
};

const BRIEFING = {
  generatedAt: `${TODAY}T08:00:00`,
  briefingVersion: 'v1',
  days: [{
    date: TODAY,
    eventSummaries: [{
      targetType: 'SUNSET',
      regions: [],
      unregioned: [],
      window: { verdict: 'WORTH_IT', badges: [], eventTime: `${TODAY}T20:11:00` },
    }],
  }],
  renderedEvents: [{ date: TODAY, targetType: 'SUNSET' }],
};

const MOUNT_PRO = ['briefing', 'scores', 'travel', 'reach', 'regions', 'matrix'];

/** Every context value handed to the probe, newest last. */
const seen = [];
function Probe() {
  seen.push(useWindowFirstBriefing());
  return null;
}

const tree = (props) => (
  <WindowFirstBriefingProvider {...props}>
    <Probe />
  </WindowFirstBriefingProvider>
);

async function settle(change = () => {}) {
  await act(async () => { change(); });
}

async function mount(props) {
  let view;
  await act(async () => { view = render(tree(props)); });
  return view;
}

/** The requests made since the last call. */
function taken() {
  return log.splice(0, log.length);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOW);
  clearSwrCache();
  localStorage.clear();
  mockRole = 'PRO_USER';
  log.length = 0;
  seen.length = 0;
  Object.assign(answers, {
    briefing: BRIEFING,
    scores: [],
    travel: [],
    reach: [{ locationId: 7, driveMinutes: 40, distanceMiles: 20, driveStatus: 'MEASURED' }],
    reachVerdicts: { measured: false },
    regions: [REGION],
    matrix: { 3: { 7: 25 } },
    light: null,
    subRegions: null,
    nights: { nights: [], currentNightEndsAt: null },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('request order', () => {
  // The served nights are asked for last (their hook is the last fetch hook), and again once the briefing lands.
  it('asks for the briefing, ratings, travel days, reach, regions and nights on mount, then the reach verdicts', async () => {
    await mount();
    expect(taken()).toEqual([...MOUNT_PRO, 'nights(null)', 'nights(null)', 'reachVerdicts(null)']);
  });

  it('asks a Lite reader for no reach', async () => {
    mockRole = 'LITE_USER';
    await mount();
    expect(taken()).toEqual(['briefing', 'scores', 'travel', 'regions', 'matrix', 'nights(null)', 'nights(null)']);
  });

  it('asks a shaped body\'s sub-region status before its own requests: a child\'s effect runs first', async () => {
    mockRole = 'LITE_USER';
    writeSwrCache('briefing:LITE_USER', { ...BRIEFING, allowedLocationIds: [] });
    answers.briefing = null;
    await mount();
    expect(taken()).toEqual(['subRegions', 'briefing', 'scores', 'travel', 'regions', 'matrix', 'nights(null)']);
  });

  it('asks for the briefing, ratings and reach, in that order, when the role is upgraded', async () => {
    mockRole = 'LITE_USER';
    const view = await mount();
    taken();
    mockRole = 'PRO_USER';
    await settle(() => view.rerender(tree()));
    expect(taken()).toEqual(['briefing', 'scores', 'reach', 'nights(null)', 'reachVerdicts(null)']);
  });

  it('asks for the briefing, the ratings and the nights, on a poll and on a focus', async () => {
    await mount();
    taken();
    await settle(() => { vi.advanceTimersByTime(POLL_INTERVAL_MS); });
    // The nights poll every five minutes, so one of theirs falls before the briefing's and one with it.
    expect(taken()).toEqual(['nights(null)', 'briefing', 'scores', 'nights(null)']);
    await settle(() => { focusPastGap(); });
    expect(taken()).toEqual(['briefing', 'scores', 'nights(null)']);
    await settle(() => { window.dispatchEvent(new Event('focus')); });
    expect(taken()).toEqual([]);
  });

  it('asks for the briefing and ratings before the reach, when sub-regions and drive times move together', async () => {
    const view = await mount({ subRegionsVersion: 0, driveTimesVersion: 0 });
    taken();
    await settle(() => view.rerender(tree({ subRegionsVersion: 1, driveTimesVersion: 1 })));
    expect(taken()).toEqual(['briefing', 'scores', 'reach', 'reachVerdicts(null)']);
  });

  it('asks only for the reach when the home on record changes', async () => {
    const view = await mount({ homeSettingsVersion: 0 });
    taken();
    await settle(() => view.rerender(tree({ homeSettingsVersion: 1 })));
    expect(taken()).toEqual(['reach', 'reachVerdicts(null)']);
  });

  it('asks for the base light, the nights and the reach verdicts on a change of origin, and nothing else', async () => {
    await mount();
    taken();
    await settle(() => seen.at(-1).setOrigin(REGION));
    expect(taken()).toEqual(['light(3)', 'nights(3)', 'reachVerdicts(3)']);
  });

  it('refetches the briefing and ratings before a failed base light, on a focus', async () => {
    await mount();
    answers.light = undefined;
    const { getTodaysLight } = await import('../api/lightApi.js');
    getTodaysLight.mockImplementationOnce(() => Promise.reject(new Error('down')));
    await settle(() => seen.at(-1).setOrigin(REGION));
    taken();
    await settle(() => { vi.setSystemTime(new Date(Date.now() + PAST_POLL_GAP_MS)); window.dispatchEvent(new Event('focus')); });
    expect(taken()).toEqual(['briefing', 'scores', 'nights(3)', 'light(3)']);
  });

  it('paints the cached regions before its own reads answer, and asks for them once', async () => {
    writeSwrCache('regionOrigin:shared', { regions: [REGION], matrix: { 3: { 7: 25 } } });
    answers.regions = new Promise(() => {});
    await mount();
    expect(seen.at(-1).regions.map((r) => r.id)).toEqual([3]);
    taken();
    await settle(() => { vi.advanceTimersByTime(POLL_INTERVAL_MS); });
    expect(taken()).not.toContain('regions');
  });
});

describe('the reach map planned from', () => {
  it('is the reader\'s own map at home, the same object', async () => {
    await mount();
    expect(seen.at(-1).effectiveReachById).toBe(seen.at(-1).reachById);
  });

  it('takes in a roster that arrives after the origin was chosen', async () => {
    const view = await mount();
    await settle(() => seen.at(-1).setOrigin(REGION));
    expect([...seen.at(-1).effectiveReachById.keys()]).toEqual([7]);
    await settle(() => view.rerender(tree({ locations: [{ id: 9, name: 'Wasdale' }] })));
    expect([...seen.at(-1).effectiveReachById.keys()]).toEqual([7, 9]);
  });
});

describe('the cached region pair', () => {
  const CACHED = { regions: [REGION], matrix: { 3: { 7: 25 } } };

  it.each([['regions'], ['matrix']])('is kept when the %s read answers with an empty body', async (empty) => {
    writeSwrCache('regionOrigin:shared', CACHED);
    answers[empty] = '';
    await mount();
    expect(readSwrCache('regionOrigin:shared', POLL_INTERVAL_MS)).toEqual(CACHED);
    expect(seen.at(-1).regions.length).toBe(empty === 'regions' ? 0 : 1);
  });
});

/** A request the test settles by hand. */
function deferred() {
  let resolve;
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
}

describe('the away drive times', () => {
  it('follow the fresh matrix when it lands after the origin was chosen from the cached pair', async () => {
    writeSwrCache('regionOrigin:shared', { regions: [REGION], matrix: { 3: { 7: 25 } } });
    const regions = deferred();
    const matrix = deferred();
    answers.regions = regions.promise;
    answers.matrix = matrix.promise;
    await mount();
    await settle(() => seen.at(-1).setOrigin(REGION));
    expect(seen.at(-1).effectiveReachById.get(7).driveMinutes).toBe(25);
    await settle(() => { regions.resolve([REGION]); matrix.resolve({ 3: { 7: 80 } }); });
    expect(seen.at(-1).effectiveReachById.get(7).driveMinutes).toBe(80);
  });
});

describe('what the two caches accept', () => {
  const PAIR = { regions: [REGION], matrix: { 3: { 7: 25 } } };
  const HOUR = 60 * 60 * 1000;

  /** Nothing answers, so what is on the first render came from the cache. */
  async function mountFromCache(key, value, age) {
    writeSwrCache(key, value);
    vi.setSystemTime(new Date(NOW.getTime() + age));
    answers.briefing = new Promise(() => {});
    answers.regions = new Promise(() => {});
    await mount();
    return seen[0];
  }

  it.each([
    ['paints a briefing exactly 12 hours old', 12 * HOUR, BRIEFING],
    ['refuses a briefing just over 12 hours old', 12 * HOUR + 1, null],
  ])('%s', async (_name, age, painted) => {
    const first = await mountFromCache('briefing:PRO_USER', BRIEFING, age);
    expect(first.briefing).toEqual(painted);
  });

  it.each([
    ['paints a region pair exactly 7 days old', 7 * 24 * HOUR, [REGION]],
    ['refuses a region pair just over 7 days old', 7 * 24 * HOUR + 1, []],
  ])('%s', async (_name, age, painted) => {
    const first = await mountFromCache('regionOrigin:shared', PAIR, age);
    expect(first.regions).toEqual(painted);
  });

  it.each([
    ['regions without a matrix', { regions: [REGION] }],
    ['a matrix without regions', { matrix: PAIR.matrix }],
  ])('refuses half a pair: %s', async (_name, half) => {
    const first = await mountFromCache('regionOrigin:shared', half, 0);
    expect(first.regions).toEqual([]);
  });

  it('writes no region pair for a session that ended while the reads were out', async () => {
    const regions = deferred();
    answers.regions = regions.promise;
    await mount();
    clearSwrCache();
    await settle(() => regions.resolve([REGION]));
    expect(seen.at(-1).regions).toEqual([REGION]);
    expect(readSwrCache('regionOrigin:shared', HOUR)).toBeNull();
  });
});
