/**
 * The heat field's model: which window it paints, which places it counts and their points, one pure function for each
 * step. `useMapField` memoises them.
 */
import { AURORA_RAMP } from './auroraRamp.js';
import { confidenceScalar, daysOut, resolveConfidence } from './confidenceUtils.js';
import { heatSpotKey } from './heatSpots.js';
import { isDarkSkyLocation } from './locationPredicates.js';
import { EMPTY_POINTS } from './mapViewModel.js';
import { GATED_STATE, hasRatedState, splitGround } from './pickScope.js';
import { FIELD_KEY_LABEL } from './verdictSentences.js';
import { VERDICT_WORDS } from './verdictWords.js';

/**
 * The colour key's words and gradient, one definition for the three places it is drawn (desktop
 * toolbar, the phone peek sheet's Layers legend, and the legacy toolbar branch). An aurora night
 * is painted in the aurora ramp and is a RATING, not a verdict, so its ends are 1★ and 5★ (the
 * solar "Poor"/"Worth it" are verdict words); the gradient is read at render, never memoised,
 * because the ramp is the one `scoreRamp` draws from.
 */
export function colourKeyFor(isAuroraMode, ramp) {
  return isAuroraMode
    ? {
      aurora: true,
      gradient: AURORA_RAMP.gradientCss(),
      low: '1★',
      high: '5★',
      label: 'Colour key: the field runs from 1★ to 5★ aurora rating',
    }
    : {
      gradient: ramp.gradientCss,
      low: VERDICT_WORDS.STAND_DOWN,
      high: VERDICT_WORDS.WORTH_IT,
      label: FIELD_KEY_LABEL,
    };
}

/**
 * The window the field paints — the map's OWN date and event, never a third time control.
 *
 * <p>The tab already has two ways to say when: the date strip above it and the event chips in
 * the filter drawer. A selector with its own state would make three, and the two that disagreed
 * would put the field on one evening and the markers on another with the same star beside them.
 * So the toolbar's selector sets the map's date and event; it does not hold a window of its own.
 *
 * <p>Null when the map is on a date the briefing does not cover. `GET /api/forecast` reaches
 * further than the briefing's rendered windows (today to T+3), so this is an ordinary state and not an error: the
 * field is absent, the markers are not, and the selector shows nothing selected. The exception is
 * a PAST window with forecast rows (outcome-rating-plan.md §2 #3): the pane lists it with
 * {@code past: true} and a point set of its own, and it paints as a served one does.
 */
export function heatWindowFor({ heatOffered, heat, date, eventType, activeWindowPast }) {
  if (!heatOffered) return null;
  const key = `${date}:${eventType}`;
  const found = (heat.windows || []).find((w) => w.key === key) || null;
  // A `past` entry is the pane's field for a window the briefing no longer serves
  // (outcome-rating-plan.md §2 #3). It is built for every unserved window with forecast rows,
  // today's not-yet-elapsed one included, because the pane cannot follow the app clock — so it
  // counts here only while THIS view agrees the window has gone (`activeWindowPast`, per render).
  // Otherwise a D-13 filler would paint a field and a colour key it has never had.
  if (found?.past && !activeWindowPast) return null;
  return found;
}

/**
 * The places the field is allowed to count.
 *
 * <p>⚠️ <b>Deliberately NOT the marker population.</b> The map defaults to 3★-and-above, and a
 * field filtered by that threshold would paint only the good news — every region green, the
 * gradient the feature exists to show flattened away. A red area is information.
 *
 * <p>⚠️ <b>And deliberately NOT the planning area either.</b> The first cut narrowed the field
 * with the "My area" segment, following the prototype (`map-tab.js`'s `visible()`), and the plan
 * overrules the prototype here in five places: §3 quotes the design's own rule that <em>the lens
 * does not filter the field</em>; §4.5 gives the segment as <em>fitBounds</em> and lists the
 * opening bounds separately; §9 Q4 keeps "should the field respect drive time" OPEN and says
 * revisit only with evidence; and both {@code planningArea.js} and {@code WindowFirstHeatStrip}
 * carry the same warning in as many words — handing {@code areaSpots} to the kernel turns the
 * framing into a reach filter. P2 chose the strip's footer wording <em>because</em> the field is
 * not area-filtered, so filtering here would have made one caption false on the tab next door.
 * The segment moves the camera; it does not decide which forecasts exist.
 *
 * <p>The dark-sky toggle is the one control that does narrow the field (§4.5, D7), and the
 * difference is not arbitrary: darkness is a property of the PLACE, and how far you would drive
 * is a property of the reader. Bortle 1–9, lower is darker, threshold {@code <= 4} — the bundle's
 * `>= 3.8` is its own mock scale inverted and must never be ported.
 */
