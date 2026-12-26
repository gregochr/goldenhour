import { useCallback, useEffect, useRef } from 'react';
import { updateLocation } from '../api/forecastApi.js';
import { setLocationAliases } from '../api/areaApi.js';
import { parseAliases } from '../utils/aliasText.js';
import { locationSaveFailure, withSavedBaselines } from '../utils/locationEdit.js';
import quietly from '../utils/quietly.js';
import { placeNoticeSender, placeSaveOut, placeSavesOut } from '../utils/placeWrites.js';

/**
 * Writes a location's other names and puts the server's copy in the map. A failure is returned, not thrown: the
 * location itself is already saved.
 *
 * @returns {Promise<?{error: *}>} null when written
 */
async function writeOtherNames(id, aliases, setAliasesByLocation) {
  try {
    const savedAliases = await setLocationAliases(id, parseAliases(aliases));
    setAliasesByLocation((prev) => ({ ...prev, [id]: savedAliases }));
    return null;
  } catch (aliasErr) {
    return { error: aliasErr };
  }
}

/** Whether the other names loaded and then moved off the text they started with. */
function namesEdited(values) {
  return values.aliasesLoaded && values.aliases !== values.aliasesBaseline;
}

/**
 * Sends one save: the location, then the other names when they were edited, then the re-reads. Never rejects, and only
 * the location's own write can make it a refusal: a re-read that fails after it is logged.
 *
 * @returns {Promise<{error: *}|{namesFailure: ?{error: *}}>} what became of it
 */
export async function sendSave({ id, payload, values }, {
  setAliasesByLocation, refreshLocations, refreshAreas, onLocationsChanged,
}) {
  try {
    await updateLocation(id, payload);
  } catch (error) {
    return { error };
  }
  // The region and sub-region may both have moved memberships: read them again.
  await quietly(refreshAreas);
  // Other names are a separate write, AFTER the location's own save succeeds, and only when the field
  // was edited: an unedited field must never overwrite names it may not have seen.
  // The comparison is against the text the field STARTED with (recorded when the editor opened, or when
  // the names landed), never the live map: an editor opened before the load must not read as "cleared".
  const namesFailure = namesEdited(values) ? await writeOtherNames(id, values.aliases, setAliasesByLocation) : null;
  await quietly(refreshLocations);
  onLocationsChanged();
  return { namesFailure };
}

/** Says a save that failed, in full or in its other names, when no form is left to say it. */
function reportUnseen(report, { id, name }, { error, namesFailure }) {
  const key = `location:${id}`;
  if (error) {
    report(key, `Changes to ${name} were not saved: ${locationSaveFailure(error).message}`);
  } else if (namesFailure) {
    const detail = namesFailure.error?.response?.data?.error;
    report(key, `${name} was saved, but its other names were not${detail ? `: ${detail}` : '.'}`);
  }
}

/**
 * A view opened while an earlier one's saves are still out may have read the list before they landed: read it again as
 * each answers.
 */
function useRereadAfterLeftSaves(refreshLocations, refreshAreas) {
  useEffect(() => {
    let here = true;
    placeSavesOut().forEach(({ done }) => {
      void done.then(() => {
        if (!here) return;
        void quietly(refreshAreas);
        void quietly(refreshLocations);
      });
    });
    return () => { here = false; };
  }, [refreshLocations, refreshAreas]);
}

/**
 * What a draft does with its save's answer. A save outlives its form ({@code utils/placeWrites}): the latest form to
 * claim it takes the answer, and an answer with no form on screen to show it, that is a refusal, goes to the notices.
 *
 * @param {object} draft the editor's draft (its setters, {@code editingId}, {@code saveTokenRef} and {@code cancel})
 * @param {object} reads {@code refreshLocations} and {@code refreshAreas}
 * @returns {{follow: (save: object, id: number) => Promise<boolean>, open: (id: number) => void,
 *   isHeld: () => boolean}} {@code follow} holds the draft until the save answers and resolves true when it was fully
 *   saved; {@code open} follows a save still out for the location just opened, showing what was sent
 */
export default function useFollowedSave(draft, { refreshLocations, refreshAreas }) {
  const {
    editingId, setValues, setError, setErrorField, setSaving, setAliasDetail, saveTokenRef, cancel,
  } = draft;
  // The token of the save that is out, or null: the draft is held while it is the newest one.
  const outTokenRef = useRef(null);
  const isHeld = useCallback(() => outTokenRef.current === saveTokenRef.current, [saveTokenRef]);
  // The location whose draft is on screen, and whether the view is: a save's answer asks both.
  const onScreenRef = useRef(null);
  const hereRef = useRef(false);
  useEffect(() => {
    onScreenRef.current = editingId;
  }, [editingId]);
  useEffect(() => {
    hereRef.current = true;
    return () => { hereRef.current = false; };
  }, []);
  useRereadAfterLeftSaves(refreshLocations, refreshAreas);

  /** Shows the answer in the draft. Returns true when it was fully saved. */
  const show = useCallback(({ error: failure, namesFailure }, values) => {
    if (failure) {
      const { message, noRoute } = locationSaveFailure(failure);
      setError(message);
      setErrorField(noRoute ? 'drivePoint' : null);
      if (noRoute) setValues((prev) => (prev ? { ...prev, drivePointRequired: true } : prev));
      return false;
    }
    if (namesFailure) {
      setValues((prev) => (prev ? withSavedBaselines(prev, values) : prev));
      setError('Location saved; its other names were not');
      setErrorField('aliases');
      setAliasDetail(namesFailure.error?.response?.data?.error ?? '');
      return false;
    }
    cancel();
    return true;
  }, [setValues, setError, setErrorField, setAliasDetail, cancel]);

  const follow = useCallback(async (save, id) => {
    const token = saveTokenRef.current;
    const report = placeNoticeSender();
    // After any await the draft may have moved on (another row opened, or Cancel): then nothing here touches the form.
    const current = () => token === saveTokenRef.current;
    const shown = () => hereRef.current && current() && onScreenRef.current === id;
    save.viewer = shown;
    outTokenRef.current = token;
    setSaving(true);
    const outcome = await save.done;
    if (current()) {
      outTokenRef.current = null;
      setSaving(false);
    }
    if (save.viewer !== shown) return false;
    if (!shown()) reportUnseen(report, { id, name: save.name }, outcome);
    return current() ? show(outcome, save.values) : false;
  }, [saveTokenRef, setSaving, show]);

  const open = useCallback((id) => {
    onScreenRef.current = id;
    const out = placeSaveOut(id);
    if (!out) return;
    setValues(out.values);
    void follow(out, id);
  }, [setValues, follow]);

  return { follow, open, isHeld };
}
