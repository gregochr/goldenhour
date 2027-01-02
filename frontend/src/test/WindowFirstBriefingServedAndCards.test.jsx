/**
 * `WindowFirstBriefingProvider` — what a Lite reader may see of a briefing, and when the published fields are
 * rebuilt.
 *
 * <p>The first half marks every Pro field of the briefing and its ratings and walks the whole published value
 * for a marker: the served reply, a cached reply painted before the network answers, and a change of role on a
 * page that already holds the Pro body. The second half pins which fields change identity on each kind of
 * change. The map is memoised on these, so a needless new object redraws it and a missed one leaves a card
 * saying something that is no longer true.
 */
import React from 'react';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import { focusPastGap } from './pollGap.js';
import {
  markedBriefing, markedScores, markersIn, NOON, PLACES, TODAY,
} from './briefingSentinels.js';
import { WindowFirstBriefingProvider, useWindowFirstBriefing } from '../context/WindowFirstBriefingContext.jsx';
import { clearSwrCache, writeSwrCache } from '../utils/swrCache.js';

const { answers } = vi.hoisted(() => ({ answers: {} }));
/** A request double resolving whatever the test last queued for it. */
const reply = vi.hoisted(() => (name) => vi.fn(() => Promise.resolve(answers[name])));

// Own mocks, not `briefingProviderMocks.js`: every read here is answered by this suite's own reply table.
vi.mock('../api/briefingApi.js', () => ({ getDailyBriefing: reply('briefing') }));
vi.mock('../api/briefingEvaluationApi.js', () => ({ getAllEvaluationScores: reply('scores') }));
vi.mock('../api/travelDayApi.js', () => ({ fetchTravelDayRanges: reply('travel') }));
vi.mock('../api/settingsApi.js', () => ({ getReach: reply('reach'), getReachVerdicts: reply('reachVerdicts') }));
vi.mock('../api/regionApi.js', () => ({ fetchRegions: reply('regions'), fetchRegionDriveTimes: reply('matrix') }));
vi.mock('../api/lightApi.js', () => ({ getTodaysLight: reply('light') }));
vi.mock('../api/subRegionApi.js', () => ({ getSubRegions: reply('subRegions') }));
vi.mock('../api/nightsApi.js', () => ({ getNights: reply('nights') }));

/** Days added to a "days from today" read: one clock read landing the other side of midnight from the other. */
let mockDaySkew = 0;
vi.mock('../utils/mapDates.js', async (original) => {
  const real = await original();
  return { ...real, ukDateStrOffset: (days) => real.ukDateStrOffset(days + mockDaySkew) };
});

let mockRole = 'PRO_USER';
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => ({ role: mockRole, username: 'reader' }) }));

/** Every marker the fixtures carry. A Pro reader must see them all, or the walk proves nothing. */
const ALL_MARKERS = [
  ...['regionSlot', 'unregionedSlot'].flatMap((s) => [`${s}.fiery`, `${s}.golden`, `${s}.summary`, `${s}.headline`]),
  'tide.offset', 'tide.alignment', 'tide.height', 'tide.eventTime',
  'king.detail', 'king.eventTime', 'spring.detail', 'spring.eventTime',
  'seas.alignedEvent', 'seas.gapMinutes', 'seas.gapSide', 'seas.aligned',
  'pick.headline', 'pick.detail', 'pick.place',
  'row.fiery', 'row.golden', 'row.summary',
].sort();

/** Every value handed to the probe, newest last. */
const seen = [];
function Probe() {
  seen.push(useWindowFirstBriefing());
  return null;
}

