import { useMemo } from 'react';
import {
  buildHeatPointSets, buildHeatSpots, buildHeatWindowStates, buildUnratedPointSets,
} from '../utils/heatSpots.js';
import { stoodPointSetsOf } from '../utils/mapStandDown.js';
import { buildGroundSets } from '../utils/pickScope.js';

/**
 * The heat point sets' empty value, which is a MAP — the shape `buildHeatPointSets` returns and the
 * shape `WindowFirstHeatStrip`'s PropTypes require. It was `EMPTY_ARRAY`, which every consumer
 * survived only because they reach for it as `pointSets?.get?.(key)`; a consumer that iterated it,
 * or a PropTypes check on a provider-less render, would have found an array under a Map's name.
 */
export const EMPTY_POINT_SETS = new Map();
export const EMPTY_GROUND_SETS = new Map();

/**
 * The heat field's catalogue and the per-window point and ground sets built from it.
 *
 * @param {Array} locations the enabled roster
 * @param {Array} scoreRows the served rating rows
 * @param {Array} upcomingEvents the events rendered, in order
 * @param {?Set} allowedIdSet the served allowed ids, on a shaped body only
 * @param {boolean} scoresLoaded whether the ratings reply has been received
 * @returns {{heatSpots: Array, heatPointSets: Map, heatUnratedSets: Map, heatStoodSets: Map,
 *           heatGroundSets: Map}}
 */
export default function useHeatJoin(locations, scoreRows, upcomingEvents, allowedIdSet, scoresLoaded) {
  /**
   * The heat field's catalogue: one spot per joinable location, carrying one score per rendered
   * window. Derived HERE for the same reason the cards are — the strip, the row maps and the Map
   * tab are three views of one join, and three copies of it are three chances to disagree about
   * which locations exist.
   *
   * <p>Memoised on its real inputs (plan §5.4). The provider re-renders on every health SSE tick,
   * every poll and every focus event, and this walks the whole roster against the whole score
   * response; the prototype's unmemoised equivalent cost seconds per repaint.
   */
  const heatSpots = useMemo(
    () => buildHeatSpots(locations, scoreRows, upcomingEvents, allowedIdSet),
    [locations, scoreRows, upcomingEvents, allowedIdSet],
  );

  /**
   * The kernel-ready points, keyed {@code date:targetType} — the same windows, each with its
   * unscored locations withdrawn. Separate from the catalogue because they are different shapes
   * for different consumers (P3's labels and P4's dark-sky filter want every spot; only the
   * kernel wants points), not because they change on different beats — they recompute together.
   */
  const heatPointSets = useMemo(
    () => buildHeatPointSets(heatSpots, upcomingEvents),
    [heatSpots, upcomingEvents],
  );

  /**
   * The unrated places per window, keyed like {@link heatPointSets} — what the Plan thumbnails and
   * the open row's field hatch as "not rated yet" (thin-sample plan F2).
   *
   * <p>⚠️ Empty until {@code scoresLoaded}: while {@code /evaluate/scores} is in flight (and for good
   * if it fails) {@code scoreRows} is empty, so every sky place would read as unrated and the hatch
   * would cover the whole map under a briefing that already rates the window. The same success-only
   * flag the strip's unscored mark uses.
   */
  const heatUnratedSets = useMemo(
    () => (scoresLoaded ? buildUnratedPointSets(heatSpots, upcomingEvents) : EMPTY_POINT_SETS),
    [scoresLoaded, heatSpots, upcomingEvents],
  );

  /**
   * The weather-stood places per window, keyed like {@link heatPointSets} — what the Plan
   * thumbnails and the open row's field hatch as "stood down" (big-seas plan F4), so the Plan and
   * the Map agree on stood ground. Solar windows with evidence only, {@code TIDE_MISALIGNED}
   * excluded ({@code stoodPointSetsOf}); a window with nothing stood has no entry.
   *
   * <p>⚠️ Empty until {@code scoresLoaded}, for the same reason as {@link heatUnratedSets}.
   */
  const heatStoodSets = useMemo(
    () => (scoresLoaded
      ? stoodPointSetsOf(buildHeatWindowStates(heatSpots, upcomingEvents))
      : EMPTY_POINT_SETS),
    [scoresLoaded, heatSpots, upcomingEvents],
  );

  /**
   * The Plan thumbnails' two grounds per window — the places outside the reader's sub-regions and every other
   * place — for a body the server SHAPED by their picks (S5b-1); an empty Map for everyone else, so a Pro, Admin
   * or flag-off thumbnail is handed nothing new. Built from the same place states the Map reads.
   */
  const heatGroundSets = useMemo(
    () => (allowedIdSet ? buildGroundSets(heatSpots, upcomingEvents, scoresLoaded) : EMPTY_GROUND_SETS),
    [allowedIdSet, heatSpots, upcomingEvents, scoresLoaded],
  );

  return {
    heatSpots, heatPointSets, heatUnratedSets, heatStoodSets, heatGroundSets,
  };
}
