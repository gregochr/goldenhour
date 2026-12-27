import React from 'react';
import PropTypes from 'prop-types';

/**
 * One sun-word rail — the full-width `SUNRISE`/`SUNSET` band above each row (matrix-axis plan D7).
 * A div, not a button: nothing here is clickable, and every card already self-describes its event
 * in its own hidden sentence, so the rail is `aria-hidden` rather than a second announcement of
 * the same axis.
 *
 * @param {object} props
 * @param {boolean} props.am sunrise rail (`true`) or sunset (`false`)
 */
export default function HeatRail({ am }) {
  return (
    <div className={`wf-rail ${am ? 'am' : 'pm'}`} data-testid="wf-heat-rail" aria-hidden="true">
      <span>{am ? 'Sunrise' : 'Sunset'}</span>
      <span className="wf-rail-rule" />
    </div>
  );
}

HeatRail.propTypes = {
  am: PropTypes.bool.isRequired,
};
