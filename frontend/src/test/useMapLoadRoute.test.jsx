import {
  describe, it, expect, vi, beforeEach,
} from 'vitest';
import { renderHook } from '@testing-library/react';
import useMapLoadRoute from '../hooks/useMapLoadRoute.js';

/**
 * The load-time `#map` route (shell-app-split-plan.md W7c): once the pane, the briefing and the forecast dates are in,
 * the address is judged against the week and handed to `openMap` exactly once. `routeWindowStatus` and the focus and
 * note tables are real, so what reaches `openMap` is the real request.
 */
const TODAY = '2026-10-05';
const WHITBY = { id: 11, name: 'Whitby' };
const STAITHES = { id: 12, name: 'Staithes' };

/** One identity per input, so a re-render changes only the dep a test changes. */
const ROUTE = { date: TODAY, eventType: 'SUNSET', locationId: 11 };
const FORECAST = [TODAY];
const KEYS = new Set([`${TODAY}:SUNSET`]);
const ROSTER = [WHITBY, STAITHES];

/** What `openMap` is handed when the window is dropped: no window, no place, and the note (or none). */
const noWindow = (note = null) => ({
  window: null, focus: null, loadTime: true, note,
});

/** What `openMap` is handed for the sunset window, with and without Whitby in focus. */
const WHITBY_SUNSET = {
  window: { date: TODAY, eventType: 'SUNSET' },
  focus: { kind: 'location', id: 11, name: 'Whitby' },
  loadTime: true,
  note: null,
};
const SUNSET_NO_PLACE = { ...WHITBY_SUNSET, focus: null };

let openMap;
let handled;

const inputs = (extra = {}) => ({
  loadMapRoute: ROUTE,
  hasMapPane: true,
  loading: false,
  forecastDates: FORECAST,
  todayStr: TODAY,
  planWindowKeys: KEYS,
  locations: ROSTER,
  openMap,
  onLoadMapRouteHandled: handled,
  ...extra,
});

const mount = (extra = {}) => renderHook((props) => useMapLoadRoute(props), { initialProps: inputs(extra) });

beforeEach(() => {
  openMap = vi.fn();
  handled = vi.fn();
});

describe('useMapLoadRoute: what it opens', () => {
  it('opens the named window focused on the named place, with no note', () => {
    mount();
    expect(openMap).toHaveBeenCalledExactlyOnceWith(WHITBY_SUNSET);
  });

  it('opens a window that has passed on no window, with the note', () => {
    mount({ loadMapRoute: { date: '2026-10-03', eventType: 'SUNRISE', locationId: 11 } });
    expect(openMap).toHaveBeenCalledExactlyOnceWith(noWindow('That sunrise has passed'));
  });

  it('opens a date the forecast does not cover on no window, with the note', () => {
    mount({ loadMapRoute: { date: '2026-10-12', eventType: 'SUNSET', locationId: 11 } });
    expect(openMap).toHaveBeenCalledExactlyOnceWith(noWindow('Not forecast yet'));
  });

  it('judges today\'s window that the week no longer offers as passed', () => {
    mount({ planWindowKeys: new Set([`${TODAY}:SUNRISE`]) });
    expect(openMap).toHaveBeenCalledExactlyOnceWith(noWindow('That sunset has passed'));
  });

  it('opens a night on the night door, not on a place', () => {
    mount({ loadMapRoute: { date: TODAY, eventType: 'AURORA', locationId: 11 } });
    expect(openMap).toHaveBeenCalledExactlyOnceWith({
      window: { date: TODAY, eventType: 'AURORA' }, focus: { kind: 'aurora' }, loadTime: true, note: null,
    });
  });

  it('opens the window with no focus for a place the roster does not hold', () => {
    mount({ loadMapRoute: { date: TODAY, eventType: 'SUNSET', locationId: 999 } });
    expect(openMap).toHaveBeenCalledExactlyOnceWith(SUNSET_NO_PLACE);
  });

  it('opens the window with no focus for an address that names no place', () => {
    mount({ loadMapRoute: { date: TODAY, eventType: 'SUNSET', locationId: null } });
    expect(openMap).toHaveBeenCalledExactlyOnceWith(SUNSET_NO_PLACE);
  });

  it('does not look a place up for an address that names none, even when the roster holds a place with no id', () => {
    mount({
      loadMapRoute: { date: TODAY, eventType: 'SUNSET', locationId: null },
      locations: [{ id: null, name: 'Orphan' }, WHITBY],
    });
    expect(openMap).toHaveBeenCalledExactlyOnceWith(SUNSET_NO_PLACE);
  });

  it('finds the place for a place id of zero', () => {
    mount({
      loadMapRoute: { date: TODAY, eventType: 'SUNSET', locationId: 0 },
      locations: [{ id: 0, name: 'Origin' }],
    });
    expect(openMap).toHaveBeenCalledExactlyOnceWith({
      window: { date: TODAY, eventType: 'SUNSET' },
      focus: { kind: 'location', id: 0, name: 'Origin' },
      loadTime: true,
      note: null,
    });
  });

  it('opens with no focus when the roster is not an array', () => {
    mount({ locations: null });
    expect(openMap).toHaveBeenCalledExactlyOnceWith(SUNSET_NO_PLACE);
  });

  it('tolerates a roster with a null entry in it', () => {
    mount({ locations: [null, WHITBY] });
    expect(openMap).toHaveBeenCalledExactlyOnceWith(WHITBY_SUNSET);
  });

  it('opens the bare route on no window and no note', () => {
    mount({ loadMapRoute: { date: null, eventType: null, locationId: null }, forecastDates: null });
    expect(openMap).toHaveBeenCalledExactlyOnceWith(noWindow());
  });

  it('takes a date with no event type as a window of that date, judged ok', () => {
    mount({ loadMapRoute: { date: TODAY, eventType: null, locationId: 11 } });
    expect(openMap).toHaveBeenCalledExactlyOnceWith({
      window: { date: TODAY, eventType: null },
      focus: { kind: 'location', id: 11, name: 'Whitby' },
      loadTime: true,
      note: null,
    });
  });

  it('tells the shell the route is handled, once, after opening', () => {
    const order = [];
    openMap.mockImplementation(() => order.push('open'));
    handled.mockImplementation(() => order.push('handled'));
    mount();
    expect(order).toEqual(['open', 'handled']);
  });

  it('opens without an onLoadMapRouteHandled', () => {
    mount({ onLoadMapRouteHandled: null });
    expect(openMap).toHaveBeenCalledTimes(1);
  });
});

