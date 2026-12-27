import PropTypes from 'prop-types';

/**
 * The one disclosure mark (docs/engineering/ui-controls-plan.md, §2): a drawn chevron that rotates 180 degrees
 * when its row opens ("disclosure"), or turns from pointing right to down for a tree row ("tree"). A panel docked
 * to the bottom that opens upward points up when closed ({@code docked="bottom"}). Decorative: the owning button
 * carries {@code aria-expanded}, never this.
 *
 * @param {object} props
 * @param {boolean} [props.open] whether the row is open
 * @param {'disclosure'|'tree'} [props.variant] the rotation family
 * @param {'top'|'bottom'} [props.docked] "bottom" for a panel that opens upward
 * @param {number} [props.size] drawn size in px
 * @param {string} [props.className] extra classes for placement
 */
export default function Chevron({
  open = false, variant = 'disclosure', docked = 'top', size = 14, className = '',
}) {
  const classes = [
    'wf-chev',
    variant === 'tree' ? 'wf-chev--tree' : '',
    docked === 'bottom' ? 'wf-chev--up' : '',
    open ? 'wf-chev--open' : '',
    className,
  ].filter(Boolean).join(' ');
  return (
    <svg
      className={classes}
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 14 14"
      width={size}
      height={size}
    >
      <path
        d="M3 5.5l4 4 4-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

Chevron.propTypes = {
  open: PropTypes.bool,
  variant: PropTypes.oneOf(['disclosure', 'tree']),
  docked: PropTypes.oneOf(['top', 'bottom']),
  size: PropTypes.number,
  className: PropTypes.string,
};
