/**
 * `WindowFirstBriefingProvider` — the ORDER its requests leave the page in.
 *
 * <p>The order of the provider's hooks is the order of its effects, and so of its requests
 * (docs/engineering/frontend-debt-plan.md §4 trap 2). Nothing on screen shows it, so it is pinned here,
 * before the hooks are moved into hooks of their own: on mount, on an upgrade of role, on a poll, on a
 * focus, on a settings change and on a change of origin. Every API module pushes its name into one log.
 * What the same move depends on in the origin's inputs and reach map is pinned at the end.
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
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('request order', () => {
  it('asks for the briefing, ratings, travel days, reach and regions on mount, then the reach verdicts', async () => {
    await mount();
    expect(taken()).toEqual([...MOUNT_PRO, 'reachVerdicts(null)']);
  });

  it('asks a Lite reader for no reach', async () => {
    mockRole = 'LITE_USER';
    await mount();
    expect(taken()).toEqual(['briefing', 'scores', 'travel', 'regions', 'matrix']);
  });

  it('asks a shaped body\'s sub-region status before its own requests: a child\'s effect runs first', async () => {
    mockRole = 'LITE_USER';
    writeSwrCache('briefing:LITE_USER', { ...BRIEFING, allowedLocationIds: [] });
    answers.briefing = null;
    await mount();
    expect(taken()).toEqual(['subRegions', 'briefing', 'scores', 'travel', 'regions', 'matrix']);
  });

  it('asks for the briefing, ratings and reach, in that order, when the role is upgraded', async () => {
    mockRole = 'LITE_USER';
    const view = await mount();
    taken();
    mockRole = 'PRO_USER';
    await settle(() => view.rerender(tree()));
    expect(taken()).toEqual(['briefing', 'scores', 'reach', 'reachVerdicts(null)']);
  });

  it('asks for the briefing and the ratings only, on a poll and on a focus', async () => {
    await mount();
    taken();
    await settle(() => { vi.advanceTimersByTime(POLL_INTERVAL_MS); });
    expect(taken()).toEqual(['briefing', 'scores']);
    await settle(() => { focusPastGap(); });
    expect(taken()).toEqual(['briefing', 'scores']);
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

  it('asks for the reach verdicts after the base light on a change of origin, and nothing else', async () => {
    await mount();
    taken();
    await settle(() => seen.at(-1).setOrigin(REGION));
    expect(taken()).toEqual(['light(3)', 'reachVerdicts(3)']);
  });

  it('refetches the briefing and ratings before a failed base light, on a focus', async () => {
    await mount();
    answers.light = undefined;
    const { getTodaysLight } = await import('../api/lightApi.js');
    getTodaysLight.mockImplementationOnce(() => Promise.reject(new Error('down')));
    await settle(() => seen.at(-1).setOrigin(REGION));
    taken();
    await settle(() => { vi.setSystemTime(new Date(Date.now() + PAST_POLL_GAP_MS)); window.dispatchEvent(new Event('focus')); });
    expect(taken()).toEqual(['briefing', 'scores', 'light(3)']);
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
