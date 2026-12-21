// Test helper: the CSS colour string a ramp hex becomes once jsdom normalises it ("rgb(r, g, b)"), so a test whose point is not
// the colour itself can ask the ramp for its expectation instead of restating the hex. Only the owner tests of the palette
// (`scoreRamp`, `themedRamp`, `scoreRampEdges`, `lightPalette`, `heatFieldInkBloom`, `heatTokens`, `heatCopies`,
// `heatFieldLocalPeak`) pin literals.

/**
 * `#rrggbb` as jsdom writes it into `element.style`.
 *
 * @param {string} hex a six-digit hex colour
 * @returns {string} `rgb(r, g, b)`
 */
export function cssRgb(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}
