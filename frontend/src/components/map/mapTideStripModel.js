import { STATE_WORD, DIRECTION_WORD } from '../../utils/windowFirstRows.js';
import { eventWord } from '../../utils/windowFirstCards.js';

/**
 * The pure decisions and geometry behind `MapTideStrip.jsx` (React-free, so each step is tested on its own).
 * Nothing here derives a tide fact: every clock time, height and offset is the served string, and the only
 * client-built copy is the footer's licensed count sentence ({@link footerModel}, {@link nextFitCopy}).
 */

/** The desktop kicker text, exported so `MapPeekTideSection`'s own key line states the identical
 *  words (map-mobile-sheet-plan.md §3 M3 task 3) rather than a second string literal. */
export const TIDE_KICKER_TEXT = 'Tide at this light';

/** `TY(l) = (26 − l·20) / 32 · 100` — the design's own vertical mapping (§2's chart table), shared
 *  by every HTML overlay positioned on top of the SVG and by the SVG's own path/line coordinates
 *  (which use the un-scaled `yForAt`). Exported for the dot-on-curve measurement
 *  (§7 check 5). Percentage-based, so it is unaffected by the chart's `tall` viewBox —
 *  a taller box changes only the SVG's own internal unit scale, never the proportion any level maps
 *  to, which is what lets the percentage-positioned HTML overlays (extremes, sun labels, the dot)
 *  render correctly in EITHER projection with no branch of their own. */
export function TY(level) {
  return ((26 - level * 20) / 32) * 100;
}

/**
 * The raw SVG y-coordinate for a level, scaled to a viewBox of height `vbHeight` (not a percent) —
 * `TY(level)/100 * vbHeight`, algebraically identical to the strip's original `26 - level*20` when
 * `vbHeight` is 32 (multiplying by `32/32 === 1` changes no bit of the float). The Tide section's
 * `tall` chart (map-mobile-sheet-plan.md §3 M3 task 2) passes 92 instead — a different internal
 * scale for the SAME proportions, never a different formula.
 */
export function yForAt(level, vbHeight) {
  return (26 - level * 20) * (vbHeight / 32);
}

