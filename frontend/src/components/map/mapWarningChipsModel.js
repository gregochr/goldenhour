/**
 * The Map's warning rows, as small pure steps: the strings, counts and class lists {@code MapWarningChips} prints,
 * lifted out of its JSX. Every function reads only its arguments; none derives anything the server has not served
 * (a place count is the length of the served {@code locationIds}, a hidden count is the figure the strip already
 * prints).
 */

/** How many warning rows show before the rest wait behind "+N more warnings" (a phone shows fewer: PT1). */
const VISIBLE_ROWS = 3;
const PHONE_VISIBLE_ROWS = 2;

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
 * The warning rows on show.
 *
 * @param {Array<object>} warnings every warning for the window
 * @param {boolean} showAll whether "+N more" has been pressed
 * @param {boolean} phone whether the phone layout is on (it shows fewer rows)
 * @returns {Array<object>} the rows to draw, in order
 */
export function visibleWarnings(warnings, showAll, phone) {
  return showAll ? warnings : warnings.slice(0, phone ? PHONE_VISIBLE_ROWS : VISIBLE_ROWS);
}

/**
 * The "+N more warnings" label.
 *
 * @param {number} extra the rows still hidden (above 0)
 * @returns {string} the label
 */
export function moreLabel(extra) {
  return `+${extra} more warning${extra === 1 ? '' : 's'}`;
}

/**
 * The DOM id of one warning's opened region.
 *
 * @param {string} uid the component's {@code useId} value
 * @param {string} warningId the warning
 * @returns {string} the id, with whitespace as underscores
 */
export function regionDomId(uid, warningId) {
  return `wf-mw-${uid}-${warningId}`.replace(/\s/g, '_');
}

/**
 * The row button's class list: at least 44px high on a phone, 36px elsewhere.
 *
 * @param {boolean} phone whether the phone layout is on
 * @returns {string} the whole class list
 */
export function rowClassName(phone) {
  return `flex ${phone ? 'min-h-11' : 'min-h-[36px]'} w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-plex-surface-light aria-expanded:bg-plex-surface-light focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-plex-gold`;
}

/**
 * The Show on map toggle's class list: a 34px secondary button inside an opened region, a pill under the row.
 *
 * @param {boolean} inRegion whether the Where row sits inside the opened region (a phone)
 * @returns {string} the whole class list
 */
export function toggleClassName(inRegion) {
  return inRegion
    ? 'inline-flex h-[34px] flex-none items-center whitespace-nowrap rounded-ctl border border-plex-border-light bg-plex-surface px-3 tabular-nums text-meta text-plex-text hover:bg-plex-surface-light aria-pressed:border-plex-text aria-pressed:bg-plex-text aria-pressed:text-plex-bg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plex-gold'
    : 'pointer-events-auto inline-flex min-h-(--h-chip) flex-none items-center whitespace-nowrap rounded-full border border-plex-border-light px-3 tabular-nums text-meta text-plex-text hover:bg-plex-surface-light aria-pressed:border-plex-text aria-pressed:bg-plex-text aria-pressed:text-plex-bg max-sm:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-plex-gold';
}

/**
 * The inline Where row's class list: shaded while its warning's lens is on.
 *
 * @param {boolean} pressed whether the lens is on for this warning
 * @returns {string} the whole class list
 */
export function whereRowClassName(pressed) {
  return `flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-plex-border px-2 py-1.5 max-sm:min-h-11 ${pressed ? 'bg-plex-surface-light' : ''}`;
}
