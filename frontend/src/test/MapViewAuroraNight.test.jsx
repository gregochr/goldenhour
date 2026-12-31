/**
 * Tests for MapView's aurora NIGHT handling.
 *
 * A night runs dusk on D to dawn on D+1, so in the small hours you are inside the window named
 * *yesterday*, and that is the date its results are stored under. This file pins that the viewline, the
 * layer on screen and the date handed to the parent all follow the NIGHT, not the calendar.
 *
 * Night rows come from the served nights (`GET /api/nights`, night-nav-plan.md), passed as the `nights`
 * prop, and are reached through the Sun / Night switch. An aurora layer with nothing behind it falls back
 * to dark sky on the same night; nothing jumps the parent's date to another night.
 *
 * ⚠️ TIMEZONE AND CLOCK ARE BOTH PINNED. Nothing in this repo pins TZ (this Mac is Europe/London,
 * CI runners are UTC) and every assertion below depends on being in the small hours, so an
 * unfrozen clock would make these tests pass or fail by time of day.
 *
 * `autoEventType` — a real `MapView` prop that sets `eventType` with no date implication — stands in for
 * a pure kind switch, isolating the kind axis from date movement.
 */
process.env.TZ = 'Europe/London';

import './mapViewLeafletMocks.jsx';
import { aurora, mockUseAuth, renderMapView } from './mapViewAuroraChromeMocks.jsx';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor, fireEvent, within } from '@testing-library/react';
import { getAuroraForecastResults } from '../api/auroraApi.js';
import { auroraBlock, night, readyNights, switchSequence } from './nightFixtures.js';
import { useMapDateDomain } from '../hooks/useMapDateDomain.js';
import { buildMapPane } from '../components/app/appPanes.jsx';

// ── App dependencies ─────────────────────────────────────────────────────────

import { buildRegionVerdictIndex } from '../utils/mapVerdict.js';
import { resolveMapDate } from '../utils/mapDates.js';

// The pane reads the served nights from the briefing context; a box lets the App-level case below serve them.
const planBox = vi.hoisted(() => ({ nights: undefined }));
vi.mock('../context/WindowFirstBriefingContext.jsx', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    useWindowFirstBriefing: () => {
      const context = actual.useWindowFirstBriefing();
      return planBox.nights ? { ...context, nights: planBox.nights } : context;
    },
  };
});

// ── Fixtures ─────────────────────────────────────────────────────────────────

/**
 * 02:00 UK on 14 August. The dark window running right now opened at dusk on the 13th, so the
 * backend calls it "Tonight" and files its results under THE_NIGHT while the calendar says
 * THE_CALENDAR_DAY. Every test here sits at this instant.
 */
const SMALL_HOURS = '2026-08-14T01:00:00Z';
const THE_NIGHT = '2026-08-13';
const THE_CALENDAR_DAY = '2026-08-14';

const ACTIVE_STATUS = { level: 'MODERATE', active: true, kpIndex: 5.0, currentNightDate: THE_NIGHT };
/** What a backend deployed before this field returns — and what a LITE user's null degrades to. */
const STATUS_WITHOUT_NIGHT = { level: 'MODERATE', active: true, kpIndex: 5.0 };

function makeLocations(dates = [THE_NIGHT, THE_CALENDAR_DAY]) {
  const forecasts = new Map(
    dates.map((d) => [d, {
      sunset: { rating: 4, solarEventTime: `${d}T18:00:00`, fierySkyPotential: 70, goldenHourPotential: 60 },
      sunrise: { rating: 3, solarEventTime: `${d}T06:00:00`, fierySkyPotential: 60, goldenHourPotential: 50 },
    }]),
  );
  return [
    { name: 'TestLoc', lat: 55.0, lon: -1.7, forecastsByDate: forecasts, locationType: ['LANDSCAPE'] },
  ];
}

/** An aurora block the server has no scores for yet: a live alert with nothing stored. */
const UNSCORED_AURORA = {
  scored: false, cloudAssumed: false, verdict: null, best: null, byTier: {}, order: [],
};
/** The served nights, each with an aurora block (scored unless told otherwise). */
const auroraNights = (dates, { block = auroraBlock(), ...options } = {}) => readyNights(
  dates.map((d) => night(d, { aurora: block })), options,
);
/** A dark-sky reader, so every served night is offered by the Sun / Night switch. */
const DARK_SKY_READER = { nightSkyEvents: true, darkSkyNights: true };

