/**
 * The two rules Settings' focus landings share: how a landed-on line of text is drawn, and when focus
 * may be taken at all.
 */

/**
 * The lines this dialog moves focus ONTO — the new home, the refresh's status line, its "last
 * calculated" line, its error. They are text, not controls: `tabIndex={-1}` keeps them out of the
 * Tab order, and an indicator is drawn only for a keyboard landing, in the gold the dialog's
 * buttons use.
 *
 * <p>⚠️ An OUTLINE, not the buttons' `ring`, for two measured reasons. Forced-colours mode (Windows
 * High Contrast) removes every `box-shadow`, and a ring IS one, so the landing showed no focus there
 * at all; the mode keeps an outline and repaints it in a system colour. And a ring with its 2px
 * offset stood 4px proud of the line — exactly the `mt-1` between "Last calculated" and the Refresh
 * button above it, so it sat ON the button's edge. The outline stands 2px proud, and the
 * `-mx-1 px-1` pair gives the text room inside it without moving the text.
 *
 * <p>⚠️ Text landings only. Two landings are buttons — "Back to settings" (`.btn-secondary`) and
 * Refresh (`.btn-primary`) — and take their class's own focus treatment instead: the ring, and the
 * transparent outline forced colours repaints, both on `focus-visible:` (index.css, the `.btn*`
 * rules). A fix to that belongs in those classes, not here.
 */
export const LANDING_TARGET = '-mx-1 px-1 rounded-sm focus-visible:outline-2 focus-visible:outline-focus';

/**
 * Whether focus has been ORPHANED — `<body>`, the document, nothing, or this dialog's own root —
 * rather than the reader having moved on to a control. The one rule both focus restorers in this
 * dialog share: neither may take focus back from a reader who chose where they are.
 *
 * @param {Element|null} dialog the Settings dialog's root
 * @returns {boolean} true when focus may be moved
 */
export function isFocusOrphaned(dialog) {
  const focused = document.activeElement;
  return !focused || focused === document.body
    || focused === document.documentElement || focused === dialog;
}
