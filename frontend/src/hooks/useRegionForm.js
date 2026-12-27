import { useCallback, useEffect, useRef, useState } from 'react';
import { addRegion, updateRegion, setRegionBase } from '../api/regionApi.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { noAnswer } from '../utils/noAnswer.js';
import {
  addedNotRefreshed, notRefreshed, refusedAdd, refusedSave, UNANSWERED_ADD, UNANSWERED_SAVE, unknownAdd,
  unknownSave,
} from '../utils/placeSentences.js';
import {
  clearPlaceNotice, placeNoticeSender, placeSaveOut, placeSavesOut, trackPlaceSave,
} from '../utils/placeWrites.js';
import readInTime from '../utils/readInTime.js';

const SAVE_FAILED = 'Failed to save region.';

const PARTIAL_BASE = 'A base town needs a name, a latitude and a longitude — or leave all three blank.';

/**
 * The base form as the endpoint takes it, plus whether it differs from what is stored.
 *
 * <p>All three empty means "clear the base", which is a legitimate save. A partial base is rejected here as well as
 * on the backend, so the admin gets the message beside the fields rather than as a 400 after a round trip. The
 * values are STRINGS (including the two coordinates) because an empty field and a zero are different answers:
 * {@code Number('')} is 0, which would drop a base on the Gulf of Guinea the moment someone cleared a field.
 *
 * @param {{name: string, lat: string, lon: string}} fields the three inputs
 * @param {object} region the stored region
 */
function readBaseForm({ name: rawName, lat: rawLat, lon: rawLon }, region) {
  const name = rawName.trim();
  const latText = rawLat.trim();
  const lonText = rawLon.trim();
  if (!name && !latText && !lonText) {
    const changed = Boolean(region.baseName) || region.baseLat != null || region.baseLon != null;
    return { changed, body: { baseName: null, baseLat: null, baseLon: null } };
  }
  const lat = Number(latText);
  const lon = Number(lonText);
  if (!name || latText === '' || lonText === '' || !Number.isFinite(lat) || !Number.isFinite(lon)) {
    return { invalid: true };
  }
  const changed = name !== (region.baseName ?? '') || lat !== region.baseLat || lon !== region.baseLon;
  return { changed, body: { baseName: name, baseLat: lat, baseLon: lon } };
}

/** The one write a region form sends; resolves with the new region from Add, else null. */
async function writeRegion({ mode, region, name, base }) {
  if (mode === 'add') return addRegion({ name });
  if (mode === 'rename') await updateRegion(region.id, { name });
  else if (base.changed) await setRegionBase(region.id, base.body);
  return null;
}

/**
 * Sends a region form's write, then re-reads the list, waiting only so long for that. Never rejects.
 *
 * <p>⚠️ The list is re-read (without being waited for) even when the write fails: the region may have changed under the form, and the list must
 * not keep showing the old name under an error.
 *
 * @returns {Promise<{error: *}|{saved: ?object}>} what became of it
 */
async function sendRegion({ key, about, ...write }, onRefresh) {
  const report = placeNoticeSender();
  let saved;
  try {
    saved = await writeRegion(write);
  } catch (error) {
    // The refusal is said at once; the list catches up behind it.
    void readInTime(onRefresh);
    return { error };
  }
  if (write.mode === 'add') clearPlaceNotice(key);
  const unread = !(await readInTime(onRefresh));
  if (unread && write.mode !== 'add') report(`stale:${key}`, about, notRefreshed(about));
  return { saved, unread };
}

/** What a failed write says when no form of its kind is left to say it. */
function unseenSentence({ name, mode }, error) {
  const message = apiErrorMessage(error, SAVE_FAILED);
  if (mode === 'add') return noAnswer(error) ? unknownAdd(name) : refusedAdd(name, message);
  return noAnswer(error) ? unknownSave(name) : refusedSave(name, message);
}

/** What a failed write says under its own form. */
function formSentence(mode, error) {
  if (!noAnswer(error)) return apiErrorMessage(error, SAVE_FAILED);
  return mode === 'add' ? UNANSWERED_ADD : UNANSWERED_SAVE;
}

/** What a form sends, by mode: the fields a reopened form shows while that write is out. */
function sentFields(mode, fields) {
  if (mode === 'base') return { baseName: fields.baseName, baseLat: fields.baseLat, baseLon: fields.baseLon };
  return { name: fields.name };
}

/** The three base fields and the name, starting from what was sent (a write still out) or else what is stored. */
function initialFields(mode, region, sent) {
  // `?? ''` rather than `|| ''`: a longitude of exactly 0 is Greenwich, and `||` would blank it.
  const stored = {
    name: mode === 'rename' ? region.name : '',
    baseName: region?.baseName ?? '',
    baseLat: String(region?.baseLat ?? ''),
    baseLon: String(region?.baseLon ?? ''),
  };
  return { ...stored, ...sent };
}

