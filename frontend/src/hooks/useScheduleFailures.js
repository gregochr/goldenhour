import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import useOnScreen from './useOnScreen.js';
import {
  beginSchedulerWrite, isNewestSchedulerWrite, keepSchedulerRefusal, refusalUnder, schedulerRefusals, scheduleSaveKey, subscribeSchedulerRefusals,
} from '../utils/schedulerRefusals.js';

/**
 * Schedule save failures that arrived after their editor was left, kept per job so each is said with its own job and
 * nowhere else, until Save or a switch is next pressed for that job (opening an editor and saving nothing changes
 * nothing). Saves are also numbered by the editor opening they came from: one
 * older than the job's last successful save is ignored, as it no longer describes what the server holds. One that
 * arrives after the whole screen was left, a switch's included, is kept in {@code utils/schedulerRefusals.js}.
 *
 * @param {string|null} [shownKey] the job whose panel is open
 * @param {(message: string) => void} [say] shows a refusal in the toast
 * @returns {object} {@code failureOf(jobKey)}; {@code press(id, jobKey)} as Save or the switch is pressed, {@code id}
 *   being the editor opening or {@code 'switch'}; {@code fail(n, job, message)} for a save whose editor was left, and
 *   {@code switchFailed(message)}; and the steps they are made of ({@code report}, false for an ignored failure,
 *   {@code succeeded}, {@code clear}, which returns a press's token, and {@code keptAway}, true, having kept the
 *   failure, only once the screen has gone)
 */
export default function useScheduleFailures(shownKey = null, say = null) {
  const [failures, setFailures] = useState({});
  const lastSaved = useRef({});
  const late = useSyncExternalStore(subscribeSchedulerRefusals, schedulerRefusals);
  const onScreen = useOnScreen();
  // Read when a failed save answers, which may be long after the render that sent it.
  const shown = useRef(shownKey);
  useEffect(() => {
    shown.current = shownKey;
  }, [shownKey]);
  const presses = useRef(new Map());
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
  const press = useCallback((id, jobKey) => { presses.current.set(id, clear(jobKey)); }, [clear]);
  // A failure that outlived its editor is kept with its job, and said in the toast too unless that job's panel is open.
  const fail = useCallback((n, job, message) => {
    const token = presses.current.get(n);
    if (!isNewestSchedulerWrite(token)) return;
    const named = message.includes(job.displayName) ? message : `${job.displayName}: ${message}`;
    if (keptAway(token, named)) return;
    if (report(job.jobKey, n, message) && shown.current !== job.jobKey) say(named);
  }, [keptAway, report, say]);
  const switchFailed = useCallback((message) => { keptAway(presses.current.get('switch'), message); }, [keptAway]);
  const failureOf = (jobKey) => failures[jobKey]?.message ?? refusalUnder(late, scheduleSaveKey(jobKey));
  return { failureOf, press, fail, switchFailed, report, succeeded, clear, keptAway };
}
