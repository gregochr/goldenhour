import React from 'react';
import PropTypes from 'prop-types';
import StarFigure from '../shared/StarFigure.jsx';
import Chevron from '../shared/Chevron.jsx';
import DayName from '../shared/DayName.jsx';

/**
 * The ONE persistent button of a quiet day, the same element folded and open (so focus stays on it): its words say
 * the day, that nothing is above 2★ and, on a phone, how many topics sit inside; the glyph is decoration and the
 * state is `aria-expanded`. It controls the day's body, which stays mounted and `hidden` while folded.
 *
 * @param {object} props
 * @param {object} props.day the matrix day
 * @param {string} props.controls the id(s) of the body it controls
 * @param {boolean} props.open whether the reader has opened the day
 * @param {number} props.topics how many topic lanes sit inside (a phone's count; 0 draws none)
 * @param {Function} [props.onToggle] `(date)` — the button was pressed
 */
export default function HeatQuietFold({
  day, controls, open, topics, onToggle,
}) {
  return (
    <button
      type="button"
      data-testid="wf-quiet-fold"
      data-date={day.date}
      className={`wf-quiet-fold${day.today ? ' today' : ''}`}
      aria-expanded={open}
      aria-controls={controls}
      onClick={() => onToggle?.(day.date)}
    >
      <span className="wf-quiet-day">
        <DayName name={day.name} />
        <span className="sr-only">,</span>
      </span>
      {' '}
      <span className="wf-quiet-note ml-1.5">
        nothing above
        {' '}
        <StarFigure n={2} />
        {topics > 0 && <span className="sr-only">,</span>}
      </span>
      {topics > 0 && (
        <>
          {' '}
          <span className="wf-quiet-note ml-1.5" data-testid="wf-quiet-topics">
            {`${topics} ${topics === 1 ? 'topic' : 'topics'}`}
          </span>
        </>
      )}
      <Chevron open={open} variant="tree" className="wf-quiet-caret" />
    </button>
  );
}

HeatQuietFold.propTypes = {
  day: PropTypes.shape({
    date: PropTypes.string.isRequired,
    name: PropTypes.shape({
      word: PropTypes.string,
      date: PropTypes.string.isRequired,
    }).isRequired,
    today: PropTypes.bool,
  }).isRequired,
  controls: PropTypes.string.isRequired,
  open: PropTypes.bool.isRequired,
  topics: PropTypes.number.isRequired,
  onToggle: PropTypes.func,
};
