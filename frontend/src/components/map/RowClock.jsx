import React from 'react';
import PropTypes from 'prop-types';

/**
 * A window row's clock. While the base's light is loading the row has no time yet ({@code pending}): an invisible
 * "00:00" holds its width so nothing moves when it arrives. It is hidden from assistive technology, so the row's name
 * carries no empty or placeholder time.
 *
 * @param {object} props
 * @param {string} [props.time] the row's {@code HH:mm}, or empty
 * @param {boolean} [props.pending] whether a time is on its way
 * @param {string} [props.className] the clock's class
 * @returns {?import('react').ReactElement}
 */
export default function RowClock({ time = '', pending = false, className = '' }) {
  if (time) return <span className={className || undefined}>{time}</span>;
  if (!pending) return null;
  return (
    <span className={`${className} invisible tabular-nums`.trim()} aria-hidden="true" data-testid="wf-clock-held">
      00:00
    </span>
  );
}

RowClock.propTypes = {
  time: PropTypes.string,
  pending: PropTypes.bool,
  className: PropTypes.string,
};
