import { useEffect } from 'react';
import { prefersReducedMotion } from '../utils/askCamera.js';

/**
 * Ask PhotoCast's highlight, scrolled into view when it ARRIVES or MOVES (F5, plan §2.8) — never on
 * an unrelated re-render, which is why the effect keys on the highlight's own signature and not on
 * the cards. {@code block: 'nearest'} moves the page only as far as the card needs (the lens bar's
 * {@code scroll-margin-top} is what keeps it from landing under the sticky bar), and a reader who
 * asked the system for less motion gets none. {@code scrollIntoView} is guarded because jsdom has no
 * layout and no such method.
 */
export function useAskHighlightScroll(stripRef, highlightKeys) {
  const highlightSignature = highlightKeys && highlightKeys.size > 0
    ? [...highlightKeys].map(([key, rank]) => `${key}#${rank}`).join('|')
    : '';
  useEffect(() => {
    if (!highlightSignature) return;
    const node = stripRef.current?.querySelector('[data-ask-highlight="true"]');
    if (node && typeof node.scrollIntoView === 'function') {
      node.scrollIntoView({
        block: 'nearest', inline: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }
  }, [highlightSignature, stripRef]);
}
