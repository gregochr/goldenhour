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

/**
 * CIEDE2000 colour difference of two #rrggbb colours under normal sight (Sharma, Wu and Dalal's reference formula,
 * kLab = kC = kH = 1). The light ramp's low stops are held to it, because ΔE76 over-reads saturated blues.
 *
 * @param {string} a #rrggbb
 * @param {string} b #rrggbb
 * @returns {number} the colour difference
 */
export const deltaE2000 = (a, b) => {
  const rad = Math.PI / 180;
  const [L1, a1, b1] = toLab(a, CVD_NORMAL);
  const [L2, a2, b2] = toLab(b, CVD_NORMAL);
  const meanC = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const g = 0.5 * (1 - Math.sqrt(meanC ** 7 / (meanC ** 7 + 25 ** 7)));
  const [ap1, ap2] = [(1 + g) * a1, (1 + g) * a2];
  const [c1, c2] = [Math.hypot(ap1, b1), Math.hypot(ap2, b2)];
  const hue = (y, x) => (x === 0 && y === 0 ? 0 : (Math.atan2(y, x) / rad + 360) % 360);
  const [h1, h2] = [hue(b1, ap1), hue(b2, ap2)];
  const chromatic = c1 * c2 !== 0;
  let dh = 0;
  if (chromatic) {
    dh = h2 - h1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
  }
  const dL = L2 - L1;
  const dC = c2 - c1;
  const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh * rad) / 2);
  const meanL = (L1 + L2) / 2;
  const meanCp = (c1 + c2) / 2;
  let meanH = h1 + h2;
  if (chromatic) {
    if (Math.abs(h1 - h2) > 180) meanH += h1 + h2 < 360 ? 360 : -360;
    meanH /= 2;
  }
  const t = 1 - 0.17 * Math.cos((meanH - 30) * rad) + 0.24 * Math.cos(2 * meanH * rad)
    + 0.32 * Math.cos((3 * meanH + 6) * rad) - 0.2 * Math.cos((4 * meanH - 63) * rad);
  const rc = 2 * Math.sqrt(meanCp ** 7 / (meanCp ** 7 + 25 ** 7));
  const rt = -Math.sin(60 * Math.exp(-(((meanH - 275) / 25) ** 2)) * rad) * rc;
  const sl = 1 + (0.015 * (meanL - 50) ** 2) / Math.sqrt(20 + (meanL - 50) ** 2);
  const sc = 1 + 0.045 * meanCp;
  const sh = 1 + 0.015 * meanCp * t;
  return Math.sqrt((dL / sl) ** 2 + (dC / sc) ** 2 + (dH / sh) ** 2 + rt * (dC / sc) * (dH / sh));
};
