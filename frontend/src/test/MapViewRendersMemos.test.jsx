/**
 * MapView's render economy (performance-review-2026-10 P4d, P4e).
 *
 * <p>P4d: a pan that changes nothing the tide readers derive from the viewport does not re-render
 * `MapView`; a pan that does (the phone cue gate, the strip's in-view set) still does, and the pulse's
 * null-then-first-report seed is intact. P4e: `mapEvents`/`evVerdicts` keep their identity across
 * renders with identical inputs, and the clock is an input, so an elapsed window retires on the next
 * render.
 *
 * <p>Harness copied from `MapViewMobileTideRule.test.jsx`; `MapLabels` counts MapView renders and
 * `WindowControl` hands back the `events`/`verdicts` props the memos produce.
 */
import React from 'react';
import {
  phoneState, resetPhoneState, mountsOf, reportBounds, tidalLocation, tideHeatProp, TIDE_DAYS,
  TODAY, SPOT, IN_VIEW_BOUNDS, AWAY_BOUNDS,
} from './mapViewPhoneMocks.jsx';
import {
  describe, it, expect, vi, beforeEach, afterEach,
} from 'vitest';
import { act, screen } from '@testing-library/react';
import { buildRegionVerdictIndex } from '../utils/mapVerdict.js';
import { setRewind } from '../utils/rewind.js';
import { tideIndexOf } from './tideFactsFixture.js';
import { getAstroAvailableDates, getAstroConditions } from '../api/astroApi.js';
import { getAuroraForecastAvailableDates } from '../api/auroraApi.js';

vi.mock('../components/map/MapPeekTideSection.jsx', () => ({ default: () => <div data-testid="mock-tide-section" /> }));
// The gate's own claim, surfaced directly: `spot.tideTier`, never a stub's own guess at one.
const counters = { labels: 0, events: [], verdicts: [] };
vi.mock('../components/map/WindowControl.jsx', () => ({
  default: (props) => {
    counters.events.push(props.events);
    counters.verdicts.push(props.verdicts);
    return <div data-testid="probe-window-control" />;
  },
}));
vi.mock('../components/map/MapLabels.jsx', () => ({
  default: (props) => {
    counters.labels += 1;
    return (
      <div data-testid="probe-labels">
        {(props.spots || []).map((s) => (
          <div key={s.name} data-testid="probe-spot" data-tide={s.tideTier ?? undefined}>{s.name}</div>
        ))}
      </div>
    );
  },
}));
vi.mock('../components/BottomSheet.jsx', () => ({ default: () => null }));

import MapView from '../components/MapView.jsx';

/** Props App holds stable between renders; fresh ones per render would defeat any memo. */
const STABLE = {
  locations: [tidalLocation()],
  verdictIndex: buildRegionVerdictIndex(TIDE_DAYS),
  tideIndex: tideIndexOf(TIDE_DAYS),
};

function mapElement(props = {}) {
  return (
    <MapView
      locations={STABLE.locations}
      date={TODAY}
      autoEventType="SUNSET"
      heat={tideHeatProp()}
      regionVerdictIndex={STABLE.verdictIndex}
      tideAlignmentIndex={STABLE.tideIndex}
      {...props}
    />
  );
}

const { renderMap, rerenderMap } = mountsOf(mapElement);

beforeEach(() => {
  resetPhoneState({ isMobile: true, bounds: IN_VIEW_BOUNDS });
  counters.labels = 0;
  counters.events = [];
  counters.verdicts = [];
  localStorage.clear();
});
afterEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});

/** A different viewport object that answers every `contains` the same way as IN_VIEW_BOUNDS. */
const ALSO_IN_VIEW_BOUNDS = { pad: () => ({ contains: () => true }) };

