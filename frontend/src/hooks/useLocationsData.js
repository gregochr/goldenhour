import { useCallback, useEffect, useMemo, useState } from 'react';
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

  const refreshLocations = useCallback(async () => {
    try {
      setLocations(await fetchLocations());
      return true;
    } catch {
      // Keep existing list on failure
      return false;
    }
  }, []);

  /** Reads the areas again after a location was saved, so the sub-region select is current. */
  const refreshAreas = useCallback(async () => {
    try {
      setAreas(await fetchAreas());
      return true;
    } catch {
      // Keep what was read before
      return false;
    }
  }, []);

  /** Reads the other names again, for a view that opened while an earlier one's write of them was still out. */
  const refreshAliases = useCallback(async () => {
    try {
      setAliasesByLocation((await fetchLocationAliases()) ?? {});
      return true;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    fetchAreas()
      .then((data) => setAreas(data))
      .catch(() => { /* no sub-region select; the Areas sub-tab reports its own load failure */ });
    Promise.all([fetchLocations(), fetchRegions()])
      .then(([locs, regs]) => { setLocations(locs); setRegions(regs); })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
    fetchLocationAliases()
      .then((aliases) => setAliasesByLocation(aliases ?? {}))
      .catch(() => { setAliasesFailed(true); });
  }, []);

  return {
    locations, setLocations, regions, loading, loadError, areas, subRegions,
    aliasesByLocation, setAliasesByLocation, aliasesFailed, refreshLocations, refreshAreas, refreshAliases,
  };
}