/** Renders `MapView` on the calendar day; see `renderMapView` for `withProps`. */
const renderMap = (overrides = {}) => renderMapView({
  locations: makeLocations(), date: THE_CALENDAR_DAY, autoEventType: null, ...overrides,
});

/**
 * "Entering aurora mode" — a pure kind switch, exactly what the removed mocked selector's AURORA
 * button did. `autoEventType` sets `eventType` with no date implication (see the file header),
 * which is what every test below needs isolated: the auto-jump latch and the viewline gate are
 * both about what happens to a date the reader did NOT just pick via the window control.
 */
const enterAuroraMode = async (rendered) => {
  await rendered.withProps({ autoEventType: 'AURORA' });
};

/** An admin, an active aurora over the night in progress, and the clock frozen in its small hours. */
function arrangeSmallHours() {
  localStorage.clear();
  mockUseAuth.mockReturnValue({ role: 'ADMIN' });
  aurora.status = ACTIVE_STATUS;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(SMALL_HOURS));
}

function restoreClock() {
  vi.useRealTimers();
  localStorage.clear();
}

/** Opens the window list and returns the row with this event id (undefined when the list has none). */
async function openedWindowRow(evId) {
  await act(async () => { fireEvent.click(screen.getByTestId('wf-win-pill')); });
  return screen.getAllByTestId('wf-win-row').find((r) => r.getAttribute('data-ev-id') === evId);
}

/**
 * Renders the map already on `onNight`, the only date offered and served — so a forward has nothing to change — and
 * returns the `onSelectDate` spy.
 */
