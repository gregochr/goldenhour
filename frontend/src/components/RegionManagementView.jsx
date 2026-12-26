import {
  startTransition, useCallback, useEffect, useMemo, useOptimistic, useRef, useState, useTransition,
} from 'react';
import { fetchRegions, setRegionEnabled } from '../api/regionApi.js';
import { fetchLocations } from '../api/forecastApi.js';
import { fetchAreas } from '../api/areaApi.js';
import DataSplitLayout from './data/DataSplitLayout.jsx';
import ErrorBanner from './shared/ErrorBanner.jsx';
import PlaceNotices from './shared/PlaceNotices.jsx';
import RegionListPane from './regions/RegionListPane.jsx';
import RegionPanelSlot from './regions/RegionPanelSlot.jsx';
import useHashSelection from '../hooks/useHashSelection.js';
import usePanelEscape from '../hooks/usePanelEscape.js';
import useRereadAfterLeftSaves from '../hooks/useRereadAfterLeftSaves.js';
import useSettledPress from '../hooks/useSettledPress.js';
import { apiErrorMessage } from '../utils/apiError.js';
import { clearPlaceNoticesFor, placeNoticeMark } from '../utils/placeWrites.js';
import readOrder from '../utils/readOrder.js';
import { buildRegionRows } from '../utils/regionAdmin.js';
import {
  decorationFrom, isSubMode, offSelectedIdOf, panelLabelOf, selectionKeyOf, toggleRegionEnabled, withSavedRegion,
} from './regionManagementModel.js';

/** The Manage tab key; a selected region adds `/{id}` ({@code #manage/regions/3}). */
const TAB = 'regions';

/** The panel's own state: Add region, the region's body mode, the Off group, and what a changed selection resets. */
function usePanelState(selectedId, regions) {
  const [adding, setAdding] = useState(false);
  const [mode, setMode] = useState('view'); // the region panel's body: view | rename | base
  const [offOpen, setOffOpen] = useState(false);

  // A new selection (a click, Back, Forward, a pasted link) starts on the region's own view and leaves Add region.
  // Adjusting state while rendering, React's pattern for state derived from a changed value.
  const [seenSelection, setSeenSelection] = useState(selectedId);
  if (selectedId !== seenSelection) {
    setSeenSelection(selectedId);
    setMode('view');
    if (selectedId != null) setAdding(false);
  }

  // The Off group opens when the selection is (or becomes) an off region: a pasted link, or a region just turned off.
  // Read from the STORED regions, not the optimistic ones: a turn-off the server refuses must not leave the group open.
  const offSelectedId = offSelectedIdOf(regions, selectedId);
  const [seenOffSelected, setSeenOffSelected] = useState(null);
  if (offSelectedId !== seenOffSelected) {
    setSeenOffSelected(offSelectedId);
    if (offSelectedId != null) setOffOpen(true);
  }
  return { adding, setAdding, mode, setMode, offOpen, setOffOpen };
}

/** The optimistic on/off toggle: flips at once, reverts on a refusal, whose sentence stays under the action. */
function useRegionToggle(regions, setRegions, order) {
  // The refused toggle's sentence, with the region it belongs to so it never shows under another region.
  const [toggleError, setToggleError] = useState(null);
  const [optimisticRegions, addOptimisticToggle] = useOptimistic(regions, toggleRegionEnabled);
  const [toggling, startToggleTransition] = useTransition();

  function handleToggle(region) {
    setToggleError(null);
    startToggleTransition(async () => {
      addOptimisticToggle(region.id);
      try {
        await setRegionEnabled(region.id, !region.enabled);
        // The re-read joins the action's transition (a bare setState after an await would not), so the optimistic
        // flip hands over to the stored value in one render rather than reverting for a frame first.
        const isNewest = order.start();
        const fresh = await fetchRegions().catch(() => null);
        if (fresh && isNewest()) startTransition(() => setRegions(fresh));
      } catch (err) {
        console.error('Failed to toggle region enabled:', err);
        // The optimistic flip reverts when the transition settles; the sentence stays under the action.
        setToggleError({ id: region.id, message: apiErrorMessage(err, 'Could not change this region.') });
      }
    });
  }
  return { optimisticRegions, toggling, toggleError, handleToggle };
}

