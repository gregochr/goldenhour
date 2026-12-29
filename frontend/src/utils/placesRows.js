import { areaFigure, onlyRuledOut, topWindowFor } from './planSearch.js';
import { areaMapWindow } from './areaFind.js';
import { isOutsidePicks } from './pickScope.js';

/** Below this the line reads quietly: the reader's own place has nothing worth a trip in the days we have scored. */
export const QUIET_BELOW = 3;

/**
 * The row's order once its figures are in (screen-spec.md D2): best served rating first, then drive minutes (an area
 * has none, so it ties like a place with an unknown drive), then name. A row that reads quiet (under 3★, not rated yet, or outside
 * the reader's picks) goes after every worthwhile one, in the same order among themselves, rated before unrated.
 *
 * @param {Array<{rating: ?number, drive: ?number, name: string}>} rows the rows in insertion order
 * @returns {Array} a new, sorted array
 */
function orderRows(rows) {
  const quiet = (row) => row.rating == null || row.rating < QUIET_BELOW;
  return [...rows].sort((a, b) => (
    Number(quiet(a)) - Number(quiet(b))
    || (b.rating ?? -1) - (a.rating ?? -1)
    || (a.drive ?? Infinity) - (b.drive ?? Infinity)
    || a.name.localeCompare(b.name)
  ));
}

/**
 * The reader's bookmarked areas and places as the rows Your places draws: areas then places in the order held until
 * the figures they are sorted by have landed, then {@link orderRows}.
 *
 * @param {object} args
 * @param {Array<object>} args.bookmarkedAreas the directory entries of the bookmarked areas
 * @param {Set<number>} args.placeIds the bookmarked place ids
 * @param {?Array<object>} args.spots the heat spots
 * @param {?Array<object>} args.windows the strip's descriptors
 * @param {?object} args.scoreIndex from {@code buildScoreIndex}
 * @param {?Map} args.reachById the reach map the page plans from
 * @param {*} args.allowedLocationIds the briefing's served allowed list
 * @param {?Map} args.outlook the area outlook by area id, or null before it lands
 * @returns {Array<object>} the rows
 */
export function placesRows({
  bookmarkedAreas, placeIds, spots, windows, scoreIndex, reachById, allowedLocationIds, outlook,
}) {
  const byId = new Map((spots || []).map((spot) => [spot.id, spot]));
  const areaRows = bookmarkedAreas.map((area) => {
    const figure = areaFigure(outlook?.get(area.id), windows);
    return {
      kind: 'area', key: `area:${area.id}`, area, name: area.name, figure, rating: figure?.topRating ?? null,
      drive: null,
    };
  });
  const placeRows = [...placeIds].map((id) => byId.get(id)).filter(Boolean).map((spot) => {
    const gated = isOutsidePicks(allowedLocationIds, spot.id);
    const top = gated ? null : topWindowFor(spot, windows, scoreIndex);
    return {
      kind: 'place', key: `place:${spot.id}`, spot, name: spot.name, gated, top,
      ruledOut: !gated && !top && onlyRuledOut(spot, windows, scoreIndex),
      rating: top?.rating ?? null, drive: reachById?.get(spot.id)?.driveMinutes ?? null,
    };
  });
  const insertion = [...areaRows, ...placeRows];
  // Sorted only once the figures are in: an area's arrive with the outlook, a place's with the score index.
  const figuresIn = (areaRows.length === 0 || outlook != null) && (placeRows.length === 0 || scoreIndex != null);
  return figuresIn ? orderRows(insertion) : insertion;
}

/**
 * The window a row's chip opens the map on, or null when it has none of its own (quiet, gated or unrated).
 *
 * @param {object} row one of {@link placesRows}'
 * @param {?Array<object>} windows the strip's descriptors
 * @param {?Map} outlook the area outlook by area id
 * @returns {?{date: string, eventType: string}}
 */
export function windowOfRow(row, windows, outlook) {
  const figure = row.kind === 'area' ? row.figure : row.top;
  const rating = row.kind === 'area' ? figure?.topRating : figure?.rating;
  if (row.gated || rating == null || rating < QUIET_BELOW) return null;
  if (row.kind === 'area') {
    // The window the area sheet's "Show on map" foot opens (`areaMapWindow`), so the chip and the sheet agree.
    const target = areaMapWindow(windows, outlook?.get(row.area.id));
    return target ? { date: target.date, eventType: target.targetType } : null;
  }
  return figure?.date && figure?.targetType ? { date: figure.date, eventType: figure.targetType } : null;
}
