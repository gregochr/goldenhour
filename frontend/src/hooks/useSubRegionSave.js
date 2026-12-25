import { useCallback, useState } from 'react';
import { persistSubRegions } from '../utils/subRegionSave.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { formatCivilDay, SAVE_FAILED, savedToast } from '../utils/subRegionCopy.js';

const LOCKED_CODE = 'SUB_REGIONS_LOCKED';

/**
 * Saving the draft: the confirmation, the busy flag, the toast and what each refusal does. A 409 closes the
 * picker and reads the state again; any other failure leaves the picker and the edit as they were.
 *
 * @param {object} options
 * @param {number[]} options.draft the area ids to save
 * @param {function} options.accept takes the state the PUT answered
 * @param {function} options.collapse closes the picker and returns focus
 * @param {function} options.reread reads the state again; resolves false when that fails
 * @param {function} options.setError sets the section's error line
 * @param {function} options.onSaved told after a successful save
 */
export function useSubRegionSave({ draft, accept, collapse, reread, setError, onSaved }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const clearToast = useCallback(() => setToast(null), []);

  async function doSave() {
    setBusy(true);
    setError('');
    try {
      const next = await persistSubRegions(draft);
      accept(next);
      setConfirming(false);
      collapse();
      setToast(savedToast(next));
      onSaved();
    } catch (err) {
      setConfirming(false);
      const status = err?.response?.status;
      if (status === 409) {
        collapse();
        // Locked since the page loaded, or a concurrent change: read the state again. For the lock the
        // status line then says when the reader can next change; its own words stand in only if the
        // read fails too.
        const day = formatCivilDay(err.response.data?.nextChangeOn);
        const lockedNow = err.response.data?.code === LOCKED_CODE && day;
        const rereadOk = await reread();
        if (!lockedNow) setError(apiErrorMessage(err, SAVE_FAILED));
        else if (!rereadOk) setError(`You can next change these on ${day}.`);
      } else {
        setError(apiErrorMessage(err, SAVE_FAILED));
      }
    } finally {
      setBusy(false);
    }
  }

  /** Save pressed: ask first when it would stamp a lock. */
  function save({ canSave, needsConfirm }) {
    if (!canSave || busy) return;
    if (needsConfirm) {
      setConfirming(true);
    } else {
      void doSave();
    }
  }

  return { confirming, setConfirming, busy, toast, clearToast, doSave, save };
}