/** Select, Add, close and save, plus Esc: a form steps back to the panel first, then the panel closes. */
function usePanelActions({ state, hash, setRegions, panelOpen, panelRef }) {
  const { adding, setAdding, mode, setMode } = state;
  const { select, clear } = hash;

  // Each press changes the panel and the address together, so after a closing dialog both wait.
  const press = useSettledPress();

  const closePanel = useCallback((how) => press(() => {
    setAdding(false);
    setMode('view');
    clear();
  }, how), [clear, press, setAdding, setMode]);

  // Esc steps back from a form to the panel first, then closes it. The hook leaves the key alone when a dialog is
  // open, when focus is in a text field outside the panel's form, and when the Operations pane is hidden.
  usePanelEscape({
    active: panelOpen,
    panelRef,
    onEscape: !adding && mode !== 'view' ? () => setMode('view') : closePanel,
  });

  function selectRegion(region) {
    press(() => {
      setAdding(false);
      setMode('view');
      select(region.id);
    });
  }

  function startAdd() {
    press(() => {
      setAdding(true);
      clear();
    });
  }

  async function handleSaved(saved) {
    if (adding) {
      // The re-read may have failed; make sure the new region is known so the selection does not look dangling.
      if (saved?.id != null) setRegions((current) => withSavedRegion(current, saved));
      // An answer, not a press: it never takes away one that is waiting.
      press(() => {
        setAdding(false);
        if (saved?.id != null) select(saved.id);
      }, { yielding: true });
      return;
    }
    setMode('view');
  }
  return { closePanel, selectRegion, startAdd, handleSaved };
}

