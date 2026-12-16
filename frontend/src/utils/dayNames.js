import { ukDateStr } from './mapDates.js';

/**
 * The ONE formatter for a day's name on a reader's screen (docs/design/fell-restyle/DECISIONS.md, "Day names"; the
 * rule's table is screen-spec.md section 3, "Day names").
 *
 * <p>{@code Yesterday} (a past window only), {@code Today} and {@code Tomorrow}, each followed by the date in a
 * quieter weight ("Tomorrow  Wed 16"); every other day is its short weekday and date ("Thu 17"). An event reads
 * "Tomorrow sunrise" or "Thu 17 sunset". A screen reader hears "Tomorrow, Wed 16". Never the full weekday in display
 * text, never lower case mid-label.
 *
 * <p>Calendar arithmetic only: the dates are ISO strings read at noon UTC with {@code timeZone: 'UTC'}, so neither the
 * reader's zone nor a clock-change night can move a date, and "today" is the UK civil date, which defaults to
 * {@code ukDateStr()} and so follows {@code appNow()} (Rewind). A caller that already holds the screen's {@code today}
 * passes it, so a whole screen names its days against one clock.
 *
 * <p>Not here, by decision: Further ahead (it spans ninety days and keeps the month), Ask, the outcome-rating copy and
 * Operations.
 */

const WEEKDAY = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' });
const MS_PER_DAY = 86400000;

/** The day-relative words, by whole days from today. */
const WORD_BY_OFFSET = new Map([[-1, 'Yesterday'], [0, 'Today'], [1, 'Tomorrow']]);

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
  const anchor = today || ukDateStr();
  const d = noonUtc(dateStr);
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

/**
 * An event on a day: {@code 'Tomorrow sunrise'}, {@code 'Thu 17 sunset'}, {@code 'Today sunrise'}.
 *
 * @param {string} dateStr the ISO date
 * @param {string} event the event word, lower-cased here, so a target type ({@code 'SUNRISE'}) or a word
 *   ({@code 'night'}, {@code 'high water'}) both work
 * @param {?string} [today] the UK civil today; absent or null is {@code ukDateStr()}
 * @returns {string}
 */
export function eventName(dateStr, event, today = null) {
  return `${dayName(dateStr, today).label} ${String(event).toLowerCase()}`;
}
