import React from 'react';
import PropTypes from 'prop-types';
import { isFoldedQuiet } from '../../utils/quietDays.js';
import { quietBodyId } from '../../utils/heatStripModel.js';
import HeatQuietFold from './HeatQuietFold.jsx';

/**
 * A day's cell in one of the desktop's two card rows, drawn for EVERY day so a card never re-parents or remounts when
 * its day's quiet state changes (focus and the canvas stay with it). The column's own header stays; for a quiet day the
 * sunrise row's cell carries the fold button above the (hidden while folded) card, and the sunset row's cell holds only
 * its card, so it is an empty, inert space while folded. The card is mounted either way, so the button's
 * `aria-controls` names both real elements. A day that is not quiet has a transparent cell (`display: contents`).
 *
 * @param {object} props
 * @param {object} props.day the matrix day
 * @param {number} props.column the grid column, 1-based
 * @param {'am'|'pm'} props.slot which row
 * @param {string} props.foldBase the strip's own id prefix, from which the body ids are made
 * @param {Set<string>} props.quietDates the quiet days
 * @param {Set<string>} props.quietOpen the quiet days the reader has opened
 * @param {Function} [props.onToggle] `(date)` — the fold button was pressed
 * @param {React.ReactNode} props.children the card or the explained hole
 */
export default function HeatQuietCell({
  day, column, slot, foldBase, quietDates, quietOpen, onToggle, children,
}) {
  const quiet = quietDates.has(day.date);
  return (
    <div
      className={`wf-day-cell wf-day-cell-${slot}`}
      data-quiet={quiet ? 'true' : undefined}
      data-testid={quiet ? 'wf-quiet-cell' : undefined}
      style={{ '--c': column }}
    >
      {quiet && slot === 'am' && (
        <HeatQuietFold
          key={`${day.date}:fold`}
          day={day}
          controls={`${quietBodyId(foldBase, day.date, 'am')} ${quietBodyId(foldBase, day.date, 'pm')}`}
          open={quietOpen.has(day.date)}
          topics={0}
          onToggle={onToggle}
        />
      )}
      <div
        id={quietBodyId(foldBase, day.date, slot)}
        className="wf-day-body"
        data-date={day.date}
        hidden={isFoldedQuiet(day.date, quietDates, quietOpen)}
      >
        {children}
      </div>
    </div>
  );
}

HeatQuietCell.propTypes = {
  day: PropTypes.shape({ date: PropTypes.string.isRequired }).isRequired,
  column: PropTypes.number.isRequired,
  slot: PropTypes.oneOf(['am', 'pm']).isRequired,
  foldBase: PropTypes.string.isRequired,
  quietDates: PropTypes.instanceOf(Set).isRequired,
  quietOpen: PropTypes.instanceOf(Set).isRequired,
  onToggle: PropTypes.func,
  children: PropTypes.node,
};
