/**
 * The Map's place pools: the typed places, the ones drawn, those inside the scope, and the figures counted off them.
 */
import { useCallback, useMemo } from 'react';
import { heatSpotKey } from '../utils/heatSpots.js';
import { isDarkSkyLocation } from '../utils/locationPredicates.js';
import { isWildlifeOnly, oneLightWord } from '../utils/locationTypes.js';
import { HIGH_WATER } from '../utils/mapEvents.js';
import { isGatedIn } from '../utils/pickScope.js';
import { matchesSubject } from '../utils/seasons.js';
import { WORTH_IT_FLOOR } from '../utils/ratingFace.js';
import { filterRankOf } from '../utils/standDown.js';

/** The highest rank that reads "Poor": what the legend's "Poor hidden by filter" counts. */
const POOR_RANK_MAX = 2;

/** The places of the chosen types, and whether any is unrated. */
function useTypeFiltered({
  activeTypeFilters, locations, eventType, isRuledOutLocation, getRatingForLocation, getTideOnLightForLocation,
  minStars,
}) {
  // Filter logic: type filters and rating filters are both AND-ed.
  // Within each filter group, any match passes (OR).
  const typeFiltered = useMemo(() => (
    activeTypeFilters.size === 0
      ? locations
      : locations.filter((loc) => (
          (loc.locationType ?? []).length === 0 || matchesSubject(loc, activeTypeFilters)
        ))
  ), [locations, activeTypeFilters]);

  // ⚠️ Excludes a coastal location with a served tide fact (tide-window-plan.md §3 T4 item 1): it
  // is not "unknown" — it carries a served miss — so it must not make the admin "unknown" toggle
  // read as actionable, nor be the thing that toggle's title claims exists to reveal. `visibleLocations` below already
  // lets it through the rating stage (below the Worth it floor); this just stops it also being counted as the OTHER
  // kind of absence. Under Worth it such a place is hidden, so the toggle does reveal it.
  // False on the daylight High-water row: every place is unrated there by design, so the admin "unknown"
  // toggle would look actionable and reveal nothing.
  // A place never forecast for this light is not "unknown" either: the toggle never changes it.
  const hasUnrated = eventType !== HIGH_WATER && typeFiltered.some((loc) => (
    !isRuledOutLocation(loc) && getRatingForLocation(loc) == null && !oneLightWord(loc, eventType)
    && !(minStars < WORTH_IT_FLOOR && getTideOnLightForLocation(loc))
  ));

  return { typeFiltered, hasUnrated };
}

/** Whether a place with no rating, and not ruled out, passes the rating stage. */
function unratedPasses({
  loc, eventType, named, showUnrated, minStars, windowHasAnswers, anySolarRowServed, solarWindowOnScreen,
}) {
  // Never forecast for this light: shown under Any and Maybe and up (hidden under Worth it, as a served tide fact
  // is), beside places that have answers, never the only labels on the map, and unchanged by the "unknown" toggle.
  if (oneLightWord(loc, eventType)) return named || (minStars < WORTH_IT_FLOOR && windowHasAnswers);
  // Wildlife has no sky rating by design, so the sky-quality threshold must not
  // hide it, but only on a window that HAS a forecast row. On a window the EV list has
  // no row for while other solar rows exist (pill "No forecast"), hides drop out like
  // rated places. Other unrated (not-yet-evaluated) locations stay admin-gated behind
  // the "unknown" toggle, so the default 3★+ map reads quality-first.
  const windowHasNoForecast = anySolarRowServed && eventType !== HIGH_WATER && !solarWindowOnScreen();
  return (isWildlifeOnly(loc.locationType ?? []) && !windowHasNoForecast) || showUnrated || named;
}

