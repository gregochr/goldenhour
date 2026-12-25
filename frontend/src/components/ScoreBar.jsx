import React from 'react';
import PropTypes from 'prop-types';
import { rampFor, starFromScore } from '../utils/scoreRamp.js';
import { useTheme } from '../hooks/useTheme.js';

/**
 * The track's fill: the ramp's colour for the score, the tide token on the tide bar, or null while unscored.
 *
 * <p>The tide match is the one bar off the ramp (one-place-card-plan.md §5): it is not a sky score, so it takes the
 * tide token whatever its value. For every other metric {@code starFromScore} is called even for a null score: it
 * throws on an unrecognised metric (5a's own guard), so a typo'd one fails at the call site that introduced it rather
 * than staying silent until that slot happens to receive a score.
 */
function barFill(pct, metric, ramp) {
  if (metric === 'tide') return pct == null ? null : 'var(--color-tide)';
  const star = starFromScore(pct ?? 0, metric);
  return star != null && pct != null ? ramp.hex(star) : null;
}

/**
 * The Red Sky / Golden Hour score bar — a label, a number, and a filled track — used on both the
 * Plan pane and the map popup.
 *
 * <p>Merges what were two components (heat-scale-unification-plan.md, Stage 5b): the Plan pane's
 * {@code PlanScoreBar} (itself extracted from the since-deleted {@code WindowSpotPeek}'s module-private
 * the since-deleted {@code PeekScoreBar}, location-sheet superset plan Phase 1) and the map popup's module-private
 * {@code PopupScoreRow} in the since-deleted {@code MarkerPopupContent.jsx}. Both drew the same two measurements from
 * quoted copies of the same two gradient strings; once the fill is derived from the ramp instead of
 * hard-coded, the reason to keep them apart (importing the since-deleted MarkerPopupContent's ~1,300-line module graph
 * to fetch two strings) evaporates.
 *
 * <p><b>The fill is a continuous solid colour</b>, not a gradient —
 * {@code ramp.hex(starFromScore(score, metric))}. A bar has one value; a gradient across a ramp that
 * starts cold would paint a five-hue rainbow for one number.
 *
 * <p>⚠️ <b>The number is NOT tinted, and that is a decision rather than an omission.</b> Stage 5b
 * tinted it from the ramp, floored so it cleared AA as text; Design's call on 2026-08-26 was to
 * remove the tint entirely, on grounds broader than the contrast failure that raised it
 * (`heat-scale-unification-plan.md` Stage 7).
 *
 * <p><b>A ramp is a FILL scale, and a fill scale cannot double as a TEXT scale.</b> As a fill,
 * {@link readableInkOn} puts ink <em>on top</em> and picks it per fill. As text, the ramp colour
 * <em>is</em> the ink on a dark surface — so the two uses want opposite things from the same value,
 * and the monotonic hot leg that made fills better necessarily made text worse. There is no top-end
 * value that satisfies both. Dimming settles it: a tint that must survive
 * {@code .wf-loc-row[data-dim='true']}'s 0.8 opacity needs headroom, and a fill ramp's hot end has
 * none by construction.
 *
 * <p>Two reasons independent of contrast, and they are why re-introducing a tint would be wrong even
 * if every stop passed. A numeral is a <b>precise</b> value where colour is a <b>categorical</b>
 * impression, so tinting the numeral makes the exact thing look approximate — while the bar beside it
 * already encodes hot-ness twice, by length and by fill. And thin coloured text is the weakest place
 * to spend colour for colour-blind readers: two large fills stay separable where two similar numerals
 * do not. The tint was a third encoding of a datum already encoded twice, and it was the one costing
 * contrast.
 *
 * <p>The BAR's fill is of course still the ramp's — it is a plate, not text, and carries no contrast
 * requirement of its own (the same reasoning that excludes `.wf-peek-bar` from the row-dim selector
 * list in `index.css`). SC 1.4.1 is satisfied throughout because the numeral states the value in
 * text; nothing here is encoded by colour alone.
 *
 * <p>The two surfaces' markup stays genuinely different rather than being forced into one shape:
 * {@code dense} selects the Plan pane's Tailwind-classed, `.wf-peek-bar`-based markup at a 10px type
 * scale; the default renders the deleted popup's inline-style markup at 11px, carried across unedited.
 * CLAUDE.md's "Tailwind only (no inline styles)" rule was already violated by both predecessors
 * before this merge — converting either markup style wholesale is pre-existing debt, not this stage's
 * job.
 */
export default function ScoreBar({
  label, score, metric, testId, tooltip = null, dense = false, labelClassName = '',
}) {
  const ramp = rampFor(useTheme());
  const pct = score != null ? Math.min(100, Math.max(0, score)) : null;
  const fill = barFill(pct, metric, ramp);

  if (dense) {
    return (
      <div data-testid={testId} data-score={score} className="mt-1.5">
        <div
          className={`mb-[3px] flex items-center justify-between tabular-nums text-kicker${labelClassName ? ` ${labelClassName}` : ''}`}
        >
          <span className="text-ink-2">{label}</span>
          <span className="font-semibold text-ink">{pct}</span>
        </div>
        <div className="wf-peek-bar" style={{ background: fill ?? 'var(--color-chip)' }}>
          <span className="wf-peek-bar-rest" style={{ width: pct != null ? `${100 - pct}%` : '100%' }} />
        </div>
      </div>
    );
  }

  return (
    <div data-testid={testId} className="mb-1">
      <div className="mb-0.5 flex justify-between text-meta text-ink-2">
        <span className="inline-flex items-center gap-1 border-b border-dotted border-ink-3">
          {label}
          {tooltip}
        </span>
        <span className={`tabular-nums font-semibold ${pct != null ? 'text-ink' : 'text-ink-3'}`}>{pct != null ? pct : '\u2014'}</span>
      </div>
      <div className="relative h-1.5 overflow-hidden rounded-full" style={{ background: fill ?? 'var(--color-chip)' }}>
        <div
          className="absolute right-0 top-0 h-full bg-chip"
          style={{ width: pct != null ? `${100 - pct}%` : '100%' }}
        />
      </div>
    </div>
  );
}

ScoreBar.propTypes = {
  label: PropTypes.string.isRequired,
  // Deliberately not `.isRequired`: the prop is required in the sense that every caller must pass it
  // explicitly (never omit it), but `null` is a valid, meaningful value (popup callers pass it for an
  // unscored slot) and PropTypes' `.isRequired` has no clean way to say "present but nullable" — it
  // would warn on every legitimate null.
  score: PropTypes.number,
  metric: PropTypes.oneOf(['fiery', 'golden', 'tide']).isRequired,
  testId: PropTypes.string.isRequired,
  tooltip: PropTypes.node,
  dense: PropTypes.bool,
  labelClassName: PropTypes.string,
};
