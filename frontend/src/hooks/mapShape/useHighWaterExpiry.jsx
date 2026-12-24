import { useEffect } from 'react';
import { EVENT_KIND, HIGH_WATER, isForwardableRow, isHighWaterRow, isNightKind } from '../../utils/mapEvents.js';
import { parseUtcInstant } from '../../utils/conversions.js';
import { appNow } from '../../utils/rewind.js';
import { HW_DEADLINE_SLICE_MS, TOPIC_ANNOUNCE_MS } from '../../utils/mapViewConstants.js';

/** Prototype: lifted from MapView by the shape codemod. */
export function useHighWaterExpiry({
  clockStateOut, datesOut, eventsOut, fieldOut, nightOut, pendingTopicAnnounce, props, setTopicAnnounce,
  topicAnnounce, topicsOut, windowStateOut,
}) {
  const { activeEvIndex, activeMapEvent, mapEvents } = eventsOut;
  const { auroraNight } = nightOut;
  const { autoEventType, date, onSelectDate, paneVisible } = props;
  const { eventType, forwardedDateRef, setEventType, setLocalNightDate } = windowStateOut;
  const { heatOffered } = fieldOut;
  const { lastHwRowRef, onHighWaterRow } = topicsOut;
  const { mapTodayStr } = datesOut;
  const { setHwExpiryTick } = clockStateOut;
  const symbolsAvailable = heatOffered;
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
      (async () => setEventType((cur) => (cur === HIGH_WATER ? (autoEventType ?? 'SUNSET') : cur)))();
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
    pendingTopicAnnounce.current = `High water has passed: now ${word}${target.time ? ` ${target.time}` : ''}`;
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
  /* eslint-enable react-hooks/set-state-in-effect */
  // The deadline timer for a selected High-water row: armed at the row's `windowEnd`, measured against
  // `appNow()` (so a Rewind is honoured), and bumping a render key so `buildMapEvents` runs again and the
  // vanished-row effect above can fire. ⚠️ A WALL-CLOCK deadline, so never one long `setTimeout`: a hidden
  // tab throttles and can suspend timers, so it wakes in short slices, re-checks the clock each time, and
  // re-checks at once when the tab becomes visible. The timer is armed from the effect, never after an
  // await, so cleanup always sees it.
  const hwDeadlineMs = onHighWaterRow ? (parseUtcInstant(activeMapEvent.windowEnd)?.getTime() ?? null) : null;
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
      if (timer != null) clearTimeout(timer);
      check();
    };
    timer = setTimeout(check, 0);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      if (timer != null) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [hwDeadlineMs]);
  useEffect(() => {
    if (!topicAnnounce) return undefined;
    const timer = setTimeout(() => setTopicAnnounce(''), TOPIC_ANNOUNCE_MS);
    return () => clearTimeout(timer);
  }, [topicAnnounce]);

  return { symbolsAvailable };
}