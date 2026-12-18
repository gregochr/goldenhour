import {
  useCallback, useEffect, useMemo, useReducer, useRef,
} from 'react';
import { BIG_SEAS_TYPE, topicAnnouncement } from '../utils/mapTopics.js';

/** The empty selection: nothing on, nothing held, Big seas not auto-selected. */
export const NO_TOPIC_SELECTION = Object.freeze({ types: Object.freeze([]), bigSeasAuto: false, heldByHw: Object.freeze([]) });

/** No locked types: every chip is an ordinary toggle. */
const NO_TYPES = Object.freeze([]);

/**
 * The map's hot-topic selection reducer (map-topics-back-plan.md, T3 "Selection model"). The selection is a set:
 * {@code types} in the order the reader switched them on, no duplicates; {@code bigSeasAuto} says the High-water row
 * added Big seas itself (so leaving removes it, and a reader's own Big seas stays); {@code heldByHw} are the types the
 * reader had on that the High-water row cannot show (its only chip is Big seas), kept to come back on the next window.
 *
 * <p>Every write is a named action, so three effects in one commit (reconcile, the This week door, the High-water
 * arrival) each fold into the state the last one left, instead of overwriting each other's arrays.
 *
 * @param {{types: string[], bigSeasAuto: boolean, heldByHw: string[]}} state the selection
 * @param {{type: string, topic?: string, onWindow?: string[], locked?: string[]}} action {@code toggle} and
 *        {@code door} carry {@code topic}; {@code hwArrive}, {@code hwLeave} and {@code reconcile} carry
 *        {@code onWindow} (and {@code reconcile} {@code locked}); {@code clear} none
 * @returns {{types: string[], bigSeasAuto: boolean, heldByHw: string[]}} the next state (the same object when
 *          nothing changed)
 */
export function topicSelectionReducer(state, action) {
  switch (action.type) {
    case 'toggle': {
      const on = state.types.includes(action.topic);
      const types = on ? state.types.filter((t) => t !== action.topic) : [...state.types, action.topic];
      // A press on Big seas is the reader's own choice: it spends the High-water row's auto flag.
      return { ...state, types, bigSeasAuto: action.topic === BIG_SEAS_TYPE ? false : state.bigSeasAuto };
    }
    case 'door':
      return { types: [action.topic], bigSeasAuto: false, heldByHw: [] };
    case 'hwArrive': return hwArrive(state, action.onWindow);
    case 'hwLeave': return hwLeave(state, action.onWindow);
    case 'reconcile': {
      const types = state.types.filter((t) => action.onWindow.includes(t) && !action.locked.includes(t));
      if (types.length === state.types.length) return state;
      return { ...state, types, bigSeasAuto: types.includes(BIG_SEAS_TYPE) ? state.bigSeasAuto : false };
    }
    case 'clear':
      return state.types.length === 0 && state.heldByHw.length === 0 && !state.bigSeasAuto
        ? state : { types: [], bigSeasAuto: false, heldByHw: [] };
    default:
      return state;
  }
}

/** Arriving on the daylight High-water row: hold what it cannot show, and add Big seas if it is not already on. */
function hwArrive(state, onWindow) {
  const kept = state.types.filter((t) => onWindow.includes(t));
  const held = state.types.filter((t) => !onWindow.includes(t));
  const heldByHw = [...state.heldByHw, ...held.filter((t) => !state.heldByHw.includes(t))];
  const hasSeas = kept.includes(BIG_SEAS_TYPE);
  if (hasSeas && held.length === 0) return state;
  return {
    types: hasSeas ? kept : [...kept, BIG_SEAS_TYPE],
    bigSeasAuto: hasSeas ? state.bigSeasAuto : true,
    heldByHw,
  };
}

/** Leaving it: Big seas goes if the row added it; each held type on the new window comes back, in its old order. */
function hwLeave(state, onWindow) {
  const kept = state.bigSeasAuto ? state.types.filter((t) => t !== BIG_SEAS_TYPE) : state.types;
  const back = state.heldByHw.filter((t) => onWindow.includes(t) && !kept.includes(t));
  if (kept.length === state.types.length && back.length === 0 && state.heldByHw.length === 0 && !state.bigSeasAuto) {
    return state;
  }
  return { types: [...kept, ...back], bigSeasAuto: false, heldByHw: [] };
}

