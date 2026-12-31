import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { saveHome } from '../api/settingsApi.js';
import useGeolocationPostcode from './useGeolocationPostcode.js';
import useLatestLookup from './useLatestLookup.js';
import { postcodeLookupFailure } from '../utils/postcodeLookupError.js';

/*
 * The three hooks of the home-postcode capture (components/auth/PostcodeCapture.jsx), in the order it calls
 * them: the two writes, where focus goes, and the two ways of finding a place.
 */

/**
 * Saves a looked-up place as home and answers the server's settings with the place name put back on it
 * ({@code PUT /home} does not geocode). The null radius keeps the column NULL.
 *
 * @param {{postcode: string, latitude: number, longitude: number, placeName: ?string}} result
 * @returns {Promise<object>} UserSettingsResponse
 */
export async function saveLookedUpHome(result) {
  const updated = await saveHome(result.postcode, result.latitude, result.longitude, null);
  return { ...updated, homePlaceName: updated?.homePlaceName ?? result.placeName ?? null };
}

/**
 * The two writes of the postcode capture, save and skip, and what they hold while out.
 *
 * <p>Save calls {@link saveLookedUpHome} and then tells the consumer through {@code onSaved(response)}. A consumer
 * with more to save than the home passes {@code commit} instead, which is given the result (or null). A failed
 * save sets {@code saveError}: true, or the sentence a {@code commit} rejected with.
 *
 * @param {object} options
 * @param {?object} options.result the looked-up place to save, or null
 * @param {function} [options.onSaved] told the settings response; may return a promise
 * @param {function} [options.commit] replaces the home save: given the result or null, rejects with the sentence
 * @param {boolean} [options.canSaveWithout] whether {@code commit} may run with no result
 * @param {function} options.onSkip the secondary action; may return a promise
 * @returns {{writing: boolean, saveError: (boolean|string), clearSaveError: function(): void,
 *            save: function(): Promise<void>, skip: function(): Promise<void>}} {@code writing} is true while
 *   either write is out, and both actions are held
 */
export function useCaptureSave({
  result, onSaved, onSkip, commit, canSaveWithout = false,
}) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const [skipping, setSkipping] = useState(false);
  // Skip is held only by the two writes. A location request the browser never answers (Firefox, when
  // its permission prompt is dismissed) or a lookup that hangs must never trap the reader on this
  // screen, so neither of them holds the secondary action.
  const writing = saving || skipping;

  const clearSaveError = () => setSaveError(false);

  async function save() {
    if ((!result && !canSaveWithout) || writing) return;
    setSaving(true);
    setSaveError(false);
    try {
      // Awaited: a consumer whose next step is asynchronous (registration reads the sub-region state) keeps
      // both buttons held until it is done, so a second press cannot send a second save.
      if (commit) await commit(result);
      else await onSaved(await saveLookedUpHome(result));
    } catch (err) {
      setSaveError(commit ? err.message : true);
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
 *   location sentence if there is one, else the lookup's; only {@code lookupError}, a refused postcode, marks the field
 */
export function usePostcodeLookup({ setResult, inputRef, writing }) {
  const {
    postcode, fill, lookingUp, isOut, forget, run,
  } = useLatestLookup();
  const [lookupFailure, setLookupFailure] = useState(null);
  const {
    available, locate: requestLocation, locating, error: locateError, clearError, cancel,
  } = useGeolocationPostcode();
  // Bumped when the reader moves on from a location request: its result is then dropped.
  const lookupSeq = useRef(0);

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
    if (!asked || writing || isOut(asked)) return;
    dropLocation();
    clearError();
    setLookupFailure(null);
    await run(asked, {
      found: setResult,
      failed: (error) => {
        setLookupFailure(postcodeLookupFailure(error));
        // The Look up button the reader pressed was disabled for the request.
        returnToField(inputRef);
      },
    });
  }

  async function locate() {
    if (locating || lookingUp || writing) return;
    forget();
    setLookupFailure(null);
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

  // Only a refusal of the postcode marks the field.
  const lookupError = lookupFailure?.refused ? lookupFailure.message : null;

  return {
    postcode, setPostcode, lookingUp, lookupError, error: locateError || (lookupFailure?.message ?? null),
    available, locating, lookUp, locate, dropLocation,
  };
}
