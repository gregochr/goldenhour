/**
 * Brings a node to the top of the scrollers between it and its place card, at once, and focuses it. Only the card's own
 * scrollers move: `scrollIntoView` would also scroll the map's frame and the page.
 *
 * @param {?HTMLElement} node the node; nothing happens without one
 * @returns {void}
 */
export function focusAtTop(node) {
  if (!node) return;
  const card = node.closest('.wf-psheet, .wf-place-panel');
  if (card) {
    for (let box = node.parentElement; box && box !== card; box = box.parentElement) {
      box.scrollTop += node.getBoundingClientRect().top - box.getBoundingClientRect().top;
    }
  }
  node.focus({ preventScroll: true });
}
