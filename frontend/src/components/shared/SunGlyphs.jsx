import PropTypes from 'prop-types';

/** The sun-up glyph (the drawing's `i-rise`): decoration, so hidden from assistive technology. */
export function SunUp({ className = '' }) {
  return (
    <svg className={`wf-today-glyph ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4 18h16M7 18a5 5 0 0 1 10 0M12 2.5v7M8.5 6L12 2.5L15.5 6"
        fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      />
    </svg>
  );
}

/** The sun-down glyph (the drawing's `i-set`). */
export function SunDown({ className = '' }) {
  return (
    <svg className={`wf-today-glyph ${className}`} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M4 18h16M7 18a5 5 0 0 1 10 0M12 2.5v7M8.5 6L12 9.5L15.5 6"
        fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      />
    </svg>
  );
}

SunUp.propTypes = { className: PropTypes.string };
SunDown.propTypes = { className: PropTypes.string };
