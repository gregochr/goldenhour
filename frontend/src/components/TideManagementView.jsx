import { useEffect, useMemo, useRef, useState } from 'react';
import { fetchAllTideStats } from '../api/tideApi.js';
import { fetchLocations } from '../api/forecastApi.js';
import DataSplitLayout from './data/DataSplitLayout.jsx';
import TideStatsPanel from './tides/TideStatsPanel.jsx';
import TidesListPane from './tides/TidesListPane.jsx';
import useCloseWhenFilteredOut from '../hooks/useCloseWhenFilteredOut.js';
import useHashSelection from '../hooks/useHashSelection.js';
import useTideFilters from '../hooks/useTideFilters.js';
import { buildTideRows, medianReadings } from '../utils/tideAdmin.js';

/** The Manage tab key; the hash is {@code #manage/tides/{locationId}}. */
const TAB = 'tides';

/** A row's location id (null for a statistics entry with no location); module-level so the guard's deps stay stable. */
const locationIdOf = (row) => row.locationId;

/**
 * Operations → Places → Tides, on the shared Data list-and-panel shell (data-tabs-redesign-plan.md §7).
 *
 * <p>Read-only tide statistics for the enabled coastal locations: a range bar per row (shared scale, so rows
 * compare), the average range, the P95 high and, on a wide list, the spring share and the reading count (amber when
 * thin). A row opens a panel ({@code #manage/tides/{locationId}}) with the full figures. The bulk statistics are keyed
 * by location name, so they are joined to the locations by name; an entry that matches no location still lists, but
 * its row opens nothing. The locations fetch only decorates the rows (sub-region, region, tide types, status): if it
 * fails the statistics still show, with a notice, and a deep link is kept.
 */
export default function TideManagementView() {
  const [statsByName, setStatsByName] = useState(null);
  const [locations, setLocations] = useState([]);
  const [locationsFailed, setLocationsFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const { selectedId, select, clear } = useHashSelection(TAB);
  const panelRef = useRef(null);

  useEffect(() => {
    let live = true;
    // The locations only decorate the statistics, so their failure is not the view's: the rows list, but cannot open.
    Promise.all([
      fetchAllTideStats(),
      fetchLocations().then((locs) => ({ locs })).catch(() => ({ failed: true })),
    ])
      .then(([stats, loaded]) => {
        if (!live) return;
        setStatsByName(stats ?? {});
        setLocations(Array.isArray(loaded.locs) ? loaded.locs : []);
        setLocationsFailed(Boolean(loaded.failed));
      })
      .catch(() => { if (live) setError('Failed to load tide statistics.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  const rows = useMemo(() => buildTideRows(statsByName, locations), [statsByName, locations]);
  const filters = useTideFilters(rows);

  const selected = rows.find((r) => r.locationId != null && r.locationId === selectedId) ?? null;

  useCloseWhenFilteredOut({
    selectedId, items: filters.filtered, getId: locationIdOf, filterKey: filters.filterKey, onClose: clear,
  });

  // A selection that is not on the list (a pasted unknown id) leaves the bare tab address, replacing the entry.
  useEffect(() => {
    if (!loading && !error && !locationsFailed && selectedId != null && selected == null) clear({ replace: true });
  }, [loading, error, locationsFailed, selectedId, selected, clear]);

  if (loading) {
    return <p className="text-sm text-ink-3 animate-pulse">Loading tide statistics...</p>;
  }

  if (error) {
    return <p className="p-4 text-xs text-danger" role="alert" data-testid="tides-error">{error}</p>;
  }

  const list = (
    <TidesListPane
      rows={rows}
      filters={filters}
      locationsFailed={locationsFailed}
      selectedId={selected ? selected.id : null}
      onSelect={select}
    />
  );

  return (
    <div className="-m-4 overflow-clip rounded-xl max-[639px]:m-0 max-[639px]:overflow-visible" data-testid="tides-management">
      <DataSplitLayout
        list={list}
        panel={selected && (
          <TideStatsPanel key={selected.id} row={selected} median={medianReadings(rows, selected)} onClose={clear} panelRef={panelRef} />
        )}
        onClose={clear}
        panelLabel={selected ? `Tide statistics for ${selected.name}` : 'Tide statistics'}
        backLabel="Tides"
        panelRef={panelRef}
        selectionKey={selected ? selected.id : null}
        rowTestIdPrefix="tides"
        testId="tides-split"
      />
    </div>
  );
}
