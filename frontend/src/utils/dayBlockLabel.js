import { dayName } from './dayNames.js';
import { formatDate } from './intlFormat.js';

/**
 * The small label over a day's topic lanes on This week: "Also today" / "Also tomorrow" / "Also on Friday" for the
 * day's own block, "Tonight" / "Tomorrow night" / "Friday night" for the night's. Beside {@code dayNames.js} and
 * built on it, but with the full weekday: a label is read as a phrase, not scanned as a date.
 *
 * @param {string} date the ISO date
 * @param {?string} today the UK civil today
 * @param {'day'|'night'} block which block the lanes are
 * @returns {string}
 */
export function blockLabel(date, today, block) {
  const { word } = dayName(date, today);
  const weekday = formatDate(new Date(`${date}T12:00:00Z`), 'en-GB', { weekday: 'long', timeZone: 'UTC' });
  if (block === 'night') {
    if (word === 'Today') return 'Tonight';
    return `${word === 'Tomorrow' ? 'Tomorrow' : weekday} night`;
  }
  if (word === 'Today') return 'Also today';
  if (word === 'Tomorrow') return 'Also tomorrow';
  return `Also on ${weekday}`;
}
