/**
 * Which place cards may be drawn.
 */

/** A wildlife hide with no event at all, on a map in day mode: the ONE card that may exist without an event. */
export function isDayCard(event, dayMode, isHide) {
  return !event && dayMode && isHide;
}

/** Whether there is a place, and a window to speak for (or the day card, which needs none). */
export function hasPlaceCard(location, event, isDay) {
  return Boolean(location) && Boolean(event || isDay);
}
