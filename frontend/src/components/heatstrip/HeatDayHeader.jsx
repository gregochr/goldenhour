import React from 'react';
import PropTypes from 'prop-types';
import { MATRIX_ROW } from '../../utils/windowFirstMatrix.js';

/**
 * The day, said once per column instead of once per card. The rule running to the right edge of
 * the column is its header — the same legend idiom the picks use.
 *
 * <p>Shared (matrix-axis plan D3) by the desktop `.wf-dhrow` and the phone's day-major loop so there is one definition
 * rather than two spellings of the same tile drifting apart.
 *
 * @param {object} props
 * @param {object} props.day the matrix's day descriptor
 * @param {number} props.column the grid column, 1-based
 */
export default function HeatDayHeader({ day, column }) {
  const { name } = day;
  return (
    <div
      data-testid="wf-heat-day"
      data-date={day.date}
      data-today={day.today ? 'true' : undefined}
      className={`wf-hday${day.today ? ' today' : ''}`}
      style={{ '--c': column, '--r': MATRIX_ROW.header }}
    >
      <span className="wf-hday-cal">
        {/* ⚠️ The WORD for today, in the weekday's own slot, and it is a deliberate
            deviation from the bundle ("Today's column: … No 'TODAY' word"). The design's
            reason for omitting it was that "the cards below already carry Tonight/Today in
            their own labels" — true of P2's thumbnail, which drew `card.label`, and false
            of the v3 card face, which draws the sun word instead and leaves the day
            label in the visually-hidden sentence alone. That left the today column marked
            by a gold tile border and a gold digit and by nothing else. The window rows
            still below the matrix rescue it this phase; M2 deletes them, so restoring the
            word now is cheaper than restoring it as an M2 blocker. Same slot, same size,
            no second row — only the tile is a few pixels wider, which shortens its own
            rule and nothing else. Since Fell F5a the slots hold the one day-name formatter's parts (the word and
            the date after it, else the weekday over the day number) and a screen reader gets its `spoken` form. */}
        <span className="wf-hday-dow" aria-hidden="true">{name.word ?? name.weekday}</span>
        <span className="wf-hday-dn" aria-hidden="true">{name.word ? name.date : name.dayOfMonth}</span>
        <span className="sr-only">{name.spoken}</span>
      </span>
      <span className="wf-hday-rule" aria-hidden="true" />
    </div>
  );
}

HeatDayHeader.propTypes = {
  day: PropTypes.shape({
    date: PropTypes.string.isRequired,
    name: PropTypes.shape({
      word: PropTypes.string,
      date: PropTypes.string.isRequired,
      weekday: PropTypes.string.isRequired,
      dayOfMonth: PropTypes.string.isRequired,
      spoken: PropTypes.string.isRequired,
    }).isRequired,
    today: PropTypes.bool,
  }).isRequired,
  column: PropTypes.number.isRequired,
};
