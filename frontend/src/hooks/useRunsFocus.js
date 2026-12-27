import { useEffect, useLayoutEffect, useRef } from 'react';
import { PANEL_TITLE_ATTR } from '../components/data/DataSplitLayout.jsx';

/**
 * Dismissing a kept progress panel removes the thing that held focus, so focus goes to the Runs heading. Only a
 * Dismiss moves focus: a clean run clearing itself leaves it where it was. Below 1000px the progress can sit in the
 * job-run panel, over the list: focus then goes to that panel's title.
 *
 * @param {number|null} activeRunId the run whose progress is followed
 * @param {() => void} onActiveRunClear clears it
 * @param {{current: HTMLElement|null}} panelRef the open panel's root
 * @returns {{headingRef: {current: HTMLElement|null}, handleDismissRun: () => void}}
 */
export function useDismissedRunFocus(activeRunId, onActiveRunClear, panelRef) {
  const headingRef = useRef(null);
  const dismissedRef = useRef(null);
  const handleDismissRun = () => {
    dismissedRef.current = panelRef.current?.querySelector('[data-testid="run-progress-panel"]') ? 'panel' : 'list';
    onActiveRunClear();
  };
  useEffect(() => {
    const from = dismissedRef.current;
    if (activeRunId || !from) return;
    dismissedRef.current = null;
    if (from === 'list') headingRef.current?.focus();
    else panelRef.current?.querySelector(`[${PANEL_TITLE_ATTR}]`)?.focus({ preventScroll: true });
  }, [activeRunId, panelRef]);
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
