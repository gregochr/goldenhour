import React, { Component, Suspense, lazy } from 'react';
import PropTypes from 'prop-types';
import { METER_BARS, METER_GLOW_FROM } from '../utils/auroraBannerModel.js';
import Chevron from './shared/Chevron.jsx';
import VerdictMark from './map/VerdictMark.jsx';
import RatingText from './map/RatingText.jsx';
import { NIGHT_TYPE } from '../utils/askNights.js';
import { auroraRampHex } from '../utils/auroraRamp.js';
import { VERDICT_WORDS } from '../utils/verdictWords.js';
import { ratingFace } from '../utils/ratingFace.js';

// ⚠️ Lazy on purpose: the field thumbnail imports the heat kernel (d3-geo and the land chunk), and
// this banner is imported by App on every tab. A static import would put the kernel in the entry
// chunk for readers who never see a field (aurora-banner-plan.md §4 D6). The build check is
// `grep -l geoMercator dist/assets/index-*.js` finding nothing.
const AuroraFieldThumb = lazy(() => import('./AuroraFieldThumb.jsx'));

/**
 * The curtain along the plate's top edge (Fell F4c): an empty, decorative element, the root's FIRST child, so every later
 * (positioned) child paints above it. Its washes and its drifting rays are CSS only.
 */
export function AuroraCurtain() {
  return <span className="wf-aurora-curtain" aria-hidden="true" data-testid="aurora-curtain" />;
}

/** Aurora "curtains" glyph used on the glow strip. */
export function AuroraGlyph() {
  return (
    <svg viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <g stroke="var(--color-wash)" strokeWidth="1.5" strokeLinecap="round" opacity="0.92">
        <path d="M6 23c0-9 2-15 4-15" />
        <path d="M12 23c0-11 2-17 4-17" />
        <path d="M18 23c0-9 2-14 4-14" />
      </g>
      <circle cx="22" cy="5" r="1.6" fill="var(--color-wash)" />
    </svg>
  );
}

/**
 * The best site's rating: its aurora-ramp mark and its word, "Standout" at 5 (spoken "Worth it, Standout"). The word
 * has its own element so that a strip too narrow for it can hide it from sight and still speak it (index.css).
 */
export function BestRating({ rating }) {
  // A Poor best is never a mark alone (index.css): the word is what stops the line reading as a recommendation.
  const poor = ratingFace(rating, true, NIGHT_TYPE.AURORA).word === VERDICT_WORDS.STAND_DOWN;
  return (
    <span className={poor ? 'wf-aurora-rating wf-aurora-rating-poor' : 'wf-aurora-rating'}>
      <VerdictMark rating={rating} color={auroraRampHex(rating)} eventType={NIGHT_TYPE.AURORA} />
      {' '}
      <span className="wf-aurora-word">
        <RatingText rating={rating} eventType={NIGHT_TYPE.AURORA} />
      </span>
    </span>
  );
}

BestRating.propTypes = { rating: PropTypes.number.isRequired };

/**
 * The pending thumbnail: tonight's Kp on a nine-step vertical meter. Until per-location scores exist
 * nothing knows whether a field can be drawn, so this is the slot's only state in B1; the same
 * 96×118 box will hold the field later, so the swap shifts nothing.
 *
 * @param {object} props
 * @param {number|null} [props.kp] tonight's Kp rounded to a whole step; null draws an unlit meter
 * @param {boolean} [props.simulated] a simulated alert shows a test tube and no figure
 */
export function PendingSlot({ kp = null, simulated = false }) {
  if (simulated) {
    return (
      <div className="wf-aurora-thumb-pend" data-testid="aurora-banner-slot">
        <span className="wf-aurora-flask" aria-hidden="true">🧪</span>
      </div>
    );
  }
  return (
    <div className="wf-aurora-thumb-pend" data-testid="aurora-banner-slot">
      {kp != null && <span className="wf-aurora-kp" data-testid="aurora-banner-kp">Kp {kp}</span>}
      <span className="wf-aurora-meter" aria-hidden="true" data-testid="aurora-banner-meter">
        {METER_BARS.map((k) => {
          const lit = kp != null && k < kp;
          return (
            <span
              key={k}
              className="wf-aurora-bar"
              data-testid="aurora-banner-bar"
              data-k={k}
              data-lit={lit ? 'true' : 'false'}
              data-glow={lit && k >= METER_GLOW_FROM ? 'true' : 'false'}
            />
          );
        })}
      </span>
      <span className="wf-aurora-pend-label" aria-hidden="true">Scoring / locations</span>
    </div>
  );
}

PendingSlot.propTypes = {
  kp: PropTypes.number,
  simulated: PropTypes.bool,
};

/** The planning area's rated field, as `areaField` builds it (the part the thumbnail reads). */
export const FIELD_SHAPE = PropTypes.shape({
  spots: PropTypes.array.isRequired,
  fit: PropTypes.object.isRequired,
});

