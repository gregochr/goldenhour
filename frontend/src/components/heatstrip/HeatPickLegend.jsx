import React from 'react';
import PropTypes from 'prop-types';

/**
 * The pick's words. On the week's best window they are a notch on the card's top edge ("Best this week", like a legend
 * on a fieldset: {@code background: inherit} cuts the ring behind it). Everywhere else they are plain text in the card's
 * top row, after the sun chip. Either way they stay out of the verdict word's column.
 *
 * @param {object} props
 * @param {?('best'|'also')} props.pickKind the served pick kind, or null for "Early promise" (a served qualifier on a
 *   thin "Worth it", never a pick: muted ink, no ring)
 * @param {boolean} [props.bestWeek] true on the week's best window: the words are "Best this week", in the notch
 * @param {boolean} [props.ringed] true where that window is Worth it and wears the amber ring: the notch takes its accent,
 *   else it stays quiet (and the card's ring is grey)
 */
export default function HeatPickLegend({ pickKind, bestWeek = false, ringed = false }) {
  // No pick to name: the quiet "Early promise" qualifier (mounted only then). A pick always wins the place, and this
  // is not one, so it is not a `data-pick`.
  if (!pickKind) {
    return (
      <span
        data-testid="wf-heat-early"
        data-early="true"
        className="wf-hc-lg"
        title="Rated highly, but too few places are rated to be sure yet"
        aria-hidden="true"
      >
        Early promise
      </span>
    );
  }
  return (
    <span
      data-testid="wf-heat-legend"
      data-pick={pickKind}
      data-best-week={bestWeek ? (ringed ? 'true' : 'quiet') : undefined}
      className="wf-hc-lg"
      aria-hidden="true"
    >
      {bestWeek ? 'Best this week' : (pickKind === 'best' ? 'Best bet' : 'Also good')}
    </span>
  );
}

HeatPickLegend.propTypes = {
  pickKind: PropTypes.string,
  bestWeek: PropTypes.bool,
  ringed: PropTypes.bool,
};