/** The places drawn: the type, rating, drive, dark-sky and named-spot filters, in that order. */
function useVisibleLocations({
  nightUnscored, typeFiltered, focusLensNames, activeStates, isRuledOutLocation, getTideOnLightForLocation,
  getRatingForLocation, anySolarRowServed, eventType, solarWindowOnScreen, showUnrated, minStars,
  passesDrive, darkSkyFilter, isAstroMode, windowHasAnswers,
}) {
  // Full filter pipeline → the locations actually drawn. Memoised so a re-render that touches no
  // filter input (e.g. a zoom change) reuses the same location list.
  const pools = useMemo(() => {
    const poorRejected = [];
    const ratingFiltered = typeFiltered.filter((loc) => {
      // A spot the door NAMED (`focusLensNames`, a Coming up card's exact set) is exempt from the
      // unrated WITHHOLDING - it draws as an unscored pin rather than vanishing, so a
      // card beyond the rated horizon does not open on an empty map - but never from the reader's own
      // filters (floor, reach, subject, dark sky), which still apply below (C4 review).
      const named = focusLensNames?.has(loc.name) === true;
      // A place OUTSIDE the reader's sub-regions (the server's `gated`, S5a) is drawn as a small grey
      // cross with its name, whatever the star floor says: it has no star to compare, and dropping it
      // would leave the dashed outline and the veil explaining nothing. Type, drive, dark-sky, scope
      // and the lens still narrow it like anything else, further down.
      if (isGatedIn(activeStates, loc)) return true;
      // A night that is not scored yet draws its dark-sky places, unrated, whatever the floor says.
      if (nightUnscored) return isDarkSkyLocation(loc);
      // Tide-window increment (T4, tide-window-plan.md §3 T4 item 1): a coastal slot with a
      // served tide fact — aligned or not, or RATED (the weather-stood-down-then-rated
      // path, §1 #3, which can land a real 1–2★) — passes the rating stage WHATEVER that rating
      // is (except under Worth it, where a place must earn it on its rating: the filter would otherwise show
      // Poor places), before either the null-rating branch below or the ordinary star floor at the foot of
      // this callback. It is withheld or answered for a STATED reason, never "nothing scored
      // yet"; type, drive, dark-sky, scope and `focus` (below and in the caller) still narrow it
      // like anything else (plan §5 #9).
      //
      // ⚠️ Moved here from inside the `rating == null` branch (Codex review, PR #880 P1): the
      // plan's own item 1 gives the literal rule as `if (tideFact) return true` ahead of the
      // rating stage, not merely ahead of the null-rating fallback — checking it only inside that
      // branch let a served coastal MISS that also carries a real 1–2★ rating be removed by the
      // default 3★+ floor a few lines down, which is exactly the "coast disappears for tide"
      // defect this item exists to fix. A place the weather ruled out takes the same exemption, as a
      // rated Poor does (stood-down-is-poor-plan.md C2).
      //
      // ⚠️ Deliberately ANY served tide fact, not only a served `gated` one (adversarial
      // review, T4) — §5 #9's own prose says "tide-gated…and nothing else", but its own item 1
      // gives the literal rule as `if (tideFact) return true` before ever checking `.gated`.
      // The tide fact (`tideState`/`tideAligned`/…) is computed from stored extremes
      // independently of the evaluation pipeline (§1 #4), so a `null` rating alongside one is
      // already evidence the pipeline reached this slot and had something to say about its
      // water — narrower than "genuinely never looked at" even when the null rating's cause is
      // not itself the tide gate (e.g. a still-rated-elsewhere miss that happens to read null
      // for this window). Reading `.gated` here would leave such a slot behind the "unknown"
      // toggle regardless, which is the exact defect this item exists to fix.
      if (minStars < WORTH_IT_FLOOR && getTideOnLightForLocation(loc)) return true;
      const rating = getRatingForLocation(loc);
      // A place the weather ruled out filters as a Poor one: shown under Any, hidden above it.
      const rank = filterRankOf(rating, isRuledOutLocation(loc));
      if (rank == null) {
        return unratedPasses({
          loc, eventType, named, showUnrated, minStars, windowHasAnswers, anySolarRowServed, solarWindowOnScreen,
        });
      }
      if (rank >= minStars) return true;
      if (rank <= POOR_RANK_MAX) poorRejected.push(loc);
      return false;
    });

    // The Plan's reach rule (`useMapReach.passesDrive`): a finite tier drops a place beyond it, and an UNROUTABLE one;
    // a place whose drive is not measured yet (PENDING, or missing from the map) is unknown and stays drawn. The
    // hidden-Poor pool goes through the same stages, so it counts only places the other filters would have drawn.
    const narrow = (list) => {
      const driveFiltered = list.filter((loc) => passesDrive(loc.id));

      // Dark sky filter: show only locations with Bortle class 4 or darker.
      const darkSkyFiltered = darkSkyFilter
        ? driveFiltered.filter(isDarkSkyLocation)
        : driveFiltered;

      const pool = isAstroMode
        ? darkSkyFiltered.filter((loc) => loc.bortleClass != null)
        : darkSkyFiltered;
      // The tab door's named spot-set lens (`focusLensNames`): an intersection, applied last.
      return focusLensNames ? pool.filter((loc) => focusLensNames.has(loc.name)) : pool;
    };
    return { visibleLocations: narrow(ratingFiltered), poorHidden: narrow(poorRejected) };
  }, [
    typeFiltered, isRuledOutLocation, getRatingForLocation, getTideOnLightForLocation,
    showUnrated, minStars, passesDrive,
    darkSkyFilter, isAstroMode, focusLensNames, activeStates,
    anySolarRowServed, solarWindowOnScreen, eventType, windowHasAnswers, nightUnscored,
  ]);

  return pools;
}

