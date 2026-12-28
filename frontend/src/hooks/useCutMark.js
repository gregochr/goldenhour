import { useLayoutEffect, useRef } from 'react';

/** What may fade: running text. A verdict, a warning chip or a control is clipped by its box and never faded. */
const PROSE = '[data-cut-prose]';

/** The boxes of the lines of text in an element, screen-reader text (1px) aside. */
function textLines(element) {
  const range = document.createRange();
  const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const lines = [];
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    range.selectNodeContents(node);
    lines.push(...Array.from(range.getClientRects?.() ?? []).filter((line) => line.height > 1));
  }
  return lines;
}

/**
 * Marks a piece of prose `data-cut` where the box's foot hides any of its lines, with the height down to which it may be
 * painted (`--wf-cut-at`): the top of the first line that is not whole.
 */
function markProse(element, edge) {
  // Half a pixel of rounding is not a cut.
  const hidden = textLines(element).filter((line) => line.bottom > edge + 0.5);
  element.toggleAttribute('data-cut', hidden.length > 0);
  if (hidden.length === 0) {
    element.style.removeProperty('--wf-cut-at');
    return;
  }
  const paintedTo = Math.min(edge, ...hidden.map((line) => line.top));
  element.style.setProperty('--wf-cut-at', `${Math.floor(paintedTo - element.getBoundingClientRect().top)}px`);
}

/**
 * Keeps the prose in a clipping box marked ({@link markProse}), so that the stylesheet can fade its last whole line and
 * paint no half line under it. It looks again on a scroll, when the box or anything in it changes size (text that
 * reflows under a box already at its cap changes no size of the box's own) and when content arrives.
 *
 * <p>⚠️ The marks may only paint: a rule that changed a size would flip a mark back and loop the observers.
 *
 * @returns {{current: ?HTMLElement}} the ref for the clipping box
 */
export function useCutMark() {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const box = ref.current;
    const mark = () => {
      const edge = box.getBoundingClientRect().bottom;
      box.querySelectorAll(PROSE).forEach((element) => markProse(element, edge));
    };
    const sizes = typeof ResizeObserver === 'function' ? new ResizeObserver(mark) : null;
    const watch = () => [box, ...box.children].forEach((element) => sizes?.observe(element));
    // Content that arrives without this component rendering (a warning answered late) is watched too.
    const content = new MutationObserver(() => {
      watch();
      mark();
    });
    content.observe(box, { childList: true, subtree: true, characterData: true });
    watch();
    mark();
    box.addEventListener('scroll', mark);
    return () => {
      box.removeEventListener('scroll', mark);
      sizes?.disconnect();
      content.disconnect();
    };
  });
  return ref;
}
