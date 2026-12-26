import { useCallback, useRef, useState, useSyncExternalStore } from 'react';
import useOnScreen from './useOnScreen.js';
import {
  beginSchedulerWrite, keepSchedulerRefusal, refusalUnder, schedulerRefusals, scheduleSaveKey, subscribeSchedulerRefusals,
} from '../utils/schedulerRefusals.js';

/**
 * Schedule save failures that arrived after their editor was left, kept per job so each is said with its own job and
 * nowhere else, until that job is edited or saved again. Saves are numbered by the editor opening they came from: one
 * older than the job's last successful save is ignored, as it no longer describes what the server holds. One that
 * arrives after the whole screen was left, a switch's included, is kept in {@code utils/schedulerRefusals.js}.
 *
 * @returns {{failureOf: (jobKey: string) => (string|null),
 *   report: (jobKey: string, n: number, message: string) => boolean,
 *   succeeded: (jobKey: string, n: number) => void, clear: (jobKey: string) => object,
 *   keptAway: (token: object, message: string) => boolean, openSwitch: (jobKey: string) => void,
 *   switchFailed: (message: string) => void}} {@code report} is false for an ignored failure; {@code clear}, called as
 *   an editor opens, returns the token {@code keptAway} wants, which says true only once the screen has gone
 */
export default function useScheduleFailures() {
  const [failures, setFailures] = useState({});
  const lastSaved = useRef({});
  const late = useSyncExternalStore(subscribeSchedulerRefusals, schedulerRefusals);
  const onScreen = useOnScreen();
  const switchTry = useRef(null);
  const report = useCallback((jobKey, n, message) => {
    if (n < (lastSaved.current[jobKey] ?? 0)) return false;
    setFailures((all) => ({ ...all, [jobKey]: { n, message } }));
    return true;
  }, []);
  const clear = useCallback((jobKey) => {
    setFailures((all) => ({ ...all, [jobKey]: null }));
    return beginSchedulerWrite(scheduleSaveKey(jobKey));
  }, []);
  const succeeded = useCallback((jobKey, n) => {
    lastSaved.current[jobKey] = Math.max(n, lastSaved.current[jobKey] ?? 0);
    setFailures((all) => (all[jobKey]?.n <= n ? { ...all, [jobKey]: null } : all));
  }, []);
  const keptAway = useCallback((token, message) => {
    if (onScreen()) return false;
    keepSchedulerRefusal(token, message);
    return true;
  }, [onScreen]);
  const openSwitch = useCallback((jobKey) => { switchTry.current = beginSchedulerWrite(scheduleSaveKey(jobKey)); }, []);
  const switchFailed = useCallback((message) => { keptAway(switchTry.current, message); }, [keptAway]);
  const failureOf = (jobKey) => failures[jobKey]?.message ?? refusalUnder(late, scheduleSaveKey(jobKey));
  return { failureOf, report, succeeded, clear, keptAway, openSwitch, switchFailed };
}
