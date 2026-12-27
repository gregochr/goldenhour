import { useLayoutEffect } from 'react';

/** On the page's root while notices are pinned over it: their foot, in pixels from the top of the screen. */
export const NOTICES_FOOT = '--notices-foot';

/** Says the same to the stylesheet. */
export const NOTICES_UP = 'data-notices-up';

/**
 * Keeps what the page scrolls to (a form's message, the field focus moves to) clear of notices pinned at its head.
 * While {@code node} is on screen the page keeps {@code scroll-padding-top} to its foot, and {@link NOTICES_FOOT} lets
 * a panel that sticks to the top stick below it instead.
 *
 * @param {?HTMLElement} node the pinned stack, null when there is none
 * @param {string} placement changes when the stack's {@code top} does
 */
export default function useClearOfNotices(node, placement) {
  useLayoutEffect(() => {
    if (!node) return undefined;
    const root = document.documentElement;
    const clear = () => {
      root.style.scrollPaddingTop = '';
      root.style.removeProperty(NOTICES_FOOT);
      root.removeAttribute(NOTICES_UP);
    };
    const measure = () => {
      // No height: the pane holding the stack is hidden.
      if (!node.offsetHeight) {
        clear();
        return;
      }
      const foot = `${Math.ceil((Number.parseFloat(getComputedStyle(node).top) || 0) + node.offsetHeight)}px`;
      root.style.scrollPaddingTop = foot;
      root.style.setProperty(NOTICES_FOOT, foot);
      root.setAttribute(NOTICES_UP, '');
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(node);
    return () => {
      watch.disconnect();
      clear();
    };
  }, [node, placement]);
}
