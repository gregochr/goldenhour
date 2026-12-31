import { useCallback, useEffect, useMemo, useState } from 'react';
import { computeAutoSelection, colourForecastDates } from '../utils/conversions.js';
import { ukDateStr, ukDateStrOffset, nextUkMidnightMs, resolveRunningNight, resolveMapDate } from '../utils/mapDates.js';
import { auroraTabOffered } from '../utils/auroraTab.js';
import { appNow } from '../utils/rewind.js';
import { lastPlanDateStr } from '../utils/comingUpHandoff.js';
import { preloadMapChunk } from '../utils/mapChunk.js';
import { useAuroraStatus } from './useAuroraStatus.js';
import { useClockBoundary } from './useClockBoundary.js';

/**
 * The Map's date domain (shell-app-split-plan.md, step A7): the selection and its two provenance flags, the visible
 * locations, the dates a window can be drawn for, the automatic pick, today and tomorrow, the aurora offer, the map
 * chunk's preload and the date the pane is finally handed. Called once, at the slot of the selection's first state,
 * so every hook and effect in it keeps its place among {@code AppInner}'s; everything that reads one of its values is
 * below that slot.
 *
 * <p>{@code selectDate} is memoised on no dependencies and is the selection's only writer; the memos keep their
 * exact bodies and dependencies; {@code todayStr} and {@code tomorrowStr} (from one clock read), {@code auroraNightStr},
 * {@code auroraTabOn},
 * {@code mapOffered} and {@code effectiveDate} are plain expressions, recomputed every render as before.
 *
 * @param {object} options
 * @param {Array<object>} options.locations every location {@code useForecasts} returned
 * @param {?{focus: ?{date: string}}} options.rewind the admin's rewind, read once per mount for the selection's seed
 * @param {?string} options.role the signed-in reader's role (the aurora offer is never Lite's)
 * @param {boolean} options.streamsReady whether the page has painted and gone idle, so the map chunk can be fetched
 * @returns {{
 *   selectDate: function, dateChoice: number, setServedDates: function, visibleLocations: Array<object>, allDates: string[],
 *   hasForecastData: boolean, autoSelection: ?{date: string, eventType: string}, todayStr: string,
 *   tomorrowStr: string, auroraNightStr: ?string, auroraNightNow: function, auroraTabOn: boolean, mapOffered: boolean, effectiveDate: ?string
 * }} the one writer of the selection, how many times it has been called, the setter the served-dates reporter calls, the enabled locations by name, the
 *   dates that get a window, whether the forecast returned anything for a visible location, the next solar event, the
 *   UK today and tomorrow, the aurora night and whether a real alert offers the map, whether the map is offered at all,
 *   and the date the pane is handed
 */
