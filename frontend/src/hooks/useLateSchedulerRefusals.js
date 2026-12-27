import { useCallback, useSyncExternalStore } from 'react';
import useOnScreen from './useOnScreen.js';
import {
  beginSchedulerWrite, jobOfRefusal, keepSchedulerRefusal, schedulerRefusals, subscribeSchedulerRefusals,
} from '../utils/schedulerRefusals.js';

/**
 * Where a Scheduler action's failure goes: into the screen that sent it while that is up, else kept
 * ({@code utils/schedulerRefusals.js}, which has the numbering rule) for the Scheduler come back to.
 *
 * @param {(jobKey: string, message: string) => void} show shows it on this screen
 * @returns {{late: Array<{key: string, message: string, said: boolean}>,
 *   begin: (key: string) => (message: string) => void}} {@code begin} is called as an action is pressed, with the
 *   job's key or {@code runNowKey}, and returns what to call if it fails
 */
export default function useLateSchedulerRefusals(show) {
  const late = useSyncExternalStore(subscribeSchedulerRefusals, schedulerRefusals);
  const onScreen = useOnScreen();
  const begin = useCallback((key) => {
    const token = beginSchedulerWrite(key);
    return (message) => {
      if (onScreen()) show(jobOfRefusal(key), message);
      else keepSchedulerRefusal(token, message);
    };
  }, [onScreen, show]);
  return { late, begin };
}
