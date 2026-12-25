import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Dismissing a kept progress panel removes the thing that held focus, so focus goes to the Runs heading. Only a
 * Dismiss moves focus: a clean run clearing itself leaves it where it was.
 *
 * @param {number|null} activeRunId the run whose progress is followed
 * @param {() => void} onActiveRunClear clears it
 * @returns {{headingRef: {current: HTMLElement|null}, handleDismissRun: () => void}}
 */
export function useDismissedRunFocus(activeRunId, onActiveRunClear) {
  const headingRef = useRef(null);
  const focusHeadingRef = useRef(false);
  const handleDismissRun = () => {
    focusHeadingRef.current = true;
    onActiveRunClear();
  };
  useEffect(() => {
    if (!activeRunId && focusHeadingRef.current) {
      focusHeadingRef.current = false;
      headingRef.current?.focus();
    }
  }, [activeRunId]);
  return { headingRef, handleDismissRun };
}

/**
 * Coming back from a batch (any route: the control, Esc, the browser's Back) puts focus on that batch's row, once the
 * cycle is on screen.
 *
 * @param {object} args
 * @param {object|null} args.selection the panel's selection
 * @param {boolean} args.isCycle whether the cycle panel is the open one
 * @param {object|null} args.cycleDetail the cycle it shows, once loaded
 * @param {{current: HTMLElement|null}} args.panelRef the panel's root
 */
export function useBatchRowFocus({ selection, isCycle, cycleDetail, panelRef }) {
  const previousSelectionRef = useRef(null);
  const focusBatchRowRef = useRef(null);
  useEffect(() => {
    const previous = previousSelectionRef.current;
    previousSelectionRef.current = selection;
    if (previous?.type === 'batch' && selection?.type === 'cycle' && previous.cycleId === selection.id) {
      focusBatchRowRef.current = previous.id;
    }
  }, [selection]);
  useEffect(() => {
    const jobRunId = focusBatchRowRef.current;
    if (jobRunId == null || !isCycle || !cycleDetail) return;
    focusBatchRowRef.current = null;
    panelRef.current?.querySelector(`[data-job-run-id="${jobRunId}"]`)?.focus({ preventScroll: true });
  }, [isCycle, cycleDetail, selection, panelRef]);
}

/**
 * Closing Start a run puts focus back on the button that opened it, unless focus is already somewhere the reader put
 * it. A layout effect, so it runs before the shell's own fallback (the list heading) sees a focus-less page.
 *
 * @param {boolean} starting whether the Start a run panel is open
 * @returns {{current: HTMLElement|null}} for the Start a run button
 */
export function useStartButtonFocus(starting) {
  const startButtonRef = useRef(null);
  const wasStartingRef = useRef(false);
  useLayoutEffect(() => {
    const active = document.activeElement;
    if (wasStartingRef.current && !starting && (!active || active === document.body)) {
      startButtonRef.current?.focus({ preventScroll: true });
    }
    wasStartingRef.current = starting;
  }, [starting]);
  return startButtonRef;
}
