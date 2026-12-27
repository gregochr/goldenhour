import { useCallback, useRef, useState } from 'react';
import { addLocation, geocodePlace, enrichLocation } from '../api/forecastApi.js';
import {
  ALL_TIDE_TYPES, EMPTY_ENRICHMENT, emptyAddForm, locationSaveFailure, planAdd, saveErrorField,
} from '../utils/locationEdit.js';
import {
  isParkingError, makeMainSpot, NO_PASTE, walkAfterDrivePoint,
} from '../utils/parkingSpots.js';
import useHeldActions from './useHeldActions.js';
import { noAnswer } from '../utils/noAnswer.js';
import {
  addedNotRefreshed, refusedAdd, UNANSWERED_ADD, unknownAdd,
} from '../utils/placeSentences.js';
import { clearPlaceNotice, placeNoticeSender } from '../utils/placeWrites.js';
import readInTime from '../utils/readInTime.js';
import { isAddOut, setAddOut, useAddOut } from '../utils/addInFlight.js';

/** Shown when the add timed out: the server may have saved the place all the same. */
export const ADD_TIMED_OUT_MESSAGE = 'Saving took too long, so this location may still have been added. '
  + 'Check the list before adding it again.';

/** True for an axios request that hit its timeout (no answer, which is not a refusal). */
const isTimeout = (err) => err?.code === 'ECONNABORTED';

/**
 * The fields a drive point belongs to: it was picked for one place, so another lookup, or a switch between the lookup and
 * manual coordinates, drops it. A hand edit of the pin keeps it (the server checks the 25 km).
 */
const NO_DRIVE_POINT = { drivePoint: null, drivePointWalk: '', drivePointRequired: false, paste: NO_PASTE };

/**
 * Sends the add, marked as out ({@code utils/addInFlight}) until the server has answered it. The list reads that
 * follow are not part of that: they have no time limit, and a form elsewhere must not wait on them.
 */
async function sendAdd(payload) {
  setAddOut(true);
  try {
    return await addLocation(payload);
  } finally {
    setAddOut(false);
  }
}

/** The add form's drive point, the walk from it, the other spots and the swap with the main one. */
function useAddParking({ form, setForm, clearDrivePointError, clearParkingError, setError, setErrorField }) {
  /** Picks (or, with null, clears) the drive point. Picking one ends "required": the refusal it answered is spent. */
  function setDrivePoint(point) {
    setForm((prev) => ({
      ...prev,
      drivePoint: point,
      drivePointWalk: walkAfterDrivePoint(prev, point),
      drivePointRequired: point ? false : prev.drivePointRequired,
    }));
    // Clearing the point a road-route refusal asked for does not answer it; anything else about it is answered.
    if (point || !form.drivePointRequired) clearDrivePointError();
    clearParkingError();
  }

  function setWalk(drivePointWalk) {
    setForm((prev) => ({ ...prev, drivePointWalk }));
    clearParkingError();
  }

  function setSpots(parkingSpots) {
    setForm((prev) => ({ ...prev, parkingSpots }));
    clearParkingError();
  }

  /** Swaps a row with the main spot. */
  function makeMain(index) {
    setForm((prev) => makeMainSpot(prev, index));
    setError('');
    setErrorField(null);
  }

  return { setDrivePoint, setWalk, setSpots, makeMain };
}

/**
 * The add form, its message and the changes the admin can make to it: fields, types, region, drive point, and the
 * switch between the place lookup and manual coordinates.
 */
