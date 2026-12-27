/**
 * What the Map reads about each place in the window on screen: whether the window has rows, stand-downs, ratings, the
 * tide on the light and the eclipse line.
 */
import { useCallback, useMemo } from 'react';
import { lookupBriefingScore } from '../utils/briefingScoreIndex.js';
import { lookupForWindow } from '../utils/locationSheet.js';
import { isWildlifeOnly } from '../utils/locationTypes.js';
import { anySolarRow, HIGH_WATER } from '../utils/mapEvents.js';
import { NO_STOOD_PLACES } from '../utils/mapViewConstants.js';
import { ratingForLocation } from '../utils/mapViewModel.js';
import { resolveStandDown } from '../utils/standDown.js';

/** Whether the window on screen has a forecast row, and whether any solar row is served. */
function useSolarWindow({
  eventType, date, heat, forecastDates, solarRowExists,
}) {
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
  // Whether the EV list has ANY solar row. `visibleLocations` is computed before `useMapEventRows` builds `mapEvents`, so this
  // is how it tells a window with no row (pill "No forecast", rows elsewhere) from the hides-only state (none).
  const anySolarRowServed = useMemo(() => anySolarRow({
    solarRowExists, forecastDates, solarWindows: heat?.windows || [],
  }), [solarRowExists, forecastDates, heat]);

  return {
    solarWindowOnScreen, anySolarRowServed,
  };
}

/** The weather stand-down of a place, and the places the hatch names. */
function useStandDownPlaces({
  eventType, date, briefingScoreIndex, solarWindowOnScreen, activeWindowPast, standGround, locations,
  driveMinutesFor,
}) {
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
   * identity; empty is one frozen constant. (A separate memo from {@code standGround}, which {@code MapView}
   * builds before {@link isStandDownLocation} exists and so cannot call it.)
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
      const loc = (point.id == null ? undefined : byId.get(point.id)) ?? byName.get(point.name);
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

  return {
    isStandDownLocation, stoodPlaces,
  };
}

/** The star of a place, and whether the window's answer has arrived. */
function useRatingAccessors({
  eventType, date, briefingScoreIndex, storedAuroraResults, auroraScores, astroScores, solarWindowOnScreen,
  liveAuroraOnScreen, activeWindowPast, astroAnswer, storedAuroraAnswer, astroRetry, storedAuroraRetry, nightDate,
  scoresKnown,
}) {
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
  let ratingKnown = scoresKnown;
  if (eventType === 'ASTRO') ratingKnown = astroAnswer?.night === nightDate;
  else if (eventType === 'AURORA') ratingKnown = storedAuroraAnswer?.night === nightDate;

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
   * through a failed refresh, because a failure takes nothing away (the scores rule in `useNightAnswers`). The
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

  return {
    getRatingForLocation, getRowRating, ratingKnown, ratingRetrying,
  };
}

/** The served tide fact and eclipse line of a place. */
function useLightFacts({
  eventType, date, mapTideIndex, eclipseIndex, solarWindowOnScreen,
}) {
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

  return {
    getTideOnLightForLocation, getEclipseForLocation,
  };
}

/** The rating accessors, as one object. */
export function useMapRatings({
  eventType, date, heat, forecastDates, solarRowExists, briefingScoreIndex, activeWindowPast, standGround,
  locations, driveMinutesFor, storedAuroraResults, auroraScores, astroScores, liveAuroraOnScreen, astroAnswer,
  storedAuroraAnswer, astroRetry, storedAuroraRetry, nightDate, scoresKnown, mapTideIndex, eclipseIndex,
}) {
  const {
    solarWindowOnScreen, anySolarRowServed,
  } = useSolarWindow({
    eventType, date, heat, forecastDates, solarRowExists,
  });
  const {
    isStandDownLocation, stoodPlaces,
  } = useStandDownPlaces({
    eventType, date, briefingScoreIndex, solarWindowOnScreen, activeWindowPast, standGround, locations,
    driveMinutesFor,
  });
  const {
    getRatingForLocation, getRowRating, ratingKnown, ratingRetrying,
  } = useRatingAccessors({
    eventType, date, briefingScoreIndex, storedAuroraResults, auroraScores, astroScores, solarWindowOnScreen,
    liveAuroraOnScreen, activeWindowPast, astroAnswer, storedAuroraAnswer, astroRetry, storedAuroraRetry, nightDate,
    scoresKnown,
  });
  const {
    getTideOnLightForLocation, getEclipseForLocation,
  } = useLightFacts({
    eventType, date, mapTideIndex, eclipseIndex, solarWindowOnScreen,
  });

  return {
    solarWindowOnScreen, anySolarRowServed, isStandDownLocation, stoodPlaces, getRatingForLocation, getRowRating,
    ratingKnown, ratingRetrying, getTideOnLightForLocation, getEclipseForLocation,
  };
}
