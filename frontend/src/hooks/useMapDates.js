/**
 * The Map's dates and pastness: the UK civil date, the solar horizon, which solar rows exist, and whether the window on
 * screen has gone. Called above the plan door's effects, which read them.
 */
import { useMemo } from 'react';
import { isEventTimePast } from '../utils/briefingDisplay.js';
import { ukDateStr } from '../utils/mapDates.js';
import { isPastSolarWindow, solarRowPredicate } from '../utils/mapEvents.js';

/** The dates, as one object. */
export function useMapDates({ heat, forecastDates, pastSolarWindows, eventType, date }) {
  /**
   * This render's UK civil today — <b>one</b> clock reading, shared by the three things on this tab
   * that compare a date against "now": the horizon bound, the rating gate's predicate, and the EV
   * list itself.
   *
   * <p>A plain per-render const, deliberately: it must track the wall clock, and it is what makes
   * the two memos below bust exactly when the date rolls and not otherwise. Three independent
   * {@code ukDateStr()} calls could not disagree WITHIN a render — but two of them sat behind memos
   * keyed on other things, so across UK midnight they could and did disagree with the third.
   */
  const mapTodayStr = ukDateStr();

    /**
   * "Does the EV list have a row for this window" — the one predicate every per-window rating read
   * in {@code useMapRatings} is gated on (`utils/mapEvents.js`'s `solarRowPredicate`, which is the SAME rule
   * {@code buildMapEvents} applies when it decides whether to emit the row at all, rather than a
   * second copy of it here).
   *
   * <p>Memoised rather than rebuilt per render — unlike {@code useMapEventRows}' {@code mapEvents}, whose cost is one
   * pass over a few tens of rows, this is asked once per location on each of five separate passes
   * ({@code hasUnrated}, {@code visibleLocations}, {@code scopedRatedCount},
   * {@code labelSpots}), and a new identity every render would additionally re-run all five of
   * those memos.
   *
   * <p>⚠️ <b>{@code mapTodayStr} is a dependency, and leaving it out is a real defect rather than
   * a tidiness point</b> (adversarial review). {@code buildMapEvents} reads the clock fresh on
   * every render, so across UK midnight a memo keyed only on {@code [heat, forecastDates]} would
   * hold YESTERDAY's "today" while the EV list had already moved on — the pill would say "No
   * forecast" for the window on screen while this predicate went on permitting its ratings, which
   * is precisely the bug the gate exists to close, reopened for as long as it took the next
   * briefing poll to land. Being a string, it busts the memo only when the date actually rolls.
   */
  const solarRowExists = useMemo(() => solarRowPredicate({
    solarWindows: heat?.windows || [], forecastDates, pastSolarWindows, todayStr: mapTodayStr,
  }), [heat, forecastDates, pastSolarWindows, mapTodayStr]);
  /**
   * Whether the window on screen is a PAST row (outcome-rating-plan.md §2 #2) — the one fact the
   * rating accessors ({@code useMapRatings}) need before {@code useMapEventRows} builds {@code mapEvents}, answered by the
   * SAME function {@code buildMapEvents} calls per row so the two cannot differ. A plain per-render boolean, not a
   * memo: the answer turns on the app clock (a window goes past when its earliest event time plus the afterglow
   * elapses), and a memo keyed on data would hold the old answer until something else moved. Being a primitive it
   * keeps {@code getRatingForLocation}'s identity stable between renders.
   */
  const activeWindowPast = (eventType === 'SUNRISE' || eventType === 'SUNSET')
    && isPastSolarWindow({
      // `!w.past`: only a window the briefing SERVED counts (see `buildMapEvents`).
      servedWindow: (heat?.windows || []).some(
        (w) => !w.past && w.date === date && w.targetType === eventType,
      ),
      pastWindow: pastSolarWindows.find((w) => w.date === date && w.targetType === eventType) ?? null,
      inForecastDomain: forecastDates.includes(date),
      date,
      todayStr: mapTodayStr,
      isEventTimePast,
    });

  return {
    mapTodayStr, solarRowExists, activeWindowPast,
  };
}