function useAddFormState() {
  const [form, setForm] = useState(emptyAddForm);
  const [error, setError] = useState('');
  // The form field a validation message belongs to ('name', 'lat', 'lon', 'tides'), or null for a server refusal.
  const [errorField, setErrorField] = useState(null);

  /** Drops a drive-point refusal's message with the point it was about. */
  function clearDrivePointError() {
    if (errorField === 'drivePoint') {
      setError('');
      setErrorField(null);
    }
  }

  /** Drops a parking message with the change that answers it, so it can never sit on the wrong row. */
  function clearParkingError() {
    if (isParkingError(errorField)) {
      setError('');
      setErrorField(null);
    }
  }

  /**
   * Sets one form field. Typing a manual coordinate moves the pin: the drive point, its walk and the spots stay, and a
   * message about where they are, or that the old pin had no road route, is spent.
   */
  function set(field, value) {
    const movesPin = field === 'manualLat' || field === 'manualLon';
    setForm((prev) => ({ ...prev, [field]: value, ...(movesPin ? { drivePointRequired: false } : {}) }));
    if (movesPin) {
      clearDrivePointError();
      clearParkingError();
    }
  }

  /** Types in the paste boxes, or empties them once "Use" has taken them. */
  function setPaste(paste) {
    setForm((prev) => ({ ...prev, paste }));
    if (errorField === 'paste') {
      setError('');
      setErrorField(null);
    }
  }

  const { setDrivePoint, setWalk, setSpots, makeMain } = useAddParking({
    form, setForm, clearDrivePointError, clearParkingError, setError, setErrorField,
  });

  /** Empties the form and its message. */
  function resetForm() {
    setErrorField(null);
    setForm(emptyAddForm());
    setError('');
  }

  // Seed tide preferences on an actual coastal transition, not on every type change — adding
  // WOODLAND to a coastal site must not reset a curated tide preference.
  function changeTypes(next) {
    setForm((prev) => {
      const wasCoastal = prev.locationTypes.includes('SEASCAPE');
      const isCoastal = next.includes('SEASCAPE');
      let tideTypes = prev.tideTypes;
      if (isCoastal && !wasCoastal) tideTypes = [...ALL_TIDE_TYPES];
      else if (!isCoastal) tideTypes = [];
      return { ...prev, locationTypes: next, tideTypes };
    });
  }

  function changeRegion(regionId) {
    setForm((prev) => ({ ...prev, regionId, subRegionId: '' }));
  }

  /** Switches to manual coordinates, carrying the typed place name over as the name. */
  function enterManually() {
    setForm((prev) => ({
      ...prev, manualEntry: true, manualName: prev.placeName.trim(), geocodeError: '', ...NO_DRIVE_POINT,
    }));
    clearDrivePointError();
  }

  function backToLookup() {
    setForm((prev) => ({ ...prev, manualEntry: false, ...NO_DRIVE_POINT }));
    setError('');
    setErrorField(null);
  }

  return {
    form, setForm, error, setError, errorField, setErrorField, clearDrivePointError, set, setDrivePoint, resetForm,
    changeTypes, changeRegion, enterManually, backToLookup, setWalk, setSpots, makeMain, setPaste,
  };
}

/**
 * The place lookup: geocode, then enrichment in the background, each guarded so that only the latest lookup (and none
 * after a cancel) writes to the form.
 *
 * @param {object} options
 * @param {string} options.placeName the typed name
 * @param {Function} options.setForm sets the add form
 * @param {Function} options.set sets one field of it
 * @param {Function} options.clearDrivePointError drops a drive-point refusal's message
 */
function usePlaceLookup({ placeName, setForm, set, clearDrivePointError }) {
  const [geocoding, setGeocoding] = useState(false);
  const [enriching, setEnriching] = useState(false);
  // Identifies the latest lookup: a geocode or enrichment reply for an older one (or for a form since reset) is dropped.
  const lookupToken = useRef(0);
  // The name being looked up, or null. A ref: a second Enter lands before any re-render.
  const lookingUp = useRef(null);

  /** Forgets any lookup in flight. */
  function cancelLookup() {
    lookupToken.current += 1;
    lookingUp.current = null;
    setGeocoding(false);
    setEnriching(false);
  }

  async function geocode() {
    const trimmed = placeName.trim();
    if (!trimmed) {
      set('geocodeError', 'Please enter a place name.');
      return;
    }
    // Already being looked up: another press of the same name sends nothing.
    if (lookingUp.current === trimmed) return;
    const token = ++lookupToken.current;
    lookingUp.current = trimmed;
    setGeocoding(true);
    setEnriching(false);
    setForm((prev) => ({
      ...prev, geocodeError: '', geocodeResult: null, enrichmentData: null, ...NO_DRIVE_POINT,
    }));
    clearDrivePointError();
    try {
      const result = await geocodePlace(trimmed);
      if (token !== lookupToken.current) return;
      set('geocodeResult', result);
      // Fire enrichment in background — don't block geocode result
      setEnriching(true);
      void enrichLocation(result.lat, result.lon)
        .then((data) => { if (token === lookupToken.current) set('enrichmentData', data); })
        .catch((err) => {
          console.error('Enrichment failed:', err);
          if (token === lookupToken.current) set('enrichmentData', { ...EMPTY_ENRICHMENT });
        })
        .finally(() => { if (token === lookupToken.current) setEnriching(false); });
    } catch (err) {
      if (token === lookupToken.current) set('geocodeError', err.message || 'Geocoding failed.');
    } finally {
      if (token === lookupToken.current) {
        lookingUp.current = null;
        setGeocoding(false);
      }
    }
  }

  return { geocoding, enriching, geocode, cancelLookup };
}

