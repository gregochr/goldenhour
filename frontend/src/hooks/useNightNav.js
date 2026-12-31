import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useClockBoundary } from './useClockBoundary.js';
import { useAuroraStatus } from './useAuroraStatus.js';
import { isNightOver, resolveRunningNight } from '../utils/mapDates.js';
import {
  interestedNights, isNightType, nightRevision, nightRows, rowWithLayer, scoredNightDates, servedRunningNight,
  switchTarget,
} from '../utils/mapSequences.js';
import { hasNightInterest } from '../utils/nightInterests.js';
import { isNightKind } from '../utils/mapEvents.js';
import { computeAutoSelection, formatEventTimeUk } from '../utils/conversions.js';
import { appNow } from '../utils/rewind.js';

/**
 * The reader's choices about the Night sequence, component state only and never stored: the layer chosen per date,
 * "show dark sky for this visit", and the switch pressed with nothing to show. All cleared when the map closes.
 */
export function useNightChoices() {
  const [layerByDate, setLayerByDate] = useState({});
  const [showDarkSkyVisit, setShowDarkSkyVisit] = useState(false);
  const [emptySwitch, setEmptySwitch] = useState(false);
  /** A night row was chosen: remember its layer, and the switch is no longer empty. */
  const rememberRow = useCallback((row) => {
    setEmptySwitch(false);
    // Only a night that had an aurora block had a layer to choose: dark sky on any other was no choice, and an aurora
    // that arrives later must still be what Night opens on.
    if (!isNightKind(row.kind) || !row.night?.aurora) return;
    setLayerByDate((prev) => (prev[row.date] === row.eventType ? prev : { ...prev, [row.date]: row.eventType }));
  }, []);
  const clearChoices = useCallback(() => {
    setLayerByDate({});
    setShowDarkSkyVisit(false);
    setEmptySwitch(false);
  }, []);
  return {
    layerByDate, showDarkSkyVisit, emptySwitch, setShowDarkSkyVisit, setEmptySwitch, rememberRow, clearChoices,
  };
}

/**
 * The served nights as rows, and what the night reads need: which nights to ask about and each night's revision.
 *
 * @param {object} args the served nights, the reader's interests and choices, the layer on screen and the dates
 * @returns {object}
 */
export function useNightSequence({
  nights, interests, choices, eventType, nightDate, mapTodayStr, forecastDates,
}) {
  const data = nights?.data ?? null;
  const running = servedRunningNight(data);
  const { status: auroraStatus } = useAuroraStatus();
  const runningDate = resolveRunningNight(running, auroraStatus);
  // D-14: an ended night leaves the list at once, even while the held answer still has it. The dates still on are
  // held as one string, so the list keeps its identity until one goes.
  // (The template literal tells the React Compiler it is a string nothing changes later.)
  const liveDates = `${(data?.nights ?? [])
    .filter((n) => !isNightOver(n.date, { todayStr: mapTodayStr, nightDate: runningDate }))
    .map((n) => n.date)
    .join(',')}`;
  const served = useMemo(
    () => (data?.nights ?? []).filter((n) => liveDates.split(',').includes(n.date)),
    [data, liveDates],
  );
  const stamp = nights?.stamp ?? '';
  const onScreenLayer = isNightType(eventType) ? eventType : null;
  const { layerByDate, showDarkSkyVisit } = choices;
  const allNightRows = useMemo(() => nightRows({
    nights: served,
    // `eventType` is the only store of the layer on screen; the remembered choices speak for every other date.
    layerByDate: onScreenLayer && nightDate ? { ...layerByDate, [nightDate]: onScreenLayer } : layerByDate,
    todayStr: mapTodayStr,
    forecastDates,
    formatTimeUk: formatEventTimeUk,
  }), [served, layerByDate, onScreenLayer, nightDate, mapTodayStr, forecastDates]);
  const offered = useMemo(
    () => new Set((showDarkSkyVisit ? served : interestedNights(served, interests)).map((n) => n.date)),
    [served, interests, showDarkSkyVisit],
  );

  // The preview's dates, held until a date or a revision moves (the fetch re-runs when the array does).
  const astroKey = previewKey(served, 'ASTRO', stamp);
  const auroraKey = previewKey(served, 'AURORA', stamp);
  const astroPreviewDates = useMemo(() => JSON.parse(astroKey).map(([d]) => d), [astroKey]);
  const auroraPreviewDates = useMemo(() => JSON.parse(auroraKey).map(([d]) => d), [auroraKey]);
  const onScreen = served.find((n) => n.date === nightDate) ?? null;
  const revision = onScreen ? nightRevision(onScreen, stamp) : '';

  useClockBoundary(running.currentNightEndsAt ? Date.parse(running.currentNightEndsAt) : null);
  return {
    served, allNightRows, offered, astroPreviewDates, auroraPreviewDates, revision, onScreen,
    todayStr: mapTodayStr, forecastDates,
    status: nights?.status ?? 'loading',
    retry: nights?.retry,
  };
}

