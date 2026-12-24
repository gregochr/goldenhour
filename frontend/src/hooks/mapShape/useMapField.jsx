import { useMemo } from 'react';
import { buildBriefingScoreIndex } from '../../utils/briefingScoreIndex.js';
import { AURORA_RAMP } from '../../utils/auroraRamp.js';
import { fadeAt } from '../../utils/heatHandover.js';
import { isDarkSkyLocation } from '../../utils/locationPredicates.js';
import { heatSpotKey } from '../../utils/heatSpots.js';
import { GATED_STATE, hasRatedState, splitGround } from '../../utils/pickScope.js';
import { EMPTY_POINTS, standGroundFor } from '../../utils/mapViewModel.js';
import { confidenceScalar, daysOut, resolveConfidence } from '../../utils/confidenceUtils.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapField({
  datesOut, nightOut, nightRunsOut, props, ramp, reachOut, scopeOut, theme, windowStateOut, zoom,
}) {
  const { activeWindowPast, mapTodayStr } = datesOut;
  const { astroScores, storedAuroraResults } = nightRunsOut;
  const { auroraScores, liveAuroraOnScreen } = nightOut;
  const { briefingScores, date, heat, regionVerdictIndex } = props;
  const { darkSkyFilter, focusLensNames } = reachOut;
  const { eventType, nightDate } = windowStateOut;
  const { heatArea, heatFitNonce, jumpFitOverride, picksView } = scopeOut;
  // Index briefing scores once per map so the per-location lookup is O(1), instead of scanning the
  // whole Map for every location.
  const briefingScoreIndex = useMemo(() => buildBriefingScoreIndex(briefingScores), [briefingScores]);

  const isAuroraMode = eventType === 'AURORA';
  // The map SURFACE's theme (Fell F4b, aurora "lit" addendum A, the night island): an aurora window paints the basemap and
  // every painter inside the map dark even on a light page. The toolbar, legend, panels, peek sheet and header keep
  // `theme`. `MapSurfaceThemeContext` carries it to the painters; `data-map-surface` scopes the CSS-drawn chrome's block.
  const mapSurfaceTheme = isAuroraMode ? 'dark' : theme;
  const isAstroMode = eventType === 'ASTRO';

  /**
   * The heat field's opt-in, and the one place it is decided.
   *
   * <p>`heat` defaults to null and only `WindowFirstMapPane` passes it. With none, there is no
   * field and no toolbar.
   *
   * <p>Offered in every mode, AURORA included (aurora-heat-plan.md §3 A2). It was withheld there
   * until then, on the argument that aurora's marker quantity is latitude-led and a field over it
   * would be a smear over a signal the field's geography has nothing to say about. The field
   * paints each location's RATING, though, and that rating already folds in latitude, cloud and
   * sky darkness — the viewline carries the latitude signal on top of it.
   *
   * <p>ASTRO has painted the field since map-tab-v2-plan.md §3 P6 (see {@code astroHeatPoints});
   * aurora is its twin with a different score source and its own ramp ({@code auroraHeatPoints}).
   */
  const heatOffered = Boolean(heat?.enabled);
  /**
   * The colour key's words and gradient, one definition for the three places it is drawn (desktop
   * toolbar, the phone peek sheet's Layers legend, and the legacy toolbar branch). An aurora night
   * is painted in the aurora ramp and is a RATING, not a verdict, so its ends are 1★ and 5★ (the
   * solar "Poor"/"Worth it" are verdict words); the gradient is read at render, never memoised,
   * because the ramp is the one `scoreRamp` draws from.
   */
  const colourKey = isAuroraMode
    ? {
      aurora: true,
      gradient: AURORA_RAMP.gradientCss(),
      low: '1★',
      high: '5★',
      label: 'Colour key: the field runs from 1★ to 5★ aurora rating',
    }
    : {
      gradient: ramp.gradientCss,
      low: 'Poor',
      high: 'Worth it',
      label: 'Colour key: the field runs from Poor to Worth it',
    };
  /**
   * The Legend panel's own handover fraction (map-tab-v2-plan.md §3 P10) — `MapHeatLayer.fadeAt`
   * re-exported via `utils/heatHandover.js` so this reads it without eagerly importing
   * `MapHeatLayer.jsx`'s own `d3-geo` chain (see that module's own class doc for why it is lazy).
   * ⚠️ Said "the same number the canvas fade paints from"; it is the same FUNCTION, but the
   * `markers` half no longer paints anything — see `MapLegendPanel`'s own note. Zero while there is no field to hand over at all — the panel is
   * withheld entirely in that case (below), but the prop stays a plain number either way.
   */
  const legendHandoverFraction = heatOffered ? fadeAt(zoom).markers : 0;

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
  const heatWindow = useMemo(() => {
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
  }, [heatOffered, heat, date, eventType, activeWindowPast]);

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
  const heatSpotPool = useMemo(() => {
    if (!heatOffered || !darkSkyFilter) return null;
    return (heat.spots || []).filter(isDarkSkyLocation);
  }, [heatOffered, heat, darkSkyFilter]);

  /**
   * The briefing body was shaped by the reader's sub-region picks (S5a) — the pane's `heat.shaped`,
   * `Array.isArray` of the served `allowedLocationIds`. Never the role, never a client membership test.
   */
  const shaped = heat?.shaped === true;

  /**
   * Every place's state in the window on screen, by `heatSpotKey` — present ONLY for a shaped body, and
   * the one place `gated` is read from. Solar: the window's `heat.windowStates` entry (each state from
   * the score row's own `gated: true`). ASTRO: the same marker on the night's conditions rows (an
   * unmarked row is `rated` for this purpose; a place with no row is absent, so it makes no claim). An
   * aurora night is Pro-only data and is never gated.
   */
  const activeStates = useMemo(() => {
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
  }, [shaped, heatOffered, isAstroMode, isAuroraMode, heat, astroScores, heatWindow]);

  /**
   * The field's two grounds for a shaped body (S5a): the places outside the picks (the veil) and every
   * other place (what the veil yields to, and what the dashed outline traces). Narrowed exactly as the
   * colour is — by the dark-sky pool and a door's spot-set lens, never by the rating floor, chips, drive
   * or scope. Null when not shaped or when the window holds no place states (nothing is claimed).
   */
  const outsideGround = useMemo(() => {
    if (!activeStates) return null;
    let pool = heatSpotPool || heat.spots || EMPTY_POINTS;
    if (focusLensNames) pool = pool.filter((s) => focusLensNames.has(s.name));
    return splitGround({ shaped, spots: pool, states: activeStates });
  }, [activeStates, shaped, heat, heatSpotPool, focusLensNames]);

  /**
   * The astro field's own points — map-tab-v2-plan.md §3 P6. Astro carries no served window key
   * (it is not one of the briefing's rendered solar windows), so there is no pre-built entry in
   * `heat.pointsByKey` to read; this builds the equivalent shape directly off `astroScores`
   * (already fetched for `nightDate` above) joined against the catalogue's own lat/lng.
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
  const astroHeatPoints = useMemo(() => {
    if (!isAstroMode || !heat?.spots?.length) return EMPTY_POINTS;
    const points = [];
    for (const spot of heat.spots) {
      const score = astroScores[spot.name]?.stars;
      if (typeof score !== 'number' || !Number.isFinite(score)) continue;
      points.push({
        id: spot.id, name: spot.name, lat: spot.lat, lng: spot.lng, rid: spot.rid, r: [score],
      });
    }
    return points;
  }, [isAstroMode, heat, astroScores]);

  /**
   * The aurora field's points (aurora-heat-plan.md §3 A2, D1): the astro arm's shape over aurora
   * stars. ⚠️ Which star follows the LIVE-NIGHT rule, not {@code getRatingForLocation}'s: on the
   * night in progress the live {@code auroraScores}, otherwise that night's STORED results —
   * `MapViewAuroraLiveNight.test.jsx` pins that rule as the
   * tab's behaviour. (Whether the callout's stored-first rule should follow is the plan's Q1.)
   * A location with no aurora rating is absent, never a 1★ placeholder.
   */
  const auroraHeatPoints = useMemo(() => {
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
      points.push({
        id: spot.id, name: spot.name, lat: spot.lat, lng: spot.lng, rid: spot.rid, r: [score],
      });
    }
    return points;
  }, [isAuroraMode, heat, liveAuroraOnScreen, auroraScores, storedAuroraResults]);

  /** The aurora field's own confidence — the astro arm's formula, on the aurora night (plan D2). */
  const auroraConfidenceScalar = useMemo(() => {
    if (!isAuroraMode) return null;
    return confidenceScalar(resolveConfidence(null, daysOut(nightDate, mapTodayStr)));
  }, [isAuroraMode, nightDate, mapTodayStr]);

  /**
   * The astro field's own confidence — adversarial review finding (real #3). Astro carries no
   * `heat.windows` entry, so `heatWindow?.conf` (the solar path's own scalar, computed once in
   * `WindowFirstMapPane.jsx`) is always null for it, and the field was painting at full strength
   * regardless of horizon. Computed with the identical formula `utils/mapEvents.js`'s `nightRow`
   * uses for the astro EV row's own `confidence` field (`resolveConfidence(null, daysOut(...))`,
   * capped-inference since astro serves no confidence of its own) — re-derived here rather than
   * read off the EV list so this does not depend on `findEvIndex` having found a match.
   */
  const astroConfidenceScalar = useMemo(() => {
    if (!isAstroMode) return null;
    return confidenceScalar(resolveConfidence(null, daysOut(nightDate, mapTodayStr)));
  }, [isAstroMode, nightDate, mapTodayStr]);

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
  const heatPointsUnlensed = useMemo(() => {
    if (isAstroMode) return astroHeatPoints;
    if (isAuroraMode) {
      // The dark-sky toggle narrows the aurora field exactly as it narrows a solar one (the chips
      // and pins already follow it): darkness is a property of the place. Astro does not, by
      // construction — its roster is dark-sky-enriched already (see above).
      if (!heatSpotPool) return auroraHeatPoints;
      const allowedAurora = new Set(heatSpotPool.map(heatSpotKey));
      return auroraHeatPoints.filter((p) => allowedAurora.has(heatSpotKey(p)));
    }
    if (!heatOffered || !heatWindow) return EMPTY_POINTS;
    const points = heat.pointsByKey?.get(heatWindow.key) || EMPTY_POINTS;
    if (!heatSpotPool) return points;
    const allowed = new Set(heatSpotPool.map(heatSpotKey));
    return points.filter((p) => allowed.has(heatSpotKey(p)));
  }, [isAstroMode, astroHeatPoints, isAuroraMode, auroraHeatPoints, heatOffered, heatWindow, heat, heatSpotPool]);

  /**
   * The field's points after the door's named spot-set lens (`focusLensNames`), if one stands: the
   * field paints ONLY those spots while it does, and is whole again the moment `clear` removes it
   * (this is a filter of the same array, not a second store, so there is nothing to restore).
   */
  const heatPoints = useMemo(() => (
    focusLensNames
      ? heatPointsUnlensed.filter((p) => focusLensNames.has(p.name))
      : heatPointsUnlensed
  ), [heatPointsUnlensed, focusLensNames]);

  /**
   * The "not rated yet" places the field hatches around (thin-sample plan F4) — SOLAR windows only,
   * past ones included, never an astro or aurora night, and none while the window has no rating at
   * all (`windowUnscored`, declared below, is the existing predicate; its inputs are repeated here
   * because the hooks must precede it).
   *
   * <p>⚠️ <b>Narrowed exactly as the colour is.</b> The field is deliberately not narrowed by the
   * rating floor, subject chips, drive or scope (see `heatSpotPool`), so neither is the hatch; the
   * two narrowings that DO reach the colour, the dark-sky pool and a door's named spot-set lens, reach
   * the hatch through the same joins. Otherwise a place the colour layer excludes by a filter would be
   * claimed as "not rated yet", which is a claim about the forecast the filter has no standing to make.
   */
  const unratedPoints = useMemo(() => {
    if (isAstroMode || isAuroraMode || !heatOffered || !heatWindow) return EMPTY_POINTS;
    // The window's served best star is stripped from a shaped (Lite) body, so "is anything here rated"
    // is asked of the place states there (S5a); everyone else keeps the served figure.
    const windowRated = shaped
      ? hasRatedState(heat.windowStates?.get(heatWindow.key)?.states)
      : heatWindow.bestRating != null;
    if (!windowRated) return EMPTY_POINTS;
    let points = heat.windowStates?.get(heatWindow.key)?.unrated || EMPTY_POINTS;
    if (heatSpotPool) {
      const allowed = new Set(heatSpotPool.map(heatSpotKey));
      points = points.filter((p) => allowed.has(heatSpotKey(p)));
    }
    if (focusLensNames) points = points.filter((p) => focusLensNames.has(p.name));
    return points;
  }, [isAstroMode, isAuroraMode, heatOffered, heatWindow, heat, heatSpotPool, focusLensNames, shaped]);

  /**
   * The stand-down ground (big-seas plan F3): the places this window stood down FOR THE WEATHER,
   * the rated points the hatch's mask yields to, and the regions that earn a "stood down" label.
   *
   * <p>SOLAR windows only (past ones included), never an astro or aurora night.
   * ⚠️ <b>Gated on evidence, not on {@code heatWindow.bestRating}</b>: a window where every place
   * stood down has no rated place, and that is the window this exists for. The evidence is the
   * window's states holding at least one rated or stood place, so an empty or failed scores response
   * (which reads every place unrated) draws nothing. {@code TIDE_MISALIGNED} is not "ruled out by the
   * weather" and is excluded. Narrowed ONLY by the dark-sky pool and the door's spot-set lens, as the
   * colour and the unrated hatch are; the rating floor, chips, drive and scope never reach it.
   */
  const standGround = useMemo(() => standGroundFor({
    isAstroMode, isAuroraMode, heatOffered, heatWindow, heat, heatSpotPool, focusLensNames,
    regionVerdictIndex, date, eventType,
  }), [isAstroMode, isAuroraMode, heatOffered, heatWindow, heat, heatSpotPool, focusLensNames,
    regionVerdictIndex, date, eventType]);
  const stoodPoints = standGround.stood;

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
  const windowUnscored = Boolean(
    heatOffered && (isAstroMode
      ? astroHeatPoints.length === 0
      : isAuroraMode
        ? auroraHeatPoints.length === 0
        // A shaped body carries no served best star (the server strips it for Lite), so the question
        // goes to the place states: is any of the reader's own places rated in this window.
        : shaped ? !hasRatedState(activeStates) : heatWindow?.bestRating == null),
  );

  /**
   * The camera's framing for each segment state — `null` when the roster cannot supply a box.
   *
   * <p>`jumpFitOverride` (map-tab-v2-plan.md §3 P11) wins outright while set — see its own
   * declaration for why an override, not a second controller, is what keeps a region jump and an
   * ordinary scope press from racing each other's `fitBounds` call in the same commit.
   */
  const picksSegment = shaped && heat?.allowedBounds != null;
  const picksBounds = !picksSegment || picksView == null ? null
    : (picksView === 'picks' ? heat?.allowedBounds : heat?.catalogueBounds) || null;
  const heatBounds = jumpFitOverride
    ? jumpFitOverride.bounds
    : picksBounds || (heatArea ? heat?.areaBounds : heat?.catalogueBounds) || null;
  const heatBoundsNonce = jumpFitOverride ? jumpFitOverride.nonce : heatFitNonce;
  /** `[40, 40]` for a region jump (the design bundle's own `jumpTo`), `[28, 28]` otherwise. */
  const heatBoundsPadding = jumpFitOverride ? [40, 40] : [28, 28];
  /** The box the map OPENS on, which is the area one whenever a field exists at all. */
  const openingBounds = (heat?.enabled ? heat.areaBounds : null) || null;

  return {
    activeStates, astroConfidenceScalar, auroraConfidenceScalar, briefingScoreIndex, colourKey, heatBounds,
    heatBoundsNonce, heatBoundsPadding, heatOffered, heatPoints, heatWindow, isAstroMode, isAuroraMode,
    legendHandoverFraction, mapSurfaceTheme, openingBounds, outsideGround, picksSegment, shaped, standGround,
    stoodPoints, unratedPoints, windowUnscored,
  };
}