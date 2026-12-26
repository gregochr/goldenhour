import { useRef, useState } from 'react';
import { addRegion, updateRegion, setRegionBase } from '../api/regionApi.js';
import { apiErrorMessage } from '../utils/apiError.js';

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

/**
 * The fields and the save of a region form. Rename sends only the name, so a rename can never clear a base by
 * omission; Edit base sends only the base, and only when it changed, because moving the base discards that region's
 * whole shared drive-time matrix (an ORS sweep). A base has to be all three fields or none.
 *
 * <p>⚠️ The list is re-read even when a save fails: the region may have changed under the form, and the list must not
 * keep showing the old name under an error. The form stays open on the failed field.
 *
 * @param {object} options
 * @param {'add'|'rename'|'base'} options.mode which form
 * @param {object} [options.region] the region being edited (rename, base)
 * @param {(saved: object|null) => (Promise<void>|void)} options.onSaved told after a successful save
 * @param {() => Promise<void>} options.onRefresh re-reads the region list
 */
export default function useRegionForm({ mode, region, onSaved, onRefresh }) {
  const [name, setName] = useState(mode === 'rename' ? region.name : '');
  // `?? ''` rather than `|| ''`: a longitude of exactly 0 is Greenwich, and `||` would blank it.
  const [baseName, setBaseName] = useState(region?.baseName ?? '');
  const [baseLat, setBaseLat] = useState(region?.baseLat == null ? '' : String(region.baseLat));
  const [baseLon, setBaseLon] = useState(region?.baseLon == null ? '' : String(region.baseLon));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  // A ref as well as state: a second Enter lands before the re-render that would disable Save.
  const savingRef = useRef(false);

  const nameForm = mode !== 'base';
  const saveDisabled = saving || (nameForm && !name.trim());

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
    try {
      let saved = null;
      if (mode === 'add') saved = await addRegion({ name: name.trim() });
      else if (mode === 'rename') await updateRegion(region.id, { name: name.trim() });
      else if (base.changed) await setRegionBase(region.id, base.body);
      await onRefresh();
      await onSaved(saved);
    } catch (err) {
      setError(apiErrorMessage(err, 'Failed to save region.'));
      await onRefresh().catch(() => {});
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return {
    name, setName, baseName, setBaseName, baseLat, setBaseLat, baseLon, setBaseLon, saving, error, nameForm,
    saveDisabled, handleSave,
  };
}
