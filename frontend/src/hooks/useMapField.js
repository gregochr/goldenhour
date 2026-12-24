/**
 * The heat field's model for the window on screen: the opt-in, the colour key, the places and points the field paints,
 * and whether anything there is rated. The steps are `utils/mapField.js`.
 */
import { useMemo } from 'react';
import { fadeAt } from '../utils/heatHandover.js';
import {
  activeStatesFor, astroPointsFor, auroraPointsFor, colourKeyFor, heatSpotPoolFor, heatWindowFor, nightConfidenceFor,
  outsideGroundFor, unlensedPointsFor, unratedPointsFor, windowUnscoredFor,
} from '../utils/mapField.js';
import { standGroundFor } from '../utils/mapViewModel.js';

/** The window the field paints and the places it may count. */
function useFieldWindow({
  heat, heatOffered, date, eventType, activeWindowPast, darkSkyFilter, focusLensNames,
  isAstroMode, isAuroraMode, astroScores,
}) {
  const heatWindow = useMemo(
    () => heatWindowFor({ heatOffered, heat, date, eventType, activeWindowPast }),
    [heatOffered, heat, date, eventType, activeWindowPast],
  );

  const heatSpotPool = useMemo(
    () => heatSpotPoolFor({ heatOffered, heat, darkSkyFilter }),
    [heatOffered, heat, darkSkyFilter],
  );

  /**
   * The briefing body was shaped by the reader's sub-region picks (S5a) — the pane's `heat.shaped`,
   * `Array.isArray` of the served `allowedLocationIds`. Never the role, never a client membership test.
   */
  const shaped = heat?.shaped === true;

  const activeStates = useMemo(
    () => activeStatesFor({ shaped, heatOffered, isAstroMode, isAuroraMode, heat, astroScores, heatWindow }),
    [shaped, heatOffered, isAstroMode, isAuroraMode, heat, astroScores, heatWindow],
  );

  const outsideGround = useMemo(
    () => outsideGroundFor({ activeStates, shaped, heat, heatSpotPool, focusLensNames }),
    [activeStates, shaped, heat, heatSpotPool, focusLensNames],
  );

  return { heatWindow, heatSpotPool, shaped, activeStates, outsideGround };
}

/** The night fields' own points and confidence. */
function useNightField({
  heat, isAstroMode, isAuroraMode, astroScores, liveAuroraOnScreen, auroraScores, storedAuroraResults,
  nightDate, mapTodayStr,
}) {
  const astroHeatPoints = useMemo(
    () => astroPointsFor({ isAstroMode, heat, astroScores }),
    [isAstroMode, heat, astroScores],
  );

  const auroraHeatPoints = useMemo(
    () => auroraPointsFor({ isAuroraMode, heat, liveAuroraOnScreen, auroraScores, storedAuroraResults }),
    [isAuroraMode, heat, liveAuroraOnScreen, auroraScores, storedAuroraResults],
  );

  /** The aurora field's own confidence — the astro arm's formula, on the aurora night (plan D2). */
  const auroraConfidenceScalar = useMemo(
    () => nightConfidenceFor(isAuroraMode, nightDate, mapTodayStr),
    [isAuroraMode, nightDate, mapTodayStr],
  );

  /**
   * The astro field's own confidence — adversarial review finding (real #3). Astro carries no
   * `heat.windows` entry, so `heatWindow?.conf` (the solar path's own scalar, computed once in
   * `WindowFirstMapPane.jsx`) is always null for it, and the field was painting at full strength
   * regardless of horizon. Computed with the identical formula `utils/mapEvents.js`'s `nightRow`
   * uses for the astro EV row's own `confidence` field (`resolveConfidence(null, daysOut(...))`,
   * capped-inference since astro serves no confidence of its own) — re-derived here rather than
   * read off the EV list so this does not depend on `findEvIndex` having found a match.
   */
  const astroConfidenceScalar = useMemo(
    () => nightConfidenceFor(isAstroMode, nightDate, mapTodayStr),
    [isAstroMode, nightDate, mapTodayStr],
  );

  return { astroHeatPoints, auroraHeatPoints, auroraConfidenceScalar, astroConfidenceScalar };
}