function previewKey(served, layer, stamp) {
  const dates = scoredNightDates(served, layer);
  return JSON.stringify(dates.map((d) => [d, nightRevision(served.find((n) => n.date === d), stamp)]));
}

/**
 * The rows the window control, the arrows and the phone sheet move over: the Sun rows in Sun, and in Night the
 * nights the reader's interests offer plus whichever night is on screen (a door or Ask may name one they hide).
 *
 * @param {object} args
 * @returns {Array<object>}
 */
export function useModeRows({
  allRows, eventType, nightDate, sequence, emptySwitch,
}) {
  const mode = isNightType(eventType) ? 'night' : 'sun';
  const { offered } = sequence;
  return useMemo(() => {
    if (mode === 'sun') return allRows.filter((r) => !isNightKind(r.kind));
    if (emptySwitch) return [];
    return allRows.filter((r) => isNightKind(r.kind) && (offered.has(r.date) || r.date === nightDate));
  }, [allRows, mode, offered, nightDate, emptySwitch]);
}

/**
 * An aurora layer with nothing behind it on the night on screen (the alert ended, or a door or Ask asked for one that
 * was never served) falls back to dark sky on the same night.
 */
function useAuroraLayerFallback({
  eventType, onScreen, setEventType, pendingTopicAnnounceRef,
}) {
  const hadAurora = useRef(null);
  // A layout effect: the fall-back happens before the paint, so the aurora layer never paints a night without one.
  useLayoutEffect(() => {
    if (!onScreen) return;
    const running = hadAurora.current === onScreen.date;
    hadAurora.current = onScreen.aurora ? onScreen.date : null;
    if (eventType !== 'AURORA' || onScreen.aurora) return;
    // Said only when this night had an aurora block a moment ago: a door or Ask falling back says nothing.
    if (running) pendingTopicAnnounceRef.current = 'The aurora alert has ended: now showing dark sky.';
    void (async () => setEventType('ASTRO'))();
  }, [eventType, onScreen, setEventType, pendingTopicAnnounceRef]);
}

/** Runs {@code reset} when the map view closes: it opens in Sun again, on the next window. */
function useCloseReset({ open, reset }) {
  const wasOpen = useRef(open);
  const resetRef = useRef(reset);
  // Written every render, read only when the view closes.
  useEffect(() => {
    resetRef.current = reset;
  });
  useEffect(() => {
    const closed = wasOpen.current === true && open === false;
    wasOpen.current = open;
    if (closed) void (async () => resetRef.current())();
  }, [open]);
}

/**
 * Night pressed with nothing to show (the nights still loading, or none yet worth offering): the first night that
 * arrives is the one the reader asked for, so the empty note never outlives it. A landing on a Sun window by any
 * other route (a door, Ask) ends the wait, and a night door still waiting for its row wins over it.
 */
