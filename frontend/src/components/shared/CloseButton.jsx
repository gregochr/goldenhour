import PropTypes from 'prop-types';

const LABEL_PREFIXES = ['Close ', 'Dismiss '];

/**
 * PropTypes validator: a close label names what it closes ("Close Tynemouth") or what it dismisses
 * ("Dismiss aurora alert"); a bare "Close" says nothing to a screen-reader user (screen-spec.md §3 Controls, C1).
 * React 19 no longer runs PropTypes checks itself, so this is exported and tested directly; the controls guard
 * checks literal labels at build time.
 */
export function labelValidator(props, propName, componentName) {
  const value = props[propName];
  if (typeof value !== 'string' || !LABEL_PREFIXES.some((prefix) => value.startsWith(prefix))) {
    return new Error(
      `Invalid prop \`${propName}\` supplied to \`${componentName}\`: it must be a string starting with `
      + '"Close " or "Dismiss " followed by what it closes.',
    );
  }
  return null;
}

/**
 * The one close control (docs/engineering/ui-controls-plan.md, §2): a drawn X in a 28 px square ("m", for panels,
 * sheets, docks and dialogs, tooltip "Close (Esc)") or a 22 px square ("s", for notes, banners and toasts, labelled
 * "Dismiss ..."). It only closes. The click is not stopped here: callers keep their own handler.
 *
 * @param {object} props
 * @param {string} props.label accessible name, starting {@code Close } or {@code Dismiss }
 * @param {function} [props.onClick] receives the click event
 * @param {'m'|'s'} [props.size] the 28 px or 22 px square
 * @param {'default'|'corner'|'44'} [props.target] hit-area variant: the default, one that grows only left and
 *        down (a corner of a clipped scroller), or 44 px at every width
 * @param {function} [props.onFocus] focus handler (the aurora banner tracks which button holds focus)
 * @param {function} [props.onBlur] blur handler, as {@code onFocus}
 * @param {boolean} [props.disabled] the surface cannot be closed right now (a check being submitted)
 * @param {boolean} [props.escape] whether the surface binds Escape (adds aria-keyshortcuts); default true for "m"
 * @param {string} [props.title] tooltip; "Close (Esc)" for "m" while it binds Escape, none otherwise
 * @param {string} [props.testId] the data-testid
 * @param {string} [props.className] extra classes for placement
 * @param {object} [props.ref] forwarded to the button (React 19 ref-as-prop)
 */
export default function CloseButton({
  label,
  onClick = undefined,
  size = 'm',
  target = 'default',
  escape = undefined,
  disabled = false,
  onFocus = undefined,
  onBlur = undefined,
  title = undefined,
  testId = undefined,
  className = '',
  ref = undefined,
}) {
  const small = size === 's';
  const bindsEscape = escape ?? !small;
  const tooltip = title ?? (!small && bindsEscape ? 'Close (Esc)' : undefined);
  const classes = [
    'wf-close',
    small ? 'wf-close--s' : '',
    target === 'corner' ? 'wf-close--corner' : '',
    target === '44' ? 'wf-close--44' : '',
    className,
  ].filter(Boolean).join(' ');
  const px = small ? 12 : 14;
  return (
    <button
      ref={ref}
      type="button"
      className={classes}
      aria-label={label}
      aria-keyshortcuts={bindsEscape ? 'Escape' : undefined}
      title={tooltip}
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      onFocus={onFocus}
      onBlur={onBlur}
    >
      <svg aria-hidden="true" focusable="false" viewBox="0 0 14 14" width={px} height={px}>
        <path
          d="M3.5 3.5l7 7M10.5 3.5l-7 7"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

CloseButton.propTypes = {
  label: labelValidator,
  onClick: PropTypes.func,
  size: PropTypes.oneOf(['m', 's']),
  target: PropTypes.oneOf(['default', 'corner', '44']),
  escape: PropTypes.bool,
  disabled: PropTypes.bool,
  onFocus: PropTypes.func,
  onBlur: PropTypes.func,
  title: PropTypes.string,
  testId: PropTypes.string,
  className: PropTypes.string,
  ref: PropTypes.oneOfType([PropTypes.func, PropTypes.shape({ current: PropTypes.any })]),
};