describe('useMapLoadRoute: when it waits', () => {
  it('does nothing without a route', () => {
    mount({ loadMapRoute: null });
    expect(openMap).not.toHaveBeenCalled();
    expect(handled).not.toHaveBeenCalled();
  });

  it('waits for the map pane', () => {
    const { rerender } = mount({ hasMapPane: false });
    expect(openMap).not.toHaveBeenCalled();
    rerender(inputs({ hasMapPane: true }));
    expect(openMap).toHaveBeenCalledTimes(1);
  });

  it('waits for the briefing to load', () => {
    const { rerender } = mount({ loading: true });
    expect(openMap).not.toHaveBeenCalled();
    rerender(inputs({ loading: false }));
    expect(openMap).toHaveBeenCalledTimes(1);
  });

  it('waits for the forecast dates when the route names a date', () => {
    const { rerender } = mount({ forecastDates: null });
    expect(openMap).not.toHaveBeenCalled();
    rerender(inputs({ forecastDates: [TODAY] }));
    expect(openMap).toHaveBeenCalledTimes(1);
  });

  it('does not wait for the forecast dates when the route names no date', () => {
    mount({ loadMapRoute: { date: null, eventType: null, locationId: null }, forecastDates: null });
    expect(openMap).toHaveBeenCalledTimes(1);
  });

  it('opens when a route arrives after the first render', () => {
    const { rerender } = mount({ loadMapRoute: null });
    rerender(inputs());
    expect(openMap).toHaveBeenCalledTimes(1);
  });
});

describe('useMapLoadRoute: acting once', () => {
  it('opens once however many inputs change afterwards', () => {
    const { rerender } = mount();
    rerender(inputs({ locations: [WHITBY], todayStr: '2026-10-06', planWindowKeys: new Set() }));
    rerender(inputs({ forecastDates: [TODAY, '2026-10-06'], loading: true }));
    rerender(inputs({ loadMapRoute: { date: TODAY, eventType: 'SUNRISE', locationId: null } }));
    expect(openMap).toHaveBeenCalledTimes(1);
    expect(handled).toHaveBeenCalledTimes(1);
  });

  it('does not open again when only openMap is replaced by a new function', () => {
    const { rerender } = mount();
    rerender(inputs({ openMap: vi.fn() }));
    expect(openMap).toHaveBeenCalledTimes(1);
  });

  it('judges the route against the inputs of the render that opens it', () => {
    const later = vi.fn();
    const { rerender } = mount({ loading: true });
    rerender(inputs({ loading: false, openMap: later, locations: [STAITHES, WHITBY] }));
    expect(later).toHaveBeenCalledExactlyOnceWith(WHITBY_SUNSET);
    expect(openMap).not.toHaveBeenCalled();
  });
});
