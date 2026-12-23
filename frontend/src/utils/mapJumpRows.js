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
   * <p><b>The best-score join is served for a SOLAR active event, and the SAME licence at a finer
   * key for a night one</b> (adjudicated ruling, map-tab-v2-plan.md §3 P11). Solar reads the served
   * `BriefingRegion.bestRating`, name-keyed. Astro/aurora carry no per-region rollup on the wire at
   * all, but the window dropdown's own "N★ best" column ALREADY takes a licensed client max over
   * that night's served per-location stars (`mapEvents.bestOfNight` — no server-owned figure exists
   * for a night, which is precisely why that max is licensed there). `utils/regionsJump.
   * buildNightRegionBest` groups those SAME served rows by region — via `heat.spots`' own
   * location-name→region-name pairing — and calls `bestOfNight` once per group: a finer key on an
   * already-licensed operation, not a second re-derivation, so the dropdown and this list can never
   * disagree about a night's best per region. Only a region with no served night rows at all still
   * renders with no score, the same em-dash `WindowControl`'s own unscored rows use.
   *
   * <p>Built fresh every render rather than `useMemo`'d/`useCallback`'d — the SAME choice
   * `MapView`'s `mapEvents` makes, and for the identical reason: every input already recomputes on its own
   * cadence, so a memo here would carry an equally long dependency list for a builder over a few
   * rows at most. (It also could not be a hook at all where `MapView` calls it: that is below the
   * component's conditional early return — `if (!date || locations.length === 0)`, which comes
   * before `mapEvents` too — so a `useCallback`/`useMemo` placed here would violate the Rules of
   * Hooks on every render that takes that return — the same trap `selectMapLocation`'s own comment
   * records a few screens down. This used to say the return sat between `mapEvents` and here.)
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
