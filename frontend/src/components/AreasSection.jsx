import React, { useEffect, useMemo, useState } from 'react';
import PropTypes from 'prop-types';
import {
  fetchAreas, fetchUncoveredLocations, createArea, updateArea, setAreaLocations, deleteArea,
} from '../api/areaApi.js';
import { parseAliases, formatAliases } from '../utils/aliasText.js';
import {
  buildLocationNames, coverageLine, failureFor, failureIsFor, filterLocationsByName, hasSubRegionArea,
  showEmptyLine, sortLocationsByName, toggleMemberId,
} from './areasSectionModel.js';
import {
  AreaRow, AreasHeader, CreateForm, UncoveredLine,
} from './AreasSectionParts.jsx';

/**
 * Reads the areas and the uncovered locations once, on mount. A late result is dropped after unmount.
 *
 * @returns {{areas: Array<object>, setAreas: Function, uncovered: Array<object>|null, loading: boolean,
 *   loadError: string}}
 */
function useAreasLoad() {
  const [areas, setAreas] = useState([]);
  // Enabled, regioned locations with no sub-region: null until read, and left null when the read fails.
  const [uncovered, setUncovered] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchAreas()
      .then((data) => { if (!cancelled) { setLoadError(''); setAreas(data); } })
      .catch(() => { if (!cancelled) setLoadError('Could not load areas.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    fetchUncoveredLocations()
      .then((data) => { if (!cancelled) setUncovered(data); })
      .catch(() => { /* the coverage line is simply not shown */ });
    return () => { cancelled = true; };
  }, []);

  return {
    areas, setAreas, uncovered, loading, loadError,
  };
}

/** The name/alias form (create and rename share it) and the member picker's state. */
function useAreaForm() {
  const [nameText, setNameText] = useState('');
  const [aliasText, setAliasText] = useState('');
  const [members, setMembers] = useState(() => new Set());
  const [memberFilter, setMemberFilter] = useState('');
  return {
    nameText, setNameText, aliasText, setAliasText, members, setMembers, memberFilter, setMemberFilter,
  };
}

/**
 * The request in flight, its failure and the last "Saved" marker. {@code attempt} runs one request: busy and the
 * old failure cleared first (and the old "Saved" for the two saves), the failure scoped to the form it came
 * from, busy cleared last. The failure carries WHICH form it belongs to ('new', 'edit-<id>', 'delete-<id>'), so
 * a late result can never show inside a different area's editor.
 */
function useAttempt() {
  const [failure, setFailure] = useState(null);
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState(false);

  async function attempt(work, { key, fallback, clearSaved }) {
    setBusy(true);
    setFailure(null);
    if (clearSaved) setSaved(null);
    try {
      await work();
    } catch (err) {
      setFailure(failureFor(key, err, fallback));
    } finally {
      setBusy(false);
    }
  }

  return {
    failure, setFailure, saved, setSaved, busy, attempt,
  };
}

/** Which form is open, and the four requests (create, save names, save members, delete). */
function useAreaActions(setAreas, form) {
  const {
    failure, setFailure, saved, setSaved, busy, attempt,
  } = useAttempt();
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  function replaceArea(savedArea) {
    setAreas((prev) => prev.map((a) => (a.id === savedArea.id ? savedArea : a)));
  }

  function closeForms() {
    setCreating(false);
    setEditingId(null);
    setConfirmDeleteId(null);
    setFailure(null);
    setSaved(null);
    form.setMemberFilter('');
  }

  function startCreate() {
    closeForms();
    setCreating(true);
    form.setNameText('');
    form.setAliasText('');
  }

  function startEdit(area) {
    closeForms();
    setEditingId(area.id);
    form.setNameText(area.name);
    form.setAliasText(formatAliases(area.aliases));
    form.setMembers(new Set(area.locationIds));
  }

  function askDelete(id) {
    setFailure(null);
    setConfirmDeleteId(id);
  }

  function handleCreate() {
    return attempt(async () => {
      const created = await createArea({ name: form.nameText, aliases: parseAliases(form.aliasText) });
      setAreas((prev) => [...prev, created]);
      setCreating(false);
    }, { key: 'new', fallback: 'Failed to create the area.', clearSaved: false });
  }

  function handleSaveNames() {
    const id = editingId;
    return attempt(async () => {
      replaceArea(await updateArea(id, { name: form.nameText, aliases: parseAliases(form.aliasText) }));
      setSaved(`names-${id}`);
    }, { key: `edit-${id}`, fallback: 'Failed to save the names.', clearSaved: true });
  }

  function handleSaveMembers() {
    const id = editingId;
    return attempt(async () => {
      replaceArea(await setAreaLocations(id, [...form.members]));
      setSaved(`members-${id}`);
    }, { key: `edit-${id}`, fallback: 'Failed to save the members.', clearSaved: true });
  }

  function handleDelete(id) {
    return attempt(async () => {
      await deleteArea(id);
      setAreas((prev) => prev.filter((a) => a.id !== id));
      setConfirmDeleteId(null);
      if (editingId === id) setEditingId(null);
    }, { key: `delete-${id}`, fallback: 'Failed to delete the area.', clearSaved: false });
  }

  return {
    failure, saved, creating, editingId, confirmDeleteId, busy, closeForms, startCreate, startEdit, askDelete,
    keepArea: () => setConfirmDeleteId(null), handleCreate, handleSaveNames, handleSaveMembers, handleDelete,
  };
}

/**
 * The Areas sub-tab (Operations → Places → Areas, admin only): the named areas Ask understands, such as
 * "Hadrian's Wall". Each area has a name, other names for it and a set of member locations.
 *
 * <p>Names and members are saved by two separate requests with two separate buttons, because the server keeps
 * them apart: the membership endpoint is the only writer of an area's locations, so renaming can never touch
 * the members. Every error shown is the server's own text, which names a clash.
 *
 * <p>A sub-region (kind SUB_REGION) is an area that partitions a region, with one member per location. It is
 * listed here with its region and its members read-only: a location's sub-region is set on the location itself
 * (its edit form), so the one-per-location rule cannot be broken from here. A line under the heading names the
 * enabled locations that have a region but no sub-region yet.
 *
 * <p>The state, effects and requests live here; the pure decisions are in {@code areasSectionModel.js} and the
 * stateless JSX is in {@code AreasSectionParts.jsx}.
 *
 * @param {object} props
 * @param {Array<{id: number, name: string, enabled?: boolean}>} props.locations every location, for the picker
 */
export default function AreasSection({ locations }) {
  const {
    areas, setAreas, uncovered, loading, loadError,
  } = useAreasLoad();
  const form = useAreaForm();
  const ui = useAreaActions(setAreas, form);

  const locationNames = useMemo(() => buildLocationNames(locations), [locations]);
  const sortedLocations = useMemo(() => sortLocationsByName(locations), [locations]);
  const shownLocations = useMemo(
    () => filterLocationsByName(sortedLocations, form.memberFilter),
    [sortedLocations, form.memberFilter],
  );

  const coverage = coverageLine(uncovered, hasSubRegionArea(areas));
  const fields = {
    nameText: form.nameText,
    aliasText: form.aliasText,
    onNameChange: form.setNameText,
    onAliasChange: form.setAliasText,
  };
  const picker = {
    locationNames,
    members: form.members,
    memberFilter: form.memberFilter,
    onFilterChange: form.setMemberFilter,
    shownLocations,
    onToggle: (id) => form.setMembers((prev) => toggleMemberId(prev, id)),
  };
  const actions = {
    onClose: ui.closeForms,
    onEdit: ui.startEdit,
    onAskDelete: ui.askDelete,
    onKeep: ui.keepArea,
    onDelete: ui.handleDelete,
    onSaveNames: ui.handleSaveNames,
    onSaveMembers: ui.handleSaveMembers,
  };

  return (
    <section className="flex flex-col gap-3" data-testid="areas-section">
      <AreasHeader loadError={loadError} busy={ui.busy} onAdd={ui.startCreate} />

      {coverage === 'listed' && <UncoveredLine uncovered={uncovered} />}
      {coverage === 'allCovered' && (
        <p className="text-xs text-plex-text-muted" data-testid="areas-all-covered">
          Every enabled location with a region is in a sub-region.
        </p>
      )}

      {loading && <p className="text-sm text-plex-text-muted animate-pulse">Loading areas...</p>}
      {loadError && <p className="text-xs text-red-400" data-testid="areas-load-error">{loadError}</p>}

      {ui.creating && (
        <CreateForm
          {...fields}
          error={failureIsFor(ui.failure, 'new') ? ui.failure : null}
          busy={ui.busy}
          onCancel={ui.closeForms}
          onCreate={ui.handleCreate}
        />
      )}

      {showEmptyLine({
        loading, loadError, areas, creating: ui.creating,
      }) && (
        <p className="text-xs text-plex-text-muted" data-testid="areas-empty">No areas yet.</p>
      )}

      <ul className="flex flex-col gap-2">
        {areas.map((area) => (
          <AreaRow
            key={area.id}
            area={area}
            busy={ui.busy}
            editing={ui.editingId === area.id}
            confirming={ui.confirmDeleteId === area.id}
            failure={ui.failure}
            saved={ui.saved}
            fields={fields}
            picker={picker}
            actions={actions}
          />
        ))}
      </ul>
    </section>
  );
}

AreasSection.propTypes = {
  locations: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.number.isRequired,
    name: PropTypes.string.isRequired,
    enabled: PropTypes.bool,
  })).isRequired,
};
