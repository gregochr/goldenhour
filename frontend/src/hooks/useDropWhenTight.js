import { useLayoutEffect } from 'react';

/**
 * Lets the least important part of a one-line fact give way before the text before it is cut: inside {@code lineRef},
 * the {@code [data-tight-extra]} element is hidden (the {@code hidden} attribute) whenever the {@code [data-tight-head]}
 * before it would otherwise be ellipsised. CSS alone can only clip the extra part part-way or leave its space behind.
 *
 * <p>Judged with the extra shown, after every render and whenever the line's width changes. Where there is no layout
 * (jsdom) both widths are zero and the extra stays.
 *
 * @param {{current: ?HTMLElement}} lineRef the element whose width decides
 */
export default function useDropWhenTight(lineRef) {
  useLayoutEffect(() => {
    const line = lineRef.current;
    const head = line?.querySelector('[data-tight-head]');
    const extra = line?.querySelector('[data-tight-extra]');
    if (!head || !extra) return undefined;
    const fit = () => {
      extra.hidden = false;
      extra.hidden = head.scrollWidth > head.clientWidth;
    };
    fit();
    // The web font landing changes the text's width, not the line's.
    let live = true;
    void document.fonts?.ready?.then(() => { if (live) fit(); }); // `void` marks the dropped promise (Sonar S9383).
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    observer?.observe(line);
    return () => { live = false; observer?.disconnect(); };
  });
}
