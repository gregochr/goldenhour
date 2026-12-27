import { useEffect, useState } from 'react';

/**
 * How long the first fetch has to run before the Plan pane's pending line admits it is taking a
 * while (2026-10-01, the 2026-09-30 incident — a `GET /api/briefing` request that never completed
 * in production, timing out against Cloudflare's 100s limit (36s was a lab measurement on
 * production-sized data, not a production observation); fixed in #957. The Plan pane below the
 * lens bar rendered nothing at all for the whole of that wait: no matrix, no doors, no count line, no
 * empty-state sentence, because the pane had no pending state of its own). Far above a healthy
 * round-trip and short enough that a reader staring at a frozen pane is not left guessing for a
 * minute.
 */
const PENDING_SLOW_AFTER_MS = 10_000;

/**
 * Whether the first fetch has run long enough for the pending line to admit it is slow. Called by
 * `WindowFirstShell` at the slot the state and its effect held inline (moved whole, `shell-app-split-plan.md` W3).
 *
 * @param {boolean} loading whether a fetch is in flight right now
 * @returns {boolean} `pendingSlow`
 */
export default function usePendingSlow(loading) {
  /**
   * Whether the first fetch has been running long enough that the pending line should admit it is
   * taking a while, rather than quietly repeating "Loading the forecast…" with nothing to show
   * for it. Armed on a plain `setTimeout`, not a derivation of `loading` alone, because `loading`
   * carries no timestamp — only whether a fetch is in flight right now.
   *
   * <p>No reset branch for `loading` going true→false: `WindowFirstBriefingContext`'s only
   * `setLoading(false)` site is the one fetch's own `finally`, so `loading` goes true→false at
   * most once per provider mount — there is no "next loading session" in which a stale
   * `pendingSlow=true` could wrongly resurface. And even within this one mount, the pending text in
   * `components/shell/PaneStatus.jsx` renders only while `loading` is still true, so a `pendingSlow` left at `true` after loading
   * ends is simply never read. The same arm-and-clear shape as the `PREFERRED_TAB_GRACE_MS` timer
   * in `WindowFirstShell.jsx` (which arms once at mount; this one re-arms per `loading` transition, but both clear on
   * unmount/dep-change with no reset branch) rather than fighting `react-hooks/set-state-in-effect`
   * for a state the clock cannot produce — the same trade `WindowFirstShell.jsx`'s `windowCards` key-release
   * note already argues.
   */
  const [pendingSlow, setPendingSlow] = useState(false);
  useEffect(() => {
    if (!loading) return undefined;
    const timer = setTimeout(() => setPendingSlow(true), PENDING_SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [loading]);
  return pendingSlow;
}