/**
 * Catches a failure of the lazy field chunk and shows the pending slot instead.
 *
 * <p>`React.lazy` rejects when a hashed chunk 404s — a page kept open across a deploy keeps the JS it
 * loaded — and since the provider lift the nearest boundary above the banner is `PlanErrorBoundary`,
 * so an unguarded thumbnail would take the whole shell to its fallback for a decorative picture
 * (aurora-banner-plan.md §5). A class, because React has no hook form of an error boundary.
 */
class FieldBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { fallback, children } = this.props;
    const { failed } = this.state;
    return failed ? fallback : children;
  }
}

FieldBoundary.propTypes = {
  fallback: PropTypes.node.isRequired,
  children: PropTypes.node.isRequired,
};

/**
 * The thumbnail slot's content: tonight's field once per-location scores exist for the planning
 * area, else the pending slot. The lazy chunk's `Suspense` fallback and its error fallback are BOTH
 * the pending slot, so a slow or failed chunk looks like "scores not here yet" and shifts nothing.
 *
 * @param {object} props
 * @param {number|null} props.kp the pending slot's Kp figure
 * @param {boolean} props.simulated a simulated alert shows a test tube and never a field
 * @param {?{spots: Array, fit: object}} props.field the area's rated sites and frame, or null
 * @param {?object} props.viewline the southern viewline to draw on the field, or null
 * @param {function(boolean): void} [props.onViewlineDrawn] told by the thumbnail whether the line is
 *   actually on its canvas; a slot that never mounts the thumbnail (pending, simulated, a failed
 *   chunk) never tells, which leaves the answer "no"
 */
export function ThumbSlot({ kp, simulated, field, viewline = null, onViewlineDrawn = null }) {
  const pending = <PendingSlot kp={kp} simulated={simulated} />;
  if (simulated || !field) return pending;
  return (
    <FieldBoundary fallback={pending}>
      <Suspense fallback={pending}>
        <AuroraFieldThumb
          spots={field.spots}
          fit={field.fit}
          viewline={viewline}
          kp={kp}
          onViewlineDrawn={onViewlineDrawn}
        />
      </Suspense>
    </FieldBoundary>
  );
}

ThumbSlot.propTypes = {
  kp: PropTypes.number,
  simulated: PropTypes.bool.isRequired,
  field: FIELD_SHAPE,
  viewline: PropTypes.object,
  onViewlineDrawn: PropTypes.func,
};

/** The shape both layouts read; see `deriveModel` in `utils/auroraBannerModel.js`. */
export const MODEL_SHAPE = PropTypes.shape({
  simulated: PropTypes.bool.isRequired,
  forecast: PropTypes.bool.isRequired,
  sev: PropTypes.shape({
    acc: PropTypes.string.isRequired,
    ink: PropTypes.string.isRequired,
    fill: PropTypes.number.isRequired,
    breathes: PropTypes.bool.isRequired,
  }).isRequired,
  levelWord: PropTypes.string.isRequired,
  pillText: PropTypes.string.isRequired,
  kp: PropTypes.number,
  allOvercast: PropTypes.bool.isRequired,
  siteCount: PropTypes.number,
  sitesClear: PropTypes.bool.isRequired,
  bzText: PropTypes.string,
  breathing: PropTypes.bool.isRequired,
  description: PropTypes.string,
  detected: PropTypes.string,
  best: PropTypes.shape({
    name: PropTypes.string.isRequired,
    stars: PropTypes.number.isRequired,
  }),
}).isRequired;

/**
 * The desktop expand/collapse toggle: its own button, never the banner's door. The click is stopped
 * by the handler so the synthesised click never reaches the root's `onClick` (as dismiss does).
 *
 * @param {object} props
 * @param {boolean} props.expanded whether the card is showing
 * @param {function} props.onToggle the click handler (it calls `stopPropagation`)
 * @param {object} props.toggleRef the ref the banner moves focus with after a swap
 * @param {function} [props.hold] the banner's focus tracker: `hold(name)` gives the focus handlers
 * @param {string} [props.className] extra class, for the strip's placement
 */
export function AuroraToggle({
  expanded, onToggle, toggleRef, hold = null, className = '',
}) {
  return (
    <button
      type="button"
      ref={toggleRef}
      {...(hold ? hold('toggle') : {})}
      onClick={onToggle}
      aria-expanded={expanded}
      aria-label="Aurora alert"
      data-testid="aurora-banner-toggle"
      className={`wf-aurora-tog ${className}`.trim()}
    >
      <span className="wf-aurora-tog-pill">
        <Chevron open={expanded} />
      </span>
    </button>
  );
}

AuroraToggle.propTypes = {
  hold: PropTypes.func,
  expanded: PropTypes.bool.isRequired,
  onToggle: PropTypes.func.isRequired,
  toggleRef: PropTypes.shape({ current: PropTypes.any }).isRequired,
  className: PropTypes.string,
};