describe('P4d: a pan that changes nothing derived does not re-render MapView', () => {
  it('a moveend with a new bounds object but the same in-view answer renders nothing', async () => {
    await renderMap({ mapTideMode: 'auto' });
    const before = counters.labels;
    await reportBounds(ALSO_IN_VIEW_BOUNDS);
    await reportBounds({ pad: () => ({ contains: () => true }) });
    expect(counters.labels).toBe(before);
  });

  it('a phone pan inland (no coastal place in view) turns the tide cues off, and back on', async () => {
    await renderMap({ mapTideMode: 'auto' });
    expect(screen.getByTestId('probe-spot')).toHaveAttribute('data-tide', 'match');
    const before = counters.labels;
    await reportBounds(AWAY_BOUNDS);
    expect(counters.labels).toBeGreaterThan(before);
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
    expect(screen.getByTestId('probe-spot')).not.toHaveAttribute('data-tide');
    await reportBounds(IN_VIEW_BOUNDS);
    expect(screen.getByTestId('probe-spot')).toHaveAttribute('data-tide', 'match');
  });

  it('a render for another reason after a skipped pan reads the latest bounds', async () => {
    const result = await renderMap({ mapTideMode: 'auto' });
    await reportBounds(ALSO_IN_VIEW_BOUNDS);
    await rerenderMap(result, { mapTideMode: 'off' });
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
    await rerenderMap(result, { mapTideMode: 'auto' });
    expect(screen.getByTestId('wf-map-peek-btn-tide')).toBeInTheDocument();
  });

  it('desktop: a same-answer pan renders nothing, and chips keep their tide tier whatever the viewport', async () => {
    phoneState.isMobile = false;
    await renderMap({ mapTideMode: 'auto' });
    const before = counters.labels;
    await reportBounds(ALSO_IN_VIEW_BOUNDS);
    expect(counters.labels).toBe(before);
    await reportBounds(AWAY_BOUNDS);
    expect(screen.getByTestId('probe-spot')).toHaveAttribute('data-tide', 'match');
  });

  it('a pool change and a synchronous refit report in the same commit is judged against the NEW pools', async () => {
    // The scope switch: the pool changes AND the map refits (a `moveend` from a child passive effect,
    // which the mock reproduces by re-reporting `getBounds()` on every render). The old viewport covered
    // the place; the refit one does not, and the place has moved out of it as the pool changed.
    const NORTH_ONLY = { pad: () => ({ contains: ([lat]) => lat >= 55 }) };
    const result = await renderMap({ mapTideMode: 'auto' });
    expect(screen.getByTestId('wf-map-peek-btn-tide')).toBeInTheDocument();
    phoneState.bounds = NORTH_ONLY;
    const moved = [{ ...tidalLocation(), lat: 50 }];
    await rerenderMap(result, { mapTideMode: 'auto', locations: moved });
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
    expect(screen.getByTestId('probe-spot')).not.toHaveAttribute('data-tide');
  });

  it('the peek seed still fires on the first report: no pulse then, one on a later false to true', async () => {
    await renderMap({ mapTideMode: 'auto' });
    expect(screen.getByTestId('wf-map-peek-btn-tide').className).not.toContain('wf-map-peek-btn-pulse');
    await reportBounds(ALSO_IN_VIEW_BOUNDS);
    expect(screen.getByTestId('wf-map-peek-btn-tide').className).not.toContain('wf-map-peek-btn-pulse');
    await reportBounds(AWAY_BOUNDS);
    expect(screen.queryByTestId('wf-map-peek-btn-tide')).not.toBeInTheDocument();
    await reportBounds(IN_VIEW_BOUNDS);
    expect(screen.getByTestId('wf-map-peek-btn-tide').className).toContain('wf-map-peek-btn-pulse');
  });
});

