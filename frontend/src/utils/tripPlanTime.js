/**
 * When a plan's update is due to open (plan-a-shoot-plan.md §4), and when the plan ends. Pure: a client derivation
 * licensed in `architecture-decisions.md` ("Backend-heavy"), built on the leave-by the card already shows.
 */

const MINUTE = 60000;
/** Opens this long before the earliest leave-by... */
export const LEAD_BEFORE_LEAVE_MIN = 60;
/** ...and never later than this before the event. */
export const LEAD_BEFORE_EVENT_MIN = 120;
/** With a place still without its overnight forecast, it opens this long before that leave-by anyway. */
export const FALLBACK_BEFORE_LEAVE_MIN = 30;
/** With no leave-by it waits the same half hour past the two hours, so it opens this long before the event anyway. */
export const FALLBACK_BEFORE_EVENT_MIN = 90;

const earliest = (values) => (values.length > 0 ? Math.min(...values) : null);

/**
 * The plan's instants, from its places.
 *
 * <p>The event is the earliest of the places' own event instants. The leave-by is the earliest among places that have one
 * (a departure can fall the evening before); with none, a plan opens two hours before the event once fresh, and an
 * hour and a half before it anyway.
 *
 * @param {Array<{eventMs: ?number, leaveMs: ?number}>} places
 * @returns {?{eventMs: number, nominalMs: number, fallbackMs: number}} null when no event instant is known
 */
export function planInstants(places) {
  const eventMs = earliest(places.map((p) => p.eventMs).filter((v) => v != null));
  if (eventMs == null) return null;
  const leaveMs = earliest(places.map((p) => p.leaveMs).filter((v) => v != null));
  const beforeEvent = eventMs - LEAD_BEFORE_EVENT_MIN * MINUTE;
  const nominalMs = leaveMs == null ? beforeEvent : Math.min(leaveMs - LEAD_BEFORE_LEAVE_MIN * MINUTE, beforeEvent);
  const latest = leaveMs == null
    ? eventMs - FALLBACK_BEFORE_EVENT_MIN * MINUTE : leaveMs - FALLBACK_BEFORE_LEAVE_MIN * MINUTE;
  const fallbackMs = Math.max(nominalMs, latest);
  return { eventMs, nominalMs, fallbackMs };
}

/** Whether every place that can be rated has a forecast newer than the baseline. False until the update is read. */
export function allFresh(update) {
  const available = update?.places.filter((p) => p.state !== 'UNAVAILABLE') ?? [];
  return available.length > 0 && available.every((p) => p.fresh);
}

/**
 * Whether the opening time has come: after the nominal time once every available place is fresh, otherwise from the
 * fallback.
 *
 * @param {?{nominalMs: number, fallbackMs: number}} instants
 * @param {?object} update the served update, or null
 * @param {number} nowMs
 * @returns {boolean}
 */
export function isOpen(instants, update, nowMs) {
  if (!instants || nowMs < instants.nominalMs) return false;
  return allFresh(update) || nowMs >= instants.fallbackMs;
}

/** The nearest five minutes, as "about" is said. */
export function roundToFive(ms) {
  return Math.round(ms / (5 * MINUTE)) * 5 * MINUTE;
}

/**
 * The time to say the update is from: the nominal time while it is still to come, then the fallback, which is the latest it
 * can open.
 *
 * @param {{nominalMs: number, fallbackMs: number}} instants
 * @param {number} nowMs
 * @returns {number} epoch ms, rounded to five minutes
 */
export function openFromMs(instants, nowMs) {
  return roundToFive(nowMs < instants.nominalMs ? instants.nominalMs : instants.fallbackMs);
}