export function heatSpotPoolFor({ heatOffered, heat, darkSkyFilter }) {
  if (!heatOffered || !darkSkyFilter) return null;
  return (heat.spots || []).filter(isDarkSkyLocation);
}

/**
 * Every place's state in the window on screen, by `heatSpotKey` — present ONLY for a shaped body, and
 * the one place `gated` is read from. Solar: the window's `heat.windowStates` entry (each state from
 * the score row's own `gated: true`). ASTRO: the same marker on the night's conditions rows (an
 * unmarked row is `rated` for this purpose; a place with no row is absent, so it makes no claim). An
 * aurora night is Pro-only data and is never gated.
 */
export function activeStatesFor({ shaped, heatOffered, isAstroMode, isAuroraMode, heat, astroScores, heatWindow }) {
  if (!shaped || !heatOffered) return null;
  if (isAstroMode) {
    const states = new Map();
    for (const spot of heat.spots || []) {
      const row = astroScores[spot.name];
      if (row) states.set(heatSpotKey(spot), row.gated === true ? GATED_STATE : 'rated');
    }
    return states;
  }
  if (isAuroraMode || !heatWindow) return null;
  return heat.windowStates?.get(heatWindow.key)?.states ?? null;
}

/**
 * The field's two grounds for a shaped body (S5a): the places outside the picks (the veil) and every
 * other place (what the veil yields to, and what the dashed outline traces). Narrowed exactly as the
 * colour is — by the dark-sky pool and a door's spot-set lens, never by the rating floor, chips, drive
 * or scope. Null when not shaped or when the window holds no place states (nothing is claimed).
 */
export function outsideGroundFor({ activeStates, shaped, heat, heatSpotPool, focusLensNames }) {
  if (!activeStates) return null;
  let pool = heatSpotPool || heat.spots || EMPTY_POINTS;
  if (focusLensNames) pool = pool.filter((s) => focusLensNames.has(s.name));
  return splitGround({ shaped, spots: pool, states: activeStates });
}

/** A catalogue spot carrying one star, in the shape the kernel reads. */
const spotPoint = (spot, score) => ({
  id: spot.id, name: spot.name, lat: spot.lat, lng: spot.lng, rid: spot.rid, r: [score],
});

/**
 * The astro field's own points — map-tab-v2-plan.md §3 P6. Astro carries no served window key
 * (it is not one of the briefing's rendered solar windows), so there is no pre-built entry in
 * `heat.pointsByKey` to read; this builds the equivalent shape directly off `astroScores`
 * (already fetched for the night on screen) joined against the catalogue's own lat/lng.
 *
 * <p>⚠️ <b>Filtered to scored locations BEFORE the field ever sees them.</b> P1's review
 * established that a kernel `score` callback returning `null`/`undefined` for an unrated spot
 * yields a NaN weight that poisons every field cell that spot touches — so this loop excludes an
 * unrated spot outright rather than including it with a placeholder score, the same discipline
 * `heatSpots.heatPointsFor` already applies to solar windows. The point carries its star at
 * `r[0]` (`POINT_SCORE_INDEX`), the exact shape `drawTiles` already reads for every other
 * window — no new callback or kernel change needed, since the "unscored" exclusion happens here,
 * before construction, rather than inside the paint.
 */
export function astroPointsFor({ isAstroMode, heat, astroScores }) {
  if (!isAstroMode || !heat?.spots?.length) return EMPTY_POINTS;
  const points = [];
  for (const spot of heat.spots) {
    const score = astroScores[spot.name]?.stars;
    if (typeof score !== 'number' || !Number.isFinite(score)) continue;
    points.push(spotPoint(spot, score));
  }
  return points;
}

/**
 * The aurora field's points (aurora-heat-plan.md §3 A2, D1): the astro arm's shape over aurora
 * stars. ⚠️ Which star follows the LIVE-NIGHT rule, not {@code getRatingForLocation}'s: on the
 * night in progress the live {@code auroraScores}, otherwise that night's STORED results —
 * `MapViewAuroraLiveNight.test.jsx` pins that rule as the
 * tab's behaviour. (Whether the callout's stored-first rule should follow is the plan's Q1.)
 * A location with no aurora rating is absent, never a 1★ placeholder.
 */