/** The three fetches: regions are required; locations and sub-regions only decorate, so their failure is a notice. */
function useRegionData() {
  const [regions, setRegions] = useState([]);
  const [locations, setLocations] = useState([]);
  const [areas, setAreas] = useState([]);
  const [decorationFailed, setDecorationFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // So a slow read of the regions never lands over a newer one.
  const [order] = useState(readOrder);

  /** Puts a read of the regions in place, unless a newer one already has; the list is then behind no longer. */
  const applyRegions = useCallback((isNewest, mark, fresh) => {
    if (!isNewest()) return;
    setRegions(fresh);
    clearPlaceNoticesFor('stale:region', mark);
  }, []);

  const refreshRegions = useCallback(async () => {
    const isNewest = order.start();
    const mark = placeNoticeMark();
    try {
      applyRegions(isNewest, mark, await fetchRegions());
      return true;
    } catch {
      // Keep the list on screen if a refresh fails.
      return false;
    }
  }, [order, applyRegions]);
  useRereadAfterLeftSaves('region', refreshRegions);

  useEffect(() => {
    let live = true;
    const isNewest = order.start();
    const mark = placeNoticeMark();
    // The locations and sub-regions only decorate the regions, so their failure is not the view's.
    Promise.all([
      fetchRegions(),
      fetchLocations().catch(() => null),
      fetchAreas().catch(() => null),
    ])
      .then(([regs, locs, ars]) => {
        if (!live) return;
        const decoration = decorationFrom(locs, ars);
        applyRegions(isNewest, mark, regs);
        setLocations(decoration.locations);
        setAreas(decoration.areas);
        setDecorationFailed(decoration.decorationFailed);
      })
      .catch(() => { if (live) setLoadError("Couldn't load regions."); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [order, applyRegions]);

  return {
    regions, setRegions, locations, areas, decorationFailed, loading, loadError, refreshRegions, order,
  };
}

/**
 * Operations → Places → Regions, on the shared Data list-and-panel shell (data-tabs-redesign-plan.md §5.4, P5).
 *
 * <p>The list holds the regions that are on, then a collapsible "Off" group (collapsed unless the hash selects an off
 * region). A row opens the region panel ({@code #manage/regions/{id}}): Details (Name, Base), Sub-regions and Region
 * actions. Add region, Rename and Edit base take over the panel body as one-purpose forms; Esc and the phone back bar
 * step back from a form to the panel before closing it.
 *
 * <p>Turning a region off is honest about the server rule (a region never holds a switched-on location): with
 * switched-on locations the button is disabled and links to them; otherwise it turns off at once. The toggle is
 * optimistic and reverts on a failure, whose server sentence shows under the action. Regions are the one required
 * fetch; the locations and the sub-regions only decorate (counts, the sub-region list), so their failure leaves the
 * list working with a notice.
 */
export default function RegionManagementView() {
  const hash = useHashSelection(TAB);
  const { selectedId, clear } = hash;
  const {
    regions, setRegions, locations, areas, decorationFailed, loading, loadError, refreshRegions, order,
  } = useRegionData();
  const panelRef = useRef(null);
  const state = usePanelState(selectedId, regions);
  const { adding, mode, offOpen, setOffOpen, setMode } = state;
  const { optimisticRegions, toggling, toggleError, handleToggle } = useRegionToggle(regions, setRegions, order);

  const rows = useMemo(
    () => buildRegionRows(optimisticRegions, locations, areas),
    [optimisticRegions, locations, areas],
  );
  const selected = rows.find((r) => r.id === selectedId) ?? null;
  const panelOpen = adding || selected != null;

  // A hash naming no region (a pasted unknown id) leaves the bare tab address, replacing the entry.
  useEffect(() => {
    if (!loading && !loadError && selectedId != null && selected == null) clear({ replace: true });
  }, [loading, loadError, selectedId, selected, clear]);

  const { closePanel, selectRegion, startAdd, handleSaved } = usePanelActions({
    state, hash, setRegions, panelOpen, panelRef,
  });

  const panel = !panelOpen ? null : (
    <RegionPanelSlot
      adding={adding}
      selected={selected}
      mode={mode}
      toggling={toggling}
      toggleError={toggleError}
      onClose={closePanel}
      onSetMode={setMode}
      onSaved={handleSaved}
      onRefresh={refreshRegions}
      onToggle={handleToggle}
    />
  );
  // On the phone page the back button steps back from a form to the region, as Esc does; from the region (or Add
  // region) it returns to the list.
  const inSubMode = isSubMode(adding, selected, mode);
  const selectionKey = selectionKeyOf(adding, selected);

  return (
    <div className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible" data-testid="region-management">
      {loading && <p className="p-4 text-sm text-ink-3 animate-pulse">Loading regions...</p>}
      <ErrorBanner message={loadError} className="m-4" data-testid="regions-load-error" />
      <PlaceNotices underBackBar={panelOpen} />

      {!loading && !loadError && (
        <DataSplitLayout
          list={(
            <RegionListPane
              regions={rows}
              selectedId={selected ? selected.id : null}
              offOpen={offOpen}
              onToggleOff={() => setOffOpen((open) => !open)}
              onSelect={selectRegion}
              onAdd={startAdd}
              notice={decorationFailed ? "Couldn't load every location and sub-region, so some counts may be missing." : ''}
            />
          )}
          panel={panel}
          onClose={closePanel}
          panelLabel={panelLabelOf(adding, selected)}
          backLabel={inSubMode ? selected.name : 'Regions'}
          onBack={inSubMode ? () => setMode('view') : closePanel}
          panelRef={panelRef}
          selectionKey={selectionKey}
          focusKey={`${selectionKey}:${adding ? 'add' : mode}`}
          rowTestIdPrefix="regions"
          testId="region"
        />
      )}
    </div>
  );
}
