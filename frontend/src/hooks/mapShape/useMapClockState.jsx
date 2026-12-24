import { useState } from 'react';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapClockState() {
  // The High-water deadline timer's render key (further down) so `servedMapEvents` rebuilds when that
  // row's window ends; declared here because the memo that reads it sits above the timer.
  const [hwExpiryTick, setHwExpiryTick] = useState(0);
  // The pastness tick (see `servedMapEvents`): bumped when the app clock crosses a boundary the event list reads.
  const [pastTick, setPastTick] = useState(0);

  return { hwExpiryTick, pastTick, setHwExpiryTick, setPastTick };
}