function useFirstNightArrival({
  inNight, emptySwitch, setEmptySwitch, isDoorPending, date, sun, nights, selectRow,
}) {
  useEffect(() => {
    if (!inNight && emptySwitch) void (async () => setEmptySwitch(false))();
  }, [inNight, emptySwitch, setEmptySwitch]);
  const first = inNight && emptySwitch ? nights[0]?.id ?? null : null;
  useEffect(() => {
    if (!first || isDoorPending(nights)) return;
    // There is a night offered, so there is always a target.
    const target = switchTarget({
      mode: 'night', date, lastSunRow: null, sun, nights,
    });
    void (async () => selectRow(target))();
    // The first night arriving is the trigger; the rest are read when it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first]);
}

/**
 * A night that ended under an events reader, with App's date moving on to a night they are not offered: go to the next
 * one they are, or say there is none. A night a door or Ask named is left alone, since nothing before it ended.
 */
function useAfterDawn({
  inNight, onScreen, served, offered, nights, followRow, setEmptySwitch,
}) {
  const lastRef = useRef(null);
  useEffect(() => {
    if (!inNight) {
      lastRef.current = null;
      return;
    }
    if (!onScreen) return;
    const last = lastRef.current;
    lastRef.current = onScreen.date;
    if (!last || last === onScreen.date || offered.has(onScreen.date)) return;
    if (served.some((n) => n.date === last)) return;
    const next = nights.find((r) => r.date > onScreen.date);
    void (async () => {
      if (next) followRow(next);
      else setEmptySwitch(true);
    })();
    // The night on screen changing is the trigger; the rest are read when it does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inNight, onScreen]);
}

/** What the map view forgets when it closes, and where it will open: Sun, on the next window. */
function resetForReopen({
  choices, onViewClosed, setUserHasOverriddenEvent, setLocalNightDate, setEventType, onSelectDate, locations,
  autoEventType, todayStr,
}) {
  choices.clearChoices();
  onViewClosed();
  setLocalNightDate(null);
  // Read now, not at load: a page left open past a sunset must not reopen on the window that has gone.
  const next = locations.length > 0 ? computeAutoSelection(locations, appNow()) : null;
  setEventType(next?.eventType ?? autoEventType ?? 'SUNSET');
  // Where the next window is not the one the page loaded on, say the reader chose it, or the follow of the load-time
  // event writes the old one straight back (as `usePlanDoor.leaveStaleWindow` does).
  setUserHasOverriddenEvent(Boolean(next) && next.eventType !== autoEventType);
  onSelectDate?.(next?.date && next.date !== todayStr ? next.date : null);
}

/**
 * The map's Sun / Night state behind one object, {@code nightNav}, with the two effects that move it on their own:
 * an ended (or never served) aurora layer falls back to dark sky on the same night, and closing the map view returns
 * it to Sun on the next window with the visit's choices forgotten.
 *
 * <p>Fields: {@code mode} 'sun'|'night'; {@code modeRows} the rows of the mode on screen; {@code allRows} Sun plus
 * every served night; {@code activeRow} the row on screen (or null); {@code activeIndex} its place in
 * {@code modeRows}; {@code layer} 'ASTRO'|'AURORA' in Night, else null; {@code nightEmpty} Night with nothing to
 * show; {@code nightOffered} whether the Night segment is drawn; {@code status} 'loading'|'ready'|'failed' of the
 * served nights; {@code nights} the served nights; {@code setMode}, {@code setLayer}, {@code showDarkSky} and
 * {@code retry}.
 *
 * @param {object} args
 * @returns {object}
 */
export function useNightNav({
  allRows, modeRows, activeRow, activeIndex, eventType, nightDate, date, sequence, choices, interests,
  selectRow, setEventType, setLocalNightDate, setUserHasOverriddenEvent, onSelectDate, mapScreen, autoEventType,
  pendingTopicAnnounceRef, locations, todayStr, onViewClosed, followRow, isDoorPending,
}) {
  const mode = isNightType(eventType) ? 'night' : 'sun';
  const { onScreen, served, status } = sequence;
  useAuroraLayerFallback({ eventType, onScreen, setEventType, pendingTopicAnnounceRef });
  useCloseReset({
    open: mapScreen?.open ?? null,
    reset: () => resetForReopen({
      choices, onViewClosed, setUserHasOverriddenEvent, setLocalNightDate, setEventType, onSelectDate, locations,
      autoEventType, todayStr,
    }),
  });

  const sunRowsNow = allRows.filter((r) => !isNightKind(r.kind));
  const offeredRows = allRows.filter((r) => isNightKind(r.kind) && sequence.offered.has(r.date));
  const lastSunRef = useRef(null);
  useEffect(() => {
    if (activeRow && !isNightKind(activeRow.kind)) lastSunRef.current = activeRow;
  }, [activeRow]);

  useFirstNightArrival({
    inNight: mode === 'night', emptySwitch: choices.emptySwitch, setEmptySwitch: choices.setEmptySwitch,
    isDoorPending, date, sun: sunRowsNow, nights: offeredRows, selectRow,
  });
  useAfterDawn({
    inNight: mode === 'night', onScreen, served, offered: sequence.offered, nights: offeredRows, followRow,
    setEmptySwitch: choices.setEmptySwitch,
  });

  function setMode(next) {
    if (next === mode) return;
    const target = switchTarget({
      mode: next,
      date: (next === 'night' ? activeRow?.date : nightDate) ?? date,
      lastSunRow: lastSunRef.current,
      sun: sunRowsNow,
      nights: offeredRows,
    });
    if (target) {
      selectRow(target);
      return;
    }
    if (next === 'night') {
      mapScreen?.overtakeAsk?.();
      setUserHasOverriddenEvent(true);
      setEventType('ASTRO');
      setLocalNightDate(null);
      choices.setEmptySwitch(true);
    }
  }
  function setLayer(layer) {
    if (mode !== 'night' || !activeRow?.night) return;
    selectRow(rowWithLayer(activeRow, layer, {
      todayStr: sequence.todayStr, forecastDates: sequence.forecastDates, formatTimeUk: formatEventTimeUk,
    }));
  }
  function showDarkSky() {
    choices.setShowDarkSkyVisit(true);
    // Tonight, whatever date was on screen (the first served night is tonight, or last night until its dawn).
    const tonight = allRows.find((r) => isNightKind(r.kind));
    if (tonight) selectRow(tonight);
  }

  return {
    mode,
    modeRows,
    allRows,
    activeRow,
    activeIndex,
    layer: mode === 'night' && activeRow ? activeRow.eventType : null,
    nightEmpty: mode === 'night' && status === 'ready' && modeRows.length === 0,
    nightOffered: hasNightInterest(interests) || mode === 'night',
    status,
    nights: served,
    setMode,
    setLayer,
    showDarkSky,
    retry: sequence.retry,
  };
}