async function renderOnOwnNight(onNight) {
  const onSelectDate = vi.fn();
  await renderMap({
    date: onNight, forecastDates: [onNight], locations: makeLocations([onNight]), onSelectDate,
    nights: auroraNights([onNight]),
  });
  return onSelectDate;
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('MapView aurora viewline night gating', () => {
  beforeEach(arrangeSmallHours);
  afterEach(restoreClock);

  it('renders the viewline on the night in progress, which is yesterday’s date', async () => {
    // The regression: this date is not "today", so the old `date === today` gate hid the viewline
    // on precisely the night the reader had come to look at.
    const rendered = await renderMap({ date: THE_NIGHT });
    await enterAuroraMode(rendered);

    expect(screen.getByTestId('aurora-viewline-overlay')).toBeInTheDocument();
  });

  it('hides the viewline on the calendar day, whose night has not begun', async () => {
    // The mirror image, and the reason this is a gate rather than a removal: at 02:00 the window
    // named by today's date starts at dusk, ~19 hours away. A nowcast does not belong on it.
    const rendered = await renderMap({ date: THE_CALENDAR_DAY, onSelectDate: null });
    await enterAuroraMode(rendered);

    expect(screen.queryByTestId('aurora-viewline-overlay')).not.toBeInTheDocument();
  });

  it('falls back to the local date when the backend sends no night', async () => {
    // A backend older than the field, or a browser on a cached bundle. The fallback is the old
    // behaviour exactly: the viewline shows on the calendar date and nowhere else.
    aurora.status = STATUS_WITHOUT_NIGHT;
    const rendered = await renderMap({ date: THE_CALENDAR_DAY });
    await enterAuroraMode(rendered);

    expect(screen.getByTestId('aurora-viewline-overlay')).toBeInTheDocument();
  });

  it('hides the viewline outside aurora mode even on the night in progress', async () => {
    await renderMap({ date: THE_NIGHT });

    expect(screen.queryByTestId('aurora-viewline-overlay')).not.toBeInTheDocument();
  });
});

describe('MapView aurora night layer selection', () => {
  beforeEach(arrangeSmallHours);
  afterEach(restoreClock);

  it('shows dark sky where the night on screen has no aurora, asking the parent for nothing', async () => {
    // A forecast run at 02:00 stores under the 13th; the 14th's own night has none. The map stays on the
    // date it is on rather than jumping to another night.
    const onSelectDate = vi.fn();
    const nights = readyNights([night(THE_NIGHT, { aurora: auroraBlock() }), night(THE_CALENDAR_DAY)]);
    const rendered = await renderMap({ date: THE_CALENDAR_DAY, onSelectDate, nights });
    await enterAuroraMode(rendered);

    expect(screen.getByTestId('wf-win-pill')).not.toHaveTextContent('Aurora');
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Tonight');
    expect(onSelectDate).not.toHaveBeenCalled();
  });

  it('keeps the night on screen, on dark sky, when its served aurora goes, asking the parent for nothing', async () => {
    const onSelectDate = vi.fn();
    const rendered = await renderMap({
      date: THE_NIGHT, onSelectDate, forecastDates: [THE_NIGHT, THE_CALENDAR_DAY],
      nights: auroraNights([THE_NIGHT, THE_CALENDAR_DAY]),
    });
    await enterAuroraMode(rendered);
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Aurora');

    aurora.status = { ...ACTIVE_STATUS, level: 'QUIET', active: false };
    await rendered.withProps({
      autoEventType: 'AURORA', resizeNonce: 1,
      nights: readyNights([night(THE_NIGHT), night(THE_CALENDAR_DAY)], { stamp: 's2' }),
    });

    expect(screen.getByTestId('wf-win-pill')).not.toHaveTextContent('Aurora');
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Thursday night');
    expect(onSelectDate).not.toHaveBeenCalled();
  });

  it('never asks outside aurora mode', async () => {
    // The product decision this change was scoped to: the colour map keeps its calendar default,
    // because at 02:00 a landscape photographer wants today's sunrise, not last night's sunset.
    const onSelectDate = vi.fn();
    await renderMap({ date: THE_CALENDAR_DAY, onSelectDate });

    expect(onSelectDate).not.toHaveBeenCalled();
  });

  it('renders without a date handler, asking for nothing', async () => {
    // The map overlay deliberately passes none: it reads its own date, so a request could not
    // reach it and would only move the Plan tab behind it.
    //
    // ⚠️ Adversarial review: an earlier revision asserted only the viewline's absence here, which
    // is already the "hides the viewline on the calendar day" test's own claim above (THE_CALENDAR_DAY
    // is not the night in progress either way) — a byte-for-byte duplicate that dropped this test's
    // actual point. What is specific to THIS test is that aurora mode still takes with no handler
    // at all, rather than throwing or silently failing to switch. The viewline can't prove that on
    // its own (it would read absent whether the mode took and found nothing, or never took at
    // all), so — mirroring `MapViewAstro.test.jsx`'s own proxy — this reads `isAuroraMode` off the
    // dark-sky toggle's visibility gate (`!isAuroraMode && !isAstroMode`), which is a mode question
    // with no dependence on THE_CALENDAR_DAY having a night in progress.
    const rendered = await renderMap({ date: THE_CALENDAR_DAY, onSelectDate: null });
    // The dark-sky toggle lives in `FiltersPopover` now (map-tab-v2-plan.md §3 P7), which mounts
    // its rows only while open — `enterAuroraMode` below rerenders via `autoEventType` rather
    // than through the window control, so it never touches (and so never closes) this popover.
    fireEvent.click(screen.getByTestId('wf-filters-chip'));
    expect(screen.getByTestId('dark-sky-filter-toggle')).toBeInTheDocument();
    await enterAuroraMode(rendered);

    expect(screen.queryByTestId('dark-sky-filter-toggle')).not.toBeInTheDocument();
  });
});

/**
 * The preview fetch is bounded to the served nights (at most the server's four), and only to those the server says
 * have scores, so a long database history can no longer fan a mount out into hundreds of requests.
 */
describe('MapView aurora night — bounding the multi-date preview fetch', () => {
  const HORIZON_DAY = '2026-09-10';
  const HORIZON_TOMORROW = '2026-09-11';
  const UNSCORED_DAY = '2026-09-12';

  beforeEach(() => {
    localStorage.clear();
    mockUseAuth.mockReturnValue({ role: 'ADMIN' });
    aurora.status = { level: 'MODERATE', kpIndex: 5.0, currentNightDate: HORIZON_DAY };
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${HORIZON_DAY}T12:00:00Z`));
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('asks about only the served nights that have aurora scores', async () => {
    getAuroraForecastResults.mockClear();
    const nights = readyNights([
      night(HORIZON_DAY, { aurora: auroraBlock() }),
      night(HORIZON_TOMORROW, { aurora: auroraBlock() }),
      night(UNSCORED_DAY, { aurora: UNSCORED_AURORA }),
      night('2026-09-13'),
    ]);

    await renderMap({
      date: HORIZON_DAY,
      forecastDates: [HORIZON_DAY, HORIZON_TOMORROW],
      locations: makeLocations([HORIZON_DAY, HORIZON_TOMORROW]),
      nights,
    });
    await waitFor(() => expect(getAuroraForecastResults).toHaveBeenCalled());

    const fetchedDates = getAuroraForecastResults.mock.calls.map((args) => args[0]).sort();
    expect(fetchedDates).toEqual([HORIZON_DAY, HORIZON_TOMORROW]);
  });
});

/**
 * The EV-ownership rule's KEPT-LOCAL branch, driven through the REAL Sun / Night switch and
 * `components/map/WindowControl.jsx` rather than the `autoEventType` proxy.
 */
describe('MapView aurora night — the KEPT-LOCAL branch via the real window control (adversarial review, BLOCKING #2)', () => {
  /**
   * A night the parent would refuse: served, but deliberately NOT one of `forecastDates` below. Ahead of the
   * frozen clock, since a night that is over is never served.
   */
  const KEPT_LOCAL_NIGHT = '2026-08-17';
  const START_DATE = THE_CALENDAR_DAY;
  const EXTERNAL_DATE = '2026-08-20';
  /** Unscored, so a results request for a night can only be the on-screen night's own. */
  const NIGHTS = auroraNights([START_DATE, KEPT_LOCAL_NIGHT, EXTERNAL_DATE], { block: UNSCORED_AURORA });

  beforeEach(() => {
    localStorage.clear();
    mockUseAuth.mockReturnValue({ role: 'ADMIN' });
    aurora.status = null;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(SMALL_HOURS));
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  /** Into Night on the start date, then the kept-local night from the list. */
  async function pickKeptLocal(onSelectDate) {
    await switchSequence('night');
    onSelectDate.mockClear();
    const row = await openedWindowRow(`night:${KEPT_LOCAL_NIGHT}`);
    expect(row).toBeTruthy();
    await act(async () => { fireEvent.click(row); });
  }

  it('selects locally (a) never forwards, (b) still fetches that night\'s own content, and (c) a later external date change replaces it cleanly', async () => {
    const onSelectDate = vi.fn();
    getAuroraForecastResults.mockClear();
    const rendered = await renderMap({
      date: START_DATE,
      forecastDates: [START_DATE], // deliberately omits KEPT_LOCAL_NIGHT
      onSelectDate,
      nights: NIGHTS,
      interests: DARK_SKY_READER,
    });

    await pickKeptLocal(onSelectDate);

    // (a) `App`'s `effectiveDate` guard would reject KEPT_LOCAL_NIGHT outright (it is not in
    // `allDates`), so the pane must never even ask.
    expect(onSelectDate).not.toHaveBeenCalled();
    // (b) the night's own content is fetched — proof `nightDate` resolved to the kept-local
    // override rather than staying on the stale `date` prop.
    await waitFor(() => expect(getAuroraForecastResults).toHaveBeenCalledWith(KEPT_LOCAL_NIGHT));

    // (c) an external date change — the parent moving `date` for a reason that has nothing to do
    // with this pane's own row selection (a Coming-up card, another handoff) — must invalidate the
    // kept-local override rather than leaving it stuck forever (adversarial review, BLOCKING #1).
    getAuroraForecastResults.mockClear();
    await rendered.withProps({
      date: EXTERNAL_DATE,
      forecastDates: [EXTERNAL_DATE],
      onSelectDate,
      locations: makeLocations([EXTERNAL_DATE]),
      nights: NIGHTS,
      interests: DARK_SKY_READER,
    });
    await waitFor(() => expect(getAuroraForecastResults).toHaveBeenCalledWith(EXTERNAL_DATE));
  });

  it('keeps a kept-local night when the date moves with no new choice, and drops it at the next choice', async () => {
    const onSelectDate = vi.fn();
    const rendered = await renderMap({
      date: START_DATE, forecastDates: [START_DATE], onSelectDate, dateChoice: 1, nights: NIGHTS,
      interests: DARK_SKY_READER,
    });
    await pickKeptLocal(onSelectDate);

    await rendered.withProps({ date: '2026-08-15', dateChoice: 1, nights: NIGHTS, interests: DARK_SKY_READER });
    expect(screen.getByRole('button', { name: /Monday night/ })).toBeInTheDocument();

    await rendered.withProps({ date: '2026-08-16', dateChoice: 2, nights: NIGHTS, interests: DARK_SKY_READER });
    expect(screen.queryByRole('button', { name: /Monday night/ })).not.toBeInTheDocument();
  });
});

/**
 * The kept-local branch's SECOND trigger — a night row whose date is IN `forecastDates` but whose
 * night `App` would refuse.
 *
 * <p>⚠️ A regression PR #803 introduced and Codex caught: a past date was forwarded, `App`'s never-past
 * clamp refused it, and the row could be selected and went nowhere. `mapEvents.isForwardableRow` reads
 * the same `mapDates.isNightOver` `resolveMapDate` does. The first case computes `App`'s answer IN the test
 * so the premise cannot go stale unnoticed; an ended night is no longer offered at all (D-14).
 */
describe('MapView aurora night — a PAST night row inside the forecast domain (Codex, #803)', () => {
  /** Yesterday relative to the frozen clock, and deliberately a MEMBER of `forecastDates`. */
  const PAST_NIGHT = '2026-08-13';
  const TODAY_DATE = '2026-08-14';
  const FORECAST = [PAST_NIGHT, TODAY_DATE];
  /** The nights the server answers in the small hours: the running one first, ending at dawn. */
  const RUNNING = auroraNights(FORECAST, { currentNightEndsAt: `${TODAY_DATE}T03:00:00Z` });

  beforeEach(() => {
    localStorage.clear();
    mockUseAuth.mockReturnValue({ role: 'ADMIN' });
    aurora.status = null;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY_DATE}T12:00:00Z`));
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  const pickRow = async (id) => {
    const row = await openedWindowRow(id);
    expect(row?.getAttribute('data-ev-id')).toBe(id);
    await act(async () => { fireEvent.click(row); });
  };

  it('FORWARDS the night in progress, as a night — App takes a past date that names one', async () => {
    // 02:00 UK on TODAY_DATE, with PAST_NIGHT the night in progress.
    aurora.status = ACTIVE_STATUS;
    vi.setSystemTime(new Date(SMALL_HOURS));
    const onSelectDate = vi.fn();
    await renderMap({
      date: TODAY_DATE, forecastDates: FORECAST, locations: makeLocations(FORECAST), onSelectDate, nights: RUNNING,
    });
    await switchSequence('night');
    onSelectDate.mockClear();

    await pickRow(`night:${PAST_NIGHT}`);

    // The premise, computed rather than asserted in prose: App's own clamp takes this pair.
    expect(resolveMapDate({
      selectedDate: PAST_NIGHT, selectedIsNight: true, autoDate: null, allDates: FORECAST,
      todayStr: TODAY_DATE, nightDate: PAST_NIGHT,
    })).toBe(PAST_NIGHT);
    expect(onSelectDate).toHaveBeenNthCalledWith(1, PAST_NIGHT, { isNight: true });
  });

  it('does not offer an ENDED night again, even while the held nights still carry it (#803\'s shape)', async () => {
    // The parent holds PAST_NIGHT, and dawn passes before it re-clamps or the nights are asked again.
    aurora.status = ACTIVE_STATUS;
    vi.setSystemTime(new Date(SMALL_HOURS));
    const onSelectDate = vi.fn();
    const rendered = await renderMap({
      date: PAST_NIGHT, forecastDates: FORECAST, locations: makeLocations(FORECAST), onSelectDate, nights: RUNNING,
    });
    await enterAuroraMode(rendered);
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Thursday night');

    aurora.status = { ...ACTIVE_STATUS, currentNightDate: TODAY_DATE };
    vi.setSystemTime(new Date(`${TODAY_DATE}T06:00:00Z`)); // 07:00 BST — past dawn
    await rendered.withProps({ autoEventType: 'AURORA', resizeNonce: 1 });
    onSelectDate.mockClear();

    await act(async () => { fireEvent.click(screen.getByTestId('wf-win-pill')); });

    // Today's night is the only one left to choose, so nothing can hand the ended one to App.
    expect(screen.getAllByTestId('wf-win-row').map((r) => r.getAttribute('data-ev-id')))
      .toEqual([`night:${TODAY_DATE}`]);
    expect(onSelectDate).not.toHaveBeenCalled();
  });

  it('reports night provenance even when the date is UNCHANGED (Codex, #803)', async () => {
    // ⚠️ The common case, and the one the old `row.date !== date` skip silently dropped: the map
    // already sits on today, and the reader goes to TONIGHT. `App` therefore never learned the
    // selection named a night — so at UK midnight `resolveMapDate` saw an unflagged, now-past date
    // and advanced the map to tomorrow, while the night runs on until dawn.
    const onSelectDate = await renderOnOwnNight(TODAY_DATE);

    await switchSequence('night');

    expect(onSelectDate).toHaveBeenCalledWith(TODAY_DATE, { isNight: true });
  });

  it('reports SOLAR provenance on the same date, so the night licence cannot stick', async () => {
    // The other direction: picking a solar row for a date a night row already occupied must clear
    // the flag rather than leave the night's licence attached to a calendar day.
    const onSelectDate = await renderOnOwnNight(TODAY_DATE);
    await switchSequence('night');
    await switchSequence('sun');
    onSelectDate.mockClear();

    await pickRow(`solar:${TODAY_DATE}:SUNSET`);

    expect(onSelectDate).toHaveBeenCalledWith(TODAY_DATE, { isNight: false });
  });

  it('still forwards a night row that is in the domain AND today-forward', async () => {
    // The control: the clause added for the case above must not swallow the ordinary forward.
    const FUTURE_NIGHT = '2026-08-16';
    const onSelectDate = vi.fn();
    await renderMap({
      date: TODAY_DATE,
      forecastDates: [TODAY_DATE, FUTURE_NIGHT],
      locations: makeLocations([TODAY_DATE, FUTURE_NIGHT]),
      onSelectDate,
      nights: auroraNights([TODAY_DATE, FUTURE_NIGHT]),
    });
    await switchSequence('night');
    onSelectDate.mockClear();

    await pickRow(`night:${FUTURE_NIGHT}`);

    expect(onSelectDate).toHaveBeenCalledWith(FUTURE_NIGHT, { isNight: true });
  });
});

describe('MapView aurora night — a night row must not blank the solar windows\' verdicts', () => {
  /**
   * ⚠️ An adversarial review found the verdict's region scope routed through `heatOffered`, which folds in
   * `!isAuroraMode`: a night then emptied the scope and silently deleted the verdict from every SOLAR window.
   * Which regions are in the reader's scope is a fact about geography; it has nothing to do with which layer
   * is painted. The arrows stay inside their sequence, so a night carries no solar tick, and Sun has both
   * again on the way back.
   */
  const NIGHT = THE_CALENDAR_DAY;
  const NEXT_DAY = '2026-08-15';

  beforeEach(() => {
    localStorage.clear();
    mockUseAuth.mockReturnValue({ role: 'ADMIN' });
    aurora.status = null;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(SMALL_HOURS));
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('keeps the solar windows\' stepper ticks across a visit to an aurora night', async () => {
    const region = {
      regionName: 'North East', meanRating: 4.2, displayVerdict: 'WORTH_IT', slots: [{ canopy: false }],
    };
    const days = [THE_CALENDAR_DAY, NEXT_DAY].map((date) => ({
      date,
      eventSummaries: ['SUNRISE', 'SUNSET'].map((targetType) => ({ targetType, regions: [region] })),
    }));

    // A minimal heat prop: the verdict's scope is read off the spot pool, so without one there are
    // no regions in scope and the assertion below would pass for the wrong reason.
    const spots = [{
      id: 1, name: 'Bamburgh', lat: 55.61, lng: -1.71, rid: 'North East', regionName: 'North East',
    }];

    // ⚠️ **`windows` must carry these two, and the first cut of this fixture left it empty.** With
    // no served window the EV list builds both solar rows as D-13 FILLERS, and this test then
    // asserted verdicts on windows the briefing never served — the exact defect the cross-vendor
    // review found on #792 (§4 #38). The test's own claim is sound and unchanged; its fixture was
    // demonstrating the bug it now guards against. Serving them makes the ticks legitimate.
    const windows = [
      [THE_CALENDAR_DAY, 'SUNRISE'], [THE_CALENDAR_DAY, 'SUNSET'], [NEXT_DAY, 'SUNRISE'],
    ].map(([date, targetType]) => ({
      key: `${date}:${targetType}`,
      date,
      targetType,
      label: `${targetType === 'SUNRISE' ? 'Sunrise' : 'Sunset'} ${date}`,
      time: targetType === 'SUNRISE' ? '05:34' : '20:31',
      bestRating: 4,
      conf: 1,
    }));

    await renderMap({
      date: THE_CALENDAR_DAY,
      forecastDates: [THE_CALENDAR_DAY, NEXT_DAY],
      heat: {
        enabled: true, hasHome: true, spots, areaSpots: spots, pointsByKey: new Map(), windows,
      },
      regionVerdictIndex: buildRegionVerdictIndex(days),
      autoEventType: 'SUNSET',
      nights: auroraNights([NIGHT]),
    });
    const ticks = () => screen.getAllByTestId('wf-win-tick');
    expect(ticks()).toHaveLength(2);

    await switchSequence('night');

    // The night itself states no verdict (§6 Q1), and there is no solar neighbour to tick.
    expect(screen.getByTestId('wf-win-pill')).toHaveTextContent('Aurora');
    expect(screen.queryByTestId('wf-win-verdict')).toBeNull();
    expect(screen.queryByTestId('wf-win-tick')).toBeNull();

    await switchSequence('sun');

    // ⚠️ Exactly two, one on EACH stepper: today's sunrise before the sunset, tomorrow's sunrise after it.
    expect(ticks()).toHaveLength(2);
    expect(within(screen.getByTestId('wf-win-prev')).getByTestId('wf-win-tick'))
      .toHaveAttribute('data-tier', 'WORTH_IT');
    expect(within(screen.getByTestId('wf-win-next')).getByTestId('wf-win-tick'))
      .toHaveAttribute('data-tier', 'WORTH_IT');
  });
});

describe('the count of date choices, from App’s date domain through the map pane to the map', () => {
  const day = (n) => `2026-08-${14 + n}`;
  const FAR = day(6);
  const ROSTER = [{
    ...makeLocations([0, 1, 2, 3, 4, 5].map(day))[0], enabled: true,
  }];
  const domainRef = { current: null };
  function App() {
    const dateDomain = useMapDateDomain({ locations: ROSTER, rewind: null, role: 'ADMIN', streamsReady: false });
    domainRef.current = dateDomain;
    return buildMapPane({
      dateDomain, handoffs: {}, forecasts: {}, reader: {}, briefingScores: new Map(), seasonalFeatures: [],
      onOpenSettings: () => {},
    });
  }

  beforeEach(() => {
    localStorage.clear();
    mockUseAuth.mockReturnValue({ role: 'ADMIN' });
    aurora.status = null;
    planBox.nights = auroraNights([day(0), day(1), day(2), day(3), FAR]);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${day(0)}T12:00:00Z`));
  });
  afterEach(() => {
    planBox.nights = undefined;
    vi.useRealTimers();
    localStorage.clear();
  });

  const pick = async (id) => {
    await act(async () => { fireEvent.click(screen.getByTestId('wf-win-pill')); });
    const row = screen.getAllByTestId('wf-win-row').find((r) => r.getAttribute('data-ev-id').includes(id));
    await act(async () => { fireEvent.click(row); });
  };
  const keptShown = () => screen.queryByRole('button', { name: /Thursday night/ });

  it('keeps a kept night through the clock moving the date, and drops it at each later choice', async () => {
    let view;
    await act(async () => { view = render(<App />); });
    await screen.findByTestId('wf-win-pill');
    // A pick the map forwards to App, so its echo comes back first.
    await pick(`${day(1)}:SUNRISE`);
    expect(domainRef.current.effectiveDate).toBe(day(1));
    await switchSequence('night');
    await pick(`night:${FAR}`);
    expect(keptShown()).toBeInTheDocument();

    vi.setSystemTime(new Date(`${day(2)}T00:05:00Z`));
    await act(async () => { view.rerender(<App />); });
    expect(domainRef.current.effectiveDate).not.toBe(day(1));
    expect(keptShown()).toBeInTheDocument();

    for (const chosen of [day(3), day(4)]) {
      await act(async () => { domainRef.current.selectDate(chosen); });
      expect(keptShown()).not.toBeInTheDocument();
      await pick(`night:${FAR}`);
      expect(keptShown()).toBeInTheDocument();
    }
  });
});
