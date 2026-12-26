import { useLayoutEffect, useRef } from 'react';

/** Focus kept inside the strip when the element that held it goes or is folded away. */
export function useStripFocusRescue(stripRef, quietOpen, quietKey) {
  // Focus never drops to the body (plan 1): if the element the reader had focus on has gone, or sits inside a body that
  // is now hidden, it moves to its day's fold button; if that has vanished (the day stopped being quiet), to the day's
  // first card.
  const lastFocusRef = useRef(null);
  useLayoutEffect(() => {
    const last = lastFocusRef.current;
    if (!last) return;
    const gone = !last.el.isConnected;
    if (!gone && !last.el.closest('[hidden]')) return;
    const root = stripRef.current;
    const date = last.date;
    const target = root?.querySelector(`[data-testid="wf-quiet-fold"][data-date="${date}"]`)
      ?? root?.querySelector(`[data-testid="wf-heat-card"][data-date="${date}"] .wf-hc-hit`);
    if (target) {
      target.focus({ preventScroll: true });
      lastFocusRef.current = { el: target, date };
    }
  }, [quietOpen, quietKey, stripRef]);

  return {
    onFocus: (event) => {
      const el = event.target;
      lastFocusRef.current = { el, date: el.closest?.('[data-date]')?.dataset.date ?? null };
    },
    onBlur: (event) => {
      // Focus that went to a real element OUTSIDE the strip is not ours to bring back; a null target is ambiguous
      // (the focused element was removed), so it is kept.
      const next = event.relatedTarget;
      if (next && !event.currentTarget.contains(next)) lastFocusRef.current = null;
    },
  };
}
