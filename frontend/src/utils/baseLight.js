import { formatTime } from './briefingDisplay.js';

/**
 * The sunrise or sunset at the reader's base (home, or the away origin) for one window, from the light body's
 * {@code days} (`GET /api/user/settings/light`). A lookup only: no solar maths and no conversion, the server sends
 * UK {@code HH:mm}.
 *
 * <p>Null when there is nothing to look up: no light (no postcode, or the request failed), a body without
 * {@code days} (an older server or fixture), a date outside the days served (a Rewind date), or a malformed value.
 *
 * @param {?object} light the light body
 * @param {string} date ISO date
 * @param {'SUNRISE'|'SUNSET'} targetType
 * @returns {?string} {@code HH:mm}, or null
 */
export function baseTimeFor(light, date, targetType) {
  const days = Array.isArray(light?.days) ? light.days : [];
  const day = days.find((d) => d?.date === date);
  if (!day) return null;
  const value = targetType === 'SUNRISE' ? day.sunrise : (targetType === 'SUNSET' ? day.sunset : null);
  return /^\d{2}:\d{2}$/.test(value ?? '') ? value : null;
}

/**
 * The time a window prints when no place is selected (docs/engineering/ux-findings-plan.md F1): the base's, else the
 * card's named best place's own, else the served (earliest) time. Blank while the base's light is still loading, so a
 * window never shows one minute and then another.
 *
 * @param {?{light: ?object, pending: boolean}} base the base light and whether it is still outstanding
 * @param {string} date ISO date
 * @param {'SUNRISE'|'SUNSET'} targetType
 * @param {?string} bestIso the named best place's own event instant (UTC-naive), or null
 * @param {?string} servedIso the served window instant (UTC-naive), or null
 * @returns {string} {@code HH:mm}, or an empty string
 */
export function windowTime(base, date, targetType, bestIso, servedIso) {
  if (base?.pending) return '';
  return baseTimeFor(base?.light, date, targetType) ?? (formatTime(bestIso) || formatTime(servedIso));
}

/**
 * The strip's away cells have no card to carry a base time, so they are given it here, on the same rule (they have no
 * named best place, so their own served time is the fallback). Every other cell is returned as the same object.
 *
 * @param {Array<object>} cells the strip's descriptors
 * @param {?{light: ?object, pending: boolean}} base the base light
 * @returns {Array<object>}
 */
export function withBaseTimes(cells, base) {
  return cells.map((cell) => {
    if (!cell.away) return cell;
    const time = base?.pending ? '' : (baseTimeFor(base?.light, cell.date, cell.targetType) ?? cell.time);
    return time === cell.time ? cell : { ...cell, time };
  });
}