/**
 * Takes the answer of a region write for the form on screen. A write outlives its form ({@code utils/placeWrites}):
 * one per region at a time, the latest form to claim it takes the answer, and a failure with no form of its kind left
 * to show it goes to the notices. A form that has gone is told nothing, so a late answer moves nothing.
 *
 * @returns {(save: object) => Promise<void>} a stable function
 */
function useFollowRegionSave({ mode, onSaved, release, setError }) {
  const shownRef = useRef(false);
  const onSavedRef = useRef(onSaved);
  useEffect(() => { onSavedRef.current = onSaved; }, [onSaved]);
  useEffect(() => {
    shownRef.current = true;
    return () => { shownRef.current = false; };
  }, []);

  return useCallback(async (save) => {
    const report = placeNoticeSender();
    const shown = () => shownRef.current;
    save.viewer = shown;
    const { error: failure, saved, unread } = await save.done;
    if (save.viewer !== shown) return;
    release();
    const own = shown() && save.mode === mode;
    if (failure) {
      if (own) setError(formSentence(mode, failure));
      else report(save.key, save.name, unseenSentence(save, failure));
      return;
    }
    if (!own) {
      // A place added for a reader who has left, that no list shows.
      if (unread && save.mode === 'add') report(`stale:${save.key}`, save.name, addedNotRefreshed(save.name));
      return;
    }
    try {
      await onSavedRef.current(saved);
    } catch (err) {
      setError(apiErrorMessage(err, SAVE_FAILED));
    }
  }, [mode, release, setError]);
}

/**
 * The fields and the save of a region form. Rename sends only the name, so a rename can never clear a base by
 * omission; Edit base sends only the base, and only when it changed, because moving the base discards that region's
 * whole shared drive-time matrix (an ORS sweep). A base has to be all three fields or none.
 *
 * <p>While a write is out ({@code saving}) the fields are held, and a form opened on a region whose write is still
 * out (or Add region, while an add is) shows what was sent and takes the answer.
 *
 * @param {object} options
 * @param {'add'|'rename'|'base'} options.mode which form
 * @param {object} [options.region] the region being edited (rename, base)
 * @param {(saved: object|null) => (Promise<void>|void)} options.onSaved told after a successful save, while this form
 *   is still on screen
 * @param {() => Promise<boolean|void>} options.onRefresh re-reads the region list
 */
export default function useRegionForm({ mode, region, onSaved, onRefresh }) {
  const [out] = useState(() => (
    mode === 'add' ? placeSavesOut('region-add:')[0] : placeSaveOut(`region:${region.id}`)
  ));
  const [initial] = useState(() => initialFields(mode, region, out?.values));
  const [name, setName] = useState(initial.name);
  const [baseName, setBaseName] = useState(initial.baseName);
  const [baseLat, setBaseLat] = useState(initial.baseLat);
  const [baseLon, setBaseLon] = useState(initial.baseLon);
  const [saving, setSaving] = useState(Boolean(out));
  const [error, setError] = useState('');
  // A ref as well as state: a second Enter lands before the re-render that would disable Save.
  const savingRef = useRef(Boolean(out));

  const release = useCallback(() => {
    savingRef.current = false;
    setSaving(false);
  }, []);
  const follow = useFollowRegionSave({ mode, onSaved, release, setError });
  useEffect(() => {
    if (out) void follow(out);
  }, [out, follow]);

  const nameForm = mode !== 'base';
  // Not while saving: a disabled button drops keyboard focus, so the form marks it `aria-disabled` then.
  const saveDisabled = nameForm && !name.trim();

  async function handleSave() {
    if (savingRef.current) return;
    if (nameForm && !name.trim()) {
      setError('Region name is required.');
      return;
    }
    let base = null;
    if (mode === 'base') {
      base = readBaseForm({ name: baseName, lat: baseLat, lon: baseLon }, region);
      if (base.invalid) {
        setError(PARTIAL_BASE);
        return;
      }
    }
    savingRef.current = true;
    setSaving(true);
    setError('');
    const typed = name.trim();
    const about = mode === 'add' ? typed : region.name;
    const key = mode === 'add' ? `region-add:${typed}` : `region:${region.id}`;
    const done = sendRegion({ key, about, mode, region, name: typed, base }, onRefresh);
    const values = sentFields(mode, { name, baseName, baseLat, baseLon });
    await follow(trackPlaceSave(key, { name: about, mode, values }, done));
  }

  return {
    name, setName, baseName, setBaseName, baseLat, setBaseLat, baseLon, setBaseLon, saving, error, nameForm,
    saveDisabled, handleSave,
  };
}
