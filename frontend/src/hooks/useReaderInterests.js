import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import { saveInterests } from '../api/settingsApi.js';
import { createSettingSaveQueue, keepSettingSaveLineOpen, saveSettingInTurn } from '../utils/settingSaveQueue.js';
import { DEFAULT_INTERESTS } from '../utils/interests.js';

/**
 * What the reader shoots, as {@code useReaderSettings} holds it (night-nav-plan.md, B1).
 *
 * <p><b>One line of saves</b> ({@code settingSaveQueue.js}): one request at a time, the newest choice shown while its
 * save is out, and the last confirmed pair (the record's) back if it fails. The line is the page's, not the Settings
 * dialog's, so closing the dialog drops no choice.
 *
 * <p><b>Order.</b> A save's answer changes only the interests fields and takes no part in the answers' order; a read
 * numbered before the newest such save is told to keep the pair on record ({@code saidAfter}).
 *
 * @param {function(): number} number numbers an answer as the newest so far
 * @param {function} dispatch the record's dispatch
 * @returns {{pending: ?object, saidAfter: function, saved: function, choose: function}} the pair whose save is out;
 *   whether a save has landed since answer {@code n}; a save's answer; and the save of a new pair
 */
export default function useReaderInterests(number, dispatch) {
  const [pending, setPending] = useState(null);
  const [queue] = useState(createSettingSaveQueue);
  useEffect(() => keepSettingSaveLineOpen(queue), [queue]);
  const presses = useRef(0);
  const landedAt = useRef(0);

  const saidAfter = useCallback((n) => n < landedAt.current, []);

  /** A save's answer; the pair sent stands in for anything it does not carry. */
  const saved = useCallback((settings, sent) => {
    landedAt.current = number();
    dispatch({ type: 'interests', settings: { interestsAsked: true, ...sent, ...settings } });
  }, [number, dispatch]);

  const choose = useCallback(async (pair) => {
    presses.current += 1;
    const mine = presses.current;
    setPending(pair);
    const outcome = await saveSettingInTurn(queue, pair, { save: saveInterests, onSaved: saved });
    if (presses.current === mine) setPending(null);
    return outcome;
  }, [queue, saved]);

  return { pending, saidAfter, saved, choose };
}

/**
 * The pair to show: the one on its way, else the record's, else the defaults. One object while neither choice
 * changes, so what reads it does not repaint on every answer.
 *
 * @param {?object} pending the pair whose save is out
 * @param {?object} settings the record's settings, or undefined while unknown
 */
export function useShownInterests(pending, settings) {
  const night = pending?.nightSkyEvents ?? settings?.nightSkyEvents ?? DEFAULT_INTERESTS.nightSkyEvents;
  const dark = pending?.darkSkyNights ?? settings?.darkSkyNights ?? DEFAULT_INTERESTS.darkSkyNights;
  return useMemo(() => ({ nightSkyEvents: night, darkSkyNights: dark }), [night, dark]);
}
