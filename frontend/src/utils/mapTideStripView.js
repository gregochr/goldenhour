/** The Map's Tide strip: its model and the two clock times its chart labels. */
import { siblingEventTime, stripModel } from './mapTideFit.js';

/**
 * Builds what the strip draws from the window on screen, the labelled spots and the map's viewport.
 *
 * @returns {{tideStripModel: object, tideStripSunriseTime: ?string, tideStripSunsetTime: ?string}}
 */
export function buildTideStripView({
  activeMapEvent, labelSpots, tideViewBounds, mapEvents, activeEvIndex, mapTideIndex,
}) {
  /**
   * The tide strip's own per-render model (tide-window-plan.md T6) — one call into the pure
   * {@code mapTideFit.stripModel}, built fresh every render like {@code mapEvents}/{@code
   * evVerdicts}/{@code nextTwo} in `MapView` and for the identical reason: {@code mapEvents} is a new
   * array every render, so a {@code useMemo} listing it could never hit (T3's own documented tension
   * over the "two independent memos" split — inert until a measured cost says otherwise).
   *
   * <p>{@code labelSpots} is the same pool `MapLabels` draws from, so the strip's counts
   * can never disagree with a chip a reader is looking at. {@code tideViewBounds} is the TAB's own
   * Leaflet viewport (read in `MapView`).
   */
  const tideStripModel = stripModel({
    row: activeMapEvent,
    spots: labelSpots,
    bounds: tideViewBounds,
    evRows: mapEvents,
    evIndex: activeEvIndex,
    idx: mapTideIndex,
  });

  /**
   * The sunrise/sunset clock times the strip's chart labels — a lookup over the SAME EV list
   * (tide-window-plan.md T6, `mapTideFit.siblingEventTime`), never a client-side formula:
   * {@code BriefingWindowTide} states WHERE the sun rises/sets on the tide axis but not the clock
   * time itself, and the sibling SUNRISE/SUNSET row for this date already carries it, served.
   * Skipped entirely while the strip is not visible — there is nothing for either label to draw.
   */
  const tideStripSunriseTime = tideStripModel.visible
    ? siblingEventTime(mapEvents, activeMapEvent?.date, 'SUNRISE') : null;
  const tideStripSunsetTime = tideStripModel.visible
    ? siblingEventTime(mapEvents, activeMapEvent?.date, 'SUNSET') : null;

  return { tideStripModel, tideStripSunriseTime, tideStripSunsetTime };
}
