import { useMemo, useState } from 'react';
import { isThin } from '../utils/tideAdmin.js';

/** The "no region filter" value of the region select. */
export const ALL_REGIONS = 'ALL';

/**
 * The Tides list's filters: the search (name or sub-region), the Thin data chip and the region select, with the sets
 * they leave.
 *
 * @param {Array<object>} rows the joined rows ({@code buildTideRows})
 * @returns {object} the filter state and setters, the region names, the search-and-region set ({@code scoped}) the chip
 *   counts describe, its thin count, the {@code filtered} set, {@code anyFilter}, {@code clearFilters} and a
 *   {@code filterKey} that changes exactly when a filter does
 */
export default function useTideFilters(rows) {
  const [query, setQuery] = useState('');
  const [thinOnly, setThinOnly] = useState(false);
  const [region, setRegion] = useState(ALL_REGIONS);
  const regionNames = useMemo(
    () => [...new Set(rows.map((r) => r.region).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    [rows],
  );

  const needle = query.trim().toLowerCase();
  // Search and region narrow the set the chip counts describe; the Thin chip narrows it further.
  const scoped = useMemo(() => rows.filter((r) => {
    if (region !== ALL_REGIONS && r.region !== region) return false;
    if (needle === '') return true;
    return r.name.toLowerCase().includes(needle) || (r.subRegion ?? '').toLowerCase().includes(needle);
  }), [rows, region, needle]);
  const thinCount = useMemo(() => scoped.filter(isThin).length, [scoped]);
  const filtered = useMemo(() => (thinOnly ? scoped.filter(isThin) : scoped), [scoped, thinOnly]);

  const anyFilter = needle !== '' || thinOnly || region !== ALL_REGIONS;
  const clearFilters = () => {
    setQuery('');
    setThinOnly(false);
    setRegion(ALL_REGIONS);
  };

  return {
    query, setQuery, thinOnly, setThinOnly, region, setRegion, regionNames, scoped, thinCount, filtered, anyFilter,
    clearFilters, filterKey: JSON.stringify([needle, thinOnly, region]),
  };
}