/** Clamps {@code v} into [{@code lo}, {@code hi}]. */
export function clampPct(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/** True when the tide block carries a drawable curve (two points or more). Absent for a payload
 *  with the curve withheld; the chart, the height meta and the dot then all stay off. */
export function hasTideCurve(tide) {
  return Array.isArray(tide?.curve) && tide.curve.length >= 2;
}

/**
 * The footer's leading count clause, split into a bold count and its plain-text tail so the JSX can
 * bold only the figures — design §2's `<b>13 of 16</b> coastal spots are…` — without a second place
 * stating the sentence. Exported so the exact copy cases (now four, §7 T6 #8 plus the unserved,
 * no-tier sentence) can be asserted without rendering. {@code unserved && !fitKnown} gives the
 * no-per-spot-fit sentence; a served window with no tier keeps the "No coastal spot here…" wording.
 *
 * @param {{namedCoastal: Array, dimmed: Array, matched: Array, dominantWant: ?string,
 *   dominantWantCount: number, fitKnown?: boolean, unserved?: boolean}} model
 *   `mapTideFit.stripModel`'s result
 * @returns {{countText: ?string, restText: string}}
 */
export function footerModel({
  namedCoastal, dimmed, matched, dominantWant, dominantWantCount, fitKnown = true,
  unserved = false, hasCurve = true,
}) {
  // A window the pane's list does not carry (a D-13 filler) and for which no in-view coastal spot
  // has a served tier: the water above is real, but no per-spot fit exists for it (a standing gap —
  // no stored extremes for those spots — not a pending one). Only when the
  // row is unserved — a SERVED window whose spots have no tier (no stored extremes near them) falls
  // through to the existing branches exactly as before, because "yet" would be false there.
  if (unserved && !fitKnown) {
    return { countText: null, restText: 'No per-spot tide fit for this window' };
  }
  if (dimmed.length > 0) {
    const want = STATE_WORD[dominantWant] ?? '';
    const clause = dominantWantCount === dimmed.length
      ? `they want ${want}`
      : `${dominantWantCount} of them want ${want}`;
    return {
      countText: `${dimmed.length} of ${namedCoastal.length}`,
      restText: ` coastal spots are dimmed — ${clause}`,
    };
  }
  if (matched.length > 0) {
    return {
      countText: `${matched.length} of ${namedCoastal.length}`,
      restText: ' coastal spots have the water they want',
    };
  }
  // Neither a tier nor a curve: nothing was served to judge by (the per-spot match and the curve
  // withheld), so "No coastal spot here has its water on this light" would be a negative match
  // claim nobody can back. Say the plain no-fit sentence instead.
  if (!fitKnown && !hasCurve) {
    return { countText: null, restText: 'No per-spot tide fit for this window' };
  }
  return { countText: null, restText: 'No coastal spot here has its water on this light' };
}

/**
 * The footer's right-aligned jump — the next window that gives the dominant want, or the honest
 * denial when none is in the served horizon (§4 #7, §7 check 6). {@code null} when there is nothing
 * dimmed to jump away from. A third, plain-text kind ({@code 'noStrip'}) names a fitting window the
 * strip itself cannot show (it has no tide there), so the footer never denies a window the callout
 * and the four-day sheet would name.
 *
 * @param {object} model `stripModel`'s result
 * @param {?{eventType: string}} activeRow the window on screen — its OWN kind decides the "beyond"
 *   sentence's sunrise/sunset word (the design prototype's own {@code e.am?'sunrise':'sunset'}), not
 *   the dimmed spots' want
 * @returns {?{kind: 'jump'|'noStrip'|'beyond', text: string, row: ?object}}
 */
export function nextFitCopy(model, activeRow) {
  const { dimmed, dominantWant, nextFitRow, nextFitAny } = model;
  // `fitKnown === false` is defensive and unreachable from `stripModel` (no tier means nothing is
  // dimmed); kept so a hand-built model cannot print a jump for a fit nobody knows.
  if (model.fitKnown === false || dimmed.length === 0 || !dominantWant) return null;
  const want = STATE_WORD[dominantWant] ?? '';
  const hasRow = nextFitRow && nextFitRow !== -1;
  // The EARLIEST fit overall, as the callout names it; a model with no `nextFitAny` (hand-built)
  // falls back to the tide-bearing one.
  const earliest = nextFitAny && nextFitAny !== -1 ? nextFitAny : (hasRow ? nextFitRow : null);
  if (earliest && hasRow && earliest === nextFitRow) {
    return {
      kind: 'jump',
      text: `Next ${want} on the light · ${nextFitRow.dayLabel} ${eventWord(nextFitRow.eventType)} ›`,
      row: nextFitRow,
    };
  }
  if (earliest) {
    return {
      kind: 'noStrip',
      text: `Next ${want} on the light · ${earliest.dayLabel} ${eventWord(earliest.eventType)}`,
      row: null,
    };
  }
  return {
    kind: 'beyond',
    text: `Next ${want} on a ${eventWord(activeRow?.eventType)} is beyond these four days`,
  };
}

/** `mid tide, rising` / `high water, falling` — one phrase, because "mid" alone does not say
 *  whether to hurry (design §2's header row table). Exported: the phone Tide section's own phase
 *  line reads the SAME state/direction words through this function rather than a second composition
 *  of `STATE_WORD`/`DIRECTION_WORD` (map-mobile-sheet-plan.md §3 M3 task 3). */
export function statePhrase(tide) {
  const state = STATE_WORD[tide?.state];
  const direction = DIRECTION_WORD[tide?.direction];
  if (state && direction) return `${state}, ${direction}`;
  return state || direction || '';
}

/** `2.6 m · about average · measured at Bamburgh Castle` — the codebase's own anomaly wording
 *  (§4 #8), plus the attribution clause §4 #4 requires: the strip states one coastline's water, and
 *  must say whose. Desktop-header-only (the design gives the phone Tide section its own, shorter
 *  `{height} · {time}` clause instead — §3 M3 task 3). */
export function headerMeta(tide) {
  const heightPart = [tide?.heightAtWindow, tide?.rangeAnomaly].filter(Boolean).join(' · ');
  const measured = tide?.locationName ? `measured at ${tide.locationName}` : '';
  return [heightPart, measured].filter(Boolean).join(' · ');
}

/**
 * The strip's props with each default applied exactly as a destructured default would: only an
 * {@code undefined} value takes its default ({@code null} stays {@code null}).
 */
export function resolveStripProps(props) {
  const defaults = {
    model: null, tide: null, activeRow: null, sunriseTime: null, sunsetTime: null,
    collapsed: false, onToggleCollapse: undefined, onSelectEv: undefined, mapPaneRef: null,
    onHeightChange: undefined, locked: false, onOpenUpsell: undefined, upsellOpen: false,
    upsellId: undefined, onTeaserGone: undefined,
  };
  const resolved = {};
  Object.keys(defaults).forEach((key) => {
    resolved[key] = props[key] === undefined ? defaults[key] : props[key];
  });
  return resolved;
}

/** Whether the strip draws at all: a visible model and a tide block ({@code false} renders {@code null}). */
export function stripIsDrawn(model, tide) {
  return Boolean(model?.visible) && Boolean(tide);
}

/** Whether the LITE teaser row is on screen (the owner is told when it goes away). */
export function teaserIsShown(locked, model, tide) {
  return Boolean(locked && model?.visible && tide);
}

/** The teaser row's accessible name. */
export function lockedAriaLabel(tide) {
  return `Tide at this light: ${statePhrase(tide)}. Pro`;
}

/**
 * The three HIGH/MID/LOW band rows: the label, whether the served state is that band, and the
 * percentage {@code top} the row sits at.
 */
export function tideBands(tide) {
  const levels = { HIGH: 1, MID: 0.5, LOW: 0 };
  return ['HIGH', 'MID', 'LOW'].map((band) => ({
    band,
    label: band,
    hit: tide?.state === band ? 'true' : 'false',
    top: `${TY(levels[band])}%`,
  }));
}

/**
 * The served curve as SVG path data on a viewBox of height {@code vbHeight}: the line and its closed area.
 * Both are empty strings for a curve of fewer than two points.
 */
export function curvePaths(curve, vbHeight) {
  const n = curve.length;
  const path = n >= 2
    ? curve.map((v, i) => `${i ? 'L' : 'M'}${((i / (n - 1)) * 1000).toFixed(1)} ${yForAt(v, vbHeight).toFixed(2)}`).join(' ')
    : '';
  const areaPath = path ? `${path} L1000 ${vbHeight} L0 ${vbHeight} Z` : '';
  return { path, areaPath };
}

/** True when the served sunrise and sunset positions are both present (the night shading and verticals draw). */
export function hasNightPositions(tide) {
  return tide?.sunrisePosition != null && tide.sunsetPosition != null;
}

/** True when the served window position and level are both finite numbers (the light dot draws). */
export function isDotPlaceable(tide) {
  return Number.isFinite(tide?.windowPosition) && Number.isFinite(tide.windowLevel);
}

/** The night shading and sun verticals' x coordinates, as the one-decimal strings the SVG carries. */
export function nightGeometry(tide) {
  return {
    riseX: (tide.sunrisePosition * 1000).toFixed(1),
    setX: (tide.sunsetPosition * 1000).toFixed(1),
    afterSetWidth: ((1 - tide.sunsetPosition) * 1000).toFixed(1),
  };
}

/** A sun label's CSS {@code left} for a served position. */
export function sunLabelLeft(position) {
  return `${position * 100}%`;
}

/** An extreme label's CSS {@code left}: the served position, kept 5-95% so the label stays inside the chart. */
export function extremeLeft(position) {
  return `${clampPct(position * 100, 5, 95)}%`;
}

/** The light dot's CSS {@code left} and {@code top}. */
export function dotPosition(tide) {
  return { left: `${tide.windowPosition * 100}%`, top: `${TY(tide.windowLevel)}%` };
}

/** The dot's height label's CSS {@code left} (kept 9-91%) and {@code top}. */
export function dotLabelPosition(tide) {
  return {
    left: `${clampPct(tide.windowPosition * 100, 9, 91)}%`,
    top: `${TY(tide.windowLevel)}%`,
  };
}
