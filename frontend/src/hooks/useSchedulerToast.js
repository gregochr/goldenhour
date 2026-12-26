import { useCallback, useState } from 'react';
import { savedMessage } from '../utils/schedulerEdit.js';

/**
 * The Scheduler's one toast line.
 *
 * @returns {object} {@code {toast, say, showSaved, clearToast}}; {@code toast} is {@code {message, nonce}}, the nonce
 *   moving on each {@code say} so the same line said again is shown afresh
 */
export default function useSchedulerToast() {
  const [toast, setToast] = useState({ message: null, nonce: 0 });
  const say = useCallback((message) => setToast((t) => ({ message, nonce: t.nonce + 1 })), []);
  // The save toast (D16): "Tide Refresh: Saved. Next fire Tomorrow 12:27.", read from the job as re-read after the save.
  const showSaved = useCallback((reloaded, job) => {
    const fresh = reloaded?.find((j) => j.jobKey === job.jobKey) ?? null;
    say(`${job.displayName}: ${savedMessage(fresh)}`);
  }, [say]);
  const clearToast = useCallback(() => setToast((t) => ({ ...t, message: null })), []);
  return { toast, say, showSaved, clearToast };
}
