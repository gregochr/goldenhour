/**
 * jsdom focuses an element under {@code visibility: hidden}; a browser does not. This gives {@code focus()} the
 * browser's refusal for an element hidden by its own inline style, which is how a label is parked.
 *
 * @returns {Function} restores jsdom's own {@code focus}
 */
export function refuseHiddenFocus() {
  const original = HTMLElement.prototype.focus;
  HTMLElement.prototype.focus = function focus(...args) {
    if (this.style.visibility !== 'hidden') original.apply(this, args);
  };
  return () => { HTMLElement.prototype.focus = original; };
}
