import { useCallback, useSyncExternalStore } from 'react';
import useOnScreen from './useOnScreen.js';
import {
  beginSchedulerWrite, keepSchedulerRefusal, schedulerRefusals, subscribeSchedulerRefusals,
} from '../utils/schedulerRefusals.js';

/**
 * Where a Scheduler action's failure goes: into the screen that sent it while that is up, else kept by job
 * ({@code utils/schedulerRefusals.js}) for the Scheduler come back to. A newer try of the job silences an older one.
 *
 * @param {(jobKey: string, message: string) => void} show shows it on this screen
 * @returns {{late: Array<{key: string, message: string, said: boolean}>,
 *   begin: (jobKey: string) => (message: string) => void}} {@code begin} is called as an action is sent, and returns
 *   what to call if it fails
 */
export default function useLateSchedulerRefusals(show) {
  const late = useSyncExternalStore(subscribeSchedulerRefusals, schedulerRefusals);
  const onScreen = useOnScreen();
  const begin = useCallback((jobKey) => {
    const token = beginSchedulerWrite(jobKey);
    return (message) => {
      if (onScreen()) show(jobKey, message);
      else keepSchedulerRefusal(token, message);
    };
  }, [onScreen, show]);
  return { late, begin };
}
