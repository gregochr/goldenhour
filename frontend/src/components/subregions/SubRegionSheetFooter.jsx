import PropTypes from 'prop-types';
import { BUSY_BUTTON } from '../../utils/busyButton.js';

/**
 * The phone sheet's pinned footer: Done for a read-only picker, otherwise Cancel and Save.
 *
 * @param {object} props
 * @param {boolean} props.readOnly
 * @param {boolean} props.canSave
 * @param {boolean} props.busy
 * @param {() => void} props.onClose
 * @param {() => void} props.onSave
 */
export default function SubRegionSheetFooter({ readOnly, canSave, busy, onClose, onSave }) {
  return (
    <div className="flex gap-2 px-4 py-3 border-t border-line" data-testid="sub-regions-sheet-footer">
      {readOnly ? (
        <button type="button" className="btn-secondary flex-1" onClick={onClose} data-testid="sub-regions-close">
          Done
        </button>
      ) : (
        <>
          <button type="button" className="btn-secondary flex-1" onClick={onClose} data-testid="sub-regions-cancel">
            Cancel
          </button>
          <button
            type="button"
            className={`btn-primary flex-1 ${BUSY_BUTTON}`}
            disabled={!canSave}
            aria-disabled={busy || undefined}
            onClick={onSave}
            data-testid="sub-regions-save"
          >
            {busy ? 'Saving…' : 'Save'}
          </button>
        </>
      )}
    </div>
  );
}

SubRegionSheetFooter.propTypes = {
  readOnly: PropTypes.bool.isRequired,
  canSave: PropTypes.bool.isRequired,
  busy: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
};
