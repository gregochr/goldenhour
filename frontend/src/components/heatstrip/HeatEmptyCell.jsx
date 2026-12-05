import React from 'react';
import PropTypes from 'prop-types';
import { EMPTY_CELL_COPY } from '../../utils/windowFirstMatrix.js';

/**
 * A hole the matrix explains, or leaves in silence — see {@code windowFirstMatrix.js} for why only two of them get
 * words.
 *
 * <p>This morning has gone: a one-line note, no dashed box and no card height (strip-back-plan.md SB1). The time is the
 * shell's own `light.sunrise`, verbatim, and only for home: the light is home's, so under an away origin (or with no
 * light yet) the note says the word alone rather than another place's sunrise.
 *
 * @param {object} props
 * @param {?string} props.copy the matrix's words for the hole, or a falsy value for silence
 * @param {number} props.column the grid column, 1-based
 * @param {number} props.row the grid row
 * @param {?string} props.goneSunrise home's sunrise time for the gone note, or null for the word alone
 */
export default function HeatEmptyCell({
  copy, column, row, goneSunrise,
}) {
  if (copy === EMPTY_CELL_COPY.morningGone) {
    return (
      <div
        data-testid="wf-heat-gone"
        className="wf-hgone"
        style={{ '--c': column, '--r': row }}
      >
        {goneSunrise ? `Sunrise ${goneSunrise}` : 'Sunrise'}
        <span aria-hidden="true">{' · '}</span>
        <span className="sr-only">{', '}</span>
        gone
      </div>
    );
  }
  return (
    <div
      data-testid="wf-heat-empty"
      className="wf-hgap"
      style={{ '--c': column, '--r': row }}
    >
      {copy && <span>{copy}</span>}
    </div>
  );
}

HeatEmptyCell.propTypes = {
  copy: PropTypes.string,
  column: PropTypes.number.isRequired,
  row: PropTypes.number.isRequired,
  goneSunrise: PropTypes.string,
};
