/**
 * Where focus goes back to after an Undo (screen-spec-plan.md section 1, "Focus never drops to body").
 *
 * <p>A control the reader pressed can move while the request is in flight: a watched date's card leaves a month list
 * for Watching, so the toggle that had focus is a detached node by the time the toast's Undo is pressed. The toast
 * therefore keeps a LAZY target, a function resolved at Undo time, never the element itself.
 *
 * <p>The pressed control is found again by what the screen keeps stable across the move: the {@code data-entry-id} of
 * the Further ahead entry (or the {@code data-watch-key} of an unlisted Watching row) that held it, plus its own
 * {@code data-testid}. When it is still in the page it is its own answer.
 */

/** Marks the element focus falls back to when a control's row has left the page altogether. */
const FALLBACK_ATTRIBUTE = 'data-focus-fallback';

/** The attributes that name the row a control sits in, which survive that row being re-parented. */
const ROW_ATTRIBUTES = ['data-entry-id', 'data-watch-key'];

/**
 * Every element with a given row attribute, found by comparison (an id may carry characters a selector would need escaped).
 * More than one can match: on a desktop Further ahead the entry's list row and its detail panel both carry the entry id.
 *
 * @param {string} attribute one of {@link ROW_ATTRIBUTES}
 * @param {string} value the row's id
 * @returns {Array<Element>}
 */
function findRows(attribute, value) {
  return [...document.querySelectorAll(`[${attribute}]`)].filter((node) => node.getAttribute(attribute) === value);
}

/**
 * A function that answers where focus should land for a control the reader pressed.
 *
 * @param {?Element} element what had focus at press time
 * @returns {?function(): ?Element} resolves to the control (or its successor with the same row and test id), or to
 *          null when there is nothing to return to; null itself when nothing had focus
 */
export function lazyReturnTo(element) {
  if (!element || element === document.body) return null;
  const anchors = ROW_ATTRIBUTES.map((attribute) => {
    const value = element.closest?.(`[${attribute}]`)?.getAttribute(attribute) ?? null;
    return value === null ? null : { attribute, value };
  }).filter(Boolean);
  const testId = element.getAttribute?.('data-testid') ?? null;
  return () => {
    if (element.isConnected) return element;
    if (anchors.length === 0 || testId === null) return null;
    for (const { attribute, value } of anchors) {
      for (const row of findRows(attribute, value)) {
        const hit = row.querySelector(`[data-testid="${testId}"]`);
        if (hit) return hit;
      }
    }
    // The row is gone (a watched date that became a lane): the section's heading is the named successor.
    return document.querySelector(`[${FALLBACK_ATTRIBUTE}]`);
  };
}

/**
 * Resolves a toast's {@code returnTo}, which is an element or a lazy function from {@link lazyReturnTo}.
 *
 * @param {?(Element|function(): ?Element)} returnTo
 * @returns {?Element} the element to focus, or null
 */
export function resolveReturnTo(returnTo) {
  const target = typeof returnTo === 'function' ? returnTo() : returnTo;
  return target?.isConnected ? target : null;
}

/**
 * Moves focus to the page's {@code <main>} landmark (made a programmatic-only target), for a dismissed control that
 * has no better successor: a banner or toast that unmounts under focus would otherwise drop it to {@code <body>}.
 *
 * @returns {?Element} the landmark, or null when the page has none
 */
export function focusMain() {
  const main = document.querySelector('main');
  if (!main) return null;
  if (!main.hasAttribute('tabindex')) main.tabIndex = -1;
  main.focus({ preventScroll: true });
  return main;
}
