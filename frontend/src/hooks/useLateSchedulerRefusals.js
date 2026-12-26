import { useCallback, useSyncExternalStore } from 'react';
import useOnScreen from './useOnScreen.js';
import {
  dropSchedulerRefusal, keepSchedulerRefusal, schedulerRefusalSession, schedulerRefusals, subscribeSchedulerRefusals,
} from '../utils/schedulerRefusals.js';

/**
 * Where a Scheduler action's failure goes: into the screen that sent it while that is up, else kept by job
 * ({@code utils/schedulerRefusals.js}) for the Scheduler come back to.
 *
 * @param {(jobKey: string, message: string) => void} show shows it on this screen
 * @returns {{late: Object<string, {message: string, said: boolean}>,
 *   begin: (jobKey: string) => (message: string) => void}} {@code begin} is called as an action is sent, and returns
 *   what to call if it fails
 */
export default function useLateSchedulerRefusals(show) {
  const late = useSyncExternalStore(subscribeSchedulerRefusals, schedulerRefusals);
  const onScreen = useOnScreen();
  const begin = useCallback((jobKey) => {
    dropSchedulerRefusal(jobKey);
    const sentIn = schedulerRefusalSession();
    return (message) => {
      if (onScreen()) show(jobKey, message);
      else keepSchedulerRefusal(jobKey, message, sentIn);
    };
  }, [onScreen, show]);
  return { late, begin };
}