export function auroraPointsFor({ isAuroraMode, heat, liveAuroraOnScreen, auroraScores, storedAuroraResults }) {
  if (!isAuroraMode || !heat?.spots?.length) return EMPTY_POINTS;
  const points = [];
  for (const spot of heat.spots) {
    // Live first on the night in progress, but a spot the live cache does not hold falls back to
    // its stored result: `auroraScores` is empty whenever the alert is below MODERATE, while
    // tonight's stored run can still exist — and the chips and pins read stored-first, so a
    // live-only field would be blank under rated chips and a "not scored" key (A2 review).
    const live = liveAuroraOnScreen ? auroraScores[spot.name]?.stars : undefined;
    const score = Number.isFinite(live) ? live : storedAuroraResults[spot.name]?.stars;
    if (typeof score !== 'number' || !Number.isFinite(score)) continue;
    points.push(spotPoint(spot, score));
  }
  return points;
}

/** A night field's confidence, capped inference from how far off the night is; null when the mode is off. */
export function nightConfidenceFor(modeOn, nightDate, mapTodayStr) {
  if (!modeOn) return null;
  return confidenceScalar(resolveConfidence(null, daysOut(nightDate, mapTodayStr)));
}

/** The points narrowed to a pool of spots, through the join's own id-first key. */
function inPool(points, pool) {
  const allowed = new Set(pool.map(heatSpotKey));
  return points.filter((p) => allowed.has(heatSpotKey(p)));
}

/**
 * This window's kernel points, narrowed to that pool.
 *
 * <p>The catalogue carries `bortleClass` and the points do not — `heatSpots.js` says so in as
 * many words ("P4's dark-sky filter wants the whole catalogue; only the kernel wants points"), so
 * the filter is decided on spots and applied to points through the join's own id-first key.
 *
 * <p>ASTRO takes its own point set (above) rather than this join: it has no `heat.pointsByKey`
 * entry (no served window key), and its roster is dark-sky-enriched by construction, so the
 * dark-sky pool this join exists to apply would be a no-op filter over an already-narrower set.
 */
export function unlensedPointsFor({
  isAstroMode, astroHeatPoints, isAuroraMode, auroraHeatPoints, heatOffered, heatWindow, heat, heatSpotPool,
}) {
  if (isAstroMode) return astroHeatPoints;
  if (isAuroraMode) {
    // The dark-sky toggle narrows the aurora field exactly as it narrows a solar one (the chips
    // and pins already follow it): darkness is a property of the place. Astro does not, by
    // construction — its roster is dark-sky-enriched already (see above).
    if (!heatSpotPool) return auroraHeatPoints;
    return inPool(auroraHeatPoints, heatSpotPool);
  }
  if (!heatOffered || !heatWindow) return EMPTY_POINTS;
  const points = heat.pointsByKey?.get(heatWindow.key) || EMPTY_POINTS;
  if (!heatSpotPool) return points;
  return inPool(points, heatSpotPool);
}

/**
 * The "not rated yet" places the field hatches around (thin-sample plan F4) — SOLAR windows only,
 * past ones included, never an astro or aurora night, and none while the window has no rating at
 * all (`windowUnscoredFor` is the existing predicate; the same evidence is asked here, because this
 * hatch is made before it).
 *
 * <p>⚠️ <b>Narrowed exactly as the colour is.</b> The field is deliberately not narrowed by the
 * rating floor, subject chips, drive or scope (see `heatSpotPool`), so neither is the hatch; the
 * two narrowings that DO reach the colour, the dark-sky pool and a door's named spot-set lens, reach
 * the hatch through the same joins. Otherwise a place the colour layer excludes by a filter would be
 * claimed as "not rated yet", which is a claim about the forecast the filter has no standing to make.
 */
export function unratedPointsFor({
  isAstroMode, isAuroraMode, heatOffered, heatWindow, heat, heatSpotPool, focusLensNames, shaped,
}) {
  if (isAstroMode || isAuroraMode || !heatOffered || !heatWindow) return EMPTY_POINTS;
  // The window's served best star is stripped from a shaped (Lite) body, so "is anything here rated"
  // is asked of the place states there (S5a); everyone else keeps the served figure.
  const windowRated = shaped
    ? hasRatedState(heat.windowStates?.get(heatWindow.key)?.states)
    : heatWindow.bestRating != null;
  if (!windowRated) return EMPTY_POINTS;
  let points = heat.windowStates?.get(heatWindow.key)?.unrated || EMPTY_POINTS;
  if (heatSpotPool) points = inPool(points, heatSpotPool);
  if (focusLensNames) points = points.filter((p) => focusLensNames.has(p.name));
  return points;
}