/** The selected place, and the drawn places inside the scope. */
function useScopedLocations({
  locations, selectedLocationName, heatOffered, heatArea, heat, visibleLocations, poorHidden,
}) {
  /**
   * The selected location — resolved from `locations`, the FULL enabled catalogue, never from
   * `visibleLocations` (PR #734 review, a confirmed finding). Filters govern the FIELD, the labels
   * and the markers; they must never govern a DELIBERATE selection the reader already made. Two
   * real failures fell out of reading this off `visibleLocations`: the every-window strip
   * switching to a window where the selected location sits below the min-stars default or is
   * unscored re-ran `getRatingForLocation` for that window through the SAME filter, dropped the
   * location out of the pool, and unmounted the callout mid-interaction — exactly when the reader
   * asked "how is THIS place on THAT window"; and an inbound handoff's `locationName` already resolves
   * against `locations` (`MapView`'s door effect), so `setSelectedLocationName` succeeds, but the callout
   * this variable feeds never appeared when the destination sat outside the reader's current
   * filters. `locations` is the same "enabled" catalogue `typeFiltered`/`visibleLocations` both
   * start from, so this loses no coverage on an ordinary selection — it only stops actively
   * REMOVING one.
   */
  const selectedLoc = locations.find((l) => l.name === selectedLocationName) ?? null;

  /**
   * `visibleLocations`, additionally narrowed to the scope pool — the ONE place scope is allowed
   * to narrow anything, and it is a REPORTING narrowing, not a marker one: the pins on the map stay
   * deliberately scope-independent (see `heatSpotPoolFor` in `utils/mapField.js` — "the segment moves the camera; it
   * does not decide which forecasts exist"). Joined by the same id-first/name-fallback key
   * `heatPoints` already uses, since heat spots and `locations` are two different shapes
   * describing the same catalogue. Feeds the Map tab's `FiltersPopover` footer and counts footer
   * (map-tab-v2-plan.md §3 P7) — declared here, alongside `visibleLocations`, rather than lower in
   * the component: every hook must run unconditionally on every render, and the early return two
   * screens down (`if (!date || locations.length === 0)`) would make a `useMemo` declared after it
   * conditional.
   */
  const inScope = useCallback((list) => {
    if (!heatOffered || !heatArea) return list;
    const allowed = new Set((heat?.areaSpots || []).map(heatSpotKey));
    return list.filter((loc) => allowed.has(heatSpotKey(loc)));
  }, [heatOffered, heatArea, heat]);
  const scopedVisibleLocations = useMemo(() => inScope(visibleLocations), [inScope, visibleLocations]);
  const hiddenPoorCount = useMemo(() => inScope(poorHidden).length, [inScope, poorHidden]);

  return {
    selectedLoc, scopedVisibleLocations, hiddenPoorCount,
  };
}

