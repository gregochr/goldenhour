import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import DataSplitLayout from './data/DataSplitLayout.jsx';
import ErrorBanner from './shared/ErrorBanner.jsx';
import PlaceNotices from './shared/PlaceNotices.jsx';
import LocationListPane from './locations/LocationListPane.jsx';
import LocationPanelSlot from './locations/LocationPanelSlot.jsx';
import useCloseWhenFilteredOut from '../hooks/useCloseWhenFilteredOut.js';
import useHashSelection from '../hooks/useHashSelection.js';
import useLocationAdd from '../hooks/useLocationAdd.js';
import useLocationEditor from '../hooks/useLocationEditor.js';
import useLocationFailureReset from '../hooks/useLocationFailureReset.js';
import useLocationFilters from '../hooks/useLocationFilters.js';
import useLocationToggle from '../hooks/useLocationToggle.js';
import useLocationsData from '../hooks/useLocationsData.js';
import useUnroutableLocations from '../hooks/useUnroutableLocations.js';
import usePanelEscape from '../hooks/usePanelEscape.js';
import useSettledPress from '../hooks/useSettledPress.js';
import { needsAttention } from '../utils/locationAdmin.js';
import { unroutableById } from '../utils/unroutableLocations.js';
import {
  addStillCurrent, backLabelOf, isEditing, isUnknownSelection, panelLabelOf, panelModeOf, selectedLocation,
  selectedRowId, selectionKeyOf, shouldReportAttention, storedLocation, withCreatedLocation,
} from './locationManagementModel.js';

/** The Manage tab key; a selected location adds `/{id}` ({@code #manage/locations/12}). */
const TAB = 'locations';

/** A location's id; module-level so the selection guard's dependencies stay stable. */
const locationId = (loc) => loc.id;

/**
 * The unroutable flag by location id, and its refetch. Admin-only decoration (this view is withheld from everyone
 * else): a failed read flags nothing.
 */
function useUnroutableLookup() {
  const { rows, refetch } = useUnroutableLocations();
  const unroutable = useMemo(() => unroutableById(rows), [rows]);
  return { unroutable, refetchUnroutable: refetch };
}

/**
 * Every path that re-reads the locations (a save, an add, a toggle, a failure reset) re-reads the flag too: a moved
 * pin or a re-enable changes whether a place is listed.
 */
function useRefreshAll(refreshLocations, refetchUnroutable) {
  return useCallback(async () => {
    refetchUnroutable();
    return refreshLocations();
  }, [refreshLocations, refetchUnroutable]);
}

/**
 * Add location's flag, the panel's ref, and what is on screen now (for an add that resolves later). The clean-up says
 * the Add form is gone, so an add that answers after the tab was left neither selects anything nor writes the hash.
 */
function usePanelState(selectedId) {
  const [adding, setAdding] = useState(false);
  const panelRef = useRef(null);
  // What is on screen now, for an add that resolves later: it selects the new location only if nothing moved meanwhile.
  const live = useRef({ selectedId, adding });
  useEffect(() => {
    live.current = { selectedId, adding };
    return () => { live.current = { selectedId, adding: false }; };
  }, [selectedId, adding]);
  const isAddShown = useCallback(() => live.current.adding, []);
  return { adding, setAdding, panelRef, live, isAddShown };
}

/** The four write hooks: the edit form, the add form, the on/off toggle and the failure reset. */
function useLocationWrites({ data, refreshAll, onLocationsChanged, isAddShown }) {
  const { locations, areas, subRegions, refreshAreas } = data;
  const editor = useLocationEditor({
    areas,
    subRegions,
    aliasesByLocation: data.aliasesByLocation,
    setAliasesByLocation: data.setAliasesByLocation,
    refreshLocations: refreshAll,
    refreshAreas,
    refreshAliases: data.refreshAliases,
    onLocationsChanged,
  });
  const add = useLocationAdd({ refreshLocations: refreshAll, refreshAreas, isShown: isAddShown });
  const toggle = useLocationToggle({
    locations, setLocations: data.setLocations, refreshLocations: refreshAll, refreshAreas, onChanged: onLocationsChanged,
  });
  const failureReset = useLocationFailureReset(() => {
    refreshAll();
    onLocationsChanged();
  });
  return { editor, add, toggle, failureReset };
}

/**
 * An add sent by a form since left (the tab was closed and opened again) has come back: read the lists again, since
 * this view may have read them before the server saved. A form's own add re-reads for itself.
 */
function useRereadAfterLeftAdd(add, refreshAll, refreshAreas) {
  const elsewhere = add.pending && !add.saving;
  const wasElsewhere = useRef(elsewhere);
  useEffect(() => {
    if (wasElsewhere.current && !elsewhere) {
      void refreshAll();
      void refreshAreas();
    }
    wasElsewhere.current = elsewhere;
  }, [elsewhere, refreshAll, refreshAreas]);
}

