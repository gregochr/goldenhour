import React from 'react';
import PropTypes from 'prop-types';

/**
 * Small filled "Pro" pill (`.wf-lens-pro`, the one pill every Pro surface draws; Fell F5i §D) used to indicate features requiring a PRO subscription.
 *
 * @param {object} props
 * @param {string} [props.className] - Additional CSS classes (e.g. margin adjustments).
 */
export default function ProPill({ className = '' }) {
  return (
    <span
      className={`wf-lens-pro ${className}`.trim()}
      data-testid="pro-pill"
    >
      Pro
    </span>
  );
}

ProPill.propTypes = {
  className: PropTypes.string,
};
