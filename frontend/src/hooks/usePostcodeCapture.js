import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { lookupPostcode, saveHome } from '../api/settingsApi.js';
import useGeolocationPostcode from './useGeolocationPostcode.js';

/*
 * The three hooks of the home-postcode capture (components/auth/PostcodeCapture.jsx), in the order it calls
 * them: the two writes, where focus goes, and the two ways of finding a place.
 */

/**
 * The two writes of the postcode capture, save and skip, and what they hold while out.
 *
 * <p>Save calls {@code saveHome(postcode, lat, lon, null)} (the null radius keeps the column NULL) and then
 * tells the consumer through {@code onSaved(response)}. The response is the server's settings answer with the
 * looked-up place name put back on it ({@code PUT /home} does not geocode). A failed save sets
 * {@code saveError}.
 *
 * @param {object} options
 * @param {?object} options.result the looked-up place to save, or null
 * @param {function} options.onSaved told the settings response; may return a promise
 * @param {function} options.onSkip the secondary action; may return a promise
 * @returns {{writing: boolean, saveError: boolean, clearSaveError: function(): void,
 *            save: function(): Promise<void>, skip: function(): Promise<void>}} {@code writing} is true while
 *   either write is out, and both actions are held
 */
export function useCaptureSave({ result, onSaved, onSkip }) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [skipping, setSkipping] = useState(false);
  // Skip is held only by the two writes. A location request the browser never answers (Firefox, when
  // its permission prompt is dismissed) or a lookup that hangs must never trap the reader on this
  // screen, so neither of them holds the secondary action.
  const writing = saving || skipping;

  const clearSaveError = () => setSaveError(false);

  async function save() {
    if (!result || writing) return;
    setSaving(true);
    setSaveError(false);
    try {
      const updated = await saveHome(result.postcode, result.latitude, result.longitude, null);
      // `PUT /home` does not geocode, so its own place name is null; the lookup it saved names it.
      // Awaited: a consumer whose next step is asynchronous (registration reads the sub-region state) keeps
      // both buttons held until it is done, so a second press cannot send a second save.
      await onSaved({ ...updated, homePlaceName: updated?.homePlaceName ?? result.placeName ?? null });
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  async function skip() {
    if (writing) return;
    setSkipping(true);
    try {
      await onSkip();
    } finally {
      setSkipping(false);
    }
  }

  return { writing, saveError, clearSaveError, save, skip };
}

/** Whether a fine pointer (a mouse) is the primary input, i.e. a keyboard will not pop up over the page. */
function hasFinePointer() {
  return typeof window.matchMedia === 'function' && window.matchMedia('(pointer: fine)').matches;
}

/**
 * Where focus goes in the postcode capture: the field on mount (only when asked, under a fine pointer),
 * the field again after Change, the primary action when a lookup removes the control the reader was on,
 * and the primary action again after a failed save.
 *
 * @param {object} options
 * @param {boolean} options.autoFocus whether to focus the field on mount
 * @param {?object} options.result the looked-up place in the confirmation row, or null
 * @param {boolean} options.saveError whether the last save failed
 * @returns {{inputRef: object, primaryRef: object, refocusFieldRef: object}} refs for the field and the primary
 *   button; Change sets {@code refocusFieldRef.current} to true
 */
export function useCaptureFocus({ autoFocus, result, saveError }) {
  const inputRef = useRef(null);
  const primaryRef = useRef(null);
  // Set by Change: the field is a NEW node on the next render, and the pressed button is gone.
  const refocusFieldRef = useRef(false);

  useEffect(() => {
    if (autoFocus && hasFinePointer()) inputRef.current?.focus();
  }, [autoFocus]);

  // Layout, not passive: the node the reader pressed leaves in this commit, so landing focus in the
  // same task leaves no frame in which a keypress reaches <body>.
  useLayoutEffect(() => {
    if (refocusFieldRef.current && !result) {
      refocusFieldRef.current = false;
      inputRef.current?.focus();
    }
  }, [result]);

  useLayoutEffect(() => {
    if (!result) return;
    const focused = document.activeElement;
    if (!focused || focused === document.body || focused === document.documentElement) {
      primaryRef.current?.focus();
    }
  }, [result]);

  // A failed save: the Save button was disabled for the request, which dropped focus; put it back.
  useEffect(() => {
    if (saveError) primaryRef.current?.focus();
  }, [saveError]);

  return { inputRef, primaryRef, refocusFieldRef };
}

/**
 * After a failed search, focus goes to the field, unless the reader has moved it somewhere else. A disabled
 * control (held for the request) counts as nowhere, and so does the control pressed to start the search.
 */
function returnToField(inputRef, pressed) {
  const at = document.activeElement;
  if (!at || at === document.body || at.disabled || at === pressed) inputRef.current?.focus();
}

/** The one lookup failure sentence — the same string Settings uses. */
const INVALID_POSTCODE = 'Invalid postcode';

/**
 * The two ways the postcode capture finds a place: the typed lookup and "Use my location".
 *
 * <p>The reader's latest move wins. Typing or a typed lookup cancels a location request still out. A typed
 * lookup's answer (found or not) is ignored if the field's text has changed since it was asked, or if a later
 * lookup or location request has replaced it. {@code lookingUp} is true only while the field holds the text
 * being asked about, so different text can be looked up at once; the same text is sent once.
 *
 * @param {object} options
 * @param {function} options.setResult sets (or clears) the looked-up place in the confirmation row
 * @param {object} options.inputRef the field, focused when a request fails and nothing else holds focus
 * @param {boolean} options.writing whether a save or skip is out; nothing is looked up meanwhile
 * @returns {{postcode: string, setPostcode: function, lookingUp: boolean, lookupError: ?string,
 *            error: ?string, available: boolean, locating: boolean, lookUp: function(): Promise<void>,
 *            locate: function(): Promise<void>, dropLocation: function(): void}} {@code error} is the
 *   location sentence if there is one, else the lookup's; only {@code lookupError} marks the field
 */
export function usePostcodeLookup({ setResult, inputRef, writing }) {
  const [postcode, setText] = useState('');
  // The field's text as it is now, for an answer that arrives after it was asked.
  const textRef = useRef('');
  // The text the lookup that still counts is asking about, or null with none out.
  const [asking, setAsking] = useState(null);
  const lookingUp = asking !== null && postcode.trim() === asking;
  // The same, readable within one event, and the number that tells a replaced lookup's answer apart.
  const latestRef = useRef({ number: 0, asked: null });
  const [lookupError, setLookupError] = useState(null);
  const {
    available, locate: requestLocation, locating, error: locateError, clearError, cancel,
  } = useGeolocationPostcode();
  // Bumped when the reader moves on from a location request: its result is then dropped.
  const lookupSeq = useRef(0);

  function fill(text) {
    textRef.current = text;
    setText(text);
  }

  function ask(asked) {
    latestRef.current = { number: latestRef.current.number + 1, asked };
    setAsking(asked);
    return latestRef.current.number;
  }

  function dropLocation() {
    lookupSeq.current += 1;
    cancel();
  }

  function setPostcode(text) {
    dropLocation();
    fill(text);
  }

  async function lookUp() {
    const asked = postcode.trim();
    if (!asked || writing || asked === latestRef.current.asked) return;
    dropLocation();
    clearError();
    setLookupError(null);
    const number = ask(asked);
    const replaced = () => number !== latestRef.current.number;
    const stale = () => replaced() || textRef.current.trim() !== asked;
    try {
      const answer = await lookupPostcode(asked);
      if (!stale()) setResult(answer);
    } catch {
      if (stale()) return;
      setLookupError(INVALID_POSTCODE);
      // The Look up button the reader pressed was disabled for the request.
      returnToField(inputRef);
    } finally {
      if (!replaced()) ask(null);
    }
  }

  async function locate() {
    if (locating || lookingUp || writing) return;
    ask(null);
    setLookupError(null);
    const seq = lookupSeq.current;
    const pressed = document.activeElement;
    const found = await requestLocation();
    if (seq !== lookupSeq.current) return;
    if (found) {
      fill(found.postcode);
      setResult(found);
    } else {
      // The link the reader pressed was disabled while locating.
      returnToField(inputRef, pressed);
    }
  }

  return {
    postcode, setPostcode, lookingUp, lookupError, error: locateError || lookupError,
    available, locating, lookUp, locate, dropLocation,
  };
}
