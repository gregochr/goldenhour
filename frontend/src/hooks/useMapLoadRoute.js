import { useEffect, useRef } from 'react';
import { routeWindowStatus } from '../utils/mapRoute.js';
import { loadRouteFocus, loadRouteNote } from '../utils/shellTables.js';

/**
 * The map view at load (`docs/engineering/one-screen-plan.md` D4, D10; `shell-app-split-plan.md` W7c): the page's own
 * `#map/...` address (read once by `App`, which already rewrote the address bar to the bare path). Every device opens
 * on This week; the view opens at load only for an address. Waits for the map pane and the briefing, so the window can
 * be judged. A route names a window and optionally a place: a past or unforecast window opens the view on the map's own
 * window with a one-line note, an unknown or disabled place opens with no focus (Lite is focused like anyone else: the
 * roster is role-free). An address is a request and is always honoured. Its Back layer is activation-gated (the
 * shell's `useBackLayer` call reads `loadTime`), so the first gesture pushes the entry.
 *
 * <p>Called by the shell at the slot of the effect it took, after the layout effects and every other passive effect
 * above it. It carries one effect and the once-only ref, no layout effect and no Back layer of its own.
 *
 * @param {object} inputs
 * @param {?{date: ?string, eventType: ?string, locationId: ?number}} inputs.loadMapRoute the route `App` read at load
 * @param {boolean} inputs.hasMapPane whether the shell was handed a map pane
 * @param {boolean} inputs.loading whether the briefing is still loading
 * @param {?Array<string>} inputs.forecastDates the dates the reader holds a colour forecast for, null while unknown
 * @param {string} inputs.todayStr the UK civil date
 * @param {?Set<string>} inputs.planWindowKeys the `date:TYPE` keys of the windows the week still offers
 * @param {?Array} inputs.locations the roster a route's place is resolved against
 * @param {function} inputs.openMap the one function behind every door onto the map
 * @param {?function} inputs.onLoadMapRouteHandled told once the route has been acted on
 */
export default function useMapLoadRoute({
  loadMapRoute, hasMapPane, loading, forecastDates, todayStr, planWindowKeys, locations, openMap,
  onLoadMapRouteHandled,
}) {
  const loadRouteHandledRef = useRef(false);
  useEffect(() => {
    if (!loadMapRoute || loadRouteHandledRef.current || !hasMapPane || loading) return;
    if (loadMapRoute.date && forecastDates == null) return;
    loadRouteHandledRef.current = true;
    const { date, eventType, locationId } = loadMapRoute;
    const status = routeWindowStatus({ date, eventType }, { todayStr, forecastDates, windowKeys: planWindowKeys });
    const win = date && status === 'ok' ? { date, eventType } : null;
    const place = win && locationId != null && Array.isArray(locations)
      ? locations.find((l) => l?.id === locationId) : null;
    const note = loadRouteNote(status, eventType);
    // Responding to an address that arrives from OUTSIDE this component is the effect's whole purpose, once.
    // A night's address names the night, not a place: the aurora door and the astro night door reopen it.
    const focus = loadRouteFocus(win, place);
    openMap({
      window: win,
      focus,
      loadTime: true,
      note,
    });
    onLoadMapRouteHandled?.();
    // `openMap` is rebuilt every render; the handled ref is the once-only guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadMapRoute, hasMapPane, loading, forecastDates, todayStr, planWindowKeys, locations]);
}
