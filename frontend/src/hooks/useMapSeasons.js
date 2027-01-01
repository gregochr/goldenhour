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
 * @returns {{seasonsInDate: Array<object>, subjectFilters: Set<string>}} the seasons on then, and the choices that
 *   filter anything then: everything that reads the subject filters reads these
 */
export function useMapSeasons({ date, activeTypeFilters, isNight }) {
  const { seasons } = useSeasons();
  const seasonsInDate = useMemo(() => seasonsOn(seasons, null, date), [seasons, date]);
  const subjectFilters = useMemo(
    () => (isNight ? NONE_ON_A_NIGHT : filtersInForce(activeTypeFilters, seasonsInDate)),
    [isNight, activeTypeFilters, seasonsInDate],
  );
  return { seasonsInDate, subjectFilters };
}
