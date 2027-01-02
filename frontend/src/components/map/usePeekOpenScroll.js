import { useLayoutEffect } from 'react';
import { menuOpenTarget } from './windowControlModel.js';

/** The selected row in `pane`, the start of its day, and whether that start opens the list. */
function activeDay(pane) {
  const list = pane.querySelector('[role="listbox"]');
  const row = list?.querySelector('[role="option"][aria-selected="true"]');
  if (!row) return null;
  // A past row sits in its day's group under a sub-heading; an upcoming row is a child of the flat list, and its day
  // starts at the first such row with its date.
  const past = row.parentElement !== list;
  const group = past ? row.parentElement : list.querySelector(`:scope > [data-date="${row.dataset.date}"]`) ?? row;
  return { row, start: past ? group.firstElementChild : group, firstGroup: group.previousElementSibling == null };
}

/** The figures {@link menuOpenTarget} reads, in the scroller's content coordinates. */
function measure(scroller, { row, start, firstGroup }) {
  const origin = scroller.getBoundingClientRect().top + scroller.clientTop - scroller.scrollTop;
  return {
    headingTop: start.getBoundingClientRect().top - origin,
    rowBottom: row.getBoundingClientRect().top - origin + row.offsetHeight,
    firstGroup,
  };
}

/**
 * The phone peek sheet's Windows section opens ON the current window (owner, 2027-01-02), as the dropdown does: the
 * start of the active window's day is at the top of the sheet's body, the past days one scroll up
 * ({@link menuOpenTarget}). Once per opening, on the section's mount, so a refresh, a loaded day or a pressed row never
 * moves the list. It writes the body's `scrollTop` only, never an ancestor's.
 *
 * <p>⚠️ The sheet's height is usually still growing at this point (`.wf-map-peek`'s transition), so the body is not
 * yet its open size. The day goes to the top at once, before paint (the browser clamps it as the body grows), and the
 * one case that needs the open height, a row that would sit below the fold, is settled when the transition has ended;
 * with no transition (reduced motion, a section swap) that is at once.
 *
 * <p>The body is shared by every section and outlives this one, so leaving puts it back at the top: the Tide and Layers
 * sections never open pre-scrolled.
 *
 * @param {{current: ?HTMLElement}} paneRef the Windows section's own element
 */
export function usePeekOpenScroll(paneRef) {
  useLayoutEffect(() => {
    const pane = paneRef.current;
    const scroller = pane?.closest('.wf-map-peek-body');
    const day = scroller && activeDay(pane);
    if (!day) return undefined;
    let live = true;
    // With no fold to fall below, the function answers where the day starts (0 for the first group).
    scroller.scrollTop = menuOpenTarget({ ...measure(scroller, day), clientHeight: Number.POSITIVE_INFINITY });
    const settle = () => {
      if (!live) return;
      const at = measure(scroller, day);
      const { clientHeight } = scroller;
      if (at.rowBottom > scroller.scrollTop + clientHeight) {
        scroller.scrollTop = menuOpenTarget({ ...at, clientHeight });
      }
    };
    const running = scroller.closest('.wf-map-peek')?.getAnimations?.() ?? [];
    // A rejection is a transition cut short by another change of height: the reader has moved on.
    if (running.length) void Promise.all(running.map((a) => a.finished)).then(settle, () => {});
    else settle();
    return () => {
      live = false;
      scroller.scrollTop = 0;
    };
  }, [paneRef]);
}
