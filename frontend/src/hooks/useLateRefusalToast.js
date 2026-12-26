import { useEffect } from 'react';
import { markSchedulerRefusalsSaid } from '../utils/schedulerRefusals.js';

/**
 * A Run now, Pause or Resume that failed while the Scheduler was away is said in the toast too when no panel is open,
 * once. Its job's panel shows it either way.
 *
 * @param {Object<string, {message: string, said: boolean}>} late the failures kept for this screen
 * @param {string|null} selectedKey the job whose panel is open
 * @param {(message: string) => void} say shows the toast
 */
export default function useLateRefusalToast(late, selectedKey, say) {
  useEffect(() => {
    const fresh = Object.values(late).filter((one) => !one.said);
    if (fresh.length === 0) return;
    if (selectedKey == null) say(fresh.at(-1).message);
    markSchedulerRefusalsSaid();
  }, [late, selectedKey, say]);
}
