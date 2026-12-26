import { useEffect } from 'react';
import { buildWatchedLanes } from '../utils/watchedDates.js';

/** Where a date about to be watched will live, for the toast: its day's lane when its plan has a window in the strip. */
export function useWatchHome({
  registerWatchHome, lanesDrawn, comingUpEntries, cards, hotTopics, todayStr, matrix,
}) {
  useEffect(() => registerWatchHome?.((key) => {
    if (!lanesDrawn) return null;
    const [lane] = buildWatchedLanes({
      dates: [{ key }], entries: comingUpEntries, windows: cards, hotTopics, todayStr,
    });
    if (!lane || !matrix.days.some((day) => day.date === lane.date)) return null;
    const dow = lane.plan?.dow ?? cards.find((card) => card.date === lane.date)?.dow;
    return dow ? { dow } : null;
  }), [registerWatchHome, lanesDrawn, comingUpEntries, cards, hotTopics, todayStr, matrix]);
}

/** Tells the shell which almanac entries the drawn lanes carry; a strip that goes leaves none behind. */
export function useLaneEntryIds(laneEntryKey, onLaneEntryIds) {
  useEffect(() => {
    onLaneEntryIds?.(new Set(laneEntryKey === '' ? [] : laneEntryKey.split('\n')));
    // A strip that goes (a viewport flip, the Plan pane unmounting) leaves no lanes behind.
    return () => onLaneEntryIds?.(new Set());
  }, [laneEntryKey, onLaneEntryIds]);
}
