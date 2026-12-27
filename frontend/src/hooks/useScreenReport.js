import { useEffect, useRef } from 'react';

/**
 * The shell-to-App screen report: the current screen on every change, and `null` once the shell is gone. Called by
 * `WindowFirstShell` at the slot the three effects held inline; their order (report, ref refresh, unmount report) is
 * the one the shell had (`shell-app-split-plan.md` W3).
 *
 * @param {string} reportedScreen 'operations', 'map' or 'plan'
 * @param {?function} onScreenChange App's receiver, or null
 */
export default function useScreenReport(reportedScreen, onScreenChange) {
  useEffect(() => { onScreenChange?.(reportedScreen); }, [reportedScreen, onScreenChange]);
  // Gone (a crash under `PlanErrorBoundary`, a sign-out): the page behind must not stay inert or pinned for a view that
  // no longer exists, so the shell reports no screen at all.
  const onScreenChangeRef = useRef(onScreenChange);
  useEffect(() => { onScreenChangeRef.current = onScreenChange; });
  useEffect(() => () => { onScreenChangeRef.current?.(null); }, []);
}
