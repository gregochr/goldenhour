/**
 * A typeahead buffer for the Ask field. The masthead field is a button that opens a lazily loaded surface, and
 * the surface focuses its question input only once its chunk has arrived. A reader who presses the field (or
 * `/`) and starts typing at once would lose every key typed before that focus lands. This module holds those
 * keys from the moment the shell opens the surface until the question input takes them.
 *
 * <p>Plain JS, no React. One buffer exists at a time. {@link startAskTypeahead} installs a capture-phase
 * `keydown` listener on `window`; {@link takeAskTypeahead} returns what was typed and stops;
 * {@link cancelAskTypeahead} stops and drops it. Nothing taking it within {@link TYPEAHEAD_TIMEOUT_MS}
 * cancels it, so a surface that never focuses cannot go on swallowing keys.
 */

/** How long an untaken buffer lives. */
export const TYPEAHEAD_TIMEOUT_MS = 3000;

let active = false;
let buffer = '';
let timer = null;

/** Whether the key's target is somewhere text already goes. */
function isEditable(target) {
  const tag = target?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(target?.isContentEditable);
}

/** Stops buffering and drops what was typed. */
export function cancelAskTypeahead() {
  if (!active) return;
  active = false;
  buffer = '';
  clearTimeout(timer);
  timer = null;
  window.removeEventListener('keydown', onKeyDown, true);
}

function onKeyDown(event) {
  if (isEditable(event.target)) return;
  if (event.key === 'Escape') {
    // Cancel, and let the Escape through: the surface's own close rules still apply.
    cancelAskTypeahead();
    return;
  }
  if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  if (event.key === 'Backspace') {
    buffer = buffer.slice(0, -1);
  } else if (event.key.length === 1) {
    buffer += event.key;
  } else {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

/**
 * Starts buffering printable keys. Idempotent while active: a second call neither resets the buffer nor
 * the timeout.
 */
export function startAskTypeahead() {
  if (active) return;
  active = true;
  buffer = '';
  window.addEventListener('keydown', onKeyDown, true);
  timer = setTimeout(cancelAskTypeahead, TYPEAHEAD_TIMEOUT_MS);
}

/**
 * Stops buffering and returns what was typed ('' when nothing was, or nothing was buffering).
 *
 * @returns {string}
 */
export function takeAskTypeahead() {
  if (!active) return '';
  const typed = buffer;
  cancelAskTypeahead();
  return typed;
}
