import { useMemo } from 'react';
import { scopePoolWithinReach } from '../../utils/mapReach.js';
import { regionNamesOf } from '../../utils/mapVerdict.js';
import { auroraTabOffered } from '../../utils/auroraTab.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapNightRows({ nightOut, nightRunsOut, props, ratingsOut, reachOut, role, scopeOut }) {
  const {
    auroraAvailableDates, auroraDatesLoaded, auroraNight, auroraScores, auroraStatus, storedAuroraAnswer,
  } = nightOut;
  const { auroraResultsByDate } = nightRunsOut;
  const { driveTierMeasured, reachEntryFor } = reachOut;
  const { heat, locations, origin, reachScope } = props;
  const { heatArea } = scopeOut;
  const { verdictScopePool } = ratingsOut;
  /**
   * The scope pool narrowed to the places inside the active drive tier (reach-scoped-card-plan R3), or the pool itself
   * when the pill is not reach-scoped. The ONE population the scoped pill's tally, its rated count and its region
   * names describe: the Plan's own gate over the scope segment's pool, so "WORTH IT · Lakes +1" and "· 3 rated"
   * are about the same places the tier answer was computed for.
   */
  // Away, the server's answer is the ORIGIN region's alone (reach-scoped-card-plan D3: an away card never re-ranks other
  // regions). It is therefore true of the Map only while the scope is that region (My area); at Everywhere it would say
  // "Poor · The Peak · within 2h30" over a field that draws and counts the neighbouring regions too. So away at
  // Everywhere the pill keeps the served verdict, with no scope words. Home is unaffected.
  const reachActive = reachScope != null && (origin == null || (heatArea && Boolean(heat?.hasHome)));
  const reachPool = useMemo(() => {
    if (!reachActive) return verdictScopePool;
    // Away, narrowed to the origin region itself: the base-to-everywhere drive map reaches into neighbours.
    const own = origin ? verdictScopePool.filter((spot) => spot?.regionName === origin.name) : verdictScopePool;
    return scopePoolWithinReach(own, reachEntryFor, reachScope.tierMinutes, driveTierMeasured);
  }, [reachActive, reachScope, origin, verdictScopePool, reachEntryFor, driveTierMeasured]);
  /** The regions in scope AND in reach, which the scoped pill's tally counts (its {@code scopedRegionCount}). */
  const reachRegionsInScope = useMemo(() => regionNamesOf(reachPool), [reachPool]);
  /** The reach answer {@code buildEvVerdicts} reads, or null when the pill is not reach-scoped. */
  const reachVerdictSource = useMemo(
    () => (reachActive ? { ...reachScope, regionsInScope: reachRegionsInScope } : null),
    [reachActive, reachScope, reachRegionsInScope],
  );

  // ⚠️ The LIVE night's row (overlay convergence C3). The window control's night rows come from STORED
  // results only (D-14), so a real alert whose scoring run has not stored anything yet had a live field
  // and no row to select it by — and on a map with no sunrise or sunset forecast, no row at all. A real
  // MODERATE/STRONG alert (`auroraTabOffered`: PRO/ADMIN only, never a simulation, never past its night's
  // end) therefore adds the night in progress when no stored result names it, its rows the live
  // `auroraScores`, so `bestOfNight` states the same best the field paints. It waits for the stored-dates
  // list to have ANSWERED (`auroraDatesLoaded`): that list starts empty, and offering the live row before
  // it lands would flash a row for a night that then turns out to have a stored one. A night with stored
  // results is left exactly as it was (the stored row wins and nothing here touches it), and with no live
  // alert the inputs below are the original arrays, so a solar window's row is built from the same values
  // it always was. ⚠️ A live night that later gains a stored run is not converted mid-session: the dates
  // list is read once per role (accepted limit).
  const realAlert = auroraTabOffered(auroraStatus, role);
  const liveNightOffered = realAlert && auroraDatesLoaded && !auroraAvailableDates.includes(auroraNight);
  const liveNightRows = useMemo(() => (liveNightOffered
    ? Object.values(auroraScores).map((score) => ({
      locationName: score?.location?.name, stars: score?.stars, nightStart: null,
    }))
    : null), [liveNightOffered, auroraScores]);
  // A night that HAS a stored run but sits outside the preview (a map with no solar dates has an empty
  // horizon, so the preview asks about nothing) takes its row from the answer the selected-night fetch
  // already holds, once that has landed, so its one row states the best the field paints rather than "—".
  // Only on a real alert, only for the night in progress, only when the preview has not answered it.
  const storedNightRows = useMemo(() => (realAlert
    && auroraAvailableDates.includes(auroraNight) && !auroraResultsByDate.has(auroraNight)
    && storedAuroraAnswer?.night === auroraNight
    ? Object.values(storedAuroraAnswer.byName) : null),
  [realAlert, auroraAvailableDates, auroraNight, auroraResultsByDate, storedAuroraAnswer]);
  // The map the window control, the Regions jump list and the callout's every-window strip all read:
  // the stored nights, plus the live (or the selected-night-answer) one. Otherwise the state's own Map.
  // Memoised, so the callout and `buildNightRegionBest` are not handed a new identity each render.
  const auroraNightRows = useMemo(() => {
    const extra = liveNightRows ?? storedNightRows;
    return extra ? new Map([...auroraResultsByDate, [auroraNight, extra]]) : auroraResultsByDate;
  }, [liveNightRows, storedNightRows, auroraResultsByDate, auroraNight]);
  // Whether NO location holds any forecast row at all — the aurora-only tab's state (`App` offers the
  // pane then on a real alert alone). A hides-only forecast has hourly rows, so it is NOT this state.
  const noForecastAtAll = useMemo(
    () => locations.every((loc) => !(loc.forecastsByDate?.size > 0)),
    [locations],
  );

  return { auroraNightRows, liveNightOffered, noForecastAtAll, reachPool, reachVerdictSource, realAlert };
}