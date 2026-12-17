import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
} from 'react';
import { entryViewsOf, monthBarOf, selectedEntryIdOf } from './furtherAheadModel.js';
import { useIsDesktop } from '../hooks/useIsDesktop.js';

/**
 * The desktop detail selection (Fell F5h, D12): the reader's own pick while that row is still drawn, else the first
 * watched row, else the first. A pick is a plain state write, so it moves no focus.
 *
 * @param {Array} monthGroups the month groups as drawn
 * @param {function} watchedKeysOf entry to its watch keys
 * @returns {{selectedId: ?string, select: function}} the selected entry's id and the setter a row press calls
 */
export function useDetailSelection(monthGroups, watchedKeysOf) {
  const [pickedId, setPickedId] = useState(null);
  const selectedId = useMemo(
    () => selectedEntryIdOf(monthGroups, watchedKeysOf, pickedId),
    [monthGroups, watchedKeysOf, pickedId],
  );
  return { selectedId, select: setPickedId };
}

/** The month rules (not the bar's chips, which carry the same key). */
const MONTH_RULE = '.wf-cu-month[data-month-key]';

/** How long after a tap the scroll handler leaves the tapped month current (the page may be too short to bring a late month's rule to the top). */
const TAP_HOLD_MS = 500;

/** Whether the page is scrolled as far as it goes. */
const atPageBottom = () => window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 1;

/**
 * The month whose rule is current. The line is the month bar's own bottom edge (so a notch or the measured chrome is
 * already in it). At the very top the first month is current; at the very bottom a late month's rule can never reach the
 * line, so the last rule on screen is current instead.
 *
 * @param {Element} section the Further ahead section
 * @param {string} firstKey the first month's key
 * @returns {string} the current month's key
 */
function currentMonthKey(section, firstKey) {
  if (window.scrollY === 0) return firstKey;
  const rules = [...section.querySelectorAll(MONTH_RULE)];
  if (atPageBottom()) {
    const inView = rules.filter((rule) => rule.getBoundingClientRect().top < window.innerHeight);
    return inView.length > 0 ? inView[inView.length - 1].getAttribute('data-month-key') : firstKey;
  }
  const line = section.querySelector('.wf-cu-mbar-pin')?.getBoundingClientRect().bottom ?? 0;
  let current = firstKey;
  rules.forEach((rule) => {
    if (rule.getBoundingClientRect().top <= line + 1) current = rule.getAttribute('data-month-key');
  });
  return current;
}

/**
 * The month bar's state: which month is current, and the tap that scrolls to a month's rule and moves focus to it (so
 * the next Tab goes into that month, not back to the top).
 *
 * <p>The current month follows the scroll and a resize; a tap sets it at once and holds it briefly.
 *
 * @param {object} sectionRef ref to the Further ahead section element
 * @param {Array<{key: string}>} chips the month bar's chips
 * @returns {{activeKey: ?string, jumpTo: function}} the current month key and the tap handler
 */
export function useMonthBar(sectionRef, chips) {
  const firstKey = chips[0]?.key ?? null;
  const [activeKey, setActiveKey] = useState(firstKey);
  const heldUntil = useRef(0);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section || chips.length === 0) return undefined;
    let frame = 0;
    const settle = () => {
      frame = 0;
      if (Date.now() < heldUntil.current) return;
      setActiveKey(currentMonthKey(section, chips[0].key));
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(settle); };
    window.addEventListener('scroll', onScroll, { passive: true });
    // A layout change moves the rules without a scroll event (the reserve is measured a frame after the list draws).
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onScroll);
    observer?.observe(section);
    return () => {
      window.removeEventListener('scroll', onScroll);
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [sectionRef, chips]);

  const jumpTo = useCallback((key) => {
    setActiveKey(key);
    heldUntil.current = Date.now() + TAP_HOLD_MS;
    const rule = [...sectionRef.current.querySelectorAll(MONTH_RULE)]
      .find((node) => node.getAttribute('data-month-key') === key);
    rule?.scrollIntoView?.({ block: 'start' });
    rule?.focus({ preventScroll: true });
  }, [sectionRef]);

  return { activeKey: activeKey ?? firstKey, jumpTo };
}

/** The entry row's button for an entry id, in whichever layout is drawn. */
function rowOfEntry(section, entryId) {
  return [...section.querySelectorAll('[data-entry-id]')]
    .find((node) => node.getAttribute('data-entry-id') === entryId && node.matches('[data-testid="coming-up-entry"]'))
    ?.querySelector('[data-testid="coming-up-row"]') ?? null;
}

/**
 * Keeps focus on the thing the reader was on when the detail swaps under it: a watch loading, a refresh that removes the
 * entry, or the 1023 to 1024 px flip, each of which unmounts the focused node and would drop focus to the page. Focus
 * inside the detail goes to the new detail's heading, and focus on a row or in an opened phone row goes to that entry's
 * row in the layout now drawn. A focus the reader moved elsewhere (a blur onto a node that is still in the page) forgets it.
 *
 * @param {object} sectionRef ref to the Further ahead section element
 * @param {boolean} split whether the desktop layout is drawn
 * @returns {{onFocusCapture: function, onBlurCapture: function}} handlers for the list and detail wrapper
 */
export function useFocusKeep(sectionRef, split) {
  const memo = useRef(null);
  const onFocusCapture = (event) => {
    const node = event.target.closest?.('[data-entry-id]');
    memo.current = node ? {
      entryId: node.getAttribute('data-entry-id'),
      inDetail: Boolean(event.target.closest('[data-testid="further-ahead-detail"]')),
    } : null;
  };
  const onBlurCapture = (event) => { if (event.target.isConnected) memo.current = null; };
  useLayoutEffect(() => {
    const remembered = memo.current;
    // A node removed under focus leaves the page itself as the active element; anything else is where the reader is.
    if (!remembered || document.activeElement !== document.body) return;
    memo.current = null;
    const section = sectionRef.current;
    const title = section.querySelector('[data-testid="further-ahead-detail-title"]');
    const row = rowOfEntry(section, remembered.entryId);
    (split && remembered.inDetail ? title : row ?? title)?.focus({ preventScroll: true });
  });
  return { onFocusCapture, onBlurCapture };
}

/**
 * Everything the layout needs of Further ahead beyond the list itself (Fell F5h): whether the screen is wide enough for
 * the list and detail side by side, the selection and the selected entry, and the month bar.
 *
 * @param {object} view the view steps (monthGroups, watchedKeysOf)
 * @param {object} sectionRef ref to the section element
 * @returns {{split: boolean, selection: object, selected: (object|undefined), monthChips: Array, months: object, focusKeep: object}} the layout state
 */
export default function useFurtherAheadLayout(view, sectionRef) {
  const split = useIsDesktop();
  const selection = useDetailSelection(view.monthGroups, view.watchedKeysOf);
  const monthChips = useMemo(() => monthBarOf(view.monthGroups), [view.monthGroups]);
  const months = useMonthBar(sectionRef, monthChips);
  const focusKeep = useFocusKeep(sectionRef, split);
  const selected = split && selection.selectedId
    ? entryViewsOf(view.monthGroups).find((entry) => entry.id === selection.selectedId)
    : null;
  return {
    split, selection, selected, monthChips, months, focusKeep,
  };
}
