import { useCallback, useRef, useState } from 'react';
import { fetchValleyFloorCandidates, fetchValleyFloorCell } from '../api/forecastApi.js';
import { formatAliases } from '../utils/aliasText.js';
import useHeldActions from './useHeldActions.js';
import useFollowedSave, { sendSave } from './useFollowedSave.js';
import { trackPlaceSave } from '../utils/placeWrites.js';
import {
  applyEditChange, buildEditValues, planEditSave,
} from '../utils/locationEdit.js';
import { isParkingError, makeMainSpot, walkAfterDrivePoint } from '../utils/parkingSpots.js';

/**
 * The draft's parking changes: the drive point, the walk from it, the other spots and the swap with the main one.
 * A message on a parking field is spent by the change that answers it, so it can never sit on the wrong row.
 *
 * @param {object} options
 * @param {?object} options.values the draft's values
 * @param {Function} options.setValues sets the draft's values
 * @param {?string} options.errorField the field the current message belongs to
 * @param {Function} options.setError sets the message
 * @param {Function} options.setErrorField sets its field
 */
function useParkingDraft({ values, setValues, errorField, setError, setErrorField }) {
  const spend = useCallback(() => {
    setError('');
    setErrorField(null);
  }, [setError, setErrorField]);
  const clearParkingError = useCallback(() => {
    if (isParkingError(errorField)) spend();
  }, [errorField, spend]);

  /** A moved pin answers a message about the drive point or a spot, each of which is measured from it. */
  const clearPinErrors = useCallback(() => {
    if (errorField === 'drivePoint' || isParkingError(errorField)) spend();
  }, [errorField, spend]);

  /** Types in the paste boxes, or empties them once "Use" has taken them. */
  const setPaste = useCallback((paste) => {
    setValues((prev) => (prev ? { ...prev, paste } : prev));
    if (errorField === 'paste') spend();
  }, [setValues, errorField, spend]);

  /** Picks (or, with null, clears) the drive point; the lookup itself lives in the field. */
  const setDrivePoint = useCallback((point) => {
    // Picking one ends "required": the refusal it answered is spent, and so is its message.
    setValues((prev) => (prev ? {
      ...prev,
      drivePoint: point,
      drivePointWalk: walkAfterDrivePoint(prev, point),
      drivePointRequired: point ? false : prev.drivePointRequired,
    } : prev));
    // Clearing the point a road-route refusal asked for does not answer it; anything else about it is answered.
    if (errorField === 'drivePoint' && (point || !values?.drivePointRequired)) spend();
    clearParkingError();
  }, [values, setValues, errorField, spend, clearParkingError]);

  /** Types the walk from the drive point. */
  const setWalk = useCallback((drivePointWalk) => {
    setValues((prev) => (prev ? { ...prev, drivePointWalk } : prev));
    clearParkingError();
  }, [setValues, clearParkingError]);

  /** Sets the rows of the other parking spots. */
  const setSpots = useCallback((parkingSpots) => {
    setValues((prev) => (prev ? { ...prev, parkingSpots } : prev));
    clearParkingError();
  }, [setValues, clearParkingError]);

  /** Swaps a row with the main spot. */
  const makeMain = useCallback((index) => {
    setValues((prev) => (prev ? makeMainSpot(prev, index) : prev));
    spend();
  }, [setValues, spend]);

  return { setDrivePoint, setWalk, setSpots, makeMain, setPaste, clearPinErrors };
}

/**
 * The draft of the one location being edited: its values, message and saving flag, the late fill, opening and closing,
 * and the field changes. Also holds the two race tokens that opening and cancelling move on.
 *
 * @param {object} options
 * @param {Array<object>|null} options.areas every area, null until read
 * @param {Array<object>} options.subRegions the SUB_REGION areas
 * @param {Object|null} options.aliasesByLocation other names per location id, null until read
 */
