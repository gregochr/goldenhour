import PasswordInput from '../auth/PasswordInput.jsx';
import { BUSY_BUTTON_DANGER } from '../../utils/busyButton.js';
import { deletionShape } from './deletionPropTypes.js';

/** The open confirmation: what will be lost, the password, any refusal, and the two buttons. */
export default function DeleteAccountRegion({ deletion }) {
  const {
    deletePassword, setDeletePassword, deleting, deleteError, setDeleteError, deletePasswordRef,
    deleteHeadingId, deleteSentenceId, deleteErrorId, cancelDelete, handleDelete,
  } = deletion;
  return (
    <div
      role="group"
      aria-labelledby={deleteHeadingId}
      aria-describedby={deleteSentenceId}
      className="flex flex-col gap-3"
      data-testid="settings-delete-region"
    >
      <p id={deleteSentenceId} className="text-sm text-ink-2">
        This deletes your account, your home postcode and drive times, your Ask history and your
        ratings. It cannot be undone.
      </p>
      <form onSubmit={handleDelete} noValidate className="flex flex-col gap-3">
        <label htmlFor="settings-delete-password" className="sr-only">Password</label>
        <PasswordInput
          id="settings-delete-password"
          testId="settings-delete-password"
          autoComplete="current-password"
          required={false}
          value={deletePassword}
          onChange={(e) => {
            setDeletePassword(e.target.value);
            // A refusal is about the password that was sent; once it changes the line is stale.
            if (deleteError) setDeleteError(null);
          }}
          inputRef={deletePasswordRef}
          describedBy={deleteError ? deleteErrorId : undefined}
          invalid={Boolean(deleteError?.passwordRefused)}
        />
        {deleteError && (
          <p
            id={deleteErrorId}
            className="text-sm text-danger -mt-1"
            role="alert"
            data-testid="settings-delete-error"
          >
            {deleteError.text}
          </p>
        )}
        <div className="flex items-center gap-3">
          <button
            type="submit"
            className={`btn-danger ${BUSY_BUTTON_DANGER}`}
            // Truly disabled only while the field is empty — the reader cannot be on this
            // button then. In flight it is `aria-disabled` (see `handleDelete`).
            disabled={!deletePassword}
            aria-disabled={deleting || undefined}
            data-testid="settings-delete-confirm"
          >
            {deleting ? 'Deleting…' : 'Delete account'}
          </button>
          <button
            type="button"
            className="text-sm text-ink-2 hover:text-ink rounded-sm py-1.5 focus-visible:outline-2 focus-visible:outline-focus aria-disabled:opacity-40 aria-disabled:cursor-not-allowed"
            onClick={cancelDelete}
            aria-disabled={deleting || undefined}
            data-testid="settings-delete-cancel"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

DeleteAccountRegion.propTypes = {
  deletion: deletionShape.isRequired,
};
