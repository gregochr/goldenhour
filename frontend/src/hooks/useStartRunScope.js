import { useEffect, useMemo, useState } from 'react';
import { fetchLocations } from '../api/forecastApi';
import { getRegions } from '../api/batchApi';
import { getLocationSummary, getSeascapeTideSummary } from '../utils/startRunOptions.js';

/**
 * What a run would cover: the batch regions and the reader's choice among them, and the tide options' location
 * summaries. Locations and regions are read once, on mount.
 *
 * @returns {object} {@code batchRegions} (null until read) and {@code regions} (never null), the resolved
 *     {@code batchSelection}, {@code toggleRegion}, {@code regionIdsForRun}, the {@code tideSummary} and
 *     {@code historySummary} (null until read), and the two failed flags
 */
export default function useStartRunScope() {
  const [allLocations, setAllLocations] = useState(null);
  const [batchRegions, setBatchRegions] = useState(null);
  const [locationsFailed, setLocationsFailed] = useState(false);
  const [regionsFailed, setRegionsFailed] = useState(false);
  // `null` MEANS "all regions" and is not the same as an empty set: the default follows the regions whenever they
  // land. (Snapshotting the roster at open time was a race that sent an empty region list.)
  const [selectedIds, setSelectedIds] = useState(null);

  // Load locations and batch regions once
  useEffect(() => {
    fetchLocations().then(setAllLocations).catch(() => setLocationsFailed(true));
    getRegions().then(setBatchRegions).catch(() => setRegionsFailed(true));
  }, []);

  const regions = useMemo(() => batchRegions ?? [], [batchRegions]);
  const batchSelection = useMemo(
    () => selectedIds ?? new Set(regions.map((r) => r.id)),
    [selectedIds, regions],
  );
  const tideSummary = useMemo(() => (allLocations ? getLocationSummary(allLocations, 'TIDE') : null), [allLocations]);
  const historySummary = useMemo(() => (allLocations ? getSeascapeTideSummary(allLocations) : null), [allLocations]);

  const toggleRegion = (regionId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev ?? regions.map((r) => r.id));
      if (regionId === '__all__') {
        if (next.size === regions.length) {
          next.clear();
        } else {
          for (const r of regions) next.add(r.id);
        }
      } else if (next.has(regionId)) {
        next.delete(regionId);
      } else {
        next.add(regionId);
      }
      return next;
    });
  };

  // null means "all regions", which the API expects as a null region list — the same thing an explicitly
  // all-selected set means. An empty set is refused by the caller and never reaches the wire.
  const regionIdsForRun = () => (
    selectedIds === null || selectedIds.size === regions.length ? null : [...selectedIds]
  );

  return {
    batchRegions, regions, batchSelection, toggleRegion, regionIdsForRun, tideSummary, historySummary,
    locationsFailed, regionsFailed,
  };
}
