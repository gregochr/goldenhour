/**
 * The text with its first letter capitalised and the rest untouched, for a served or composed phrase
 * that begins lower-case ("high water", "best here") where it opens a line or a label. A display
 * helper only: it never changes a served value, an enum or a key, and the sentence-case look is
 * written here at the render site rather than by a CSS `text-transform`.
 *
 * @param {?string} text the phrase
 * @returns {string} the phrase starting with a capital, or '' for null or undefined
 */
export function sentenceStart(text) {
  const value = String(text ?? '');
  return value.charAt(0).toUpperCase() + value.slice(1);
}
