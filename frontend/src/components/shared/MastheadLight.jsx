import React from 'react';
import PropTypes from 'prop-types';
import { paletteFor } from '../../utils/palette.js';
import { useTheme } from '../../hooks/useTheme.js';

/**
 * Builds the rule's CSS gradient from the served stops.
 *
 * <p>The colours are the theme's (`palette.lightRuleColours`), and the golden-hour amber that the tick line's two golden
 * clock times share is `palette.lightGolden` (a literal, not a token, deliberately: see {@code palette.js}).
 *
 * @param {Array<{key: string, position: number}>} stops the day's stops, ascending
 * @param {{lightRuleColours: object, lightRuleDim: string}} palette the theme's palette (`paletteFor(theme)`)
 * @returns {string} a `linear-gradient(...)`, or the dim rule (a flat, unlit bar, never a fabricated gradient) when
 *          there is not enough to draw
 */
export function buildRuleGradient(stops, palette) {
  const colours = palette.lightRuleColours;
  const known = (stops ?? [])
    .filter((s) => colours[s?.key] && Number.isFinite(s?.position));
  if (known.length < 2) return palette.lightRuleDim;
  return `linear-gradient(90deg,${known.map((s) => `${colours[s.key]} ${s.position}%`).join(',')})`;
}

/**
 * The masthead's light rule — a day of light at the reader's home, drawn left to right.
 *
 * <p>It is what gives the masthead a job: the top of the screen becomes the first piece of forecast
 * rather than ornament. What labels it is the <b>tick line</b> beneath (M3) — the origin button
 * names the place at home and {@link MastheadTickLine} draws the light's own label when the reader
 * is planning from somewhere else. This component was that row's host until M3 split the two, and
 * the split is why: the row grew an origin control, a search affordance and a home button, none of
 * which is about light.
 *
 * <p><b>Three states, and `light` distinguishes them by itself.</b> `undefined` means the answer has
 * not arrived: the rule is dim, because flashing a claim at a reader on the strength of a dropped
 * request is worse than a moment of nothing. `null` means the answer arrived and there is no home
 * saved: dim rule, and the tick line's own empty state resolves it. An object is the day. Encoding
 * "unresolved" as a distinct value rather than a second `ready` prop keeps the distinction
 * impossible to drop at a call site.
 *
 * <p>⚠️ <b>The rule alone says nothing out loud.</b> It is `aria-hidden`, and it stays that way —
 * a gradient has no reading. Everything a non-sighted reader gets about today's light is in the
 * tick line's time row, which is why that row keeps its per-time event names.
 *
 * @param {object} props
 * @param {object|null} [props.light] the day's light; null when no home is saved, undefined while
 *   the answer is outstanding
 * @param {boolean} [props.compact] the phone's 2px rule at a 6px offset
 */
export default function MastheadLight({ light, compact = false }) {
  const palette = paletteFor(useTheme());
  return (
    <div
      data-testid="masthead-light-rule"
      aria-hidden="true"
      // `compact` is the phone's thinner rule (compact-chrome plan R8): 2px at a 6px offset. A prop
      // rather than a smaller default so the `sm:` pair, and every other width, is untouched.
      className={compact
        ? 'mt-1.5 h-0.5 rounded-[2px]'
        : 'mt-[11px] sm:mt-[14px] h-1 rounded-[2px]'}
      style={{ background: light ? buildRuleGradient(light.stops, palette) : palette.lightRuleDim }}
    />
  );
}

MastheadLight.propTypes = {
  compact: PropTypes.bool,
  light: PropTypes.shape({
    stops: PropTypes.arrayOf(PropTypes.shape({
      key: PropTypes.string.isRequired,
      position: PropTypes.number.isRequired,
    })).isRequired,
  }),
};
