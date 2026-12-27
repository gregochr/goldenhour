import React from 'react';
import PropTypes from 'prop-types';

/**
 * The hazard notice, page-level for the reason `useShellDerivations`' `safety` memo records: the card list that used
 * to guarantee it is on screen whenever a topic is has been deleted. Draws nothing without a warning.
 *
 * @param {object} props
 * @param {?{note: string, window: string}} props.safety the warning and the window it is about ("" for an unnamed one), or null
 */
export default function PlanSafetyNote({ safety }) {
  return (
    safety && (
      <p data-testid="window-first-safety" className="wf-plan-safety tabular-nums">
        <span aria-hidden="true">⚠ </span>
        {safety.window ? `${safety.window} — ${safety.note}` : safety.note}
      </p>
    )
  );
}

PlanSafetyNote.propTypes = {
  safety: PropTypes.shape({
    note: PropTypes.string.isRequired,
    window: PropTypes.string,
  }),
};
