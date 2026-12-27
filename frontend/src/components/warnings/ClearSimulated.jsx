import PropTypes from 'prop-types';
import { BUSY_CLASS } from './warningsAdminShared.js';

/**
 * "Clear simulated warnings" and what came of it. The button is drawn only while there is something to clear.
 */
export default function ClearSimulated({ canClear, onClear, busy, clearing, clearError, cleared }) {
  return (
    <>
      {canClear && (
        <button
          type="button"
          className={BUSY_CLASS}
          onClick={onClear}
          aria-disabled={busy || undefined}
          data-testid="warnings-simulate-clear"
        >
          {clearing ? 'Clearing…' : 'Clear simulated warnings'}
        </button>
      )}
      {clearError && (
        <p role="alert" className="text-sm text-danger" data-testid="warnings-clear-error">{clearError}</p>
      )}
      {/* Always here, and filled when it happens: a status region added with its text is often not read out. */}
      <p role="status" className="text-sm text-ink-2" data-testid="warnings-clear-done">
        {cleared ? 'Simulated warnings cleared' : ''}
      </p>
    </>
  );
}

ClearSimulated.propTypes = {
  canClear: PropTypes.bool.isRequired,
  onClear: PropTypes.func.isRequired,
  busy: PropTypes.bool.isRequired,
  clearing: PropTypes.bool.isRequired,
  clearError: PropTypes.string,
  cleared: PropTypes.bool.isRequired,
};
