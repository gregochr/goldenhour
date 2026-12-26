import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { pauseJob, resumeJob, triggerJob } from '../api/schedulerApi.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { compareText } from '../utils/compareText.js';
import {
  claimPaidRun, isPaidRunOut, paidRunsVersion, releasePaidRun, schedulerRunKey, subscribePaidRuns,
} from '../utils/paidRuns.js';
import useLateSchedulerRefusals from './useLateSchedulerRefusals.js';
import useLateRefusalToast from './useLateRefusalToast.js';
import { refusalUnder, runNowKey } from '../utils/schedulerRefusals.js';

/** How long Run now says "Started" before it is ready again. */
export const TRIGGER_CONFIRM_MS = 2000;

/** What a job's actions look like at rest. */
export const IDLE_ACTIONS = Object.freeze({ pending: false, triggered: false, busy: false, triggeredAt: 0, error: null });

/** What a refused or failed Run now says. */
function runNowFailure(job, err) {
  return err?.response?.status === 409
    ? apiErrorMessage(err, `${job.displayName} is already running. Wait for it to finish.`)
    : `Couldn't start ${job.displayName}.`;
}

/**
 * The Scheduler's Run now, Pause and Resume, with each job's in-flight, confirmed and failed state held <em>per job
 * key</em> in one place (the way {@code RunsView} holds {@code useStartRunState}), so leaving a job's panel mid-call
 * and coming back finds its button still guarded, and a failure that lands late is shown in the job it belongs to.
 *
 * <p>⚠️ Run now's guard is held from the click until the call settles, then until the "Started" confirmation clears,
 * and a second press in that time never reaches {@code POST .../trigger}: {@code triggerNow} queues an immediate run
 * for every call, so one double-click used to run a briefing or a tide refresh twice. Both guards are set in the
 * click itself, so they hold before React has re-rendered.
 *
 * <p>The call that is still out is held in {@code utils/paidRuns.js}, above the screen, because the screen unmounts
 * when the reader leaves it: on return the button is still held, and it is released when the call settles, mounted or
 * not. A 409 means the server already has that job running.
 *
 * <p>⚠️ The confirmation's dismiss is an effect keyed on which jobs are confirmed, not a timer armed after the await:
 * {@code ManageView} renders this screen behind {@code activeTab === 'scheduler'}, so switching tab mid-request
 * unmounts it before any timer exists, and a timer armed afterwards would belong to nothing. An effect never runs after
 * unmount, and its cleanup clears the timers.
 *
 * <p>A failure whose job's panel is not the open one is said in the toast too. One that answers after the screen was left is kept in {@code utils/schedulerRefusals.js}, and the Scheduler
 * come back to shows it with its job.
 *
 * @param {() => Promise<void>} reload re-reads the jobs after a pause or resume
 * @param {string|null} selectedKey the job whose panel is open
 * @param {(message: string) => void} say shows a refusal in the toast
 * @returns {{stateOf: (jobKey: string) => object, runNow: (job: object) => Promise<void>,
 *   pause: (job: object) => Promise<void>, resume: (job: object) => Promise<void>}}
 */
export default function useSchedulerActions(reload, selectedKey, say) {
  const [state, setState] = useState({});
  const stateRef = useRef(state);
  const guards = useRef(new Set());

  // Read when a refusal answers, which may be long after the render that sent the action.
  const openKey = useRef(selectedKey);
  useEffect(() => {
    stateRef.current = state;
    openKey.current = selectedKey;
  });

  const patch = useCallback((jobKey, changes) => {
    setState((prev) => ({ ...prev, [jobKey]: { ...(prev[jobKey] ?? IDLE_ACTIONS), ...changes } }));
  }, []);

  const showError = useCallback((jobKey, message) => {
    patch(jobKey, { error: message });
    if (openKey.current !== jobKey) say(message);
  }, [patch, say]);
  const { late, begin } = useLateSchedulerRefusals(showError);
  useLateRefusalToast(late, selectedKey, say);

  const triggeredKeys = Object.keys(state).filter((key) => state[key].triggered).sort(compareText).join('|');
  useEffect(() => {
    if (!triggeredKeys) return undefined;
    const timers = triggeredKeys.split('|').map((jobKey) => {
      const left = Math.max(0, TRIGGER_CONFIRM_MS - (Date.now() - stateRef.current[jobKey].triggeredAt));
      return setTimeout(() => {
        guards.current.delete(`run:${jobKey}`);
        patch(jobKey, { triggered: false });
      }, left);
    });
    return () => timers.forEach(clearTimeout);
  }, [triggeredKeys, patch]);

  const runNow = useCallback(async (job) => {
    const guard = `run:${job.jobKey}`;
    const run = schedulerRunKey(job.jobKey);
    if (guards.current.has(guard) || !claimPaidRun(run)) return;
    guards.current.add(guard);
    patch(job.jobKey, { error: null });
    const refused = begin(runNowKey(job.jobKey));
    try {
      await triggerJob(job.jobKey);
      patch(job.jobKey, { triggered: true, triggeredAt: Date.now() });
    } catch (err) {
      guards.current.delete(guard);
      refused(runNowFailure(job, err));
    } finally {
      releasePaidRun(run);
    }
  }, [patch, begin]);

  const change = useCallback(async (job, call, failure) => {
    const guard = `change:${job.jobKey}`;
    if (guards.current.has(guard)) return;
    guards.current.add(guard);
    patch(job.jobKey, { busy: true, error: null });
    const refused = begin(job.jobKey);
    try {
      await call(job.jobKey);
      await reload();
    } catch {
      refused(failure);
    } finally {
      guards.current.delete(guard);
      patch(job.jobKey, { busy: false });
    }
  }, [patch, begin, reload]);

  const pause = useCallback(
    (job) => change(job, pauseJob, `Couldn't pause ${job.displayName}.`),
    [change],
  );
  const resume = useCallback(
    (job) => change(job, resumeJob, `Couldn't resume ${job.displayName}.`),
    [change],
  );
  // Subscribed so a claim or release re-renders the screen; `stateOf` then reads the store.
  useSyncExternalStore(subscribePaidRuns, paidRunsVersion);
  const stateOf = (jobKey) => ({
    ...(state[jobKey] ?? IDLE_ACTIONS),
    error: state[jobKey]?.error ?? refusalUnder(late, jobKey) ?? refusalUnder(late, runNowKey(jobKey)),
    pending: isPaidRunOut(schedulerRunKey(jobKey)),
  });

  return { stateOf, runNow, pause, resume };
}
