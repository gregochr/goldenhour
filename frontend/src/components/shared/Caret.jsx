import PropTypes from 'prop-types';

/**
 * The one menu mark (docs/engineering/ui-controls-plan.md, §2): an 8 px filled triangle on a control that opens a
 * menu or popover. It never rotates (the open menu is its own state). Decorative.
 *
 * @param {object} props
 * @param {string} [props.className] extra classes for placement
 */
export default function Caret({ className = '' }) {
  return (
    <svg
      className={`wf-caret ${className}`.trim()}
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 8 8"
      width="8"
      height="8"
    >
      <path d="M1 2.5h6L4 6z" fill="currentColor" />
    </svg>
  );
}

Caret.propTypes = {
  className: PropTypes.string,
};
