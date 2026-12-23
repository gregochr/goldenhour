import { parseUtcInstant } from './conversions.js';
import { EVENT_KIND } from './mapEvents.js';
import { baseTimeFor } from './baseLight.js';
import { warningInputsFor } from './locationSheet.js';

/** The forecast-row slot each solar event type reads. */
const SLOT_BY_EVENT = { SUNRISE: 'sunrise', SUNSET: 'sunset' };

/**
 * A solar row whose clock may be rewritten: a served or past row, and a D-13 filler that already has a time (lent by
 * the briefing) or is waiting for one. A filler with none stays without: it stands for a window the briefing withdrew or
 * never rendered, and printing a time on it would be new. A PAST row is `served: false` too (outcome-rating-plan.md
 * §2 #2): its time is a fact of the forecast rows themselves.
 */
function isTimedSolarRow(row) {
  return row?.kind === EVENT_KIND.SOLAR && (row.served !== false || Boolean(row.past) || Boolean(row.time)
    || Boolean(row.timePending)) && Boolean(row.date) && SLOT_BY_EVENT[row.eventType] != null;
}

/** The earliest event instant among the scope pool's forecast rows for one window, formatted, or null. */
function earliestScopedTime(row, scoped, formatTimeUk) {
  const slot = SLOT_BY_EVENT[row.eventType];
  let earliest = null;
  let earliestRaw = null;
  for (const loc of scoped) {
    const raw = loc.forecastsByDate?.get?.(row.date)?.[slot]?.solarEventTime ?? null;
    const at = parseUtcInstant(raw);
    if (at && (earliest == null || at < earliest)) {
      earliest = at;
      earliestRaw = raw;
    }
  }
  return earliestRaw ? formatTimeUk(earliestRaw) : null;
}

/** The pool's places as they appear on the map, matched by id then name. */
function scopedLocations(spots, locations) {
  const byId = new Map();
  const byName = new Map();
  for (const loc of Array.isArray(locations) ? locations : []) {
    if (!loc) continue;
    if (loc.id != null) byId.set(loc.id, loc);
    if (loc.name) byName.set(loc.name, loc);
  }
  const scoped = new Set();
  for (const spot of Array.isArray(spots) ? spots : []) {
    const loc = (spot?.id != null && byId.get(spot.id)) || (spot?.name && byName.get(spot.name));
    if (loc) scoped.add(loc);
  }
  return scoped;
}

/**
 * The Map's window times with NO place selected (docs/engineering/ux-findings-plan.md F1): the time at the reader's
 * BASE (home, or the away origin), else the card's (the served row already carries the card's value: its named best
 * place's own time, else the served one), else the earliest over the places in the reader's SCOPE (a past window has no
 * card, and its roster-wide earliest would name a place the reader may not be looking at). A D-13 filler with a lent
 * time takes the base's too, else keeps its own. While the base's light loads, the row is blank and carries
 * {@code timePending} so its space can be held: never one minute and then another.
 *
 * <p><b>Display only.</b> The row's {@code time} is a label, read by every surface that prints a window's clock: the
 * pill and its menu, the peek sheet, the drilldown, the callout's header and every-window strip, the map tooltips,
 * {@code TideFitBlock}'s next-fit line and the tide strip's sunrise/sunset labels and "height at" line. ⚠️ That last one
 * pairs the tide station's height (computed at the station's own event time) with this time, which may be some minutes
 * away; it was already paired with a different minute before, so this is no regression, but it is not the station's own
 * minute. Nothing here touches what decides that a window has passed: that stays the served instant.
 *
 * <p>Sixth-class member (e) (architecture-decisions.md, "Backend-heavy"): a lookup over served values and a min over
 * served instants, narrowed by the same scope pool as the verdict tally.
 *
 * @param {object} args
 * @param {Array<object>} args.events the EV list from {@code buildMapEvents}
 * @param {Array<{id: *, name: string}>} args.spots the scope pool ("My area" or "Everywhere")
 * @param {Array<{id: *, name: string, forecastsByDate: ?Map}>} args.locations the map's locations
 * @param {(utc: ?string) => ?string} args.formatTimeUk formats a served instant as UK HH:MM
 * @param {?{light: ?object, pending: boolean}} [args.base] the base light and whether it is still outstanding
 * @returns {Array<object>} the same rows, a solar row's {@code time} replaced where one of the above applies; rows
 *          needing no change are returned as the same objects, and the input list itself when none changes
 */
