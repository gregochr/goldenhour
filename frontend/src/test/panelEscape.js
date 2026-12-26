/** The Escape helpers of the two map drill-down panels (`MapWindowPanel`, `MapRegionPanel`). */
let foreignModal = null;

/** Puts a modal that is not the panel's own on the body; remove it with {@link removeForeignModal} in `afterEach`. */
export function plantForeignModal() {
  foreignModal = document.createElement('div');
  foreignModal.setAttribute('role', 'dialog');
  foreignModal.setAttribute('aria-modal', 'true');
  document.body.appendChild(foreignModal);
}

/**
 * Torn down here, not on the last line of a test: an assertion that threw first would leave an `[aria-modal]` in the
 * body and stand every later Escape case in the file down silently.
 */
export function removeForeignModal() {
  foreignModal?.remove();
  foreignModal = null;
}

/** Dispatches a cancelable Escape keydown on the element and returns the event, to read `defaultPrevented`. */
export function pressEscape(element) {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  element.dispatchEvent(event);
  return event;
}
