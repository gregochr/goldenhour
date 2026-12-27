import React from 'react';
import PropTypes from 'prop-types';

/**
 * A day's name as the screen draws it (`utils/dayNames.js`, screen-spec.md section 3 "Day names"): the word
 * ({@code Yesterday}, {@code Today}, {@code Tomorrow}) followed by the date in a quieter weight, or the short
 * weekday and date alone ({@code Thu 17}). A screen reader hears "Tomorrow, Wed 16": the comma is spoken only.
 *
 * @param {object} props
 * @param {import('../../utils/dayNames.js').DayName} props.name the formatter's answer ({@code dayName(date, today)})
 */
export default function DayName({ name }) {
  if (!name.word) return <span data-testid="day-name">{name.date}</span>;
  return (
    <span data-testid="day-name">
      <span className="wf-dn-word">{name.word}</span>
      <span className="sr-only">,</span>
      {' '}
      <span className="wf-dn-date">{name.date}</span>
    </span>
  );
}

DayName.propTypes = {
  name: PropTypes.shape({
    word: PropTypes.string,
    date: PropTypes.string.isRequired,
  }).isRequired,
};
