// The one WCAG 2.x contrast helper the colour tests share (authTokens.test.js, tokenContrast.test.js): a pure function
// of two #rrggbb colours, kept apart from the tests so neither imports the other's describe blocks.
const channel = (v) => {
  const c = v / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Relative luminance of a #rrggbb colour. */
export const luminance = (hex) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
};

/** WCAG 2.x contrast ratio of two #rrggbb colours. */
export const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * The #rrggbb a colour shows as when drawn at {@code alpha} over an opaque {@code backdrop} (straight alpha compositing).
 *
 * @param {string} fg the #rrggbb ink
 * @param {string} backdrop the opaque #rrggbb under it
 * @param {number} alpha 0 to 1
 * @returns {string} the composite as #rrggbb
 */
export const composite = (fg, backdrop, alpha) => {
  const f = Number.parseInt(fg.slice(1), 16);
  const b = Number.parseInt(backdrop.slice(1), 16);
  const mix = (shift) => Math.round((((f >> shift) & 255) * alpha) + (((b >> shift) & 255) * (1 - alpha)));
  return `#${[16, 8, 0].map((shift) => mix(shift).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
};
