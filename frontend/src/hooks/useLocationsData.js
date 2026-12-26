import { useCallback, useEffect, useMemo, useState } from 'react';
import readOrder from '../utils/readOrder.js';
import { clearPlaceNoticesFor } from '../utils/placeWrites.js';
import { fetchLocations } from '../api/forecastApi.js';
import { fetchRegions } from '../api/regionApi.js';
import { fetchAreas, fetchLocationAliases } from '../api/areaApi.js';

/**
 * Everything the Locations tab reads: the locations, the regions, the areas (a location's sub-region is the
 * SUB_REGION area listing it) and the other names per location. Each is read once at mount; the refreshers re-read
 * after a write.
 *
 * <p>The areas and the other names are best-effort: a failure leaves the sub-region select out, and leaves the
 * "Also known as" field disabled rather than offering to overwrite names it never saw ({@code aliasesFailed}). The
 * locations and regions are the required read ({@code loadError}).
 *
 * @returns {{locations: Array<object>, setLocations: Function, regions: Array<object>, loading: boolean,
 *   loadError: boolean, areas: Array<object>|null, subRegions: Array<object>,
 *   aliasesByLocation: Object|null, setAliasesByLocation: Function, aliasesFailed: boolean,
 *   refreshLocations: () => Promise<boolean>, refreshAreas: () => Promise<boolean>,
 *   refreshAliases: () => Promise<boolean>}} each re-read resolves false when it failed
 */
export default function useLocationsData() {
  const [locations, setLocations] = useState([]);
  const [regions, setRegions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // Every area and sub-region (null until read), written back through the location's own save (subRegionId).
  const [areas, setAreas] = useState(null);
  // Other names per location id; null until loaded, and stays null if the load fails.
  const [aliasesByLocation, setAliasesByLocation] = useState(null);
  const [aliasesFailed, setAliasesFailed] = useState(false);

  const subRegions = useMemo(() => (areas ?? []).filter((a) => a.kind === 'SUB_REGION'), [areas]);

  // One order per list, so a slow read never lands over a newer one; and which lists are behind the server.
  const [reads] = useState(() => ({
    locations: readOrder(), areas: readOrder(), aliases: readOrder(), behind: new Set(),
  }));

  /** Marks a list as read; once none is behind, the notices that one was are answered. */
  const caughtUp = useCallback((list) => {
    reads.behind.delete(list);
    if (reads.behind.size === 0) clearPlaceNoticesFor('stale:location');
  }, [reads]);

  /** Reads one list and puts it in place unless a newer read already has. Once none is behind, says so no longer. */
  const readList = useCallback(async (list, fetch, apply) => {
    const isNewest = reads[list].start();
    reads.behind.add(list);
    try {
      const data = await fetch();
      if (!isNewest()) return true;
      apply(data);
      caughtUp(list);
      return true;
    } catch {
      // Keep what was read before
      return false;
    }
  }, [reads, caughtUp]);

  const refreshLocations = useCallback(() => readList('locations', fetchLocations, setLocations), [readList]);

  /** Reads the areas again after a location was saved, so the sub-region select is current. */
  const refreshAreas = useCallback(() => readList('areas', fetchAreas, setAreas), [readList]);

  /** Reads the other names again, for a view that opened while an earlier one's write of them was still out. */
  const refreshAliases = useCallback(
    () => readList('aliases', fetchLocationAliases, (data) => setAliasesByLocation(data ?? {})),
    [readList],
  );

  /** Puts a names write's answer in the map: any read of the names already out is older than it. */
  const writeAliases = useCallback((update) => {
    reads.aliases.overtake();
    setAliasesByLocation(update);
  }, [reads]);

  useEffect(() => {
    const isNewest = reads.locations.start();
    reads.behind.add('locations');
    void refreshAreas(); // a failure leaves no sub-region select; the Areas sub-tab reports its own load failure
    Promise.all([fetchLocations(), fetchRegions()])
      .then(([locs, regs]) => {
        if (isNewest()) {
          setLocations(locs);
          caughtUp('locations');
        }
        setRegions(regs);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
    const newestNames = reads.aliases.start();
    fetchLocationAliases()
      .then((aliases) => { if (newestNames()) setAliasesByLocation(aliases ?? {}); })
      .catch(() => { setAliasesFailed(true); });
  }, [reads, caughtUp, refreshAreas]);

  return {
    locations, setLocations, regions, loading, loadError, areas, subRegions,
    aliasesByLocation, setAliasesByLocation: writeAliases, aliasesFailed, refreshLocations, refreshAreas, refreshAliases,
  };
}
