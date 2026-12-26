import { useEffect, useRef, useState } from 'react';
import { firstOfMonth, monthOf, sameMonth } from '../utils/travelDays.js';

/**
 * The Travel days calendar's cursor: the grid's active day. It moves the shown month when it leaves it, takes a
 * default when the grid is first focused (today, else the 1st), and follows a focus request.
 *
 * @param {object} args
 * @param {{year: number, month0: number}} args.viewMonth the month shown
 * @param {(month: {year: number, month0: number}) => void} args.onViewMonthChange pages the month
 * @param {Array<{iso: string}>} args.cells the shown month's cells
 * @param {string} args.today today's ISO date
 * @param {{iso: string, seq: number}|null} args.focusRequest a request to focus the grid with the cursor on a day
 * @param {{current: HTMLElement|null}} args.gridRef the grid to focus
 * @returns {{cursor: string|null, setFocusDate: (iso: string|null) => void, moveTo: (iso: string) => void,
 *   defaultCursor: () => string, handleFocus: () => void}} the cursor (null when its day is not shown) and its moves
 */
export default function useCalendarCursor({
  viewMonth, onViewMonthChange, cells, today, focusRequest, gridRef,
}) {
  const [focusDate, setFocusDate] = useState(null);
  const [seenSeq, setSeenSeq] = useState(focusRequest?.seq ?? 0);
  const cursor = cells.some((cell) => cell.iso === focusDate) ? focusDate : null;

  // A focus request (a panel a calendar day opened has closed) puts the cursor on that day; the effect below focuses.
  if (focusRequest && focusRequest.seq !== seenSeq) {
    setSeenSeq(focusRequest.seq);
    setFocusDate(focusRequest.iso);
  }
  // Only a request made while this calendar is shown: one already held when it mounts has had its turn.
  const focusedSeqRef = useRef(focusRequest?.seq ?? 0);
  useEffect(() => {
    if (!focusRequest || focusRequest.seq === focusedSeqRef.current) return;
    focusedSeqRef.current = focusRequest.seq;
    gridRef.current?.focus({ preventScroll: true });
  }, [focusRequest, gridRef]);

  function moveTo(iso) {
    setFocusDate(iso);
    const month = monthOf(iso);
    if (!sameMonth(month, viewMonth)) onViewMonthChange(month);
  }

  function defaultCursor() {
    return sameMonth(monthOf(today), viewMonth) ? today : firstOfMonth(viewMonth);
  }

  function handleFocus() {
    if (focusDate == null) setFocusDate(defaultCursor());
  }

  return {
    cursor, setFocusDate, moveTo, defaultCursor, handleFocus,
  };
}
