import React from 'react';
import PropTypes from 'prop-types';

/**
 * The pick legend. The pick rides the card's own border, like a legend on a fieldset, so it stops
 * competing with the verdict word for the same column and every card keeps its verdict in the same
 * place. `background: inherit` is what cuts the border line behind it — see the stylesheet, where
 * that pairing is load-bearing.
 *
 * @param {object} props
 * @param {?('best'|'also')} props.pickKind the served pick kind, or null for the "Early promise" notch (a served
 *   qualifier on a thin "Worth it", never a pick: muted ink, no ring)
 * @param {boolean} [props.bestWeek] true on the week's best window: the notch then reads "Best this week"
 * @param {boolean} [props.ringed] true where that window is Worth it and wears the amber ring: the notch takes its accent,
 *   else it stays quiet (and the card's ring is grey)
 */
export default function HeatPickLegend({ pickKind, bestWeek = false, ringed = false }) {
  // No pick to name: the notch carries the quiet "Early promise" qualifier (the card body mounts it only then).
  // A pick always wins the notch, and this is not one, so it is not a `data-pick`.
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
