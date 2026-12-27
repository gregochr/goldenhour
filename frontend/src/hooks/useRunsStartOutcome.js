import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * What the Runs view does when the Start a run panel's start comes back: follow and open the new run, or toast the
 * server's line, without taking the reader off a panel they have since opened.
 *
 * @param {object} args
 * @param {boolean} args.starting whether the Start a run panel is open
 * @param {(jobRunId: number) => void} args.onActiveRunChange sets the run whose progress is followed
 * @param {() => void} args.refreshAll reloads the live head and the view
 * @param {(selection: object, how: {yielding: boolean}) => void} args.select opens a panel
 * @param {(how: {yielding: boolean}) => void} args.closePanel closes the open one
 * @param {{current: HTMLElement|null}} args.rootRef the view's root, to tell whether its pane is hidden
 * @returns {{handleRunStarted: (jobRunId: number, warning?: string) => void,
 *   handleStartFinished: (message: string) => void, toast: ({text: string, count: number}|null),
 *   clearToast: () => void, hushToast: (text: string) => void}}
 */
export default function useRunsStartOutcome({
  starting, onActiveRunChange, refreshAll, select, closePanel, rootRef,
}) {
  // What the Start a run panel's handlers may do after the panel has gone: a start the reader closed the panel on, or
  // moved on from, must not close or replace whatever panel is open now.
  const startingRef = useRef(false);
  useEffect(() => {
    startingRef.current = starting;
  }, [starting]);
  const [toast, setToast] = useState(null);
  const clearToast = useCallback(() => setToast(null), []);
  const toastCountRef = useRef(0);

  // A start that returned a job run id: the progress panel on the list follows it (ManageView keeps the id), the
  // list's head reloads, and, while the Start panel is still the open one, the new run's own panel replaces it.
  // Not while the Operations pane is hidden (the reader is on the Map or Plan tab): the line would float over it.
  // The counter restarts the toast's timer when the same line comes round again.
  const say = (text) => {
    if (rootRef.current.closest('[hidden]') != null) return;
    toastCountRef.current += 1;
    setToast({ text, count: toastCountRef.current });
  };
  // A line the panel now says itself is taken out of the toast, so it is not said twice.
  const hushToast = useCallback((text) => setToast((up) => (up?.text === text ? null : up)), []);

  const handleRunStarted = (jobRunId, warning) => {
    onActiveRunChange(jobRunId);
    // A late answer after the reader left Runs: the run is still followed, but nobody is moved and nothing is read.
    if (!rootRef.current) return;
    refreshAll();
    if (warning) say(warning);
    // An answer, not a press: it gives way to one that is waiting for the history.
    if (startingRef.current) select({ type: 'job', id: jobRunId }, { yielding: true });
  };

  // A start with no id (and the aurora forecast, once its modal finishes): reload the head, toast the line, and close
  // the Start panel if it is still the open one.
  const handleStartFinished = (message) => {
    // A late answer (the aurora dialog's) after the reader left Runs: this view must not move the address or fetch.
    if (!rootRef.current) return;
    refreshAll();
    say(message);
    if (startingRef.current) closePanel({ yielding: true });
  };

  return { handleRunStarted, handleStartFinished, toast, clearToast, hushToast };
}