/**
 * The state and logic of adding a location: the place lookup (geocode, then enrichment in the background), manual
 * coordinates, the type, light, tide and region choices, validation, and the save.
 *
 * <p>While this form's add is out nothing changes it, and no add is sent while one is out from any form, this one or
 * one left behind by leaving the tab ({@code pending}).
 *
 * @param {object} options
 * @param {() => Promise<void>} options.refreshLocations re-reads the locations
 * @param {() => Promise<void>} options.refreshAreas re-reads the areas
 * @param {() => boolean} [options.isShown] whether the Add form is on screen: a failed add that is not said there goes
 *   to the list's notices
 */
export default function useLocationAdd({ refreshLocations, refreshAreas, isShown = () => true }) {
  const {
    form, setForm, error, setError, errorField, setErrorField, clearDrivePointError, set, setDrivePoint, resetForm,
    changeTypes, changeRegion, enterManually, backToLookup, setWalk, setSpots, makeMain, setPaste,
  } = useAddFormState();
  const { geocoding, enriching, geocode, cancelLookup } = usePlaceLookup({
    placeName: form.placeName, setForm, set, clearDrivePointError,
  });
  const [saving, setSaving] = useState(false);
  const pending = useAddOut();
  // Whether this form's own add is out; a ref, so a press in the same tick is answered.
  const ownAddRef = useRef(false);
  const isHeld = useCallback(() => ownAddRef.current, []);

  /** Resets the whole form (opening Add). */
  function reset() {
    cancelLookup();
    resetForm();
  }

  /** Whether there is enough to add: a lookup result, or a name with both manual coordinates. */
  // A lookup's detected values are still on their way while it is enriching, so Add waits for them.
  const canSubmit = form.manualEntry
    ? Boolean(form.manualName.trim() && form.manualLat && form.manualLon)
    : Boolean(form.geocodeResult) && !enriching;

  /** No answer is no refusal: the place may have been saved, so re-read the list; the form (and its text) stays. */
  async function recoverUnanswered(err, noticeKey, name, report) {
    const timedOut = isTimeout(err);
    if (!isShown()) report(noticeKey, name, timedOut ? `${name}: ${ADD_TIMED_OUT_MESSAGE}` : unknownAdd(name));
    setError(timedOut ? ADD_TIMED_OUT_MESSAGE : UNANSWERED_ADD);
    setErrorField(null);
    await readInTime(refreshLocations);
    return null;
  }

  /**
   * Validates and adds the location, then re-reads the locations and the areas. Resolves with the server's reply
   * (which carries the new id), or null when nothing was added (a message is in {@code error}).
   */
  async function submit() {
    if (ownAddRef.current || isAddOut()) return null;
    const plan = planAdd(form);
    if (plan.error) {
      setError(plan.error);
      setErrorField(plan.field ?? null);
      return null;
    }
    if (!plan.payload) return null;
    ownAddRef.current = true;
    const report = placeNoticeSender();
    const { name } = plan.payload;
    const noticeKey = `location-add:${name}`;
    setSaving(true);
    setError('');
    setErrorField(null);
    try {
      const created = await sendAdd(plan.payload);
      clearPlaceNotice(noticeKey);
      // Waited on only so long: the new place is added whatever becomes of these.
      const listRead = await readInTime(refreshLocations);
      const areasRead = await readInTime(refreshAreas);
      if ((!listRead || !areasRead) && !isShown()) report(`stale:${noticeKey}`, name, addedNotRefreshed(name));
      return created ?? {};
    } catch (err) {
      if (noAnswer(err)) return await recoverUnanswered(err, noticeKey, name, report);
      const refused = locationSaveFailure(err);
      const { message, noRoute } = refused;
      if (!isShown()) report(noticeKey, name, refusedAdd(name, message));
      setError(message);
      setErrorField(saveErrorField(refused));
      if (noRoute) set('drivePointRequired', true);
      return null;
    } finally {
      ownAddRef.current = false;
      setSaving(false);
    }
  }

  const actions = useHeldActions(isHeld, {
    set, setDrivePoint, changeTypes, changeRegion, geocode, enterManually, backToLookup, setWalk, setSpots, makeMain,
    setPaste,
  });

  return { form, reset, geocoding, enriching, saving, pending, error, errorField, setError, canSubmit, submit, ...actions };
}