/** How many of the scope's drawn places are rated and are the reader's own. */
function useScopedCounts({
  scopedVisibleLocations, getRatingForLocation, activeStates, isAstroMode, isAuroraMode, heatWindow, locations,
}) {
  /**
   * How many of the DRAWN locations actually carry a rating for the window on screen.
   *
   * <p>⚠️ <b>This is a real count, and it replaces a figure that was never computed.</b> The counts
   * footer used to read {@code N named · M rated of K} with {@code scopedVisibleLocations.length}
   * rendered as BOTH {@code N} and {@code M} — one expression, printed twice, so the line could
   * only ever say that the named and the rated totals were equal. Neither was right: "named" is
   * how many chips {@code MapLabels} actually places, which is a zoom-derived budget
   * ({@code clamp(6 + (zoom - 8.6) * 11, 6, 60)}) far below this pool at county scale, and "rated"
   * was never asked of the ratings at all.
   *
   * <p>{@link getRatingForLocation} is the right source because it already answers for all four
   * event types — solar via the briefing/forecast precedence, and the stored/live star counts for
   * ASTRO and AURORA — so this figure cannot disagree with the star a reader is looking at.
   *
   * <p>⚠️ Declared HERE, beside {@code scopedVisibleLocations}, and not beside the
   * scope pool it is rendered with: {@code MapView}'s {@code buildScopeCounts} builds that below its
   * {@code if (!date || locations.length === 0)} early return, and a {@code useMemo} there is a
   * conditional hook. Putting it there first cost a lint error and a "rendered fewer hooks" failure.
   */
  const scopedRatedCount = useMemo(
    () => scopedVisibleLocations.filter((loc) => getRatingForLocation(loc) != null).length,
    [scopedVisibleLocations, getRatingForLocation],
  );
  /**
   * The drawn locations the counts are ABOUT: those not outside the reader's sub-regions (S5a). A gated
   * place is drawn (a small cross and its name) but is in neither half of "x of y shown" or "n rated" — it
   * is not unrated, it is not this reader's, and counting it would print "2 of 260". Equal to
   * `scopedVisibleLocations.length` for everyone who is not shaped.
   */
  const scopedOwnCount = useMemo(
    () => scopedVisibleLocations.filter((loc) => !isGatedIn(activeStates, loc)).length,
    [scopedVisibleLocations, activeStates],
  );
  /**
   * Whether ANY place holds a rating for the solar window on screen when that window has no served
   * {@code heatWindow} — a D-13 filler row (plan-card-verdict-honesty H3). The "not scored yet" line
   * answers "the forecast rated nothing here"; on a filler row the Plan tab's served window cannot
   * say (there is none), so the question goes to the same score index and forecast rows the chips
   * and the counts footer read, through the same {@link getRatingForLocation}.
   *
   * <p>⚠️ <b>Over {@code locations}, never {@code scopedVisibleLocations}</b>: the scope segment and
   * the filters hide places, they do not unrate them, so a reader whose area holds no rated place
   * is still looking at a window the forecast rated. A served window keeps its own rule
   * ({@code bestRating}), which is why this is consulted only when {@code heatWindow} is null.
   * False for astro and aurora (their own point-set rule) and for a window the EV list has no row
   * for ({@code getRatingForLocation} answers null there).
   *
   * <p>A PAST window whose entry reads {@code bestRating} null is asked the same way (O3c): that
   * figure counts PAINTED points only, so a window rated solely on places the field withholds (a
   * wood, an unregioned place) has chips holding stars beside an empty field, and "not scored yet"
   * would contradict them exactly as it did on a filler.
   */
  const fillerHasRatings = useMemo(
    () => !isAstroMode && !isAuroraMode
      && (heatWindow == null || (heatWindow.past === true && heatWindow.bestRating == null))
      && locations.some((loc) => getRatingForLocation(loc) != null),
    [isAstroMode, isAuroraMode, heatWindow, locations, getRatingForLocation],
  );

  return {
    scopedRatedCount, scopedOwnCount, fillerHasRatings,
  };
}

/** The place pools, as one object. */
export function useMapPlacePools({
  activeTypeFilters, locations, eventType, isRuledOutLocation, ruledOutLocations, getRatingForLocation,
  getTideOnLightForLocation, focusLensNames, activeStates, anySolarRowServed, solarWindowOnScreen, showUnrated,
  minStars, passesDrive, darkSkyFilter, isAstroMode, selectedLocationName, heatOffered,
  heatArea, heat, isAuroraMode, heatWindow, nightUnscored = false,
}) {
  const { typeFiltered, hasUnrated } = useTypeFiltered({
    activeTypeFilters, locations, eventType, isRuledOutLocation, getRatingForLocation, getTideOnLightForLocation,
    minStars,
  });
  // Over `locations`, not the filtered pool: whether this window has any place rated or ruled out.
  const windowHasAnswers = useMemo(
    () => locations.some((loc) => getRatingForLocation(loc) != null || isRuledOutLocation(loc)),
    [locations, getRatingForLocation, isRuledOutLocation],
  );
  const { visibleLocations, poorHidden } = useVisibleLocations({
    nightUnscored, typeFiltered, focusLensNames, activeStates, isRuledOutLocation, getTideOnLightForLocation,
    getRatingForLocation, anySolarRowServed, eventType, solarWindowOnScreen, showUnrated, minStars,
    passesDrive, darkSkyFilter, isAstroMode, windowHasAnswers,
  });
  const {
    selectedLoc, scopedVisibleLocations, hiddenPoorCount,
  } = useScopedLocations({
    locations, selectedLocationName, heatOffered, heatArea, heat, visibleLocations, poorHidden,
  });
  const {
    scopedRatedCount, scopedOwnCount, fillerHasRatings,
  } = useScopedCounts({
    scopedVisibleLocations, getRatingForLocation, activeStates, isAstroMode, isAuroraMode, heatWindow, locations,
  });
  // The ruled-out places a region's name label is built over: narrowed by dark sky and a named-spot lens, as the
  // ground they paint is, and never by the rating floor, the drive tier or the subject chips.
  const ruledOutPool = useMemo(() => ruledOutLocations.filter((loc) => (
    (!darkSkyFilter || isDarkSkyLocation(loc)) && (!focusLensNames || focusLensNames.has(loc.name))
  )), [ruledOutLocations, darkSkyFilter, focusLensNames]);

  return {
    typeFiltered, hasUnrated, visibleLocations, selectedLoc, scopedVisibleLocations, scopedRatedCount,
    scopedOwnCount, fillerHasRatings, hiddenPoorCount, ruledOutPool,
  };
}
