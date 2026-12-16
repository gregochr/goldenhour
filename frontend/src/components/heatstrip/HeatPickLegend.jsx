import React from 'react';
import PropTypes from 'prop-types';

/**
 * The pick legend. The pick rides the card's own border, like a legend on a fieldset, so it stops
 * competing with the verdict word for the same column and every card keeps its verdict in the same
 * place. `background: inherit` is what cuts the border line behind it — see the stylesheet, where
 * that pairing is load-bearing.
 *
 * @param {object} props
 * @param {'best'|'also'} props.pickKind the served pick kind
 * @param {boolean} [props.bestWeek] true on the week's best window: the notch then reads "Best this week" in the accent
 */
export default function HeatPickLegend({ pickKind, bestWeek = false }) {
  return (
    <span
      data-testid="wf-heat-legend"
      data-pick={pickKind}
      data-best-week={bestWeek ? 'true' : undefined}
      className="wf-hc-lg"
      aria-hidden="true"
    >
      {bestWeek ? 'Best this week' : (pickKind === 'best' ? 'Best bet' : 'Also good')}
    </span>
  );
}

HeatPickLegend.propTypes = {
  pickKind: PropTypes.string.isRequired,
  bestWeek: PropTypes.bool,
};
