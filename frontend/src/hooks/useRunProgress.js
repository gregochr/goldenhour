import { useEffect, useRef, useState } from 'react';
import { subscribeToRunProgress } from '../api/runProgressApi';
import { needsAttention } from '../utils/runOutcome.js';

/** The task states from which a row does not move. */
const FINISHED_STATES = new Set(['COMPLETE', 'FAILED', 'SKIPPED', 'TRIAGED']);

/**
 * Follows one run's live stream for {@code RunProgressPanel}: its task rows, its summary, whether it has completed
 * or expired, and the run-level failure reason.
 *
 * <p>The callbacks are held in refs so the subscription depends on {@code jobRunId} alone: a parent that re-renders
 * (and passes new inline functions) must not re-open the stream.
 *
 * @param {number} jobRunId the job run id
 * @param {function} [onComplete] called with the completion payload
 * @param {function} [onAutoClear] called after a completion that needs no attention
 * @returns {{tasks: object, summary: object|null, complete: boolean, expired: boolean, reason: string|null}}
 */
export default function useRunProgress(jobRunId, onComplete, onAutoClear) {
  const [tasks, setTasks] = useState({});
  const [summary, setSummary] = useState(null);
  const [complete, setComplete] = useState(false);
  const [expired, setExpired] = useState(false);
  const [reason, setReason] = useState(null);
  const completeRef = useRef(false);

  const callbacksRef = useRef({});
  // Refreshed after every render (never during one), before any event can call them.
  useEffect(() => {
    callbacksRef.current = { onComplete, onAutoClear };
  });

  useEffect(() => {
    if (!jobRunId) return undefined;
    return subscribeToRunProgress(jobRunId, {
      onTaskUpdate: (data) => {
        if (completeRef.current) return;
        setTasks((prev) => {
          // A row that has finished never goes back: an update arriving out of order (a replay's older
          // copy after the live one) would otherwise leave a finished place on "Pending" or a phase.
          const shown = prev[data.taskKey];
          if (shown && FINISHED_STATES.has(shown.state) && !FINISHED_STATES.has(data.state)) return prev;
          return { ...prev, [data.taskKey]: data };
        });
      },
      onRunSummary: (data) => {
        // A replayed summary after completion would overwrite the completion payload's duration.
        if (!completeRef.current) setSummary(data);
      },
      onRunComplete: (data) => {
        completeRef.current = true;
        setSummary(data);
        setReason(data?.reason || null);
        setComplete(true);
        callbacksRef.current.onComplete?.(data);
        // The completion payload's own say-so, not the task events': one value rather than a tally
        // this panel kept.
        if (!needsAttention(data)) callbacksRef.current.onAutoClear?.();
      },
      onError: () => {}, // silently handle
      onRunExpired: () => setExpired(true),
    });
  }, [jobRunId]);

  return {
    tasks, summary, complete, expired, reason,
  };
}
