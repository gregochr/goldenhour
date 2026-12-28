import { useLayoutEffect, useRef } from 'react';

/**
 * How far up from the foot of a clipped box its first half-drawn line of text starts, px; 0 when the box's edge falls
 * between lines.
 */
function cutLineDepth(box) {
  const edge = box.getBoundingClientRect().bottom;
  const range = document.createRange();
  const texts = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let top = edge;
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    range.selectNodeContents(node);
    for (const line of range.getClientRects?.() ?? []) {
      // Half a pixel of rounding is not a cut, and a 1px box is screen-reader text.
      if (line.height > 1 && line.top < top && line.bottom > edge + 0.5) top = line.top;
    }
  }
  return Math.ceil(edge - top);
}

/**
 * Marks a scrolling box `data-cut` while there is more of it below, and states in `--wf-cut` how much of its foot holds
 * a half-drawn line, so that the stylesheet can fade the last whole line and paint nothing under it.
 *
 * <p>⚠️ The mark and the property may only paint: a rule that changed the box's size would flip the mark back and loop
 * the renders.
 *
 * @returns {{current: ?HTMLElement}} the ref for the scrolling box
 */
export function useCutMark() {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const node = ref.current;
    const mark = () => {
      // Past a few px: a hit area overhanging the last line is not a cut.
      const cut = node.scrollHeight - node.scrollTop - node.clientHeight > 4;
      node.toggleAttribute('data-cut', cut);
      node.style.setProperty('--wf-cut', `${cut ? cutLineDepth(node) : 0}px`);
    };
    mark();
    node.addEventListener('scroll', mark);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(mark) : null;
    observer?.observe(node);
    return () => {
      node.removeEventListener('scroll', mark);
      observer?.disconnect();
    };
  });
  return ref;
}
