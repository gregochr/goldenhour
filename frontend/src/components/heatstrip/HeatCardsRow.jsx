import React from 'react';
import PropTypes from 'prop-types';
import HeatRail from './HeatRail.jsx';

/**
 * One of the desktop's two card rows: its sun-word rail and the cards of every day beneath it, which pin together
 * because the row is their common containing block (matrix-axis plan D3).
 *
 * @param {object} props
 * @param {boolean} props.am the sunrise row (`true`) or the sunset row (`false`)
 * @param {React.ReactNode} props.children the row's day cells
 */
export default function HeatCardsRow({ am, children }) {
  return (
    <div className="wf-hrow">
      <HeatRail am={am} />
      <div data-testid="wf-heat-cards" className="wf-hcards">
        {children}
      </div>
    </div>
  );
}

HeatCardsRow.propTypes = {
  am: PropTypes.bool.isRequired,
  children: PropTypes.node,
};
