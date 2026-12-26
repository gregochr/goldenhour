import { useEffect } from 'react';
import { jobOfRefusal, markSchedulerRefusalsSaid } from '../utils/schedulerRefusals.js';

/**
 * A change that failed while the Scheduler was away is said in the toast, once, unless its job's panel is open and so
 * already says it. Several at once are said together.
 *
 * @param {Array<{key: string, message: string, said: boolean}>} late the failures kept for this screen
 * @param {string|null} selectedKey the job whose panel is open
 * @param {(message: string) => void} say shows the toast
 */
export default function useLateRefusalToast(late, selectedKey, say) {
  useEffect(() => {
    const fresh = late.filter((one) => !one.said);
    if (fresh.length === 0) return;
    const unseen = fresh.filter((one) => jobOfRefusal(one.key) !== selectedKey);
    if (unseen.length > 0) say(unseen.map((one) => one.message).join(' '));
    markSchedulerRefusalsSaid();
  }, [late, selectedKey, say]);
}
