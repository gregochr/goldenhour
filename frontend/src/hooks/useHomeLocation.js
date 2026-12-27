import { useState, useRef, useCallback } from 'react';
import useGeolocationPostcode from './useGeolocationPostcode.js';
import useLatestLookup from './useLatestLookup.js';
import { postcodeLookupFailure } from '../utils/postcodeLookupError.js';

/**
 * The Settings dialog's home location: the postcode typed, its lookup by hand or by "Use my
 * location", and the save of what was found. The radius is `useLocalRadius`; both write through
 * the dialog's one `useHomeWrites` queue.
 *
 * <p>The reader's latest move wins. Typing, a typed lookup or a save cancels a location request still out, and
 * a lookup's answer about text the field no longer holds is ignored. A result already on screen stays while the
 * reader types, and Save saves what was found.
 *
 * @param {object} options
 * @param {object} options.homeWrites the dialog's one write queue
 * @param {Function} options.setSettings the writer of the served settings
 * @param {Function} options.setRadiusError a home save settles an earlier radius failure
 * @param {Function} options.setDriveTimesPostcode forgets which home the drive times are for
 * @param {Function} options.setFocusRequest from `useFocusLanding`
 * @param {Function} [options.onHomeSaved] told the settings a successful save leaves
 * @returns {object} the field's state and refs, the lookup and save state, and the handlers
 */
export default function useHomeLocation({
  homeWrites, setSettings, setRadiusError, setDriveTimesPostcode, setFocusRequest, onHomeSaved,
}) {
  // The field. `useHomeRecord`'s focus effect lands on it once settings have loaded, not on mount:
  // the field is not drawn until the payload is in hand.
  const postcodeRef = useRef(null);
  const {
    postcode, fill, lookingUp, isOut, forget, run,
  } = useLatestLookup();
  const [lookupResult, setLookupResult] = useState(null);
  const [lookupFailure, setLookupFailure] = useState(null);
  // "Use my location" lands in the SAME `lookupResult` a typed lookup does, so the Save button, the
  // radius and every focus landing below see one result whichever way it was produced.
  const {
    available: canLocate, locate, locating, error: locateError, clearError: clearLocateError, cancel,
  } = useGeolocationPostcode();
  const [saving, setSaving] = useState(false);
  // The lookup result whose save failed: the message belongs under that postcode and no other.
  const [failedSave, setFailedSave] = useState(null);
  const homeLineRef = useRef(null);
  const saveButtonRef = useRef(null);

  // A result takes the home line's place. A reader whose focus is on it goes to the new Save; focus anywhere
  // else is left alone (moving it would open a touch keyboard, or pull back a reader who has moved on).
  const landResult = (result) => {
    if (document.activeElement === homeLineRef.current) setFocusRequest([saveButtonRef, postcodeRef]);
    setLookupResult(result);
  };

  // Typing, a typed lookup and a save each `cancel()` a location request still out: it then answers
  // nothing, and sends no coordinates.
  // One identity for the dialog's life: the read on opening is re-run if this changes.
  const setPostcode = useCallback((text) => {
    cancel();
    fill(text);
  }, [cancel, fill]);

  const handleLookup = async () => {
    // `isOut` as well: the button is `aria-disabled` rather than `disabled` while a lookup is
    // out (see BUSY_BUTTON), and Enter in the field reaches here too — a second press must not
    // send the same text twice.
    const asked = postcode.trim();
    if (!asked || isOut(asked)) return;
    cancel();
    clearLocateError();
    setLookupFailure(null);
    setLookupResult(null);
    await run(asked, {
      found: landResult,
      failed: (error) => setLookupFailure(postcodeLookupFailure(error)),
    });
  };

  /**
   * "Use my location": the device's position → the postcode there (the hook), landed in the field
   * and the confirmation row exactly as a typed lookup would. Nothing is saved until Save. The link
   * is `aria-disabled` while a request is out, so the reader who pressed it keeps focus on it —
   * and keeps it on a failure, so no landing is needed.
   */
  const handleLocate = async () => {
    if (locating || lookingUp || saving) return;
    forget();
    setLookupFailure(null);
    const found = await locate();
    if (!found) return;
    fill(found.postcode);
    landResult(found);
  };

  const handleSave = async () => {
    // `saving` as well: the button stays focusable while the save is out (see BUSY_BUTTON).
    if (!lookupResult || saving) return;
    // A location request still out must not land after this save: it would overwrite the field and
    // raise a Save row for a postcode the reader did not choose, or unmount the home line focus is
    // about to land on.
    cancel();
    setSaving(true);
    setFailedSave(null);
    try {
      const updated = await homeWrites.saveNewHome(lookupResult);
      // The newest chosen radius went with it, so an earlier failure to save one is settled.
      setRadiusError(false);
      // The save does not geocode, so its response names no place; the lookup it saved does, from
      // the same postcodes.io answer the settings read would give.
      const saved = { ...updated, homePlaceName: updated?.homePlaceName ?? lookupResult.placeName ?? null };
      setSettings(saved);
      // Only the row that was saved goes: a lookup made while the save was out keeps its own.
      setLookupResult((current) => (current === lookupResult ? null : current));
      // No stamp means the server holds no drive times for this home (a move discards them), whatever was
      // measured for this postcode before: forget it, so that Refresh is offered.
      if (!updated?.driveTimesCalculatedAt) setDriveTimesPostcode(null);
      // Reported from here, not from the close: this continuation runs even if the dialog was
      // closed while the save was in flight, so a save that lands late still reaches the page.
      onHomeSaved?.(saved);
      // The Save button leaves with the lookup result it sat in. The line naming the new home is
      // what the press just did, so that is where the reader lands — or the field, if no line can
      // be drawn from what the server sent back.
      setFocusRequest([homeLineRef, postcodeRef]);
    } catch {
      // The lookup result stays, so that Save can be pressed again.
      setFailedSave(lookupResult);
    } finally {
      setSaving(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') void handleLookup();
  };

  // A location request's own failure replaces the typed lookup's line; the two never show together.
  const shownError = locateError || (lookupFailure?.message ?? null);
  // Only a refusal of the postcode marks the field.
  const lookupError = lookupFailure?.refused ? lookupFailure.message : null;

  return {
    postcode, setPostcode, postcodeRef, homeLineRef, saveButtonRef, lookupResult, lookupError, shownError, lookingUp,
    canLocate, locating, saving, failedSave, handleLookup, handleLocate, handleSave, handleKeyDown,
  };
}
