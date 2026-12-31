/** The seasons the map's Subject row and filter work by (place-highlights-plan.md section 4). */
import { useMemo } from 'react';
import { useSeasons } from '../context/SeasonsContext.jsx';
import { filtersInForce, seasonsOn } from '../utils/seasons.js';

/**
 * @param {object} args
 * @param {?string} args.date the date of the window on screen
 * @param {Set<string>} args.activeTypeFilters the reader's subject choices
 * @returns {{seasonsInDate: Array<object>, subjectFilters: Set<string>}} the seasons on then, and the choices that
 *   filter anything then
 */
export function useMapSeasons({ date, activeTypeFilters }) {
  const { seasons } = useSeasons();
  const seasonsInDate = useMemo(() => seasonsOn(seasons, null, date), [seasons, date]);
  const subjectFilters = useMemo(
    () => filtersInForce(activeTypeFilters, seasonsInDate),
    [activeTypeFilters, seasonsInDate],
  );
  return { seasonsInDate, subjectFilters };
}
