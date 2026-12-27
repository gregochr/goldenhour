import { windowKey } from './windowKeys.js';
import { parseUtcInstant } from './conversions.js';
import { bigSeasWindowAhead } from './bigSeasWindow.js';

/**
 * The small, pure steps {@code mapEvents.js}' long functions are made of: the lookups
 * {@code buildMapEvents} builds once per call, the key sets {@code solarRowPredicate} closes over,
 * the per-row fold of {@code buildPastSolarWindows} and the flip instants
 * {@code nextClockBoundary} takes the earliest of. Each one reads only its arguments (no clock, no
 * DOM) and returns exactly what the inline loop it replaced used to build.
 */

/**
 * The served past windows by {@link windowKey}; a window with no date or no targetType is skipped,
 * and a later window of the same key replaces an earlier one.
 *
 * @param {?Array<{date: string, targetType: string}>} pastSolarWindows anything but an array reads as none
 * @returns {Map<string, object>}
 */
export function indexPastWindows(pastSolarWindows) {
  const byKey = new Map();
  for (const w of Array.isArray(pastSolarWindows) ? pastSolarWindows : []) {
    if (w?.date && w?.targetType) byKey.set(windowKey(w.date, w.targetType), w);
  }
  return byKey;
}

/**
 * The served (briefing-rendered) solar windows by date, then by targetType. A window flagged
 * {@code past} is not SERVED (outcome-rating-plan.md §2 #3: the pane may list past windows in
 * {@code heat.windows} for the field), so it is left out, as is one with no date or targetType.
 *
 * @param {Iterable<{date: string, targetType: string, past?: boolean}>} solarWindows
 * @returns {Map<string, Object<string, object>>}
 */
export function indexServedSolar(solarWindows) {
  const solarByDate = new Map();
  for (const w of solarWindows) {
    if (!w?.date || !w?.targetType || w.past) continue;
    const entry = solarByDate.get(w.date) || {};
    entry[w.targetType] = w;
    solarByDate.set(w.date, entry);
  }
  return solarByDate;
}

/**
 * The served big-seas days that get a daylight High-water row, by date: the flag set to exactly
 * {@code true}, and a window still ahead of {@code now} (the line's own test,
 * {@code bigSeasWindowAhead}). One per date: the first such day wins.
 *
 * @param {?Array<{date: string, daylightHighWater: boolean}>} bigSeas anything but an array reads as none
 * @param {Date} now the app clock
 * @returns {Map<string, object>}
 */
export function indexHighWaterDays(bigSeas, now) {
  const hwDayByDate = new Map();
  for (const day of Array.isArray(bigSeas) ? bigSeas : []) {
    if (day?.date && day.daylightHighWater === true && bigSeasWindowAhead(day, now)
      && !hwDayByDate.has(day.date)) {
      hwDayByDate.set(day.date, day);
    }
  }
  return hwDayByDate;
}

/**
 * Builds the lookup that lends a D-13 filler row the briefing's served tide: the entry for a
 * (date, type) window, or null when there is none or its event instant has elapsed (the briefing
 * withdraws an elapsed window and so must the filler).
 *
 * @param {?Map<string, {eventTime: ?string}>} tideByWindow anything but a Map reads as empty
 * @param {(eventTime: ?string) => boolean} isEventTimePast the elapsed test
 * @returns {(date: string, type: string) => ?object}
 */
export function makeLendFor(tideByWindow, isEventTimePast) {
  const tides = tideByWindow instanceof Map ? tideByWindow : new Map();
  return (date, type) => {
    const entry = tides.get(windowKey(date, type));
    return entry && !isEventTimePast(entry.eventTime) ? entry : null;
  };
}

/**
 * The keys ({@code "date:targetType"}, NOT a {@link windowKey}) of the served, non-{@code past}
 * solar windows, as {@code solarRowPredicate} tests them.
 *
 * @param {Iterable<{date: string, targetType: string, past?: boolean}>} solarWindows
 * @returns {Set<string>}
 */
export function servedSolarKeys(solarWindows) {
  const served = new Set();
  for (const w of solarWindows) {
    if (w?.date && w?.targetType && !w.past) served.add(`${w.date}:${w.targetType}`);
  }
  return served;
}

/**
 * The {@link windowKey}s of the past windows that carry a date and a targetType.
 *
 * @param {Iterable<{date: string, targetType: string}>} pastSolarWindows
 * @returns {Set<string>}
 */
export function pastWindowKeys(pastSolarWindows) {
  const past = new Set();
  for (const w of pastSolarWindows) {
    if (w?.date && w?.targetType) past.add(windowKey(w.date, w.targetType));
  }
  return past;
}

/**
 * The (date, entry) pairs of one location's {@code forecastsByDate} that are on or before
 * {@code todayStr} and carry a date. Nothing when the location has no Map of days.
 *
 * @param {?{forecastsByDate: ?Map<string, object>}} loc
 * @param {string} todayStr the UK civil today
 * @returns {Array<[string, ?object]>}
 */
