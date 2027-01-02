/**
 * The Map's warning chips and popover, as small pure steps: the strings and counts {@code MapWarningChips} prints, lifted
 * out of its JSX. Every function reads only its arguments; none derives anything the server has not served (a place count
 * is the length of the served {@code locationIds}, a hidden count is the figure the lens strip already prints).
 */

/** How many warning chips stay when they would take more than two lines (a phone keeps fewer). */
const VISIBLE_CHIPS = 3;
const PHONE_VISIBLE_CHIPS = 2;

/** How many lines of chips are drawn whole before "+N more" applies. */
export const MAX_CHIP_LINES = 2;

/**
 * How many places a served warning covers.
 *
 * @param {object} warning a served warning
 * @returns {number} the length of its {@code locationIds}, or 0 when that is not an array
 */
export function placeTotal(warning) {
  return Array.isArray(warning.locationIds) ? warning.locationIds.length : 0;
}

/**
 * How many of a warning's places the reader's filters hide.
 *
 * @param {?Map<string, number>} hiddenById each warning's hidden count, or absent
 * @param {string} warningId the warning
 * @returns {number} its hidden count, 0 when there is none
 */
export function hiddenCount(hiddenById, warningId) {
  return hiddenById?.get(warningId) ?? 0;
}

/**
 * "1 place" or "N places".
 *
 * @param {number} total the place count
 * @returns {string} the count with its noun
 */
function placesNoun(total) {
  return `${total} ${total === 1 ? 'place' : 'places'}`;
}

/**
 * The Where row's printed count: "23 places · 5 hidden".
 *
 * @param {number} total the place count
 * @param {number} hidden the places the reader's filters hide
 * @returns {string} the count line
 */
export function whereCount(total, hidden) {
  return `${placesNoun(total)}${hidden > 0 ? ` · ${hidden} hidden` : ''}`;
}

/**
 * The Where row's spoken count, read by a screen reader in place of the printed one.
 *
 * @param {number} total the place count
 * @param {number} hidden the places the reader's filters hide
 * @returns {string} the spoken count line
 */
export function whereCountSpoken(total, hidden) {
  return `${placesNoun(total)}${hidden > 0 ? `, ${hidden} hidden by your filters` : ''}`;
}

/**
 * The warning chips on show: every one, unless they are collapsed, when the first few stay and the open one with them.
 *
 * @param {Array<object>} warnings every warning for the window, in served order
 * @param {boolean} collapsed whether "+N more" applies
 * @param {boolean} phone whether the phone layout is on (it keeps fewer)
 * @param {?string} openId the warning whose popover is open (never collapsed)
 * @returns {Array<object>} the chips to draw, in order
 */
export function visibleWarnings(warnings, collapsed, phone, openId = null) {
  if (!collapsed) return warnings;
  const keep = phone ? PHONE_VISIBLE_CHIPS : VISIBLE_CHIPS;
  return warnings.filter((w, index) => index < keep || w.warningId === openId);
}

/**
 * The "+N more warnings" label.
 *
 * @param {number} extra the chips still hidden (above 0)
 * @returns {string} the label
 */
export function moreLabel(extra) {
  return `+${extra} more warning${extra === 1 ? '' : 's'}`;
}

/**
 * The DOM id of one warning's popover.
 *
 * @param {string} uid the component's {@code useId} value
 * @param {string} warningId the warning
 * @returns {string} the id, with whitespace as underscores
 */
export function regionDomId(uid, warningId) {
  return `wf-mw-${uid}-${warningId}`.replace(/\s/g, '_');
}
