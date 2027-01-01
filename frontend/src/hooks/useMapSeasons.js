/**
 * The seasons the map's Subject row and filter work by (place-highlights-plan.md section 4), and the one rule for which
 * subject choices are in force: none on a night map.
 */
import { useMemo } from 'react';
import { useSeasons } from '../context/SeasonsContext.jsx';
import { filtersInForce, seasonsOn } from '../utils/seasons.js';

/** A night map draws no Subject row, so no subject choice applies to it. The reader's own set is never touched. */
const NONE_ON_A_NIGHT = new Set();

/**
 * @param {object} args
 * @param {?string} args.date the date of the window on screen
 * @param {Set<string>} args.activeTypeFilters the reader's subject choices
 * @param {boolean} args.isNight whether the map is on a night (aurora or dark sky)
 * @param {?string} [args.role] the reader's role: a Lite reader's season choices filter nothing
 * @returns {{seasonsInDate: Array<object>, subjectFilters: Set<string>}} the seasons on then, and the choices that
 *   filter anything then: everything that reads the subject filters reads these
 */
export function useMapSeasons({
  date, activeTypeFilters, isNight, role = null,
}) {
  const { seasons } = useSeasons();
  const seasonsInDate = useMemo(() => seasonsOn(seasons, null, date), [seasons, date]);
  const subjectFilters = useMemo(
    // A Lite reader's places carry no seasons (the server withholds them) and the chips are locked, so a season
    // chosen as Pro before the role changed in place would empty the map with no way to clear it: it filters nothing.
    () => {
      if (isNight) return NONE_ON_A_NIGHT;
      return filtersInForce(activeTypeFilters, role === 'LITE_USER' ? [] : seasonsInDate);
    },
    [isNight, activeTypeFilters, seasonsInDate, role],
  );
  return { seasonsInDate, subjectFilters };
}
