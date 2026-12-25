import { useEffect, useRef } from 'react';
import { useHighWaterDeadline } from './useMapClockTicks.js';
import {
  isForwardableRow, isHighWaterRow, isNightKind, EVENT_KIND, HIGH_WATER,
} from '../utils/mapEvents.js';

/**
 * What the map does when the daylight High-water row on screen goes, moved out of {@code MapView}
 * (mapview-split-plan.md, M18): the move off it, and the deadline that notices it has passed.
 *
 * @param {object} args the row on screen and whether it is the High-water row, the stored event type, the active index
 *        and rows, whether the pane shows, the parent's date and auto-selected event with its {@code onSelectDate}, the
 *        event and local-night setters, today and the live aurora night, the clock ticks, the forwarded-date ref and the
 *        parked status sentence
 */
export function useHighWaterExpiry({
  onHighWaterRow, activeMapEvent, eventType, activeEvIndex, mapEvents, paneVisible, date, autoEventType,
  setEventType, setLocalNightDate, mapTodayStr, auroraNight, onSelectDate, clockTicks,
  forwardedDateRef, pendingTopicAnnounceRef,
}) {
  // The High-water row last on screen (for the expiry transition); the selection's own High-water memory
  // (the held types, the auto Big seas) lives in `useTopicSelection`.
  const lastHwRowRef = useRef(null);
  // The row's expiry needs its own transition. Once `windowEnd` passes (or a poll serves a different lead and
  // the row is dropped), `buildMapEvents` merely stops emitting the row; nothing changes the stored
  // `eventType`, which would stay HIGH_WATER with no row (`activeEvIndex === -1`, no active window). So the
  // row is remembered while it is on screen, and:
  //  - the row went under the SAME date (expired, or the served lead changed): move to that date's next
  //    window (normally its sunset), as an AUTOMATIC move: it does not spend a plan door's nonce and does
  //    not mark the window the reader's own (`userHasOverriddenEvent`), so a later door still lands; the
  //    star floor and the other filters are untouched (nothing here resets them);
  //  - the DATE moved from outside (a Plan or Coming up door, the aurora banner, `App`'s own clamp): never
  //    forward and never call `onSelectDate`, the mover's date and window win. A door's own `setEventType`
  //    stands (the functional update leaves any other type alone); with none it falls back to the
  //    auto-selected event, locally;
  //  - not while the pane is hidden: it applies when the pane shows.
  useEffect(() => {
    if (onHighWaterRow) lastHwRowRef.current = activeMapEvent;
  }, [onHighWaterRow, activeMapEvent]);
  const hwRowVanished = eventType === HIGH_WATER && activeEvIndex < 0 && mapEvents.length > 0;
  useEffect(() => {
    if (!hwRowVanished || !paneVisible) return;
    const last = lastHwRowRef.current;
    lastHwRowRef.current = null;
    if (!last || last.date !== date) {
      void (async () => setEventType((cur) => (cur === HIGH_WATER ? (autoEventType ?? 'SUNSET') : cur)))();
      return;
    }
    // Rows the reader can actually be moved to: not past, not another High-water row, and ones `App` will
    // take (a stale row that `isForwardableRow` refuses would leave the pane and its parent on two dates,
    // the very defect the row's `inForecastDomain` exists to prevent). A solar window is preferred over a
    // night; the first row of the list is the last resort.
    const reachable = mapEvents.filter((row) => !row.past && !isHighWaterRow(row)
      && isForwardableRow(row, { todayStr: mapTodayStr, currentNightDate: auroraNight }));
    const solar = reachable.filter((row) => row.kind === EVENT_KIND.SOLAR);
    const target = solar.find((row) => row.date > last.date || (row.date === last.date && row.eventType !== 'SUNRISE'))
      ?? solar[0] ?? reachable[0] ?? mapEvents[0];
    const word = { SUNRISE: 'Sunrise', SUNSET: 'Sunset', ASTRO: 'Astro', AURORA: 'Aurora' }[target.eventType]
      ?? target.label;
    pendingTopicAnnounceRef.current = `High water has passed: now ${word}${target.time ? ` ${target.time}` : ''}`;
    // `void`: the wrapper is only a callback shape for the set-state-in-effect rule, and nothing here is awaited, so
    // the promise it returns is deliberately dropped (Sonar javascript:S9383, un-awaited promise).
    void (async () => {
      setEventType(target.eventType);
      if (isForwardableRow(target, { todayStr: mapTodayStr, currentNightDate: auroraNight })) {
        setLocalNightDate(null);
        if (target.date !== date) {
          forwardedDateRef.current = target.date;
          onSelectDate?.(target.date, {
            isNight: isNightKind(target.kind),
            ...(target.past === true ? { isPast: true } : {}),
          });
        }
      } else {
        setLocalNightDate(target.date);
      }
    })();
    // The vanished row IS the trigger (and the pane showing); the list is read at the moment it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hwRowVanished, paneVisible]);
  useHighWaterDeadline({ clockTicks, onHighWaterRow, activeMapEvent });
}