/**
 * The map's selected hot topics: the reducer, the effects that keep it true to the window on screen, and the sentences
 * the status region speaks (map-topics-back-plan.md, T3).
 *
 * <p>Three things write the selection besides the reader's presses, and all three dispatch (never write from a
 * render-time read): reconciliation (a type that is not on the window, or a tide type a LITE reader has locked, drops;
 * it WAITS while the data is not there, so a momentary empty chip list never wipes the set), the This week door
 * ({@code door}), and the daylight High-water row ({@code hwArrive} / {@code hwLeave}). Their effects key on primitives
 * (joined strings), never on freshly filtered arrays.
 *
 * @param {object} args
 * @param {Array<object>} args.chips {@code topicsOnRow}'s chips for the window on screen
 * @param {?string} args.rowId the window row's id (a new row is a new arrival)
 * @param {boolean} args.onHighWaterRow whether the window is the daylight High-water row
 * @param {boolean} args.dataReady whether rows exist and the topic data is served, so an empty chip list means "none"
 *        (the hook also waits while {@code rowId} is null: no window on screen is not a window with no topics)
 * @param {Array<string>} [args.lockedTypes] the types a LITE reader cannot switch on
 * @param {Function} args.announce appends a sentence to the tab's status region
 * @returns {{types: string[], toggle: Function, door: Function, clear: Function}} the types that are on AND on this
 *          window, and the three writers
 */
export function useTopicSelection({
  chips, rowId, onHighWaterRow, dataReady, lockedTypes = NO_TYPES, announce,
}) {
  const [state, dispatch] = useReducer(topicSelectionReducer, NO_TOPIC_SELECTION);
  const knownChips = useRef(new Map());
  const chipTypes = useMemo(() => chips.map((chip) => chip.type), [chips]);
  const onWindowKey = chipTypes.join(',');
  const lockedKey = lockedTypes.join(',');
  const onWindow = useMemo(() => (onWindowKey ? onWindowKey.split(',') : []), [onWindowKey]);
  const locked = useMemo(() => (lockedKey ? lockedKey.split(',') : []), [lockedKey]);
  // What a reader can actually have on here: on the window, and not a locked (LITE tide) type.
  const selectable = useMemo(() => onWindow.filter((t) => !locked.includes(t)), [onWindow, locked]);
  // Ready only with the data served AND a window on screen: for a commit while the High-water row expires there is no
  // active row (and no chips), which is "I do not know yet", never "this window has no topics".
  const ready = dataReady && rowId != null;
  // Names come from this window's chips first, then from any the last windows knew (a dropped type is not on this one).
  const say = (event) => {
    const sentence = topicAnnouncement(event, [...chips, ...knownChips.current.values()]);
    if (sentence) announce(sentence);
  };
  const arrivedRow = useRef(null);

  useEffect(() => {
    if (onHighWaterRow || !ready) return;
    // An AUTO Big seas is the High-water row's own to take off (the leave effect below), never a "not on this window".
    const dropped = state.types.filter((t) => !selectable.includes(t) && !(t === BIG_SEAS_TYPE && state.bigSeasAuto));
    if (dropped.length === 0) return;
    dispatch({ type: 'reconcile', onWindow, locked });
    say({ kind: 'drop', types: dropped });
    // The state is read at the moment the window or the data changes; `onWindow` and `locked` are the triggers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onWindowKey, lockedKey, ready, onHighWaterRow]);
  // The daylight High-water row (hot-topics-by-day-plan §3 M3): its only chip is Big seas. Arriving holds the types it
  // cannot show and adds Big seas, once per row; leaving takes the auto Big seas off and brings the held types back.
  useEffect(() => {
    if (onHighWaterRow) {
      if (arrivedRow.current === rowId) return;
      arrivedRow.current = rowId;
      const held = state.types.filter((t) => !selectable.includes(t));
      const had = state.types.includes(BIG_SEAS_TYPE);
      dispatch({ type: 'hwArrive', onWindow: selectable });
      // "Big seas on." only when the row ADDED it; a reader who already had it on hears just what was held.
      if (!had) say({ kind: 'hwArrive', types: held });
      else if (held.length > 0) say({ kind: 'drop', types: held });
      return;
    }
    arrivedRow.current = null;
    if (!ready || (!state.bigSeasAuto && state.heldByHw.length === 0)) return;
    const restored = state.heldByHw.filter((t) => selectable.includes(t) && !state.types.includes(t));
    dispatch({ type: 'hwLeave', onWindow: selectable });
    say({ kind: 'hwLeave', types: restored });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onHighWaterRow, rowId, onWindowKey, ready]);
  // Last, so every effect above reads the chips the PREVIOUS commit knew (a dropped type's name is not on this window).
  useEffect(() => {
    for (const chip of chips) knownChips.current.set(chip.type, chip);
  }, [chips]);

  const types = useMemo(
    () => state.types.filter((t) => selectable.includes(t)),
    [state.types, selectable],
  );
  const toggle = useCallback((type) => {
    const after = state.types.includes(type) ? state.types.filter((t) => t !== type) : [...state.types, type];
    dispatch({ type: 'toggle', topic: type });
    const shown = after.filter((t) => selectable.includes(t));
    say({ kind: state.types.includes(type) ? 'off' : 'on', type, after: shown });
    // `say` reads the chips and the known map; the state and the window are the real inputs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.types, selectable, chips, announce]);
  const door = useCallback((type) => {
    dispatch({ type: 'door', topic: type });
    say({ kind: 'door', type });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chips, announce]);
  const clear = useCallback(() => {
    dispatch({ type: 'clear' });
    say({ kind: 'clear' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [announce]);
  return {
    types, toggle, door, clear,
  };
}
