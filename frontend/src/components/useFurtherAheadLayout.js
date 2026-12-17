import {
  useCallback, useEffect, useMemo, useRef, useState,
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

/**
 * The month bar's state: which month is current, and the tap that scrolls to a month's rule.
 *
 * <p>The current month follows the scroll (the last month rule at or above the pinned stack's bottom edge, which
 * {@code useLensReserve} publishes as {@code --wf-ahead-reserve}); a tap sets it at once. It is only ever read on a
 * scroll or a tap, never on mount, so the first month is current until the reader moves.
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
      // At the very top of the page no month rule can be above the pinned stack: the first month is current.
      if (window.scrollY === 0) { setActiveKey(chips[0].key); return; }
      const reserve = Number.parseFloat(getComputedStyle(section).getPropertyValue('--wf-ahead-reserve')) || 0;
      let current = chips[0].key;
      section.querySelectorAll(MONTH_RULE).forEach((rule) => {
        if (rule.getBoundingClientRect().top <= reserve + 1) current = rule.getAttribute('data-month-key');
      });
      setActiveKey(current);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(settle); };
    window.addEventListener('scroll', onScroll, { passive: true });
    // A layout change moves the rules without a scroll event (the reserve is measured a frame after the list draws).
    const observer = new ResizeObserver(onScroll);
    observer.observe(section);
    return () => {
      window.removeEventListener('scroll', onScroll);
      observer.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [sectionRef, chips]);

  const jumpTo = useCallback((key) => {
    setActiveKey(key);
    heldUntil.current = Date.now() + TAP_HOLD_MS;
    const rule = [...sectionRef.current.querySelectorAll(MONTH_RULE)]
      .find((node) => node.getAttribute('data-month-key') === key);
    rule?.scrollIntoView?.({ block: 'start' });
  }, [sectionRef]);

  return { activeKey: activeKey ?? firstKey, jumpTo };
}

/**
 * Everything the layout needs of Further ahead beyond the list itself (Fell F5h): whether the screen is wide enough for
 * the list and detail side by side, the selection and the selected entry, and the month bar.
 *
 * @param {object} view the view steps (monthGroups, watchedKeysOf)
 * @param {object} sectionRef ref to the section element
 * @returns {{split: boolean, selection: object, selected: (object|undefined), monthChips: Array, months: object}} the layout state
 */
export default function useFurtherAheadLayout(view, sectionRef) {
  const split = useIsDesktop();
  const selection = useDetailSelection(view.monthGroups, view.watchedKeysOf);
  const monthChips = useMemo(() => monthBarOf(view.monthGroups), [view.monthGroups]);
  const months = useMonthBar(sectionRef, monthChips);
  const selected = split && selection.selectedId
    ? entryViewsOf(view.monthGroups).find((entry) => entry.id === selection.selectedId)
    : null;
  return {
    split, selection, selected, monthChips, months,
  };
}
