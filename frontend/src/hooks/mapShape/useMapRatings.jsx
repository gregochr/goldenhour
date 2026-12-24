import { useCallback, useMemo } from 'react';
import { HIGH_WATER, anySolarRow } from '../../utils/mapEvents.js';
import { isWildlifeOnly } from '../../utils/locationTypes.js';
import { lookupBriefingScore } from '../../utils/briefingScoreIndex.js';
import { resolveStandDown } from '../../utils/standDown.js';
import { NO_STOOD_PLACES } from '../../utils/mapViewConstants.js';
import { EMPTY_POINTS, ratingForLocation } from '../../utils/mapViewModel.js';
import { lookupForWindow } from '../../utils/locationSheet.js';
import { isGatedIn } from '../../utils/pickScope.js';
import { isDarkSkyLocation } from '../../utils/locationPredicates.js';
import { heatSpotKey } from '../../utils/heatSpots.js';
import { regionNamesOf } from '../../utils/mapVerdict.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapRatings({
  datesOut, fieldOut, mapTideIndex, nightOut, nightRunsOut, props, reachOut, scopeOut, selectedLocationName,
  windowStateOut,
}) {
  const {
    activeStates, briefingScoreIndex, heatOffered, heatWindow, isAstroMode, isAuroraMode, standGround,
  } = fieldOut;
  const {
    activeTypeFilters, darkSkyFilter, driveMinutesFor, effectiveDriveTimeFilter, focusLensNames, minStars,
    showStandDown, showUnrated,
  } = reachOut;
  const { activeWindowPast, solarRowExists } = datesOut;
  const {
    astroAnswer, astroRetry, auroraScores, liveAuroraOnScreen, storedAuroraAnswer, storedAuroraRetry,
  } = nightOut;
  const { astroScores, storedAuroraResults } = nightRunsOut;
  const { date, eclipseIndex, forecastDates, heat, locations, scoresKnown } = props;
  const { eventType, nightDate } = windowStateOut;
  const { heatArea } = scopeOut;
  /**
   * Whether a SOLAR read of the two per-window indexes below is answering for a window that is
   * actually on this tab — {@code solarRowExists}, with non-solar events answering {@code true}.
   *
   * <p>⚠️ <b>Not "has this window passed".</b> A row the `‹ ›` steppers can still walk into — one
   * the briefing has retired while the map's own forecast domain keeps it — has a row, and its
   * rating is the real answer for it. The question is whether the row exists, which is the same
   * question {@code MapCallout}'s own {@code activeMapEvent} gate asks.
   *
   * <p>⚠️ <b>Solar-only, enforced HERE rather than trusted at each call site.</b> The rating
   * accessor returns before the gate for ASTRO and AURORA, but the stand-down accessor early-returns
   * for AURORA alone — so an astro night reached {@code solarRowExists(date, 'ASTRO')}, a key
   * {@code served} can never hold, leaving a night judged by the SOLAR domain arm. It could only
   * suppress, never invent, and the slot it suppressed was already that day's sunset triage; but
   * {@code solarRowPredicate} documents itself as solar-only, and a category error that reads as
   * deliberate is worse than one that reads as a bug. Answering {@code true} for any non-solar
   * event makes the scope true at the boundary instead of asking every caller to remember it —
   * and leaves the night paths exactly as they were, which is the smaller change.
   */
  const solarWindowOnScreen = useCallback(
    // ⚠️ The daylight High-water row is NOT a solar window and answers FALSE: "non-solar answers true"
    // is for the night kinds, whose callers branch before this. For High water it would let the rating
    // accessor read `dayData.sunset` (the sunset's stars on the HW row's chips, pins, floor and counts)
    // and stand-down read `'sunset'` too. False means: no score, no fetch, no triage (hot-topics-by-day
    // M3, the sweep's default for an unknown kind).
    () => (eventType === HIGH_WATER ? false : (eventType !== 'SUNRISE' && eventType !== 'SUNSET')
      || solarRowExists(date, eventType)),
    [solarRowExists, date, eventType],
  );
  // Whether the EV list has ANY solar row. `visibleLocations` runs above `mapEvents`, so this is how it
  // tells a window with no row (pill "No forecast", rows elsewhere) from the hides-only state (none).
  const anySolarRowServed = useMemo(() => anySolarRow({
    solarRowExists, forecastDates, solarWindows: heat?.windows || [],
  }), [solarRowExists, forecastDates, heat]);

  /** True when this location's forecast for the current event was triaged (stand-down). */
  const isStandDownLocation = useCallback((loc) => {
    if (eventType === 'AURORA' || eventType === HIGH_WATER) return false;
    const types = loc.locationType ?? [];
    const isPureWildlife = isWildlifeOnly(types);
    if (isPureWildlife) return false;
    // Same gate as the rating below, and for the same reason: "this window was triaged" is a
    // claim about a window, so a window the EV list has no row for has no triage to report
    // either. Without it a stand-down pin outlived the forecast whose stars had gone.
    if (!solarWindowOnScreen()) return false;
    // A PAST window reads the forecast row ALONE (outcome-rating-plan.md §2 #2): the briefing score
    // index serves the latest result, which for a passed slot may be one that landed after the
    // event, while the forecast rows for a passed slot are served as of it.
    const briefingScore = activeWindowPast
      ? null : lookupBriefingScore(briefingScoreIndex, loc.name, date, eventType);
    const dayData = loc.forecastsByDate.get(date);
    const solarType = eventType === 'SUNRISE' ? 'sunrise' : 'sunset';
    const forecast = dayData?.[solarType];
    return resolveStandDown(briefingScore, forecast);
  }, [eventType, date, briefingScoreIndex, solarWindowOnScreen, activeWindowPast]);

  /**
   * The weather-stood places the map NAMES from zoom 11.2 (stood-down-place-labels-plan.md): the list the
   * hatch paints ({@code standGround.stood}), kept only where {@link isStandDownLocation} agrees (the hatch
   * reads briefing score rows alone, the callout lets a forecast-row rating win, so a place rated 1-2 stars
   * in the forecast row is never labelled "stood down" over a callout that rates it), joined to its drive
   * time and pre-sorted by it (unknown last, then name) as the placer's priority. A filter, join and sort
   * over served state: nothing here rates or thresholds. Memoised so {@code MapLabels} sees a stable
   * identity; empty is one frozen constant. (A separate memo from {@code standGround}, which is declared
   * above {@link isStandDownLocation} and so cannot call it.)
   */
  const stoodPlaces = useMemo(() => {
    const stood = standGround.stood;
    if (!stood || stood.length === 0) return NO_STOOD_PLACES;
    const byId = new Map();
    const byName = new Map();
    for (const loc of locations) {
      byId.set(loc.id, loc);
      byName.set(loc.name, loc);
    }
    const places = [];
    for (const point of stood) {
      const loc = (point.id != null ? byId.get(point.id) : undefined) ?? byName.get(point.name);
      if (!loc || !isStandDownLocation(loc)) continue;
      const mins = driveMinutesFor(loc.id);
      places.push({
        key: point.key,
        // The location's own name (what `selectMapLocation` and the chips key on), not the heat spot's.
        name: loc.name,
        reason: point.reason ?? null,
        lat: point.lat,
        lng: point.lng,
        driveMinutes: Number.isFinite(mins) ? mins : null,
      });
    }
    if (places.length === 0) return NO_STOOD_PLACES;
    const minutes = (p) => (p.driveMinutes ?? Infinity);
    places.sort((a, b) => (minutes(a) === minutes(b) ? a.name.localeCompare(b.name) : minutes(a) - minutes(b)));
    return places;
  }, [standGround, locations, isStandDownLocation, driveMinutesFor]);

  /** Get the forecast rating for a location on the current date/event. */
  const getRatingForLocation = useCallback((loc) => ratingForLocation({
    loc, eventType, date, briefingScoreIndex, storedAuroraResults, auroraScores, astroScores,
    solarWindowOnScreen, liveAuroraOnScreen, activeWindowPast,
  }), [
    eventType, date, briefingScoreIndex, storedAuroraResults, auroraScores, astroScores,
    solarWindowOnScreen, liveAuroraOnScreen, activeWindowPast,
  ]);

  /**
   * One place's rating for a SOLAR row other than the one on screen (the place card's window row): the same accessor,
   * asked about that row, so a cell can never disagree with the headline a step later.
   */
  const getRowRating = useCallback((loc, row) => ratingForLocation({
    loc,
    eventType: row.eventType,
    date: row.date,
    briefingScoreIndex,
    solarWindowOnScreen: () => true,
    activeWindowPast: Boolean(row.past),
  }), [briefingScoreIndex]);

  /**
   * Whether {@link getRatingForLocation}'s own request has actually answered for the window on
   * screen — what decides whether the callout's null rating reads "Not scored yet" or, until then,
   * "Loading…" (`MapCallout`'s `ratingKnown`; after a failure, {@link ratingRetrying}'s wording
   * instead). Branches on the same event kinds as the accessor above.
   *
   * <p>⚠️ <b>A night is asked about its own request, because the solar flag cannot answer for
   * one.</b> The callout was handed {@code scoresKnown} for every window — the SOLAR scores fetch's
   * flag — so once the solar scores had landed, an astro or aurora night step read "Not scored yet"
   * for the whole round trip of a request still in flight, sometimes directly above a strip cell
   * already showing that night's star. Each night kind's answer now names the night it answers for
   * (see its state), set by a successful response and by nothing else: not by the preview's rows,
   * which are the preview's word rather than this request's, and not by a failure, which is not
   * evidence that nothing was rated. `nightDate`, never `date` — they part company whenever the
   * window control keeps a night row local (a past night, say), and the answer is for the night.
   *
   * <p>Aurora asks the STORED request alone. On the night in progress the accessor also falls back
   * to the live cache, which can rate a place during the round trip — and a rating needs no flag:
   * this only decides what a null one says. (While the live fetch itself is still in flight, a place
   * the stored run did not rate reads "Not scored yet" a moment early; the changelog states it.)
   *
   * <p>The last arm is the solar flag for SUNRISE and SUNSET, the only other kinds there are. A new
   * night kind has to add its own arm here and in the accessor above, or it inherits that flag —
   * the defect this exists to stop.
   */
  const ratingKnown = eventType === 'ASTRO'
    ? astroAnswer?.night === nightDate
    : eventType === 'AURORA'
      ? storedAuroraAnswer?.night === nightDate
      : scoresKnown;

  /**
   * Whether the night on screen's own request has FAILED on this visit and is being asked again,
   * with no answer in hand — what turns "Loading…" into {@code NIGHT_RETRY_LINE}, "Couldn’t load —
   * trying again", in the callout's null-rating headline (`MapCallout`'s `ratingRetrying`) and in
   * Heat view's key slot ({@code unscoredLineText}). Keyed to `nightDate` like {@link ratingKnown},
   * off the record a failure writes as it arms a retry (`astroRetry`/`storedAuroraRetry`).
   *
   * <p><b>What "trying again" claims.</b> Not that a request is in flight at this instant — between
   * the ten-minute asks of a long outage none is, which is exactly why "Loading…", a claim that a
   * load is under way, was untrue there. It claims that the asking has not stopped: a night's fetch
   * effect runs for as long as the night is on screen, and on the tab it asks again after every
   * failure, and at once when the reader comes back to the page. So from a failure on, a retry is
   * always either waiting or in flight.
   *
   * <p><b>It belongs to the visit.</b> Leaving the night takes the record back (its fetch effect's
   * cleanup), so a reader who comes back reads "Loading…" while the fresh request goes, until that
   * fails in turn — whatever the request they left behind went on to do. One record per kind, but
   * only the night on screen can hold one.
   *
   * <p><b>Masked by {@code ratingKnown}.</b> A night whose answer is still in hand goes on showing it
   * through a failed refresh, because a failure takes nothing away (the scores rule above). The
   * callout orders its lines the same way, but the key slot reads this too and orders nothing, so
   * the answer's precedence is kept here, once, for both.
   *
   * <p>False for SUNRISE and SUNSET. The solar scores fetch exposes no failure — its `.catch` keeps
   * whatever is on screen, and the briefing's poll asks again — so a solar null still reads
   * "Loading…" until the scores land.
   */
  const ratingRetrying = !ratingKnown && (eventType === 'ASTRO'
    ? astroRetry?.night === nightDate
    : eventType === 'AURORA' && storedAuroraRetry?.night === nightDate);

  /**
   * This window's tide-alignment fact for a location (bundle rev 2's tide-chip tweak) — null
   * outside a solar event, since "does the water land on the light" is a question about a sunrise
   * or sunset, never a night. Reads `date`/`eventType` exactly like `getRatingForLocation` above
   * (not `activeMapEvent`, computed further down this component), so the two can never disagree
   * about which window they are both answering for.
   *
   * <p>⚠️ <b>Including the window gate, which is what keeps that last sentence true.</b> Adding
   * {@code solarWindowOnScreen()} to the rating accessor alone would have broken the invariant
   * this block claims: {@code labelSpots} reads BOTH, and its selected-location push force-renders
   * a chip for a location the rating filter has dropped — so the wave glyph, the ", tide on the
   * light" in that chip's accessible name and the tooltip's third line could all still describe a
   * window the tab had just said it has no forecast for. "The water lands on the light" is a claim
   * about a window exactly as much as a star or a stand-down is (adversarial review).
   */
  const getTideOnLightForLocation = useCallback((loc) => {
    if (eventType !== 'SUNRISE' && eventType !== 'SUNSET') return null;
    if (!solarWindowOnScreen()) return null;
    return lookupForWindow(mapTideIndex, loc.id, loc.name, date, eventType);
  }, [eventType, date, mapTideIndex, solarWindowOnScreen]);

  /**
   * This window's lunar eclipse sight for a location (L7, `docs/engineering/lunar-eclipse-plan.md`
   * §3 L7) — the callout's per-location line, read through the SAME `buildEclipseIndex`/
   * `lookupForWindow` join the since-deleted `DawnRace` read for this location's window (L4). Gated
   * exactly like {@code getTideOnLightForLocation} above and for the identical reason: a served
   * `EclipseSight` is a fact about a SOLAR window, never a night, and it says nothing while the tab
   * has no forecast on screen for the window it names.
   */
  const getEclipseForLocation = useCallback((loc) => {
    if (eventType !== 'SUNRISE' && eventType !== 'SUNSET') return null;
    if (!solarWindowOnScreen()) return null;
    return lookupForWindow(eclipseIndex, loc.id, loc.name, date, eventType);
  }, [eventType, date, eclipseIndex, solarWindowOnScreen]);

  // Filter logic: type filters and rating filters are both AND-ed.
  // Within each filter group, any match passes (OR).
  const typeFiltered = useMemo(() => (
    activeTypeFilters.size === 0
      ? locations
      : locations.filter((loc) => {
          const types = loc.locationType ?? [];
          return types.length === 0 || types.some((t) => activeTypeFilters.has(t));
        })
  ), [locations, activeTypeFilters]);

  const hasStandDown = typeFiltered.some((loc) => isStandDownLocation(loc));
  // ⚠️ Excludes a coastal location with a served tide fact (tide-window-plan.md §3 T4 item 1): it
  // is not "unknown" — it carries a served miss — so it must not make the admin "unknown" toggle
  // read as actionable, nor be the thing that toggle's title claims exists to reveal. `visibleLocations` below already lets it through the rating stage
  // unconditionally; this just stops it also being counted as the OTHER kind of absence.
  // False on the daylight High-water row: every place is unrated there by design, so the admin "unknown"
  // toggle would look actionable and reveal nothing.
  const hasUnrated = eventType !== HIGH_WATER && typeFiltered.some((loc) => (
    !isStandDownLocation(loc) && getRatingForLocation(loc) == null
    && !getTideOnLightForLocation(loc)
  ));

  // Full filter pipeline → the locations actually drawn. Memoised so a re-render that touches no
  // filter input (e.g. a zoom change) reuses the same location list.
  const visibleLocations = useMemo(() => {
    const ratingFiltered = typeFiltered.filter((loc) => {
      // A spot the door NAMED (`focusLensNames`, a Coming up card's exact set) is exempt from the
      // unrated / stand-down WITHHOLDING - it draws as an unscored pin rather than vanishing, so a
      // card beyond the rated horizon does not open on an empty map - but never from the reader's own
      // filters (floor, reach, subject, dark sky), which still apply below (C4 review).
      const named = focusLensNames?.has(loc.name) === true;
      // A place OUTSIDE the reader's sub-regions (the server's `gated`, S5a) is drawn as a small grey
      // dot with its name, whatever the star floor says: it has no star to compare, and dropping it
      // would leave the dashed outline and the veil explaining nothing. Type, drive, dark-sky, scope
      // and the lens still narrow it like anything else, further down.
      if (isGatedIn(activeStates, loc)) return true;
      if (isStandDownLocation(loc)) return showStandDown || named;
      // Tide-window increment (T4, tide-window-plan.md §3 T4 item 1): a coastal slot with a
      // served tide fact — aligned or not, or RATED (the weather-stood-down-then-rated
      // path, §1 #3, which can land a real 1–2★) — passes the rating stage WHATEVER that rating
      // is, before either the null-rating branch below or the ordinary star floor at the foot of
      // this callback. It is withheld or answered for a STATED reason, never "nothing scored
      // yet"; type, drive, dark-sky, scope and `focus` (below and in the caller) still narrow it
      // like anything else (plan §5 #9).
      //
      // ⚠️ Moved here from inside the `rating == null` branch (Codex review, PR #880 P1): the
      // plan's own item 1 gives the literal rule as `if (tideFact) return true` ahead of the
      // rating stage, not merely ahead of the null-rating fallback — checking it only inside that
      // branch let a served coastal MISS that also carries a real 1–2★ rating be removed by the
      // default 3★+ floor a few lines down, which is exactly the "coast disappears for tide"
      // defect this item exists to fix. (`isStandDownLocation` above is untouched: a location
      // triaged for a genuinely unrelated, non-tide reason — a real `triageReason` with no
      // rating, `resolveStandDown`'s own test — stays behind the pre-existing `showStandDown`
      // toggle regardless of tide, which is that toggle's own job, not this item's.)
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
      if (getTideOnLightForLocation(loc)) return true;
      const types = loc.locationType ?? [];
      const isPureWildlife = isWildlifeOnly(types);
      const rating = getRatingForLocation(loc);
      if (rating == null) {
        // Wildlife has no sky rating by design, so the sky-quality threshold must not
        // hide it, but only on a window that HAS a forecast row. On a window the EV list has
        // no row for while other solar rows exist (pill "No forecast"), hides drop out like
        // rated places. Other unrated (not-yet-evaluated) locations stay admin-gated behind
        // the "unknown" toggle, so the default 3★+ map reads quality-first.
        const windowHasNoForecast = anySolarRowServed && eventType !== HIGH_WATER && !solarWindowOnScreen();
        return (isPureWildlife && !windowHasNoForecast) || showUnrated || named;
      }
      return rating >= minStars;
    });

    // ⚠️ The Map's field filter is still a DELIBERATE exception to the Plan's rule (reach-scoped-card-plan R1): it
    // drops EVERY place without a drive time, unroutable or merely unmeasured (`mins != null`), where the Plan's
    // `gateSpotsByReach` keeps a PENDING place and drops only an UNROUTABLE one. R3 shared the TIER with the Plan
    // bar and the pill's words (which use the Plan's gate, `reachPool`), not this pin filter: what is DRAWN is
    // unchanged by it, and a place waiting for its first measurement is simply not drawn under a finite tier.
    const driveFiltered = effectiveDriveTimeFilter === 0
      ? ratingFiltered
      : ratingFiltered.filter((loc) => {
          const mins = driveMinutesFor(loc.id);
          return mins != null && mins <= effectiveDriveTimeFilter;
        });

    // Dark sky filter: show only locations with Bortle class 4 or darker.
    const darkSkyFiltered = darkSkyFilter
      ? driveFiltered.filter(isDarkSkyLocation)
      : driveFiltered;

    const pool = isAstroMode
      ? darkSkyFiltered.filter((loc) => loc.bortleClass != null)
      : darkSkyFiltered;
    // The tab door's named spot-set lens (`focusLensNames`): an intersection, applied last.
    return focusLensNames ? pool.filter((loc) => focusLensNames.has(loc.name)) : pool;
  }, [
    typeFiltered, isStandDownLocation, getRatingForLocation, getTideOnLightForLocation,
    showStandDown, showUnrated, minStars, effectiveDriveTimeFilter, driveMinutesFor,
    darkSkyFilter, isAstroMode, focusLensNames, activeStates,
    anySolarRowServed, solarWindowOnScreen, eventType,
  ]);

  /**
   * The selected location — resolved from `locations`, the FULL enabled catalogue, never from
   * `visibleLocations` (PR #734 review, a confirmed finding). Filters govern the FIELD, the labels
   * and the markers; they must never govern a DELIBERATE selection the reader already made. Two
   * real failures fell out of reading this off `visibleLocations`: the every-window strip
   * switching to a window where the selected location sits below the min-stars default or is
   * unscored re-ran `getRatingForLocation` for that window through the SAME filter, dropped the
   * location out of the pool, and unmounted the callout mid-interaction — exactly when the reader
   * asked "how is THIS place on THAT window"; and an inbound handoff's `locationName` already resolves
   * against `locations` (the door effect above), so `setSelectedLocationName` succeeds, but the callout
   * this variable feeds never appeared when the destination sat outside the reader's current
   * filters. `locations` is the same "enabled" catalogue `typeFiltered`/`visibleLocations` both
   * start from, so this loses no coverage on an ordinary selection — it only stops actively
   * REMOVING one.
   */
  const selectedLoc = locations.find((l) => l.name === selectedLocationName) ?? null;

  /**
   * `visibleLocations`, additionally narrowed to the scope pool — the ONE place scope is allowed
   * to narrow anything, and it is a REPORTING narrowing, not a marker one: the pins on the map stay
   * deliberately scope-independent (see `heatSpotPool` above — "the segment moves the camera; it
   * does not decide which forecasts exist"). Joined by the same id-first/name-fallback key
   * `heatPoints` already uses, since heat spots and `locations` are two different shapes
   * describing the same catalogue. Feeds the Map tab's `FiltersPopover` footer and counts footer
   * (map-tab-v2-plan.md §3 P7) — declared here, alongside `visibleLocations`, rather than lower in
   * the component: every hook must run unconditionally on every render, and the early return two
   * screens down (`if (!date || locations.length === 0)`) would make a `useMemo` declared after it
   * conditional.
   */
  const scopedVisibleLocations = useMemo(() => {
    if (!heatOffered || !heatArea) return visibleLocations;
    const allowed = new Set((heat?.areaSpots || []).map(heatSpotKey));
    return visibleLocations.filter((loc) => allowed.has(heatSpotKey(loc)));
  }, [heatOffered, heatArea, heat, visibleLocations]);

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
   * {@code scopeBasePool} it is rendered with: that one is a plain {@code const} below the
   * {@code if (!date || locations.length === 0)} early return, and a {@code useMemo} there is a
   * conditional hook. Putting it there first cost a lint error and a "rendered fewer hooks"
   * failure — the trap the comment above this block already names.
   */
  const scopedRatedCount = useMemo(
    () => scopedVisibleLocations.filter((loc) => getRatingForLocation(loc) != null).length,
    [scopedVisibleLocations, getRatingForLocation],
  );
  /**
   * The drawn locations the counts are ABOUT: those not outside the reader's sub-regions (S5a). A gated
   * place is drawn (a grey dot and its name) but is in neither half of "x of y shown" or "n rated" — it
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
  /**
   * ⚠️ Hoisted ABOVE `labelSpots` below (map-mobile-sheet-plan.md §3 M5 task 1): the phone tide
   * rule (`tideCuesOn`, just below this block) reads the active window's own served verdict
   * tier off `evVerdicts`/`activeMapEvent`, and `labelSpots` reads `tideCuesOn` to decide whether
   * to carry `tideTier` at all — so this block (unchanged from its previous position further
   * down the render) has to exist before `labelSpots`'s own `useMemo` runs. Every input below
   * (`heat`, `forecastDates`, `mapTodayStr`, `auroraNight`, `eventType`/`nightDate`,
   * `astroAvailableDates`/`astroConditionsByDate`, `auroraAvailableDates`/`auroraResultsByDate`,
   * `role`, `regionVerdictIndex`, `heatArea`, `locations`) is already in scope this early in the
   * render — none of it is itself derived from `labelSpots` or from anything declared between the
   * two positions. The block opens with the scope pool, which the rows' solar times read.
   */
  // ── The scope pool ──
  /**
   * The region names in scope — "My area" or "Everywhere", before every OTHER filter
   * (map-landing-plan.md §3 L1, `docs/design/map-landing/README.md` §1).
   *
   * <p><b>Read off the scope pool, which is the point.</b> The design's first check is that
   * minimum rating, reach, subject and dark-sky must never move the verdict while the scope segment
   * must — so the tally's population is taken from the one pool that is already scope-only, the same
   * pool the counts footer reports as "of K". A reader hiding 3★ locations cannot turn a Maybe into
   * a Worth it, because no reader filter reaches this list at all.
   *
   * <p>⚠️ <b>Built from {@code heat?.enabled}, NOT from {@code heatOffered}</b>, and the difference
   * is a real defect this phase's review caught. {@code heatOffered} used to fold in
   * {@code !isAuroraMode} (until aurora heat A2 it gated whether the FIELD was drawable), and selecting any aurora night row sets
   * {@code eventType} to `AURORA`, so routing the verdict through it emptied the scope and silently
   * deleted the verdict from every SOLAR window in the list. Which regions are in the reader's scope
   * is a fact about geography and has nothing to do with which layer is currently painted. L2's
   * stepper ticks are exactly the case that would have exposed it: standing on an aurora row is when
   * both neighbours are solar and both ticks must be coloured.
   *
   * <p>⚠️ A plain {@code const}, <b>not</b> a {@code useMemo}. Hoisted with {@code mapEvents}
   * (§3 M5 task 1), and ahead of it since {@code withScopedSolarTimes} reads this pool, to sit
   * BEFORE the {@code if (!date || locations.length === 0)} early return a few hundred lines
   * down; a {@code useMemo} there would be a conditional hook — that is
   * the trap {@code scopedRatedCount}'s own doc block records having already paid for once, in a
   * lint error and a "rendered fewer hooks" failure — but a plain {@code const} pays no such cost
   * on either side of that line. The work is a `Set` over ~50 spots.
   */
  const verdictScopePool = heat?.enabled
    ? ((heatArea ? heat?.areaSpots : heat?.spots) || EMPTY_POINTS)
    : EMPTY_POINTS;
  const regionsInScope = useMemo(() => regionNamesOf(verdictScopePool), [verdictScopePool]);

  return {
    fillerHasRatings, getEclipseForLocation, getRatingForLocation, getRowRating, getTideOnLightForLocation,
    hasStandDown, hasUnrated, isStandDownLocation, ratingKnown, ratingRetrying, regionsInScope, scopedOwnCount,
    scopedRatedCount, scopedVisibleLocations, selectedLoc, solarWindowOnScreen, stoodPlaces, typeFiltered,
    verdictScopePool, visibleLocations,
  };
}