export function pastDayEntries(loc, todayStr) {
  const days = loc?.forecastsByDate;
  if (!(days instanceof Map)) return [];
  return Array.from(days).filter(([date]) => date && !(date > todayStr));
}

/**
 * Folds one forecast row into the past-window accumulator: the window of that (date, targetType)
 * is created with a null {@code earliestEventTime} if new, and keeps the earliest parseable
 * {@code solarEventTime} seen so far (the raw, UTC-naive string as served). A row with no parseable
 * time still creates its window.
 *
 * @param {Map<string, {date: string, targetType: string, earliestEventTime: ?string}>} byKey mutated
 * @param {string} date
 * @param {'SUNRISE'|'SUNSET'} targetType
 * @param {{solarEventTime: ?string}} row
 */
export function foldPastRow(byKey, date, targetType, row) {
  const key = windowKey(date, targetType);
  const known = byKey.get(key) ?? { date, targetType, earliestEventTime: null };
  const raw = row.solarEventTime ?? null;
  const at = parseUtcInstant(raw);
  if (at && (known.earliestEventTime == null
    || at < parseUtcInstant(known.earliestEventTime))) {
    known.earliestEventTime = raw;
  }
  byKey.set(key, known);
}

/**
 * Folds one day's sunrise and sunset rows (in that order) into the past-window accumulator.
 *
 * @param {Map<string, object>} byKey mutated, see {@link foldPastRow}
 * @param {string} date
 * @param {?{sunrise: ?object, sunset: ?object}} entry
 */
export function foldPastDay(byKey, date, entry) {
  for (const [slot, targetType] of [['sunrise', 'SUNRISE'], ['sunset', 'SUNSET']]) {
    const row = entry?.[slot];
    if (row) foldPastRow(byKey, date, targetType, row);
  }
}

/**
 * The past windows in chronological order, sunrise before sunset.
 *
 * @param {Map<string, {date: string, targetType: string}>} byKey
 * @returns {Array<object>}
 */
export function sortPastWindows(byKey) {
  const order = (w) => `${w.date}${w.targetType === 'SUNRISE' ? 0 : 1}`;
  return Array.from(byKey.values()).sort((a, b) => (order(a) < order(b) ? -1 : 1));
}

/**
 * The instants (epoch ms) each served tide's elapsed test flips at: its {@code eventTime} plus the
 * afterglow. An entry with no parseable {@code eventTime} adds none; anything but a Map adds none.
 *
 * @param {?Map<string, {eventTime: ?string}>} tideByWindow
 * @param {number} afterglowMs
 * @returns {number[]}
 */
export function tideFlipInstants(tideByWindow, afterglowMs) {
  if (!(tideByWindow instanceof Map)) return [];
  const out = [];
  for (const entry of tideByWindow.values()) {
    const at = parseUtcInstant(entry?.eventTime);
    if (at) out.push(at.getTime() + afterglowMs);
  }
  return out;
}

/**
 * The instants (epoch ms) each past window's elapsed test flips at: its {@code earliestEventTime}
 * plus the afterglow.
 *
 * @param {?Array<{earliestEventTime: ?string}>} pastSolarWindows anything but an array reads as none
 * @param {number} afterglowMs
 * @returns {number[]}
 */
export function pastWindowFlipInstants(pastSolarWindows, afterglowMs) {
  const out = [];
  for (const w of Array.isArray(pastSolarWindows) ? pastSolarWindows : []) {
    const at = parseUtcInstant(w?.earliestEventTime);
    if (at) out.push(at.getTime() + afterglowMs);
  }
  return out;
}

/**
 * The instants (epoch ms) each big-seas day stops being ahead: its {@code windowEnd}.
 *
 * @param {?Array<{windowEnd: ?string}>} bigSeas anything but an array reads as none
 * @returns {number[]}
 */
export function bigSeasEndInstants(bigSeas) {
  const out = [];
  for (const day of Array.isArray(bigSeas) ? bigSeas : []) {
    const end = parseUtcInstant(day?.windowEnd);
    if (end) out.push(end.getTime());
  }
  return out;
}

/**
 * The earliest candidate strictly after {@code nowMs}; non-finite candidates are ignored.
 *
 * @param {number[]} candidates epoch ms
 * @param {number} nowMs
 * @returns {?number} null when none qualifies
 */
export function earliestAfter(candidates, nowMs) {
  let next = null;
  for (const ms of candidates) {
    if (Number.isFinite(ms) && ms > nowMs && (next == null || ms < next)) next = ms;
  }
  return next;
}

/**
 * The default {@code Array.prototype.sort} order, spelled out: undefined last, everything else by
 * the UTF-16 code units of its string form. The dates {@link buildMapEvents} orders are ISO strings,
 * so this is plain chronological order; it is not {@code localeCompare}, whose collation could reorder.
 *
 * @param {*} a
 * @param {*} b
 * @returns {number}
 */
export function byCodeUnit(a, b) {
  if (a === undefined || b === undefined) {
    if (a === b) return 0;
    return a === undefined ? 1 : -1;
  }
  const x = String(a);
  const y = String(b);
  if (x < y) return -1;
  return x > y ? 1 : 0;
}