export function useMapDateDomain({ locations, rewind, role, streamsReady }) {
  // Seeded with the rewind's own window when there is one: the admin rewound to a particular
  // sunrise or sunset, and the map should open on it rather than on the default the clock would
  // pick (which, pre-dawn, is today's SUNSET — `computeAutoSelection` never chooses a sunrise).
  const [selectedDate, setSelectedDate] = useState(rewind?.focus?.date ?? null);
  /**
   * Whether {@code selectedDate} NAMES A NIGHT — the aurora banner's route — rather than a calendar
   * day. Carried beside the date because `resolveMapDate`'s never-past exemption keys on the
   * selection's provenance and must never infer it from the value: in the small hours the night in
   * progress IS yesterday's date, so a stale solar pick from last evening equals it exactly, and
   * matching on value alone let that stale pick hold the map on a day that was over (Codex, #803).
   *
   * ⚠️ Written only through {@code selectDate} below, never with a bare `setSelectedDate`, so the
   * flag cannot drift from the date it describes.
   */
  const [selectedDateIsNight, setSelectedDateIsNight] = useState(false);
  /**
   * Whether {@code selectedDate} NAMES A PAST SOLAR WINDOW — the Map tab's window control stepped
   * back onto a window that has gone (outcome-rating-plan.md §2 #2). The second provenance flag,
   * on exactly the first's terms: {@code resolveMapDate} refuses a date before today, and a flag
   * set by the pick (never inferred from the value) is the only licence, so a stale past pick
   * without it — after a reload, a handoff, any other route to {@code selectDate} — falls through
   * to the today-forward pick as a stale solar date always did.
   */
  const [selectedDateIsPast, setSelectedDateIsPast] = useState(false);
  // How many times something has chosen a date. The date the map is handed also moves on its own (the clamp below, at
  // midnight or a night's end), and only this tells the two apart: every door and pick comes through `selectDate`.
  const [dateChoice, setDateChoice] = useState(0);
  /**
   * The one writer for the trio above. {@code isNight} and {@code isPast} default false, so every
   * route that is not explicitly a night or past selection — a Plan door, a grid cell, the Ask
   * handoff, a night door — gets the safe answer without having to know these rules exist. Only
   * `selectEvRow` and `followWindowRow` (`hooks/useMapWindow.js`) can name a past window.
   */
  const selectDate = useCallback((date, { isNight = false, isPast = false } = {}) => {
    setDateChoice((n) => n + 1);
    setSelectedDate(date);
    setSelectedDateIsNight(isNight);
    setSelectedDateIsPast(isPast);
  }, []);


  const sortedLocations = useMemo(
    () => [...locations].sort((a, b) => a.name.localeCompare(b.name)),
    [locations],
  );
  const visibleLocations = useMemo(
    () => sortedLocations.filter((loc) => loc.enabled !== false),
    [sortedLocations],
  );

  // Today and tomorrow on the UK calendar, which is the one every forecast date on the wire is keyed to. These were
  // UTC (a day behind for an hour after UK midnight under BST), then the browser's own zone (a day out all day for a
  // reader outside the UK). `ukDateStr` records both measurements.
  //
  // One read of the app clock for every date this hook derives, so a render straddling midnight cannot hold D and D+2.
  const now = appNow();
  const todayStr = ukDateStr(now);
  const tomorrowStr = ukDateStrOffset(1, now);

  // All dates with a sunrise or sunset forecast for any visible (enabled) location, sorted — the
  // map's forecast-date domain. ⚠️ Not simply every `forecastsByDate` key: a wildlife hide's hourly
  // comfort rows reach a day further than the colour pipeline evaluates, and a date holding only
  // those would otherwise become a Sunrise/Sunset window nothing rates (`colourForecastDates`).
  //
  // ⚠️ Bounded above at the last day This week shows (T+3, `lastPlanDateStr`, the client mirror of
  // backend `PlanHorizon`): `GET /api/forecast` runs to T+5, but nothing rates T+4 or T+5 (Gate 4 scores
  // to T+3), so those rows would only show star chips over an empty field (whole-day-horizon-plan.md §5).
  // Past dates are kept, exactly as before: past windows and the older-day loader live below today. The
  // date is read from the app clock (Rewind-safe) and is a dependency, so a tab left open across UK
  // midnight widens by itself. Night rows are not built from this list and are untouched.
  //
  // ⚠️ The cut never drops a date the briefing SERVES a window for (`servedDates`, lifted by
  // `AppScreen`'s `ServedDatesReporter`): the server's rendered set is the authority, and a device whose UK date is
  // behind the server's would otherwise list the server's T+3 as a Map row `resolveMapDate` refuses.
  const [servedDates, setServedDates] = useState([]);
  // The template literal tells the React Compiler this is a string nothing later can change; without it the memo
  // below is rejected, because `todayStr` is also handed on further down.
  const lastPlanDate = `${lastPlanDateStr(todayStr)}`;
  const allDates = useMemo(() => {
    const served = new Set(servedDates);
    return colourForecastDates(visibleLocations).filter((d) => d <= lastPlanDate || served.has(d));
  }, [visibleLocations, lastPlanDate, servedDates]);
  // ⚠️ Two different questions, kept apart. `allDates` answers "which dates get a window"; this
  // answers "did `GET /api/forecast` return ANYTHING for a visible location" — what gates the Map
  // tab and the "open the full map" doors. It must not follow `allDates`: a hides-only forecast (a
  // fresh deploy, a colour run that failed) has hourly rows and no sunrise or sunset, and the Map
  // tab would vanish while the data it can draw exists.
  const hasForecastData = useMemo(
    () => visibleLocations.some((loc) => loc.forecastsByDate.size > 0),
    [visibleLocations],
  );

  // Auto-select the next solar event using forecast data + a 30-min afterglow buffer.
  // Returns null when forecast data isn't loaded yet (fallback to default behaviour).
  const autoSelection = useMemo(
    () => visibleLocations.length === 0 ? null : computeAutoSelection(visibleLocations, appNow()),
    [visibleLocations],
  );

  // The night aurora results are stored under, which in the small hours is YESTERDAY's date — a
  // night runs dusk-to-dawn, so it is not a calendar question and the backend answers it. Only the
  // aurora paths in `App` use it; the colour map keeps its calendar default, because at 02:00 a
  // landscape photographer wants today's sunrise, not last night's sunset.
  const { status: auroraStatus } = useAuroraStatus();
  // The night in progress as the served nights know it (every role, so a LITE reader keeps it until dawn), lifted by
  // `AppScreen`'s `RunningNightReporter`; the aurora status answers until then.
  const [servedNight, setServedNight] = useState(null);
  const auroraNightStr = resolveRunningNight(servedNight, auroraStatus);
  // The same answer read when asked: a page waking from sleep can be pressed before anything has rendered it again.
  const auroraNightNow = () => resolveRunningNight(servedNight, auroraStatus);
  // C3 (overlay convergence): a REAL MODERATE/STRONG alert offers the Map tab even with no sunrise or
  // sunset forecast, so the aurora banner's door never has to land on nothing. Never LITE, never a
  // simulation (`utils/auroraTab.js` states why). With forecast data the tab was offered anyway, so
  // this changes nothing for any reader who had one (the pane, and a date that falls through to today, both test `hasForecastData` first).
  const auroraTabOn = auroraTabOffered(auroraStatus, role);
  // The map chunk, fetched once the browser is idle after first paint, for a reader with something to map
  // (one-screen-plan.md D10). The pane itself mounts on the first open of the view; this makes that open instant.
  const mapOffered = hasForecastData || auroraTabOn;
  // The one "the UK day has changed" redraw: `App` calls this hook, so the whole tree names its days again at UK
  // midnight (or on waking past it) without waiting for a poll to bring something new. Inert under Rewind. Down here
  // because a hook between the memos above and their inputs stops the compiler keeping them.
  useClockBoundary(nextUkMidnightMs(now.getTime()));
  // The running night ends at dawn whether or not anything new has arrived.
  useClockBoundary(servedNight?.currentNightEndsAt ? Date.parse(servedNight.currentNightEndsAt) : null);
  // A draw begun just before midnight whose effects run after it leaves the hook above nothing to wait for, so that
  // one draw is asked for again here. It runs only when the drawn day changes, and Rewind's frozen clock never differs.
  const [, setLateDraws] = useState(0);
  useEffect(() => {
    if (ukDateStr() === todayStr) return undefined;
    const timer = setTimeout(() => setLateDraws((n) => n + 1), 0);
    return () => clearTimeout(timer);
  }, [todayStr]);
  useEffect(() => (streamsReady && mapOffered ? preloadMapChunk() : undefined), [streamsReady, mapOffered]);

  // ⚠️ Never a PAST date on ANY branch — `resolveMapDate` owns the whole precedence and records
  // what the old shape cost, the same way `normalizeMapTrigger` owns the handoff branch selection
  // (`openMapTabFromPlan`) rather than sitting inline here. It replaced a three-branch expression whose "not past"
  // rule sat on the LAST branch only, guarded on the other two by a bare `allDates.includes(...)`
  // that a past date passes — and `autoDate` is frozen at mount, so a tab left open across UK
  // midnight took the stale branch every time and never reached the rule.
  //
  // `?? todayStr` only where there is forecast data but no date to window it on (hides-only): the
  // pane still mounts and needs a date, but `allDates` stays empty, so no window row is drawn.
  const effectiveDate = resolveMapDate({
    selectedDate,
    selectedIsNight: selectedDateIsNight,
    selectedIsPast: selectedDateIsPast,
    autoDate: autoSelection?.date ?? null,
    allDates,
    todayStr,
    // The one "past" date an explicit choice may name — see `handleAuroraViewOnMap` in `App`, which
    // sets it deliberately, and `resolveMapDate`'s own note on the regression this prevents.
    nightDate: auroraNightStr,
  }) ?? (hasForecastData ? todayStr : auroraTabOn ? auroraNightStr : null);

  return {
    selectDate, dateChoice, setServedDates, setServedNight, visibleLocations, allDates, hasForecastData, autoSelection, todayStr, tomorrowStr,
    auroraNightStr, auroraNightNow, auroraTabOn, mapOffered, effectiveDate,
  };
}
