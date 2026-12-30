/**
 * What both place cards hand {@code MapPlaceActions}, the go button and "Zoom to it".
 */

/** "Zoom to it" floors the zoom rather than merely flying to the point (README section 7 actions). */
const ZOOM_TO_FLOOR = 12.6;

/**
 * @param {?object} map the Leaflet map "Zoom to it" flies; one with no {@code flyTo} or {@code getZoom} is survived
 * @param {object} card the card's own props: {@code location}, {@code event}, {@code scoreIndex}, {@code driveMinutes},
 *        {@code distanceMiles}, {@code driveTo}, {@code walkMinutes} and {@code travelDay} are read
 * @returns {object} the action props both cards share
 */
export function placeActionProps(map, card) {
  const {
    location, event, scoreIndex, driveMinutes, distanceMiles, driveTo, walkMinutes, travelDay,
  } = card;
  return {
    location,
    event,
    scoreIndex,
    driveMinutes,
    distanceMiles,
    driveTo,
    walkMinutes,
    travelDay,
    onZoom: () => map?.flyTo?.([location.lat, location.lon], Math.max(map.getZoom?.() ?? 0, ZOOM_TO_FLOOR)),
  };
}