describe('P4e: the event memos hit, and time is an input', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function latest(list) {
    return list[list.length - 1];
  }

  it('identical props keep Object.is on mapEvents and evVerdicts across re-renders', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${TODAY}T07:00:00Z`));
    const heat = tideHeatProp();
    const result = await renderMap({ heat });
    const events1 = latest(counters.events);
    const verdicts1 = latest(counters.verdicts);
    expect(events1.length).toBeGreaterThan(0);
    const rendersBefore = counters.events.length;
    await rerenderMap(result, { heat });
    await reportBounds(AWAY_BOUNDS);
    expect(counters.events.length).toBeGreaterThan(rendersBefore);
    expect(Object.is(latest(counters.events), events1)).toBe(true);
    expect(Object.is(latest(counters.verdicts), verdicts1)).toBe(true);
  });

  /**
   * The other half of the test above: each input of the event list, changed on its own, reaches the rows. An input the
   * list forgot would leave the reader on the rows of the poll, the fetch or the day before.
   */
  describe('the event list takes up a changed input', () => {
    afterEach(() => {
      getAstroAvailableDates.mockReset().mockResolvedValue([]);
      getAstroConditions.mockReset().mockResolvedValue([]);
    });

    const TOMORROW = '2026-01-16';
    const rows = () => JSON.stringify(latest(counters.events));
    // The FIRST render after a change, not the last: a later render may rebuild the list for its own reasons and hide
    // that the change's own render showed the old rows.
    const firstSince = (renders) => JSON.stringify(counters.events[renders]);
    // The view is memoised: a prop the list does not read, new each time, is what makes it render again.
    const anotherRender = () => ({ onOpenList: () => true });
    const atSeven = () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(`${TODAY}T07:00:00Z`));
    };
    const laterWindow = {
      key: `${TOMORROW}:SUNSET`, date: TOMORROW, targetType: 'SUNSET', label: 'Tomorrow', time: '16:14', bestRating: 5, conf: 1,
    };

    it.each([
      ['a poll serves another window', (p) => ({ heat: { ...p.heat, windows: [...p.heat.windows, laterWindow] } })],
      ['a forecast date is added', () => ({ forecastDates: [TODAY, TOMORROW, '2026-01-17'] })],
      // Tomorrow's sunrise has no served window of its own, so it is a filler row, and a filler borrows its tide.
      ['a tide is lent to a filler row', (p) => ({
        heat: { ...p.heat, tideByWindow: new Map([[`${TOMORROW}:SUNRISE`, { tide: { state: 'HIGH' }, eventTime: `${TOMORROW}T08:23:00`, time: '08:23' }]]) },
      })],
      ['a big-seas day arrives', () => ({
        bigSeas: [{ date: TODAY, alignedEvent: 'SUNSET', windowEnd: `${TODAY}T23:00:00` }],
      })],
    ])('when %s', async (_how, change) => {
      atSeven();
      const props = { heat: tideHeatProp(), forecastDates: [TODAY, TOMORROW] };
      const result = await renderMap(props);
      const before = rows();
      const renders = counters.events.length;

      await rerenderMap(result, { ...props, ...change(props) });

      expect(firstSince(renders)).not.toBe(before);
    });

    // A morning with no served window of its own has no row once it has passed, until its past window arrives.
    it('when the past window of a passed morning arrives', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(`${TODAY}T10:00:00Z`));
      const heat = tideHeatProp();
      heat.windows = heat.windows.filter((w) => w.targetType === 'SUNSET');
      const props = { heat, forecastDates: [TODAY] };
      const result = await renderMap(props);
      const before = rows();
      const renders = counters.events.length;

      await rerenderMap(result, {
        ...props, pastSolarWindows: [{ date: TODAY, targetType: 'SUNRISE', earliestEventTime: `${TODAY}T08:24:00` }],
      });

      expect(firstSince(renders)).not.toBe(before);
    });

    it('when a night that has ended stops being the one on screen', async () => {
      atSeven();
      getAstroAvailableDates.mockResolvedValue(['2026-01-14']);
      getAstroConditions.mockResolvedValue([{ locationName: SPOT.name, stars: 4 }]);
      phoneState.auroraStatus = { currentNightDate: '2026-01-14' };
      const props = {
        heat: tideHeatProp(), forecastDates: ['2026-01-14', TODAY], date: '2026-01-14', autoEventType: 'ASTRO',
      };
      const result = await renderMap(props);
      // The night ends while the reader is on it: its row stays, so the pill still has something to name.
      phoneState.auroraStatus = { currentNightDate: TODAY };
      await rerenderMap(result, { ...props, ...anotherRender() });
      const onScreen = rows();
      const renders = counters.events.length;

      await rerenderMap(result, { ...props, date: TODAY, autoEventType: 'SUNSET' });

      expect(onScreen).toContain('astro:2026-01-14');
      expect(firstSince(renders)).not.toContain('astro:2026-01-14');
    });

    it('when the day has turned by the next render, with no timer run', async () => {
      atSeven();
      // The served night is held still, so the civil date is the only thing that moves.
      phoneState.auroraStatus = { currentNightDate: TODAY };
      const props = { heat: tideHeatProp(), forecastDates: [TODAY, TOMORROW] };
      const result = await renderMap(props);
      const before = rows();
      vi.setSystemTime(new Date(`${TOMORROW}T07:00:00Z`));

      const renders = counters.events.length;

      await rerenderMap(result, { ...props, ...anotherRender() });

      expect(firstSince(renders)).not.toBe(before);
    });

    it('when the served current night moves on', async () => {
      atSeven();
      const props = { heat: tideHeatProp(), forecastDates: [TODAY] };
      getAstroAvailableDates.mockResolvedValue(['2026-01-14']);
      getAstroConditions.mockResolvedValue([{ locationName: SPOT.name, stars: 4 }]);
      phoneState.auroraStatus = { currentNightDate: '2026-01-14' };
      const result = await renderMap(props);
      const before = rows();
      phoneState.auroraStatus = { currentNightDate: TODAY };

      const renders = counters.events.length;

      await rerenderMap(result, { ...props, ...anotherRender() });

      expect(firstSince(renders)).not.toBe(before);
    });

    it('when a night\'s astro dates and then its conditions land', async () => {
      atSeven();
      let landDates;
      let landConditions;
      getAstroAvailableDates.mockReset().mockReturnValue(new Promise((resolve) => { landDates = resolve; }));
      getAstroConditions.mockReset().mockReturnValue(new Promise((resolve) => { landConditions = resolve; }));
      await renderMap({ heat: tideHeatProp(), forecastDates: [TODAY] });
      const before = rows();
      const undated = counters.events.length;

      await act(async () => { landDates([TODAY]); });
      const dated = rows();
      const firstDated = firstSince(undated);
      const unrated = counters.events.length;
      await act(async () => { landConditions([{ locationName: SPOT.name, stars: 4 }]); });

      expect(firstDated).not.toBe(before);
      expect(firstSince(unrated)).not.toBe(dated);
    });

    it('when the aurora dates land', async () => {
      atSeven();
      let land;
      getAuroraForecastAvailableDates.mockReturnValueOnce(new Promise((resolve) => { land = resolve; }));
      await renderMap({ heat: tideHeatProp(), forecastDates: [TODAY] });
      const before = rows();
      const renders = counters.events.length;

      await act(async () => { land([TODAY]); });

      expect(firstSince(renders)).not.toBe(before);
    });
  });

  describe('the pastness tick', () => {
    // The 08:24 sunrise is over by the afterglow rule at 08:54:00. No served sunrise window; a past
    // window entry for it, so the row exists only once the elapsed test is true.
    const BOUNDARY = `${TODAY}T08:54:00Z`;
    const PAST = [{ date: TODAY, targetType: 'SUNRISE', earliestEventTime: `${TODAY}T08:24:00` }];
    const DATES = [TODAY];

    function propsNoSunrise() {
      const heat = tideHeatProp();
      heat.windows = heat.windows.filter((w) => w.targetType === 'SUNSET');
      return { heat, pastSolarWindows: PAST, forecastDates: DATES };
    }

    function sunriseRow() {
      return latest(counters.events).find((r) => r.eventType === 'SUNRISE' && r.date === TODAY);
    }

    function useClock(iso) {
      vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      vi.setSystemTime(new Date(iso));
    }

    it('rows flip to past exactly when the timer fires: same object just before, rebuilt just after', async () => {
      useClock(`${TODAY}T08:30:00Z`);
      const props = propsNoSunrise();
      await renderMap(props);
      const before = latest(counters.events);
      expect(sunriseRow()?.past).not.toBe(true);

      await act(async () => { vi.advanceTimersByTime(Date.parse(BOUNDARY) - Date.now() - 1000); });
      await reportBounds(AWAY_BOUNDS); // a render with identical inputs
      expect(Object.is(latest(counters.events), before)).toBe(true);
      expect(sunriseRow()?.past).not.toBe(true);

      await act(async () => { vi.advanceTimersByTime(1000 + 100); });
      expect(Object.is(latest(counters.events), before)).toBe(false);
      expect(sunriseRow()?.past).toBe(true);
    });

    it('a lent tide\'s own instant is a boundary: the list is rebuilt when it passes', async () => {
      useClock(`${TODAY}T08:30:00Z`);
      const heat = { ...tideHeatProp(), tideByWindow: new Map([[`${TODAY}:SUNRISE`, { eventTime: PAST[0].earliestEventTime }]]) };
      await renderMap({ heat, forecastDates: DATES });
      const before = latest(counters.events);

      await act(async () => { vi.advanceTimersByTime(Date.parse(BOUNDARY) - Date.now() + 100); });

      expect(Object.is(latest(counters.events), before)).toBe(false);
    });

    it('renders between boundaries keep Object.is however much time passes', async () => {
      useClock(`${TODAY}T08:30:00Z`);
      await renderMap(propsNoSunrise());
      const before = latest(counters.events);
      await act(async () => { vi.advanceTimersByTime(10 * 60 * 1000); });
      await reportBounds(AWAY_BOUNDS);
      await reportBounds(IN_VIEW_BOUNDS);
      expect(Object.is(latest(counters.events), before)).toBe(true);
    });

    it('a 24-minute gap is waited out in 30-second slices (no bump), the last one landing on the boundary', async () => {
      useClock(`${TODAY}T08:30:00Z`);
      const setSpy = vi.spyOn(globalThis, 'setTimeout');
      await renderMap(propsNoSunrise());
      const before = latest(counters.events);
      const slice = setSpy.mock.calls.filter((c) => c[1] === 30000);
      expect(slice.length).toBeGreaterThan(0);
      await act(async () => { vi.advanceTimersByTime(20 * 60 * 1000); });
      await reportBounds(AWAY_BOUNDS);
      expect(Object.is(latest(counters.events), before)).toBe(true);
      // The final slice is the remainder, not a full 30 s: the flip lands on boundary + 50 ms.
      await act(async () => { vi.advanceTimersByTime(4 * 60 * 1000 - 1000); });
      expect(sunriseRow()?.past).not.toBe(true);
      await act(async () => { vi.advanceTimersByTime(1100); });
      expect(sunriseRow()?.past).toBe(true);
    });

    it('a simulated sleep (clock jumps past the boundary, no timer fired) flips on the next slice', async () => {
      useClock(`${TODAY}T08:30:00Z`);
      await renderMap(propsNoSunrise());
      expect(sunriseRow()?.past).not.toBe(true);
      vi.setSystemTime(new Date(`${TODAY}T09:30:00Z`));
      await act(async () => { vi.advanceTimersByTime(30000); });
      expect(sunriseRow()?.past).toBe(true);
    });

    it('a tab becoming visible after the boundary flips at once', async () => {
      useClock(`${TODAY}T08:30:00Z`);
      await renderMap(propsNoSunrise());
      vi.setSystemTime(new Date(`${TODAY}T09:30:00Z`));
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
      try {
        await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
        expect(sunriseRow()?.past).toBe(true);
      } finally {
        delete document.visibilityState;
      }
    });

    it('clears its timers on unmount', async () => {
      useClock(`${TODAY}T08:30:00Z`);
      const idle = vi.getTimerCount();
      const result = await renderMap(propsNoSunrise());
      result.unmount();
      await act(async () => { vi.advanceTimersByTime(60 * 60 * 1000); });
      expect(vi.getTimerCount()).toBeLessThanOrEqual(idle);
    });

    it('arms no pastness timer while a Rewind is set', async () => {
      useClock(`${TODAY}T08:30:00Z`);
      setRewind(`${TODAY}T08:30:00Z`);
      try {
        const setSpy = vi.spyOn(globalThis, 'setTimeout');
        await renderMap(propsNoSunrise());
        await act(async () => { vi.advanceTimersByTime(60 * 60 * 1000); });
        // The frozen clock never reaches the 08:54 boundary, so the row never flips.
        expect(sunriseRow()?.past).not.toBe(true);
        expect(setSpy.mock.calls.some((c) => c[1] === 30000)).toBe(false);
      } finally {
        setRewind(null);
      }
    });
  });
});

