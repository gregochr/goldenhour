import { dayName } from './dayNames.js';

/**
 * How the menus and the phone sheet name the older stored day (mapview-split-plan.md M7): the one to load, the one
 * that came back empty (the calendar form, `Fri 16`, since the line is a sentence about that one day;
 * outcome-rating-plan.md §4 #15, amended 2026-10-17), and the one being fetched. Null where there is no date.
 *
 * @returns {{olderDayLabel: ?string, emptyOlderDayLabel: ?string, olderDayLoadingLabel: ?string}}
 */
export function olderDayLabels({ olderDayDate, emptyOlderDayDate, olderDayLoading, mapTodayStr }) {
  return {
    olderDayLabel: olderDayDate ? dayName(olderDayDate, mapTodayStr).label : null,
    emptyOlderDayLabel: emptyOlderDayDate ? dayName(emptyOlderDayDate, mapTodayStr).date : null,
    olderDayLoadingLabel: olderDayLoading ? dayName(olderDayLoading, mapTodayStr).label : null,
  };
}