/** The sub-tab's count follows the stored list (not an optimistic flip), once it has loaded. */
function useAttentionCount({ locations, loading, loadError, onAttentionCountChange }) {
  const attentionCount = useMemo(() => locations.filter(needsAttention).length, [locations]);
  useEffect(() => {
    if (shouldReportAttention(loading, loadError, onAttentionCountChange)) onAttentionCountChange(attentionCount);
  }, [loading, loadError, attentionCount, onAttentionCountChange]);
}

/** Whether the access note's form is open in the panel, and the two ways it opens and closes. */
function useNoteEditing() {
  const [noteEditing, setNoteEditing] = useState(false);
  const onNoteEditStart = useCallback(() => setNoteEditing(true), []);
  const onNoteEditEnd = useCallback(() => setNoteEditing(false), []);
  return { noteEditing, endNoteEdit: onNoteEditEnd, noteProps: { noteEditing, onNoteEditStart, onNoteEditEnd } };
}

/**
 * A new selection (a click, Back, Forward, a pasted link) leaves any open draft behind and leaves Add location.
 * Adjusting state while rendering, React's pattern for state derived from a changed value.
 */
function useSelectionReset({ selectedId, setAdding, writes, endNoteEdit }) {
  const { editor, toggle, failureReset } = writes;
  const [seenSelection, setSeenSelection] = useState(selectedId);
  if (selectedId !== seenSelection) {
    setSeenSelection(selectedId);
    editor.discard();
    toggle.clearError();
    failureReset.clearErrors();
    endNoteEdit();
    if (selectedId != null) setAdding(false);
  }
}

/**
 * Closing, Esc and the selection handlers.
 */
function usePanelActions({ view, writes, hash, panelState, data, onLocationsChanged }) {
  const { selectedId, select, clear } = hash;
  const { setAdding, panelRef, live } = panelState;
  const { editor, add } = writes;
  const { editing, panelOpen, filters, noteEditing, endNoteEdit } = view;
  const cancelEdit = editor.cancel;
  // Each press changes the panel and the address together, so after a closing dialog both wait.
  const press = useSettledPress();
  const closePanel = useCallback((how) => press(() => {
    setAdding(false);
    cancelEdit();
    endNoteEdit();
    clear();
  }, how), [clear, cancelEdit, endNoteEdit, press, setAdding]);

  useCloseWhenFilteredOut({
    selectedId, items: filters.filtered, getId: locationId, filterKey: filters.filterKey, onClose: closePanel,
  });

  // Esc steps back from the edit form to the panel first, then closes it. The hook leaves the key alone when a dialog
  // is open, when focus is in a text field outside the panel's form, and when the Operations pane is hidden; in the
  // edit form's own fields it cancels the edit, as the inline editor did. A save in flight is not interrupted.
  usePanelEscape({
    active: panelOpen,
    panelRef,
    onEscape: () => {
      if (editor.saving || add.saving) return;
      if (editing) cancelEdit();
      else if (noteEditing) endNoteEdit();
      else closePanel();
    },
  });

  function selectLocation(loc) {
    press(() => {
      setAdding(false);
      select(loc.id);
    });
  }

  function startAdd() {
    press(() => {
      cancelEdit();
      // While this view's own add is out, show that form again as it is: held, on what was sent.
      if (!add.saving) add.reset();
      setAdding(true);
      clear();
    });
  }

  async function handleAdd() {
    const before = live.current;
    const created = await add.submit();
    if (!created) return;
    onLocationsChanged();
    // The admin may have opened a row, or cancelled, while it was saving: then the form is already gone and the new
    // location is left for them to find in the list.
    if (!addStillCurrent(live.current, before)) return;
    // The re-read may have failed; make sure the new location is known so the selection does not look dangling.
    if (created.id != null) data.setLocations((current) => withCreatedLocation(current, created));
    // An answer, not a press: it never takes away one that is waiting.
    press(() => {
      setAdding(false);
      if (created.id != null) select(created.id);
    }, { yielding: true });
  }

  return { cancelEdit, closePanel, selectLocation, startAdd, handleAdd };
}

/** The phone's back bar: it steps out of whichever form is open first, then out of the panel. */
function backBarOf({ editing, noteEditing, selected }, { cancelEdit, endNoteEdit, closePanel }) {
  let onBack = closePanel;
  if (editing) onBack = cancelEdit;
  else if (noteEditing) onBack = endNoteEdit;
  return { backLabel: backLabelOf(editing || noteEditing, selected), onBack };
}

