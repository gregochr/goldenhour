/** What the Cost view's daily spend chart writes along its axes. */

/** The most labels on the x axis, roughly. */
const X_LABELS = 8;
/** A date label's width per character at its 10px, and the least room left between two labels (px). */
const CHAR_W = 6;
const LABEL_GAP = 4;

/** The decimals a gridline's label carries for a scale's step. */
function axisDecimals(step) {
  if (step < 1) return 2;
  return step % 1 !== 0 ? 1 : 0;
}

/** The y axis label for a gridline: pence only while the scale is small. */
export const axisLabel = (value, step) => `£${value.toFixed(axisDecimals(step))}`;

/**
 * Which days are written along the x axis, counted back from the last, so that every label has room of its own.
 *
 * <p>Where the slot is narrow the last label, centred, would run off the drawing: it is then {@code tucked} (the caller
 * ends it at the plot's edge instead) and the step leaves it that much more room.
 *
 * @param {string[]} dates every day's label
 * @param {{n: number, slot: number, right: number}} geometry the days, a day's width, and the margin right of the plot
 * @returns {{everyNth: number, tucked: boolean}}
 */
export function dateAxis(dates, { n, slot, right }) {
  const textW = Math.max(0, ...dates.map((date) => date.length)) * CHAR_W;
  const spaced = Math.max(Math.ceil(n / X_LABELS), Math.ceil((textW + LABEL_GAP) / slot));
  const tucked = slot / 2 + right < textW / 2;
  if (!tucked) return { everyNth: spaced, tucked };
  return { everyNth: Math.max(spaced, Math.ceil((1.5 * textW + LABEL_GAP) / slot - 0.5)), tucked };
}