const tree = (props = {}) => (
  <WindowFirstBriefingProvider locations={PLACES} {...props}>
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

const last = () => seen.at(-1);
const markers = (values) => [...markersIn(values)].sort();
/** Two focuses would be one without the gap. */
const poll = () => settle(focusPastGap);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(NOON);
  clearSwrCache();
  localStorage.clear();
  mockRole = 'PRO_USER';
  mockDaySkew = 0;
  seen.length = 0;
  Object.assign(answers, {
    briefing: markedBriefing(),
    scores: markedScores(),
    travel: [],
    reach: [
      { locationId: 7, driveMinutes: 30, distanceMiles: 20, driveStatus: 'MEASURED' },
      { locationId: 9, driveMinutes: 100, distanceMiles: 60, driveStatus: 'MEASURED' },
    ],
    reachVerdicts: { measured: false },
    regions: [],
    matrix: {},
    light: null,
    subRegions: null,
    nights: { nights: [], currentNightEndsAt: null },
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('what a Lite reader is handed', () => {
  it('a Pro reader sees every marked field, so the walk can find a leak', async () => {
    await mount();
    expect(markers(last())).toEqual(ALL_MARKERS);
  });

  it('holds no marked field from the served replies, on any render', async () => {
    mockRole = 'LITE_USER';
    await mount();
    expect(last().briefing.days[0].eventSummaries[0].regions[0].slots).toHaveLength(1);
    expect(last().evaluationScores.size).toBe(1);
    expect(markers(seen)).toEqual([]);
  });

  it('holds no marked field when an older cached Pro body paints before the network answers', async () => {
    mockRole = 'LITE_USER';
    writeSwrCache('briefing:LITE_USER', markedBriefing());
    answers.briefing = new Promise(() => {});
    await mount();
    expect(seen[0].briefing.days[0].eventSummaries[0].targetType).toBe('SUNSET');
    expect(markers(seen)).toEqual([]);
  });

  it('drops them all on a demotion, though the page still holds the Pro body and rows', async () => {
    const view = await mount();
    answers.briefing = null;
    answers.scores = [];
    seen.length = 0;
    mockRole = 'LITE_USER';
    await settle(() => view.rerender(tree()));
    expect(last().briefing.days[0].eventSummaries[0].targetType).toBe('SUNSET');
    expect(last().scoreRows).toHaveLength(1);
    expect(markers(seen)).toEqual([]);
  });

  it('keeps the free facts, and leaves the fetched objects unmarked-over for a later upgrade', async () => {
    const fetched = markedBriefing();
    const untouched = JSON.stringify(fetched);
    answers.briefing = fetched;
    mockRole = 'LITE_USER';
    const view = await mount();
    const day = last().briefing.days[0];
    const event = day.eventSummaries[0];
    expect(event.regions[0].slots[0].claudeRating).toBe(4);
    expect(event.unregioned[0].locationName).toBe('Holy Island');
    expect(event.window.tide).toMatchObject({ nearestTime: '19:28', range: '4.9 m', nearestOffset: null });
    expect(event.window.badges.map((b) => b.label)).toEqual(['King tide', 'Spring tide', 'Aurora']);
    expect(event.window.badges[2]).toMatchObject({ detail: 'Kp 6 tonight', eventTime: `${TODAY}T23:00:00` });
    expect(last().briefing.days[1]).toEqual({ date: '2026-08-05' });
    expect(last().briefing.bigSeas[0]).toMatchObject({
      waveHeightM: 4.1, alignedEvent: null, gapMinutes: null, gapSide: null,
    });
    expect(last().briefing.bigSeas[0].structures[0]).toMatchObject({ name: 'Seaham', aligned: false });
    expect(JSON.stringify(fetched)).toBe(untouched);

    mockRole = 'PRO_USER';
    await settle(() => view.rerender(tree()));
    expect(last().briefing).toBe(fetched);
    expect(markers(last().briefing)).not.toEqual([]);
  });
});

/** The fields of the published value that are not the same object as in {@code before}. */
function changed(before, after) {
  return Object.keys(after).filter((key) => !Object.is(before[key], after[key])).sort();
}

const CARD_FIELDS = ['heatStripCards', 'paneItems', 'windowCards'];
const spotNames = () => last().windowCards[0].spots.map((s) => s.locationName);

/** The marked briefing with a second, further and lower-rated place in the region. */
function twoPlaces() {
  const next = markedBriefing();
  next.days[0].eventSummaries[0].regions[0].slots.push({
    locationId: 9, locationName: 'Holy Island', solarEventTime: `${TODAY}T20:11:00`, claudeRating: 3,
  });
  return next;
}

/** The marked briefing with a second sunset tomorrow, so the lead has somewhere to move from. */
function todayAndTomorrow() {
  const next = markedBriefing();
  const sunset = { ...next.days[0].eventSummaries[0], regions: [], unregioned: [] };
  next.days[1] = { date: '2026-08-05', eventSummaries: [sunset] };
  next.renderedEvents = [{ date: TODAY, targetType: 'SUNSET' }, { date: '2026-08-05', targetType: 'SUNSET' }];
  return next;
}

const HOME_LIGHT = { days: [{ date: TODAY, sunset: '21:07' }] };

describe('when the published fields are rebuilt', () => {
  it.each([
    ['a Pro reader', 'PRO_USER', undefined],
    ['a Lite reader whose body is shaped by their picks', 'LITE_USER', [7]],
  ])('rebuilds nothing for %s on an idle render, nor on a poll answering the same objects', async (_who, role, ids) => {
    mockRole = role;
    if (ids) answers.briefing = markedBriefing({ allowedLocationIds: ids });
    const view = await mount();
    const before = last();
    await settle(() => view.rerender(tree()));
    expect(changed(before, last())).toEqual([]);
    await poll();
    expect(changed(before, last())).toEqual([]);
  });

  it('walks past a day with no events in a cached body that lists none', async () => {
    answers.briefing = markedBriefing({ renderedEvents: undefined });
    await mount();
    expect(last().upcomingEvents).toEqual([{ date: TODAY, targetType: 'SUNSET' }]);
  });

  it('rebuilds the cards from a new briefing, with its verdict', async () => {
    await mount();
    const before = last();
    const next = markedBriefing();
    next.days[0].eventSummaries[0].window.verdict = 'STAND_DOWN';
    answers.briefing = next;
    await poll();
    expect(last().windowCards[0].verdict).toBe('STAND_DOWN');
    expect(changed(before, last())).toEqual(expect.arrayContaining(['briefing', 'upcomingEvents', ...CARD_FIELDS]));
  });

  it('rebuilds only the cards and what folds them on a tier tap, and the fold carries the new cards', async () => {
    answers.briefing = twoPlaces();
    await mount();
    await settle(() => last().reachLens.selectTier('45'));
    const before = last();
    expect(spotNames()).toEqual(['Bamburgh']);
    await settle(() => last().reachLens.selectTier('150'));
    expect(spotNames()).toEqual(['Bamburgh', 'Holy Island']);
    expect(changed(before, last())).toEqual(['reachLens', ...CARD_FIELDS].sort());
    expect(last().heatStripCards[0].pool).toBe(last().windowCards[0].pool);
    expect(last().paneItems[0].card).toBe(last().windowCards[0]);
  });

  it('rebuilds the cards on a rating floor tap', async () => {
    answers.briefing = twoPlaces();
    await mount();
    await settle(() => last().reachLens.selectTier('150'));
    expect(spotNames()).toEqual(['Bamburgh', 'Holy Island']);
    const before = last();
    await settle(() => last().ratingLens.selectFloor('4'));
    expect(changed(before, last())).toEqual(['ratingLens', ...CARD_FIELDS].sort());
    expect(spotNames()).toEqual(['Bamburgh']);
  });

  it('takes drive times that land after the cards were built', async () => {
    let land;
    answers.reach = new Promise((resolve) => { land = resolve; });
    await mount();
    expect(last().windowCards[0].spots[0].driveMinutes).toBeNull();
    await settle(() => land([{ locationId: 7, driveMinutes: 30, distanceMiles: 20, driveStatus: 'MEASURED' }]));
    expect(last().windowCards[0].spots[0].driveMinutes).toBe(30);
  });

  it('takes recalculated drive times, though the reader was already measured', async () => {
    const view = await mount({ driveTimesVersion: 0 });
    expect(last().windowCards[0].spots[0].driveMinutes).toBe(30);
    answers.reach = [{ locationId: 7, driveMinutes: 35, distanceMiles: 22, driveStatus: 'MEASURED' }];
    await settle(() => view.rerender(tree({ driveTimesVersion: 1 })));
    expect(last().windowCards[0].spots[0].driveMinutes).toBe(35);
  });

  it('takes travel days that land after the cards were built', async () => {
    let land;
    answers.travel = new Promise((resolve) => { land = resolve; });
    await mount();
    const before = last();
    expect(last().windowCards).toHaveLength(1);
    await settle(() => land([{ startDate: TODAY, endDate: TODAY }]));
    expect([...last().travelDayDates]).toEqual([TODAY]);
    expect(last().windowCards).toEqual([]);
    expect(last().heatStripCards[0].away).toBe(true);
    expect(last().paneItems.map((i) => i.kind)).toEqual(['away']);
    expect(changed(before, last())).toEqual(expect.arrayContaining(['upcomingEvents', 'travelDayDates', ...CARD_FIELDS]));
  });

  it('rebuilds the cards when the roster arrives, and on a new light for home', async () => {
    const view = await mount({ locations: PLACES });
    const before = last();
    await settle(() => view.rerender(tree({ locations: [...PLACES] })));
    expect(last().windowCards).not.toBe(before.windowCards);

    await settle(() => view.rerender(tree({ homeLight: HOME_LIGHT })));
    expect(last().windowCards[0].time).toBe('21:07');
    expect(last().heatStripCards[0].time).toBe('21:07');
  });

  it('moves the lead card on when the day rolls over, with no new briefing', async () => {
    answers.briefing = todayAndTomorrow();
    const view = await mount();
    expect(last().windowCards.map((c) => c.lead)).toEqual([true, false]);
    vi.setSystemTime(new Date('2026-08-05T09:00:00Z'));
    await settle(() => view.rerender(tree()));
    expect(last().todayStr).toBe('2026-08-05');
    expect(last().windowCards.map((c) => c.lead)).toEqual([false, false]);
  });

  it('moves the lead on a new today, though tomorrow was already read as the day after', async () => {
    answers.briefing = todayAndTomorrow();
    const view = await mount();
    mockDaySkew = 1;
    await settle(() => view.rerender(tree()));
    mockDaySkew = 0;
    expect(last().windowCards.map((c) => c.lead)).toEqual([true, false]);
    vi.setSystemTime(new Date('2026-08-05T09:00:00Z'));
    await settle(() => view.rerender(tree()));
    expect(last().windowCards.map((c) => c.lead)).toEqual([false, false]);
  });

  it('prints the base light on a travel day, which has no card to carry it', async () => {
    answers.travel = [{ startDate: TODAY, endDate: TODAY }];
    await mount({ homeLight: HOME_LIGHT });
    expect(last().heatStripCards[0]).toMatchObject({ away: true, time: '21:07' });
  });

  it('drops a listed event the days carry no summary for', async () => {
    vi.setSystemTime(new Date(`${TODAY}T00:30:00Z`));
    answers.briefing = markedBriefing({
      renderedEvents: [{ date: TODAY, targetType: 'SUNRISE' }, { date: TODAY, targetType: 'SUNSET' }],
    });
    await mount();
    expect(last().upcomingEvents).toEqual([{ date: TODAY, targetType: 'SUNSET' }]);
  });

  it('publishes a new shaped list, and the places outside it, when the server changes the picks', async () => {
    mockRole = 'LITE_USER';
    answers.briefing = markedBriefing({ allowedLocationIds: [7] });
    await mount();
    expect(last().allowedLocationIds).toEqual([7]);
    expect(last().heatSpots.map((s) => s.states[0] === 'gated')).toEqual([false, true]);
    answers.briefing = markedBriefing({ allowedLocationIds: [9] });
    await poll();
    expect(last().allowedLocationIds).toEqual([9]);
    expect(last().heatSpots.map((s) => s.states[0] === 'gated')).toEqual([true, false]);
  });
});