/**
 * Operations → Places → Locations, on the shared Data list-and-panel shell (data-tabs-redesign-plan.md §6, P6).
 *
 * <p>The list shows every location with its type, light, tides, Bortle and status; a row opens its panel
 * ({@code #manage/locations/{id}}), where the view, the edit form and the failure reset live. Add location takes over
 * the panel as a form, with no confirm step. Rows hold no buttons, and turning a location on or off happens in the
 * panel only. Areas has its own sub-tab (Operations → Places → Areas).
 *
 * <p>All the state and rules are in the hooks ({@code useLocationsData}, {@code useLocationEditor},
 * {@code useLocationAdd}, {@code useLocationToggle}, {@code useLocationFailureReset}, {@code useLocationFilters}); this
 * component wires them to the layout, Esc and the hash. {@code #manage/locations?region={id}} (the Regions tab's
 * "Show them") opens the list filtered to that region.
 *
 * @param {object} props
 * @param {function} props.onLocationsChanged called when a location is added, saved, turned on or off or has its
 *   failures reset (they change what readers see)
 * @param {function} [props.onAttentionCountChange] told how many locations need attention, once they have loaded and
 *   after each change, for the sub-tab's count
 */
export default function LocationManagementView({ onLocationsChanged, onAttentionCountChange = undefined }) {
  const data = useLocationsData();
  const { unroutable, refetchUnroutable } = useUnroutableLookup();
  const { locations, regions, loading, loadError, subRegions, aliasesFailed } = data;
  const refreshAll = useRefreshAll(data.refreshLocations, refetchUnroutable);
  const hash = useHashSelection(TAB);
  const { selectedId, clear } = hash;
  const panelState = usePanelState(selectedId);
  const { adding, setAdding, panelRef, isAddShown } = panelState;

  const writes = useLocationWrites({ data, refreshAll, onLocationsChanged, isAddShown });
  const { editor, add, toggle, failureReset } = writes;

  const shown = toggle.locations;
  const filters = useLocationFilters(shown, regions);
  const selected = selectedLocation(shown, selectedId);
  // The failure box reads the stored place, so an optimistic turn on never makes it describe the wrong state.
  const stored = storedLocation(locations, selectedId, selected);
  const editing = isEditing(selected, editor);
  const panelOpen = adding || selected != null;

  useAttentionCount({ locations, loading, loadError, onAttentionCountChange });
  useRereadAfterLeftAdd(add, refreshAll, data.refreshAreas);
  const { noteEditing, endNoteEdit, noteProps } = useNoteEditing();
  useSelectionReset({ selectedId, setAdding, writes, endNoteEdit });

  // A hash naming no location (a pasted unknown id) leaves the bare tab address, replacing the entry.
  useEffect(() => {
    if (isUnknownSelection(loading, loadError, selectedId, selected)) clear({ replace: true });
  }, [loading, loadError, selectedId, selected, clear]);

  const { cancelEdit, closePanel, selectLocation, startAdd, handleAdd } = usePanelActions({
    view: { editing, panelOpen, filters, noteEditing, endNoteEdit }, writes, hash, panelState, data, onLocationsChanged,
  });

  const panel = !panelOpen ? null : (
    <LocationPanelSlot
      adding={adding}
      editing={editing}
      selected={selected}
      stored={stored}
      editor={editor}
      add={add}
      toggle={toggle}
      failureReset={failureReset}
      unroutable={unroutable}
      regions={regions}
      subRegions={subRegions}
      aliasesFailed={aliasesFailed}
      onSubmit={handleAdd}
      onClose={closePanel}
      onCancelEdit={cancelEdit}
      {...noteProps}
    />
  );
  const selectionKey = selectionKeyOf(adding, selected);

  return (
    <div className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible" data-testid="location-management">
      {loading && <p className="p-4 text-sm text-ink-3 animate-pulse">Loading locations...</p>}
      <ErrorBanner message={loadError ? "Couldn't load locations." : ''} className="m-4" data-testid="locations-load-error" />
      <PlaceNotices underBackBar={panelOpen} />

      {!loading && !loadError && (
        <DataSplitLayout
          list={(
            <LocationListPane
              locations={shown}
              regions={regions}
              filters={filters}
              selectedId={selectedRowId(selected)}
              onSelect={selectLocation}
              onAdd={startAdd}
              unroutable={unroutable}
            />
          )}
          panel={panel}
          onClose={closePanel}
          panelLabel={panelLabelOf(adding, selected)}
          {...backBarOf({ editing, noteEditing, selected }, { cancelEdit, endNoteEdit, closePanel })}
          panelRef={panelRef}
          selectionKey={selectionKey}
          focusKey={`${selectionKey}:${panelModeOf(adding, editing)}`}
          rowTestIdPrefix="locations"
          testId="location"
        />
      )}
    </div>
  );
}

LocationManagementView.propTypes = {
  onLocationsChanged: PropTypes.func.isRequired,
  onAttentionCountChange: PropTypes.func,
};
