/**
 * The day words of "How it's changed" and of everything else that says when something happened, all on the UK civil
 * calendar; the caller hands in {@code now} ({@code appNow()}). Apart from {@code movedWords.js} so that the trip plan,
 * which is in the first load, brings no sentence with it.
 */
import { parseUtcInstant, formatInstantUk } from './conversions.js';
import { ukDateStr } from './mapDates.js';
import { shortDow } from './locationSheet.js';

/** One day in milliseconds, the age past which movedWords.js tells a change differently. */
export const DAY_MS = 24 * 60 * 60 * 1000;

/** The UK clock hour (0 to 23) of an instant. */
function ukHour(instant) {
  return Number(formatInstantUk(instant, { hour: '2-digit', hourCycle: 'h23' }));
}

/** The UK calendar date one day before {@code dateStr}. */
function dayBefore(dateStr) {
  return new Date(Date.parse(`${dateStr}T12:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

/** Today's word for a UK hour of 06:00 onward. */
function partOfToday(hour) {
  if (hour < 12) return 'this morning';
  return hour < 18 ? 'this afternoon' : 'this evening';
}

/**
 * The one set of day words: today 06:00 to 11:59 "this morning", 12:00 to 17:59 "this afternoon", from 18:00 "this
 * evening"; from 18:00 yesterday to 05:59 today "last night"; earlier yesterday "yesterday"; before that the short
 * weekday.
 *
 * @param {string} at the instant
 * @param {Date} now
 * @returns {{word: string, weekday: boolean}}
 */
export function dayWord(at, now) {
  const instant = parseUtcInstant(at);
  const day = ukDateStr(instant);
  const today = ukDateStr(now);
  const hour = ukHour(instant);
  if (day === today) return { word: hour < 6 ? 'last night' : partOfToday(hour), weekday: false };
  if (day === dayBefore(today)) return { word: hour >= 18 ? 'last night' : 'yesterday', weekday: false };
  return { word: shortDow(day), weekday: true };
}

/** A day word after "on": "on Sat", but "last night". */
export function onDay(at, now) {
  const { word, weekday } = dayWord(at, now);
  return weekday ? `on ${word}` : word;
}

/**
 * A UK clock time that always says which day, by UK civil date: "05:10 today", "21:13 yesterday", and older as
 * "02:00 on Sat". An instant dated after {@code now} (a skewed clock at midnight) reads "today".
 *
 * @param {string} at the instant
 * @param {Date} now
 * @returns {string}
 */
export function stampWords(at, now) {
  const time = formatInstantUk(at, { hour: '2-digit', minute: '2-digit', hour12: false });
  const day = ukDateStr(parseUtcInstant(at));
  const today = ukDateStr(now);
  if (day >= today) return `${time} today`;
  return day === dayBefore(today) ? `${time} yesterday` : `${time} ${onDay(at, now)}`;
}