/** The field's points after the dark-sky pool and the door's lens, and the two grounds drawn beside them. */
function useFieldPoints({
  heat, heatOffered, isAstroMode, isAuroraMode, heatWindow, heatSpotPool, focusLensNames, shaped,
  astroHeatPoints, auroraHeatPoints, regionVerdictIndex, date, eventType,
}) {
  const heatPointsUnlensed = useMemo(
    () => unlensedPointsFor({
      isAstroMode, astroHeatPoints, isAuroraMode, auroraHeatPoints, heatOffered, heatWindow, heat, heatSpotPool,
    }),
    [isAstroMode, astroHeatPoints, isAuroraMode, auroraHeatPoints, heatOffered, heatWindow, heat, heatSpotPool],
  );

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

  const unratedPoints = useMemo(
    () => unratedPointsFor({
      isAstroMode, isAuroraMode, heatOffered, heatWindow, heat, heatSpotPool, focusLensNames, shaped,
    }),
    [isAstroMode, isAuroraMode, heatOffered, heatWindow, heat, heatSpotPool, focusLensNames, shaped],
  );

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

  return { heatPoints, unratedPoints, standGround };
}

/** The heat field's model, as one object. */
export function useMapField({
  heat, date, eventType, activeWindowPast, darkSkyFilter, focusLensNames, isAstroMode, isAuroraMode, astroScores,
  liveAuroraOnScreen, auroraScores, storedAuroraResults, nightDate, mapTodayStr, regionVerdictIndex, ramp, zoom,
}) {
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
  const colourKey = colourKeyFor(isAuroraMode, ramp);
  /**
   * The Legend panel's own handover fraction (map-tab-v2-plan.md §3 P10) — `MapHeatLayer.fadeAt`
   * re-exported via `utils/heatHandover.js` so this reads it without eagerly importing
   * `MapHeatLayer.jsx`'s own `d3-geo` chain (see that module's own class doc for why it is lazy).
   * ⚠️ Said "the same number the canvas fade paints from"; it is the same FUNCTION, but the
   * `markers` half no longer paints anything — see `MapLegendPanel`'s own note. Zero while there is no field to hand over at all — the panel is
   * withheld entirely in that case (below), but the prop stays a plain number either way.
   */
  const legendHandoverFraction = heatOffered ? fadeAt(zoom).markers : 0;

  const { heatWindow, heatSpotPool, shaped, activeStates, outsideGround } = useFieldWindow({
    heat, heatOffered, date, eventType, activeWindowPast, darkSkyFilter, focusLensNames,
    isAstroMode, isAuroraMode, astroScores,
  });
  const { astroHeatPoints, auroraHeatPoints, auroraConfidenceScalar, astroConfidenceScalar } = useNightField({
    heat, isAstroMode, isAuroraMode, astroScores, liveAuroraOnScreen, auroraScores, storedAuroraResults,
    nightDate, mapTodayStr,
  });
  const { heatPoints, unratedPoints, standGround } = useFieldPoints({
    heat, heatOffered, isAstroMode, isAuroraMode, heatWindow, heatSpotPool, focusLensNames, shaped,
    astroHeatPoints, auroraHeatPoints, regionVerdictIndex, date, eventType,
  });
  const stoodPoints = standGround.stood;

  const windowUnscored = windowUnscoredFor({
    heatOffered, isAstroMode, astroHeatPoints, isAuroraMode, auroraHeatPoints, shaped, activeStates, heatWindow,
  });

  return {
    heatOffered, colourKey, legendHandoverFraction, heatWindow, shaped, activeStates, outsideGround,
    auroraConfidenceScalar, astroConfidenceScalar, heatPoints, unratedPoints, standGround, stoodPoints, windowUnscored,
  };
}
