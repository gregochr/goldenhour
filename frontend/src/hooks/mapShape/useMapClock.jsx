import { useEffect } from 'react';
import { appNow, getRewindTo } from '../../utils/rewind.js';
import { nextClockBoundary } from '../../utils/mapEvents.js';
import { AFTERGLOW_MS } from '../../utils/briefingDisplay.js';
import { HW_DEADLINE_SLICE_MS, PAST_TICK_EPSILON_MS } from '../../utils/mapViewConstants.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useMapClock({ clockStateOut, props }) {
  const { bigSeas, heat, pastSolarWindows } = props;
  const { pastTick, setPastTick } = clockStateOut;
  /**
   * The Map tab's single chronological event list — map-tab-v2-plan.md §3 P6, replacing the
   * date strip, the event pills and the in-map window select.
   *
   * <p>Memoised on its real inputs (performance-review-2026-10 P4e, F20), so every memo downstream
   * of it can hit. ⚠️ <b>Time is an input.</b> {@code buildMapEvents} reads the app clock
   * ({@code now = appNow()}, and {@code isEventTimePast} per row), so two ticks stand in for it:
   * {@code hwExpiryTick}, which the High-water deadline timer bumps when that row's window ends, and
   * {@code pastTick}, bumped by the effect below at the next instant the builder's answer can change
   * ({@code mapEvents.nextClockBoundary}: an afterglow expiry, a Big seas window end, UK midnight).
   * Between boundaries the memos hold, however many renders happen.
   */
  const heatTideByWindow = heat?.tideByWindow;
  useEffect(() => {
    // Rewind freezes the clock (and a change of it remounts the tree), so no boundary can pass.
    if (getRewindTo() != null) return undefined;
    const at = nextClockBoundary({
      tideByWindow: heatTideByWindow, pastSolarWindows, bigSeas, nowMs: appNow().getTime(),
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
      if (timer != null) clearTimeout(timer);
      check();
    };
    timer = setTimeout(check, Math.min(Math.max(due - appNow().getTime(), 0), HW_DEADLINE_SLICE_MS));
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (timer != null) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [heatTideByWindow, pastSolarWindows, bigSeas, pastTick]);
}