/**
 * What the card already knows about each of a plan's places (plan-a-shoot-plan.md §4): the leave-by and the directions
 * link are {@link placeGo}'s own, over the card's own drive map, so the page cannot differ from the card. Pure.
 */
import { driveFits, placeGo } from './mapPlaceGo.js';
import { eventInstantOf, lookupForWindow } from './locationSheet.js';
import { leaveByParts, setupMinutesFor } from './leaveBy.js';
import { formatInstantUk, parseUtcInstant } from './conversions.js';

const msOf = (instant) => parseUtcInstant(instant)?.getTime() ?? null;

/** The departure as an instant, from the drive and setup the card's leave-by uses. */
function leaveMsOf(eventIso, driveMinutes, walkMinutes) {
  const setup = setupMinutesFor(walkMinutes);
  if (!leaveByParts(eventIso, driveMinutes, setup)) return null;
  return msOf(eventIso) - (driveMinutes + setup) * 60000;
}

/** The card's own directions for the window, or null for a place no longer on the roster. */
function goOf({ location, plan, scoreIndex, entry, away }) {
  if (!location) return null;
  return placeGo({
    location,
    event: { kind: 'solar', date: plan.date, eventType: plan.type, past: false },
    scoreIndex,
    driveMinutes: entry?.driveMinutes ?? null,
    driveTo: entry?.driveTo ?? null,
    walkMinutes: entry?.walkMinutes ?? null,
    distanceMiles: away ? null : (entry?.distanceMiles ?? null),
  });
}

/** When to leave: the card's departure instant, only where the card would put the drive to this place. */
function departureMs(location, entry, cardEventIso) {
  if (!location || !driveFits(location, entry?.driveTo ?? null)) return null;
  return leaveMsOf(cardEventIso, entry?.driveMinutes ?? null, entry?.walkMinutes ?? null);
}

/** The roster's own event time for the window, which outlives the served window once the event has passed. */
function rosterEventIso(location, plan) {
  const day = location?.forecastsByDate?.get?.(plan.date);
  return (plan.type === 'SUNRISE' ? day?.sunrise : day?.sunset)?.solarEventTime ?? null;
}

/** "Leave by 06:10" where the directions say so, else "Sunrise 08:21". */
function atLabelOf(go, eventIso, type) {
  if (go?.label.startsWith('Leave by')) return go.label;
  if (!eventIso) return null;
  const at = formatInstantUk(eventIso, { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${type === 'SUNRISE' ? 'Sunrise' : 'Sunset'} ${at}`;
}

/**
 * One plan place.
 *
 * @param {object} args
 * @param {number} args.id
 * @param {{date: string, type: 'SUNRISE'|'SUNSET'}} args.plan
 * @param {?object} args.location the roster's record, or undefined once it is gone
 * @param {?object} args.scoreIndex
 * @param {?object} args.slotIndex the briefing slot index, for the event time of a place with no score row
 * @param {?Map} args.reachById the drive map in force (home's, or the away origin's)
 * @param {boolean} args.away whether the origin is away (straight-line miles are home's only)
 * @returns {{id: number, location: ?object, go: ?object, eventMs: ?number, leaveMs: ?number, atLabel: ?string}}
 *          {@code atLabel} is "Leave by 06:10" or "Sunrise 08:21"
 */
export function planPlace({
  id, plan, location, scoreIndex, slotIndex, reachById, away,
}) {
  const score = lookupForWindow(scoreIndex, id, location?.name, plan.date, plan.type);
  const slot = lookupForWindow(slotIndex, id, location?.name, plan.date, plan.type);
  const cardEventIso = eventInstantOf(score, plan.type);
  const eventIso = cardEventIso ?? slot?.eventTime ?? rosterEventIso(location, plan);
  const entry = reachById?.get(id) ?? null;
  const go = goOf({
    location, plan, scoreIndex, entry, away,
  });
  return {
    id,
    location: location ?? null,
    go,
    eventMs: msOf(eventIso),
    leaveMs: departureMs(location, entry, cardEventIso),
    atLabel: atLabelOf(go, eventIso, plan.type),
  };
}

/**
 * Every place of a plan, in the order added.
 *
 * @param {object} plan
 * @param {object} data {@code locations}, {@code scoreIndex}, {@code slotIndex}, {@code reachById} and {@code away}
 * @returns {object[]}
 */
export function planPlaces(plan, { locations, ...rest }) {
  const byId = new Map((locations ?? []).map((l) => [l.id, l]));
  return plan.locationIds.map((id) => planPlace({
    ...rest, id, plan, location: byId.get(id),
  }));
}
