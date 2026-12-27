import PropTypes from 'prop-types';

/**
 * The section's status line, in a polite live region that stays mounted so a change is announced.
 *
 * @param {object} props
 * @param {string|null} [props.line]
 */
export default function SubRegionLiveStatus({ line = null }) {
  return (
    <div aria-live="polite">
      {line && <p className="text-xs text-ink-2" data-testid="sub-regions-status-line">{line}</p>}
    </div>
  );
}

SubRegionLiveStatus.propTypes = {
  line: PropTypes.string,
};