export function withScopedSolarTimes({
  events, spots, locations, formatTimeUk, base = null,
}) {
  const rows = Array.isArray(events) ? events : [];
  const scoped = scopedLocations(spots, locations);
  return withTimes(rows, (row) => (base?.pending
    ? { time: '', timePending: true }
    : { time: scopedTimeOf(row, scoped, base, formatTimeUk), timePending: false }));
}

/** Each timed solar row given {@code clockOf}'s answer; the input list itself when no row changes. */
function withTimes(rows, clockOf) {
  let changed = false;
  const out = rows.map((row) => {
    if (!isTimedSolarRow(row)) return row;
    const { time, timePending } = clockOf(row);
    if (time === row.time && timePending === Boolean(row.timePending)) return row;
    changed = true;
    return timePending ? { ...row, time, timePending } : { ...omitPending(row), time };
  });
  return changed ? out : rows;
}

/** The row without its pending flag. */
function omitPending(row) {
  const rest = { ...row };
  delete rest.timePending;
  return rest;
}

/** One timed solar row's no-selection clock: see {@link withScopedSolarTimes}. */
function scopedTimeOf(row, scoped, base, formatTimeUk) {
  const atBase = baseTimeFor(base?.light, row.date, row.eventType);
  if (atBase) return atBase;
  // A served row already holds the card's value, and a filler its lent time. A past row has no card: the scope pool's
  // earliest.
  if (row.time && !row.past) return row.time;
  return earliestScopedTime(row, scoped, formatTimeUk) || row.time;
}

/**
 * The Map's window times with a place SELECTED: that place's own, on every solar window (the place on screen is the one
 * to set an alarm by). Its instant is the forecast row's, else its briefing slot's, else the one recovered from its
 * score row ({@code warningInputsFor}); a window it has no instant for keeps the unselected time.
 *
 * <p>A second pass over the unselected rows, so that selecting and closing a place does not remake them: a row whose
 * time does not change is the same object, and with none changed the input list itself is returned.
 *
 * @param {object} args
 * @param {Array<object>} args.events {@link withScopedSolarTimes}' result
 * @param {?{id: *, name: string, forecastsByDate: ?Map}} args.selected the selected place, or null
 * @param {?object} [args.slotIndex] {@code buildSlotIndex}'s result
 * @param {?object} [args.scoreIndex] {@code buildScoreIndex}'s result
 * @param {(utc: ?string) => ?string} args.formatTimeUk formats a served instant as UK HH:MM
 * @returns {Array<object>}
 */
export function withSelectedPlaceTimes({
  events, selected, slotIndex = null, scoreIndex = null, formatTimeUk,
}) {
  if (!selected) return events;
  return withTimes(events, (row) => {
    const time = placeTime({
      place: selected, row, slotIndex, scoreIndex, formatTimeUk,
    }) || row.time;
    return { time, timePending: Boolean(row.timePending) && !time };
  });
}

/** One place's own clock for one window, or null when nothing names its instant. */
function placeTime({
  place, row, slotIndex, scoreIndex, formatTimeUk,
}) {
  const { row: own, eventIso } = warningInputsFor(place, row, slotIndex, scoreIndex);
  const raw = own?.solarEventTime ?? eventIso;
  return raw ? formatTimeUk(raw) : null;
}

/**
 * The map tooltip's event line. With no place selected it is the row's own (the base's). With one selected the row
 * carries THAT place's time, so another hovered place gets its own, or none: never one place's minute under another's
 * name. A row that is no place's clock (a night, a filler without a time) reads the same for every place.
 *
 * @param {object} args
 * @param {object} args.row the active EV row
 * @param {?{name: string}} args.selected the selected place, or null
 * @param {Array<{name: string}>} args.locations the map's locations
 * @param {?object} [args.slotIndex] {@code buildSlotIndex}'s result
 * @param {?object} [args.scoreIndex] {@code buildScoreIndex}'s result
 * @param {(utc: ?string) => ?string} args.formatTimeUk formats a served instant as UK HH:MM
 * @returns {string|function({name: string}): string} the line, or a function of the hovered spot
 */
export function tooltipEventLabel({
  row, selected, locations, slotIndex = null, scoreIndex = null, formatTimeUk,
}) {
  const line = (time) => (time ? `${row.label} ${time}` : row.label);
  if (!selected || !isTimedSolarRow(row)) return line(row.time);
  return (hover) => {
    if (hover.name === selected.name) return line(row.time);
    const place = (Array.isArray(locations) ? locations : []).find((l) => l?.name === hover.name);
    return line(place ? placeTime({
      place, row, slotIndex, scoreIndex, formatTimeUk,
    }) : null);
  };
}
