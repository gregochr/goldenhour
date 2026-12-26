import { useState } from 'react';
import { ukDateStr } from '../utils/mapDates.js';
import { monthOf } from '../utils/travelDays.js';

/**
 * The month the travel calendar shows. A range opened any way but by a calendar cell (a row, Back, Forward, a pasted
 * link once the ranges have loaded) takes it to the range's start month; a cell press never does. The month is moved
 * while rendering (state adjusted during render, the pattern React documents).
 *
 * @param {{id: number, startDate: string}|null} selectedRange the open range, or null
 * @returns {{viewMonth: {year: number, month0: number}, setViewMonth: Function,
 *   setCellSelectId: (id: (number|null)) => void}} the month, its setter, and the range a calendar cell last opened
 *   (consumed once, so Back to it later still moves the month)
 */
export default function useShownMonth(selectedRange) {
  const [viewMonth, setViewMonth] = useState(() => monthOf(ukDateStr(new Date())));
  const [cellSelectId, setCellSelectId] = useState(null);
  // Seeded null, so a deep link on first load counts.
  const [shownRangeId, setShownRangeId] = useState(null);
  const resolvedId = selectedRange?.id ?? null;
  if (shownRangeId !== resolvedId) {
    setShownRangeId(resolvedId);
    if (resolvedId != null) {
      if (cellSelectId === resolvedId) setCellSelectId(null);
      else setViewMonth(monthOf(selectedRange.startDate));
    }
  }
  return { viewMonth, setViewMonth, setCellSelectId };
}
