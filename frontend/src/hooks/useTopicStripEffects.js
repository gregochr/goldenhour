import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Reports the topic strip's real height up (null on unmount): MapCallout re-measures the strip off the
 * DOM and needs only this value's identity changing as its repaint trigger. The sheet reports nothing.
 *
 * @param {?HTMLElement} node the strip root
 * @param {?Function} onHeightChange called with the height in px, null on unmount
 * @param {boolean} inSheet whether this is the sheet variant
 */
export function useStripHeightReport(node, onHeightChange, inSheet) {
  useEffect(() => {
    if (inSheet || !node || typeof ResizeObserver === 'undefined') return undefined;
    const write = () => onHeightChange?.(Math.round(node.offsetHeight));
    write();
    const observer = new ResizeObserver(write);
    observer.observe(node);
    return () => {
      observer.disconnect();
      onHeightChange?.(null);
    };
  }, [node, onHeightChange, inSheet]);
}

/**
 * Keeps focus off {@code <body>}. Focus inside the grid when it goes away (closed from elsewhere, i.e.
 * `held`): remember the focused control's node on focusin and, if it is gone after a commit with nothing
 * else focused, move to the header. Never from a blur (Chromium blurs a removed node while it is still
 * connected). Unmounting while holding focus (the topics all went, the width crossed the phone line): the
 * `fallbackFocus` pane.
 *
 * @param {?HTMLElement} node the strip root
 * @param {{current: ?HTMLElement}} headerRef the header's toggle button
 * @param {?Function} fallbackFocus where focus goes if the strip unmounts holding it
 */
export function useStripFocusGuard(node, headerRef, fallbackFocus) {
  const focusedInGridRef = useRef(null);
  const fallbackRef = useRef(fallbackFocus);
  useEffect(() => { fallbackRef.current = fallbackFocus; }, [fallbackFocus]);
  useEffect(() => {
    if (!node) return undefined;
    function onFocusIn(e) {
      const inGrid = e.target?.closest?.('.wf-tl-grid');
      focusedInGridRef.current = inGrid && node.contains(inGrid) ? e.target : null;
    }
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, [node]);
  useLayoutEffect(() => {
    const was = focusedInGridRef.current;
    if (!was || was.isConnected) return;
    focusedInGridRef.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    headerRef.current?.focus({ preventScroll: true });
  });
  useLayoutEffect(() => () => {
    const root = headerRef.current?.closest('.wf-topic-strip');
    if (root && root.contains(document.activeElement)) fallbackRef.current?.();
  }, [headerRef]);
}

/**
 * The sheet's strip sits below a list: when the reader opens it, bring the grid into view (the smooth
 * scroll steps back to an instant jump under prefers-reduced-motion).
 *
 * @param {{current: boolean}} scrollOnOpenRef set by the toggle when the sheet is opened
 * @param {boolean} open whether the strip is drawn open
 * @param {?HTMLElement} node the strip root
 */
export function useScrollIntoViewOnOpen(scrollOnOpenRef, open, node) {
  useLayoutEffect(() => {
    if (!scrollOnOpenRef.current || !open) return;
    scrollOnOpenRef.current = false;
    const gridEl = node?.querySelector('.wf-tl-grid');
    if (!gridEl?.scrollIntoView) return;
    const reduce = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    gridEl.scrollIntoView({ block: 'nearest', behavior: reduce ? 'auto' : 'smooth' });
  }, [open, node, scrollOnOpenRef]);
}