function useEditDraft({ areas, subRegions, aliasesByLocation }) {
  const [editingId, setEditingId] = useState(null);
  const [values, setValues] = useState(null);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState(null);
  const [saving, setSaving] = useState(false);
  const [aliasDetail, setAliasDetail] = useState('');
  // Identifies the latest valley-floor request of the open editor. Bumped on open, Cancel, Clear and every
  // new request, so a reply that no longer belongs to the editor on screen is dropped.
  const floorTokenRef = useRef(0);
  // Identifies the latest save. Bumped when a save starts and whenever the draft is opened or cancelled, so a
  // save still in flight for a draft that is no longer on screen writes nothing to the one that is.
  const saveTokenRef = useRef(0);

  // Late fill, as React's adjust-state-while-rendering pattern: an editor opened before the areas or the names
  // landed starts that field now (and its baseline).
  if (values && !values.subRegionsLoaded && areas !== null) {
    const current = subRegions.find((a) => a.locationIds.includes(values.locId));
    const id = current ? String(current.id) : '';
    setValues({ ...values, subRegionId: id, subRegionBaseline: id, subRegionsLoaded: true });
  } else if (values && !values.aliasesLoaded && aliasesByLocation != null) {
    const text = formatAliases(aliasesByLocation[values.locId]);
    setValues({ ...values, aliases: text, aliasesBaseline: text, aliasesLoaded: true });
  }

  const start = useCallback((loc) => {
    floorTokenRef.current += 1;
    saveTokenRef.current += 1;
    setSaving(false);
    setEditingId(loc.id);
    setValues(buildEditValues(loc, { subRegions, areasLoaded: areas !== null, aliasesByLocation }));
    setError('');
    setErrorField(null);
    setAliasDetail('');
  }, [subRegions, areas, aliasesByLocation]);

  /**
   * Drops the draft without touching the race token: safe while rendering (the view calls it when the selection
   * moves, which is state adjusted during render). A reply still in flight finds no draft and is dropped, and the
   * next {@link start} bumps the token anyway.
   */
  const discard = useCallback(() => {
    setSaving(false);
    setEditingId(null);
    setValues(null);
    setError('');
    setErrorField(null);
    setAliasDetail('');
  }, []);

  const cancel = useCallback(() => {
    floorTokenRef.current += 1;
    saveTokenRef.current += 1;
    discard();
  }, [discard]);

  /** Sets fields with no change rule (the light and tide toggles). */
  const patch = useCallback((fields) => {
    setValues((prev) => ({ ...prev, ...fields }));
  }, []);

  const { setDrivePoint, setWalk, setSpots, makeMain, setPaste, clearPinErrors } = useParkingDraft({
    values, setValues, errorField, setError, setErrorField,
  });

  const change = useCallback((field, value) => {
    setValues((prev) => applyEditChange(prev, field, value, subRegions));
    if (field === 'lat' || field === 'lon') clearPinErrors();
  }, [subRegions, clearPinErrors]);

  function clearTidePoint() {
    setValues((prev) => ({ ...prev, tideLat: '', tideLng: '' }));
  }

  return {
    editingId, values, setValues, error, setError, errorField, setErrorField, saving, setSaving, aliasDetail,
    setAliasDetail, floorTokenRef, saveTokenRef, start, cancel, discard, change, patch, setDrivePoint, clearTidePoint,
    setWalk, setSpots, makeMain, setPaste,
  };
}

/**
 * The valley-floor lookups and changes of the open draft, guarded by the floor token.
 *
 * @param {object} options
 * @param {?object} options.values the draft's values
 * @param {Function} options.setValues sets them
 * @param {{current: number}} options.floorTokenRef identifies the latest floor request
 */
function useValleyFloor({ values, setValues, floorTokenRef }) {
  async function suggestFloor() {
    const token = ++floorTokenRef.current;
    const lat = Number.parseFloat(values.lat);
    const lon = Number.parseFloat(values.lon);
    setValues((prev) => ({ ...prev, floorBusy: true, floorStatus: '' }));
    try {
      const result = await fetchValleyFloorCandidates(lat, lon);
      if (token !== floorTokenRef.current) return;
      const list = result?.candidates ?? [];
      setValues((prev) => (prev ? {
        ...prev,
        floorBusy: false,
        floorCandidates: list,
        floorStatus: list.length === 0 ? 'No valley floor 30 m below within 5 km' : '',
      } : prev));
    } catch (err) {
      if (token !== floorTokenRef.current) return;
      setValues((prev) => (prev ? {
        ...prev,
        floorBusy: false,
        floorStatus: err?.response?.data?.error ?? 'Could not look up valley floors; try again shortly.',
      } : prev));
    }
  }

  async function pickFloor(candidate) {
    const token = ++floorTokenRef.current;
    setValues((prev) => ({
      ...prev,
      floorMetres: String(candidate.metres),
      floorLat: candidate.lat,
      floorLng: candidate.lng,
      floorCleared: false,
      floorCell: null,
      floorStatus: '',
      floorBusy: true,
    }));
    try {
      const cell = await fetchValleyFloorCell(candidate.lat, candidate.lng, candidate.metres);
      if (token !== floorTokenRef.current) return;
      setValues((prev) => (prev ? { ...prev, floorBusy: false, floorCell: cell } : prev));
    } catch (err) {
      if (token !== floorTokenRef.current) return;
      setValues((prev) => (prev ? {
        ...prev,
        floorBusy: false,
        floorStatus: err?.response?.data?.error ?? 'Could not look up the model cell for that point.',
      } : prev));
    }
  }

  function changeFloorHeight(value) {
    // Drops a cell reply still in flight for the previous height.
    floorTokenRef.current += 1;
    setValues((prev) => ({ ...prev, floorMetres: value, floorCell: null, floorBusy: false }));
  }

  function clearFloor() {
    floorTokenRef.current += 1;
    setValues((prev) => ({
      ...prev,
      floorMetres: '',
      floorLat: null,
      floorLng: null,
      floorCleared: true,
      floorCell: null,
      floorStatus: '',
      floorBusy: false,
    }));
  }

  return { suggestFloor, pickFloor, changeFloorHeight, clearFloor };
}

