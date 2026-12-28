import { useLayoutEffect } from 'react';

/** Takes one extra out of the line, or puts it back. */
function drop(extra, gone) {
  if (extra.dataset.tightExtra === 'spoken') extra.classList.toggle('sr-only', gone);
  else extra.hidden = gone;
}

/**
 * Lets the less important parts of a one-line fact give way before the text that matters is cut: while the
 * {@code [data-tight-head]} inside {@code lineRef} would be ellipsised, the {@code [data-tight-extra]} elements go one
 * at a time, in document order. CSS alone can only clip an extra part-way or leave its space behind. An extra marked
 * {@code data-tight-extra="spoken"} leaves the screen only, and a screen reader still hears it; any other is hidden.
 *
 * <p>Judged with everything shown, after every render and whenever the line's width changes. Where there is no layout
 * (jsdom) both widths are zero and the extras stay.
 *
 * @param {{current: ?HTMLElement}} lineRef the element whose width decides
 */
export default function useDropWhenTight(lineRef) {
  useLayoutEffect(() => {
    const line = lineRef.current;
    const head = line?.querySelector('[data-tight-head]');
    const extras = [...(line?.querySelectorAll('[data-tight-extra]') ?? [])];
    if (!head || extras.length === 0) return undefined;
    const fit = () => {
      extras.forEach((extra) => drop(extra, false));
      for (const extra of extras) {
        if (head.scrollWidth <= head.clientWidth) break;
        drop(extra, true);
      }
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
