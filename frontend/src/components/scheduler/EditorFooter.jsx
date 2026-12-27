import PropTypes from 'prop-types';
import SavingStatus from './SavingStatus.jsx';
import { textButtonClass } from '../users/userFormClasses.js';

/** How a button held by a save in flight looks. */
const HELD = 'aria-disabled:opacity-50 aria-disabled:cursor-default';

/**
 * The foot of a schedule editor: a failed save's sentence (the editor stays open), Save and Cancel. Phone buttons are
 * 44px tall.
 *
 * <p>While the save is out both buttons are {@code aria-disabled}, not {@code disabled}, so a press never drops
 * keyboard focus to the page: Save is guarded by the editor's handler, Cancel here.
 *
 * @param {object} props
 * @param {string} props.jobKey the job being edited, for the test ids
 * @param {string|null} props.error the failed save's sentence, if any
 * @param {boolean} props.saveDisabled whether there is nothing that can be saved
 * @param {boolean} props.saving whether a save is out
 * @param {() => void} props.onSave called when Save is pressed
 * @param {() => void} props.onCancel called when Cancel is pressed
 */
export default function EditorFooter({ jobKey, error = null, saveDisabled = false, saving = false, onSave, onCancel }) {
  return (
    <>
      {error && (
        <p className="text-xs text-danger" role="alert" data-testid={`inline-edit-error-${jobKey}`}>
          {error}
        </p>
      )}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onSave}
          disabled={saveDisabled && !saving}
          aria-disabled={saving || undefined}
          className={`btn-primary text-xs disabled:opacity-50 max-[639px]:min-h-11 ${HELD}`}
          data-testid={`save-btn-${jobKey}`}
        >
          Save
        </button>
        <button
          type="button"
          onClick={() => { if (!saving) onCancel(); }}
          aria-disabled={saving || undefined}
          className={`${textButtonClass} ${HELD}`}
          data-testid={`cancel-btn-${jobKey}`}
        >
          Cancel
        </button>
        <SavingStatus jobKey={jobKey} saving={saving} />
      </div>
    </>
  );
}

EditorFooter.propTypes = {
  jobKey: PropTypes.string.isRequired,
  error: PropTypes.string,
  saveDisabled: PropTypes.bool,
  saving: PropTypes.bool,
  onSave: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
};
