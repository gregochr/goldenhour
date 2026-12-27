/**
 * The Map's two wall-clock timers and the render keys they bump (mapview-split-plan.md, step M9).
 *
 * <p>No effect here may set state synchronously: lint cannot see setters that arrive as arguments.
 */
import { useEffect, useState } from 'react';
import { appNow, getRewindTo } from '../utils/rewind.js';
import { nextClockBoundary } from '../utils/mapEvents.js';
import { AFTERGLOW_MS } from '../utils/briefingDisplay.js';
import { parseUtcInstant } from '../utils/conversions.js';
import { HW_DEADLINE_SLICE_MS, PAST_TICK_EPSILON_MS } from '../utils/mapViewConstants.js';

/**
 * The two render keys. Time is an input of {@code buildMapEvents}, which reads the app clock, so the memo that builds
 * the event list depends on these: {@code pastTick} (see {@link usePastnessTimer}) and {@code hwExpiryTick} (see
 * {@link useHighWaterDeadline}).
 *
 * @returns {{hwExpiryTick: number, pastTick: number, setHwExpiryTick: function, setPastTick: function}} passed whole
 *   to the two timers
 */
export function useMapClockTicks() {
  const [hwExpiryTick, setHwExpiryTick] = useState(0);
  const [pastTick, setPastTick] = useState(0);
  return {
    hwExpiryTick, pastTick, setHwExpiryTick, setPastTick,
  };
}

/**
 * Bumps {@code pastTick} when the app clock crosses the next instant at which the event list would answer differently.
 *
 * @param {object} inputs the {@code clockTicks} of {@link useMapClockTicks}, and the three served lists with a clock
 *   boundary in them: {@code tideByWindow}, {@code pastSolarWindows} and {@code bigSeas}
 */
export function usePastnessTimer({
  clockTicks, tideByWindow, pastSolarWindows, bigSeas,
}) {
  const { pastTick, setPastTick } = clockTicks;
  useEffect(() => {
    // Rewind freezes the clock (and a change of it remounts the tree), so no boundary can pass.
    if (getRewindTo() != null) return undefined;
    const at = nextClockBoundary({
      tideByWindow, pastSolarWindows, bigSeas, nowMs: appNow().getTime(),
      afterglowMs: AFTERGLOW_MS,
    });
    if (at == null) return undefined;
    // ⚠️ A WALL-CLOCK deadline, so never one long `setTimeout` (a hidden tab throttles and a sleeping machine
    // suspends timers): it wakes in short slices, re-reads the clock each time, and bumps `pastTick` only
    // once the boundary has really passed, so the memos still hold between boundaries. It also re-checks at
    // once when the tab becomes visible. Same shape as the High-water deadline timer below.
    const due = at + PAST_TICK_EPSILON_MS;
    let timer = null;
    const check = () => {
      timer = null;
      const remaining = due - appNow().getTime();
      if (remaining <= 0) {
        setPastTick((n) => n + 1);
        return;
      }
      timer = setTimeout(check, Math.min(remaining, HW_DEADLINE_SLICE_MS));
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      check();
    };
    timer = setTimeout(check, Math.min(Math.max(due - appNow().getTime(), 0), HW_DEADLINE_SLICE_MS));
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [tideByWindow, pastSolarWindows, bigSeas, pastTick, setPastTick]);
}

/**
 * The deadline timer of a selected High-water row. The pastness timer covers the same instant a little later; this one
 * also looks as soon as a row is picked, so a row that ended while the machine slept is left at once.
 *
 * @param {object} inputs the {@code clockTicks} of {@link useMapClockTicks}, whether a High-water row is on screen
 *   ({@code onHighWaterRow}) and the {@code activeMapEvent}
 */
export function useHighWaterDeadline({ clockTicks, onHighWaterRow, activeMapEvent }) {
  const { setHwExpiryTick } = clockTicks;
  // The deadline timer for a selected High-water row: armed at the row's `windowEnd`, measured against
  // `appNow()` (so a Rewind is honoured), and bumping a render key so `buildMapEvents` runs again and the
  // vanished-row effect in `useHighWaterExpiry.js` can fire. ⚠️ A WALL-CLOCK deadline, so never one long `setTimeout`: a hidden
  // tab throttles and can suspend timers, so it wakes in short slices, re-checks the clock each time, and
  // re-checks at once when the tab becomes visible. The timer is armed from the effect, never after an
  // await, so cleanup always sees it.
  const hwDeadlineMs = onHighWaterRow ? parseUtcInstant(activeMapEvent.windowEnd)?.getTime() : null;
  useEffect(() => {
    if (hwDeadlineMs == null) return undefined;
    let timer = null;
    const check = () => {
      timer = null;
      const remaining = hwDeadlineMs - appNow().getTime();
      if (remaining <= 0) {
        setHwExpiryTick((n) => n + 1);
        return;
      }
      timer = setTimeout(check, Math.min(remaining, HW_DEADLINE_SLICE_MS));
    };
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      clearTimeout(timer);
      check();
    };
    timer = setTimeout(check, 0);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [hwDeadlineMs, setHwExpiryTick]);
}