/**
 * Whether the payload says nothing in the selected window is rated — the Plan tab's mark, adapted
 * to a host with no plate to hatch.
 *
 * <p>⚠️ <b>The window's served {@code bestRating}, never a point count.</b> Two different point
 * counts were tried and both were wrong evidence. {@code heatPoints} is narrowed by the dark-sky
 * toggle, so a reader who filtered every Bortle ≤ 4 location out of a well-rated window would
 * have been told the forecast was unscored. The unfiltered set fixes that and is still wrong for
 * a subtler reason the strip's class comment records: an empty point set is a fact about the
 * join behind the picture, and in production three windows the payload was rating had one.
 *
 * <p>⚠️ <b>This flag answers the KEY's question — "is there a painted field with a rating behind
 * it" — and is NOT the "not scored yet" line's gate on a filler row</b> (plan-card-verdict-honesty
 * H3, 2026-10-13). On a D-13 filler row it is true whatever the chips show, because no field is
 * painted there ({@code heat.pointsByKey} is keyed by the rendered windows), so the key stays
 * withheld; the LINE asks the different question "did the forecast rate nothing here" and
 * consults the score index for a filler row — see {@code fillerHasRatings} and
 * {@code unscoredLineShown}. Reading this one flag for both is what drew "not scored yet" over
 * 26 rated chips and "14 rated" in the footer (Friday sunset, production, 2026-10-13).
 *
 * <p>⚠️ <b>A null {@code heatWindow} counts as unscored too, and used to not.</b> This read
 * {@code heatWindow && heatWindow.bestRating == null}, excused by "the selector already says
 * 'No forecast window' for that, and it is a statement about the CAMERA rather than about the
 * forecast". The second half is a fair distinction; the first half was **false**, and it is what
 * made the bug. `WindowControl` says "No forecast window" only when NO EV row matches the map's
 * date/event — and a **D-13 filler row** (a forecast date past the briefing's served windows)
 * matches perfectly well, being an ordinary enabled row the `›` stepper walks straight into. So
 * on a filler row the reader got no message AND, because this flag was false, the colour key
 * rendered above a field painting nothing: a key to a gradient that was not there.
 *
 * <p>It went unnoticed because the medallions used to fill that screen — the tab's Heat view
 * faded them back in past the handover band, so "empty" read as "sparse". Hiding them
 * unconditionally (#747) is what exposed it. `heatWindow?.bestRating == null` now covers both
 * "no served window for this date/event" and "served, nothing rated", which are the same answer
 * to the only question the key asks: is there a rating behind this picture.
 *
 * <p>The camera-vs-forecast distinction the old comment reached for is kept, but where it
 * belongs — on the MESSAGE, not on the key. See {@code unscoredLineShown}: the key is withheld
 * whenever nothing is rated, while the line additionally stays quiet on a date the EV list has no
 * row for, so the selector's own "No forecast window" is not answered twice.
 *
 * <p>ASTRO has no {@code heatWindow} at all (no served window key), so it asks the same question
 * of its own point set directly — every entry in {@code astroHeatPoints} was already filtered to
 * a real score, so an empty set is "nothing here is rated" once the night has ANSWERED.
 *
 * <p>⚠️ Not before it has: while a night's own request is in flight with no preview rows to draw,
 * the set is empty for want of an answer, and this line still says "not scored" beside a callout
 * reading "Loading…" — holding it back needs a third, loading state for the colour key this
 * toggles against; the changelog states it as a limit. Once that request has FAILED, the line
 * says what the callout says instead ({@code unscoredLineText}): through an outage the two used to
 * contradict each other outright, "not scored yet" beside "Couldn’t load — trying again".
 */
export function windowUnscoredFor({
  heatOffered, isAstroMode, astroHeatPoints, isAuroraMode, auroraHeatPoints, shaped, activeStates, heatWindow,
}) {
  if (!heatOffered) return false;
  if (isAstroMode) return astroHeatPoints.length === 0;
  if (isAuroraMode) return auroraHeatPoints.length === 0;
  // A shaped body carries no served best star (the server strips it for Lite), so the question
  // goes to the place states: is any of the reader's own places rated in this window.
  if (shaped) return !hasRatedState(activeStates);
  return heatWindow?.bestRating == null;
}
