import PropTypes from 'prop-types';
import { BUSY_BUTTON } from '../../utils/busyButton.js';

/**
 * Cancel and Save under the inline picker.
 *
 * @param {object} props
 * @param {boolean} props.showCancel a first choice has nothing to cancel
 * @param {boolean} props.canSave
 * @param {boolean} props.busy
 * @param {() => void} props.onCancel
 * @param {() => void} props.onSave
 */
export default function SubRegionSaveActions({ showCancel, canSave, busy, onCancel, onSave }) {
  return (
    <>
      {showCancel && (
        <button
          type="button"
          className="text-sm text-ink-2 hover:text-ink rounded-sm py-1.5 focus-visible:outline-2 focus-visible:outline-focus aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
          aria-disabled={busy || undefined}
          onClick={onCancel}
          data-testid="sub-regions-cancel"
        >
          Cancel
        </button>
      )}
      <button
        type="button"
        className={`btn-primary text-sm ${BUSY_BUTTON}`}
        disabled={!canSave}
        aria-disabled={busy || undefined}
        onClick={onSave}
        data-testid="sub-regions-save"
      >
        {busy ? 'Saving…' : 'Save'}
      </button>
    </>
  );
}

SubRegionSaveActions.propTypes = {
  showCancel: PropTypes.bool.isRequired,
  canSave: PropTypes.bool.isRequired,
  busy: PropTypes.bool.isRequired,
  onCancel: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};
