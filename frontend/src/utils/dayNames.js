import { ukDateStr } from './mapDates.js';

/**
 * The ONE formatter for a day's name on a reader's screen (docs/design/fell-restyle/DECISIONS.md, "Day names"; the
 * rule's table is screen-spec.md section 3, "Day names").
 *
 * <p>{@code Yesterday} (a past window only), {@code Today} and {@code Tomorrow}, each followed by the date in a
 * quieter weight ("Tomorrow  Wed 16"); every other day is its short weekday and date ("Thu 17"). An event reads
 * "Tomorrow sunrise" or "Thu 17 sunset". A screen reader hears "Tomorrow, Wed 16". The full weekday is printed
 * only in a night's title ("Sunday night"); never lower case mid-label.
 *
 * <p>Calendar arithmetic only: the dates are ISO strings read at noon UTC with {@code timeZone: 'UTC'}, so neither the
 * reader's zone nor a clock-change night can move a date, and "today" is the UK civil date, which defaults to
 * {@code ukDateStr()} and so follows {@code appNow()} (Rewind). A caller that already holds the screen's {@code today}
 * passes it, so a whole screen names its days against one clock.
 *
 * <p>Not here, by decision: Further ahead (it spans ninety days and keeps the month), the outcome-rating copy and
 * Operations. Ask has its own wording except the night word, which it shares with the map pill ({@code nightLabel},
 * so "Monday night" there too).
 */

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const LONG_WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'UTC' });
const MS_PER_DAY = 86400000;

/** The day-relative words, by whole days from today. */
const WORD_BY_OFFSET = new Map([[-1, 'Yesterday'], [0, 'Today'], [1, 'Tomorrow']]);

/** What a missing or malformed date is named: nothing. */
const NO_DAY = {
  word: null, date: '', weekday: '', dayOfMonth: '', label: '', spoken: '',
};

/** An ISO date at noon UTC. */
function noonUtc(dateStr) {
  return new Date(`${dateStr}T12:00:00Z`);
}

/** Whole calendar days from {@code today} to {@code dateStr}; negative for a past date. */
function offsetFrom(dateStr, today) {
  return Math.round((noonUtc(dateStr).getTime() - noonUtc(today).getTime()) / MS_PER_DAY);
}

/**
 * A day's name, in the parts a caller lays out.
 *
 * @typedef {object} DayName
 * @property {?string} word {@code 'Yesterday'}, {@code 'Today'} or {@code 'Tomorrow'}, else null. The caller draws it
 *   first and the {@code date} after it in a quieter weight.
 * @property {string} date the short weekday and day of month, no leading zero ({@code 'Wed 16'}); always present.
 * @property {string} weekday the short weekday alone ({@code 'Wed'}), for a tile that stacks it over the number.
 * @property {string} dayOfMonth the day of the month alone ({@code '16'}).
 * @property {string} label the one-string form used inside a sentence: the word, else the date
 *   ({@code 'Tomorrow'}, {@code 'Thu 17'}).
 * @property {string} spoken what a screen reader is given: {@code 'Tomorrow, Wed 16'}, else the date ({@code 'Thu 17'}).
 */

/**
 * Names one day.
 *
 * @param {string} dateStr the ISO date ({@code YYYY-MM-DD})
 * @param {?string} [today] the UK civil today ({@code YYYY-MM-DD}); absent or null is {@code ukDateStr()}, which reads
 *   {@code appNow()}
 * @returns {DayName}
 */
export function dayName(dateStr, today = null) {
  const d = noonUtc(dateStr);
  // A missing or malformed date names nothing (empty strings, no word) rather than throwing a RangeError.
  if (!dateStr || Number.isNaN(d.getTime())) return { ...NO_DAY };
  const given = today ? noonUtc(today) : null;
  const anchor = given && !Number.isNaN(given.getTime()) ? today : ukDateStr();
  const weekday = WEEKDAY.format(d);
  const dayOfMonth = String(d.getUTCDate());
  const date = `${weekday} ${dayOfMonth}`;
  const word = WORD_BY_OFFSET.get(offsetFrom(dateStr, anchor)) ?? null;
  return {
    word,
    date,
    weekday,
    dayOfMonth,
    label: word ?? date,
    spoken: word ? `${word}, ${date}` : date,
  };
}

/** The weekday in full ({@code 'Sunday'}), or the empty string for a date that is missing or malformed. */
export function fullWeekday(dateStr) {
  const d = noonUtc(dateStr);
  return !dateStr || Number.isNaN(d.getTime()) ? '' : LONG_WEEKDAY.format(d);
}

/**
 * An event on a day: {@code 'Tomorrow sunrise'}, {@code 'Thu 17 sunset'}, {@code 'Today sunrise'}.
 *
 * @param {string} dateStr the ISO date
 * @param {string} event the event word, lower-cased here, so a target type ({@code 'SUNRISE'}) or a word
 *   ({@code 'night'}, {@code 'high water'}) both work
 * @param {?string} [today] the UK civil today; absent or null is {@code ukDateStr()}
 * @returns {string} the name, or just the event word for a date that is missing or malformed
 */
export function eventName(dateStr, event, today = null) {
  return [dayName(dateStr, today).label, String(event).toLowerCase()].filter(Boolean).join(' ');
}

/**
 * The date a map title leaves unsaid: the quieter "Wed 16" after "Tomorrow sunrise". Null for a title that already
 * carries its date ("Thu 17 sunset"), for no window, and for a window dated yesterday that is not past. A night's
 * header takes its date elsewhere ({@code mapHeader}).
 *
 * @param {?{date: ?string, past?: boolean}} row the active map row
 * @param {?string} today the UK civil today
 * @returns {?string}
 */
export function titleDateOf(row, today) {
  if (!row?.date) return null;
  const name = dayName(row.date, today);
  if (!name.word) return null;
  if (name.word === 'Yesterday' && !row.past) return null;
  return name.date;
}
