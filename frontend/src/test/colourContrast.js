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

// --- Colour-vision separation: Machado 2009 (severity 1.0) matrices applied in linear RGB, then CIE Lab and delta-E76. ---
const srgbToLinear = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};

/** The three visions the palette tests compare under: normal sight, then the two red-green deficiencies. */
export const CVD_NORMAL = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
export const CVD_DEFICIENT = {
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
};
export const VISIONS = { normal: CVD_NORMAL, ...CVD_DEFICIENT };

const labF = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);

/** CIE Lab of a #rrggbb as seen through a 3x3 colour-vision matrix (linear RGB). */
export const toLab = (hex, matrix) => {
  const lin = [1, 3, 5].map((i) => srgbToLinear(Number.parseInt(hex.slice(i, i + 2), 16)));
  const [r, g, b] = matrix.map((row) => row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2]);
  const fx = labF((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const fy = labF(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const fz = labF((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};

/** CIE76 colour difference of two #rrggbb colours under one vision matrix. */
export const deltaE76 = (a, b, matrix) => {
  const [la, lb] = [toLab(a, matrix), toLab(b, matrix)];
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
};
