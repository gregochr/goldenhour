import { useId, useRef, useState } from 'react';
import { deleteAccount } from '../api/accountApi.js';
import { apiErrorMessage } from '../utils/apiError.js';

/** The account-deletion refusals a reader is told in the server's own words (plan §2 #12). */
const DELETE_REFUSAL_FALLBACKS = {
  403: 'Password is incorrect',
  409: 'Admin accounts are deleted by another admin',
  429: 'Too many attempts. Please wait a few minutes and try again.',
};

/** Anything else the delete can fail with — a 400, a 5xx, a lost connection. */
const DELETE_FAILED = 'Couldn’t delete your account. Try again.';

/**
 * Deleting the reader's own account, from the Settings dialog's danger zone.
 *
 * <p>An INLINE confirmation region in that dialog, never a second `aria-modal` over it (plan §1 #26,
 * §4 #17). `deleteOpen` swaps the opener for the region; the region asks for the password. Called by
 * the dialog, not by the section, so that the open region and the typed password outlive the views
 * that replace the settings body.
 *
 * @param {object} options
 * @param {Function} options.setFocusRequest where focus should land after a step removes a control
 * @param {Function} [options.onSignOut] ends the session
 * @returns {object} the region's state, ids and refs, and its handlers
 */
export default function useAccountDeletion({ setFocusRequest, onSignOut }) {
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  // `{ text, passwordRefused }` — the sentence the reader is shown, and whether it is about the
  // password field itself (a 403) rather than the request (a 409 or 429).
  const [deleteError, setDeleteError] = useState(null);
  const deleteOpenerRef = useRef(null);
  const deletePasswordRef = useRef(null);
  const deleteHeadingId = useId();
  const deleteSentenceId = useId();
  const deleteErrorId = useId();

  /**
   * Opens the confirmation region. The opener leaves with the press, so the reader lands on the
   * password field — which is also what the dialog a confirm would have been was for.
   */
  const openDelete = () => {
    setDeleteOpen(true);
    setFocusRequest([deletePasswordRef]);
  };

  /**
   * Collapses the region and returns the reader to the button that opened it. Refused while the
   * request is out: a delete that then succeeds would sign the reader out of a region they had
   * just walked away from. The password is dropped with the region.
   */
  const cancelDelete = () => {
    if (deleting) return;
    setDeleteOpen(false);
    setDeletePassword('');
    setDeleteError(null);
    setFocusRequest([deleteOpenerRef]);
  };

  /**
   * Sends the delete. `aria-disabled`, not `disabled`, while it is out (BUSY_BUTTON's reason): the
   * reader has just pressed this button, and a button that becomes `disabled` under focus drops it
   * on `<body>` — where a refused password would leave them. So a second press, or Enter in the
   * field, is refused here instead.
   *
   * <p>204 and 401 both end the session — the first because the account is gone, the second because
   * the credentials changed under this one (plan §2 #7) — and both go through `onSignOut`. A 403,
   * 409 or 429 shows the server's sentence inside the region, which stays open.
   */
  const handleDelete = async (e) => {
    e.preventDefault();
    if (!deletePassword || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await deleteAccount(deletePassword);
    } catch (err) {
      const status = err?.response?.status;
      if (status === 401) {
        await onSignOut?.();
        return;
      }
      const fallback = DELETE_REFUSAL_FALLBACKS[status];
      setDeleteError({
        text: fallback ? apiErrorMessage(err, fallback) : DELETE_FAILED,
        passwordRefused: status === 403,
      });
      setDeleting(false);
      return;
    }
    // Left `deleting` on: the page is about to drop this dialog, and a button that re-enabled in
    // the gap would let a second delete go out against an account that no longer exists.
    await onSignOut?.();
  };

  return {
    deleteOpen,
    deletePassword,
    setDeletePassword,
    deleting,
    deleteError,
    setDeleteError,
    deleteOpenerRef,
    deletePasswordRef,
    deleteHeadingId,
    deleteSentenceId,
    deleteErrorId,
    openDelete,
    cancelDelete,
    handleDelete,
  };
}
