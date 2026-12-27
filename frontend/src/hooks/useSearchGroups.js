import { useMemo } from 'react';
import { buildSearchGroups, flattenRows } from '../utils/planSearch.js';
import { useFavourites } from '../context/FavouritesContext.jsx';

/**
 * Find's result groups for a query, and the same rows flattened for the cursor.
 *
 * @param {string} query what the field holds
 * @param {object} inputs what {@code buildSearchGroups} reads, plus {@code placeless}: with no map to open a place on,
 *        no place row is offered (never a dead one)
 * @returns {{groups: object[], rows: object[]}} the groups and their rows in order
 */
export function useSearchGroups(query, {
  windows, regions, locations, originId, reachById, scoreIndex, scopeRegionNames, origin, context,
  areas, areaOutlook, placeless,
}) {
  // Your places (F4): a Pro reader's bookmarked sets, for the resting group, the marks and the within-tier tie-break.
  // Null for Lite and for no provider, so the box is exactly what it was.
  const favouriteState = useFavourites();
  const favourites = useMemo(
    () => (favouriteState.status === 'ready'
      ? { areaIds: favouriteState.areaIds, placeIds: favouriteState.placeIds } : null),
    [favouriteState.status, favouriteState.areaIds, favouriteState.placeIds],
  );

  const groups = useMemo(
    () => {
      const built = buildSearchGroups(query, {
        windows, regions, locations, originId, reachById, scoreIndex, scopeRegionNames, origin, context,
        areas, areaOutlook, favourites,
      });
      return placeless
        ? built.map((g) => ({ ...g, rows: g.rows.filter((row) => row.kind !== 'location') })).filter((g) => g.rows.length > 0)
        : built;
    },
    [query, windows, regions, locations, originId, reachById, scoreIndex,
      scopeRegionNames, origin, context, areas, areaOutlook, favourites, placeless],
  );
  const rows = useMemo(() => flattenRows(groups), [groups]);

  return { groups, rows };
}