/**
 * The state and logic of editing one location: the form values and their baselines, the field-change rules, the
 * valley-floor lookups (guarded by a race token), the save sequence and its partial-failure message.
 *
 * <p>The save sequence (kept exactly as the inline editor had it): {@code updateLocation} with only the changed
 * height, tide-point and sub-region keys, then {@code refreshAreas()}, then {@code setLocationAliases} only if the
 * field moved off the text it started with. If that last write fails, the location is saved: every baseline moves to
 * what the form holds (a second save resends nothing) and the message says only the other names were not.
 *
 * <p>A save outlives its form ({@code utils/placeWrites}): one per location at a time. Editing a location whose save is
 * still out shows what was sent, held, and takes the answer. An answer with no form left to show it, that is a refusal,
 * is said in the list's notices.
 *
 * <p>While a save is out the draft does not change: every setter the form reaches ignores its call (one wrap, at the
 * foot of this hook) and a second {@code save} sends nothing. Opening or cancelling leaves that draft behind.
 *
 * <p>A form opened before the areas or the other names landed starts that part when it does ("late fill"): it was
 * disabled, so nothing the admin typed can be lost, and the baseline is set then, never read as "cleared".
 *
 * @param {object} options
 * @param {Array<object>|null} options.areas every area, null until read
 * @param {Array<object>} options.subRegions the SUB_REGION areas
 * @param {Object|null} options.aliasesByLocation other names per location id, null until read
 * @param {Function} options.setAliasesByLocation sets that map
 * @param {() => Promise<void>} options.refreshLocations re-reads the locations
 * @param {() => Promise<void>} options.refreshAreas re-reads the areas
 * @param {() => Promise<boolean>} [options.refreshAliases] re-reads the other names, for a view that missed a write
 * @param {() => void} options.onLocationsChanged called after a save (and after an other-names failure)
 */
export default function useLocationEditor({
  areas, subRegions, aliasesByLocation, setAliasesByLocation, refreshLocations, refreshAreas, refreshAliases = undefined,
  onLocationsChanged,
}) {
  const {
    editingId, values, setValues, error, setError, errorField, setErrorField, saving, setSaving, aliasDetail,
    setAliasDetail, floorTokenRef, saveTokenRef, start, cancel, discard, change, patch, setDrivePoint, clearTidePoint,
    setWalk, setSpots, makeMain, setPaste,
  } = useEditDraft({ areas, subRegions, aliasesByLocation });
  const { suggestFloor, pickFloor, changeFloorHeight, clearFloor } = useValleyFloor({ values, setValues, floorTokenRef });

  const { follow, open, isHeld } = useFollowedSave({
    editingId, setValues, setError, setErrorField, setSaving, setAliasDetail, saveTokenRef, cancel,
  }, { refreshLocations, refreshAreas, refreshAliases });

  // The place's name as the list has it, which is what a late refusal calls it.
  const listedNameRef = useRef('');

  /** Opens the edit form; on a save still out for this location it shows what was sent, and follows it. */
  const openDraft = useCallback((loc) => {
    listedNameRef.current = loc.name;
    start(loc);
    open(loc.id);
  }, [start, open]);

  /**
   * Validates and saves. Resolves true when the edit is fully saved (the editor has closed), false otherwise
   * (a validation message, a refusal, or the other-names failure, which leaves the editor open).
   */
  async function save() {
    if (isHeld()) return false;
    const plan = planEditSave(values);
    if (plan.error) {
      setError(plan.error);
      setErrorField(plan.field);
      return false;
    }
    ++saveTokenRef.current;
    const id = editingId;
    setError('');
    setErrorField(null);
    setAliasDetail('');
    const name = listedNameRef.current;
    const done = sendSave({ id, name, payload: plan.payload, values }, {
      setAliasesByLocation, refreshLocations, refreshAreas, onLocationsChanged,
    });
    return follow(trackPlaceSave(`location:${id}`, { name, values }, done));
  }

  const actions = useHeldActions(isHeld, {
    change, patch, suggestFloor, pickFloor, changeFloorHeight, clearFloor, clearTidePoint, setDrivePoint, setWalk,
    setSpots, makeMain, setPaste,
  });

  return { editingId, values, error, errorField, aliasDetail, saving, start: openDraft, cancel, discard, save, ...actions };
}
