import { useMemo } from 'react';
import { buildLocationTypeMap } from '../utils/locationTypes.js';
import { buildScoreIndex } from '../utils/locationSheet.js';

/**
 * Two of the shell's memos over the roster and the score rows (`shell-app-split-plan.md` W5): the name-to-type join for
 * the spot list, and the ratings index Find, the area sheet, Your places and the Coming up watchlist read. (The name
 * is from the four-day location sheet, deleted in one-place-card-plan.md §6.)
 *
 * @param {object} inputs what the memos read
 * @param {?Array} inputs.locations the enabled-locations roster
 * @param {*} inputs.searchSeed Find's seed, null while Find is closed
 * @param {*} inputs.areaSheet the open area sheet, or null
 * @param {object} inputs.favouritesState the favourites hook's state
 * @param {?Array} inputs.scoreRows the raw score rows
 * @returns {{typesByName: Map, detailScoreIndex: ?object}} the memos
 */
export default function useLocationSheetIndexes({
  locations, searchSeed, areaSheet, favouritesState, scoreRows,
}) {
  /**
   * Location name → its {@code locationType} array, for the spot list's type control. Passed as a lookup rather than
   * folded into every spot descriptor: {@code buildWindowSpots}' join is documented as briefing plus reach, and folding
   * a third source in would rebuild every window's spot array whenever the roster arrived.
   */
  const typesByName = useMemo(() => buildLocationTypeMap(locations), [locations]);

  /**
   * The ratings index for Find, the area sheet, Your places and the watchlist, built from the RAW rows rather than
   * taken from the provider's {@code scoreIndex}: this one joins id-first, like every other join in the arm, so a
   * renamed location is not read as unscored. Gated, so a reader who opens none of them pays nothing.
   */
  // Your places (F4): whether the row at the top of This week holds anything to rate (a Pro reader's list has landed
  // and is not empty; a Lite reader's teaser needs no scores).
  const watchlistShown = favouritesState.status === 'ready'
    && (favouritesState.placeIds.size > 0 || favouritesState.areaIds.size > 0);
  const detailScoreIndex = useMemo(
    () => ((searchSeed != null || areaSheet != null || watchlistShown) ? buildScoreIndex(scoreRows) : null),
    [searchSeed, areaSheet, watchlistShown, scoreRows],
  );
  return { typesByName, detailScoreIndex };
}
