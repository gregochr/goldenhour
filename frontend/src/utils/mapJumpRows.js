/** The rows of `MapView`'s Regions menu: each region with its best rating on the window on screen. */
import { EVENT_KIND, isNightKind } from './mapEvents.js';
import { EMPTY_POINTS } from './mapViewModel.js';
import {
  buildJumpRows, regionBestRatingFor, buildNightRegionBest, sortBestFirst,
} from './regionsJump.js';

/** Builds the jump rows; `jumpMenuRows` sets the order on a solar window. */
export function buildRegionJumpRows({
  activeMapEvent, astroConditionsByDate, auroraNightRows, heat, regionBestIndex, activeDriveMap, jumpMenuRows,
}) {
  /**
   * The Regions jump list (map-tab-v2-plan.md §3 P11, `docs/design/map-tab-v2/README.md` §2).
   *
   * <p><b>The drive map is EITHER the away region-base matrix OR the per-user home reach, never
   * both</b> — `MapView`'s `activeDriveMap`, the SAME precedence `driveMinutesFor` applies for every other drive figure on this tab, reused rather than re-decided (D1 — this used
   * to be a SECOND precedence expression here, §1 #1 leak 1): `driveOverride` is only ever set
   * while away, so a home reader's rows are never touched by it.
   *
   * <p><b>Rows are built over the WHOLE catalogue</b> (`heat.spots`, never `heat.areaSpots`) — see
   * `utils/regionsJump.js`'s own module doc for why a jump scoped to where you already are could
   * never answer "where else could I go".
   *
   * <p>The best score is served for a SOLAR window ({@code BriefingRegion.bestRating}, name-keyed). No served field
   * aggregates a night's ratings per region, so {@code utils/regionsJump.buildNightRegionBest} takes a client max
   * over the night's served rows; a region with none keeps the dash.
   *
   * <p>Built fresh every render, not memoised, the same choice `MapView`'s `mapEvents` makes: every input already
   * recomputes on its own cadence, and `MapView` calls this below its early return, where no hook can go.
   */
  const activeNightRows = (() => {
    // Night kinds only: the daylight High-water row is neither a solar window nor a night, and must not be
    // read as one (it would look up that date's aurora rows and print their regions' stars).
    if (!activeMapEvent || !isNightKind(activeMapEvent.kind)) return null;
    return activeMapEvent.kind === EVENT_KIND.ASTRO
      ? astroConditionsByDate.get(activeMapEvent.date)
      : auroraNightRows.get(activeMapEvent.date);
  })();
  const nightRegionBest = activeNightRows
    ? buildNightRegionBest(activeNightRows, heat?.spots || EMPTY_POINTS)
    : null;
  function jumpBestRatingFor(regionName) {
    if (!activeMapEvent) return null;
    if (activeMapEvent.kind === EVENT_KIND.SOLAR) {
      return regionBestRatingFor(regionBestIndex, activeMapEvent.date, activeMapEvent.eventType, regionName);
    }
    return isNightKind(activeMapEvent.kind) ? (nightRegionBest?.get(regionName) ?? null) : null;
  }
  const jumpRows = sortBestFirst(buildJumpRows({
    spots: heat?.spots || EMPTY_POINTS,
    driveMap: activeDriveMap,
    bestRatingFor: jumpBestRatingFor,
  }), jumpMenuRows);

  return {
    jumpRows,
  };
}
