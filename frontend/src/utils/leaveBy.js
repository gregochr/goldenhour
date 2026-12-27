import { formatInstantUk, parseUtcInstant } from './conversions.js';
import { ukDateStr } from './mapDates.js';

/**
 * When to leave, so the drive and the setup are done before the light is.
 *
 * <h2>A rating is an opinion; a departure time is a plan</h2>
 *
 * <p>Heat-field plan §4.6. The spot card already prints what the drive costs; this turns that
 * number into the one thing a reader can act on without arithmetic — the strip stops being a
 * ranking and becomes a shortlist of alarms. It is the same quantity on the card, the drill-down
 * sheet and the peek, because all three call this one function on the same two fields of the same
 * descriptor: a pure function of identical inputs cannot give two surfaces two answers.
 *
 * <h2>Null is the answer whenever any term is unknown — never a guess</h2>
 *
 * <p>Two of the three terms can be absent and each absence means something different, but both
 * yield the same silence:
 *
 * <ul>
 *   <li><b>No drive time.</b> The normal first-run state for a user with no home postcode, and
 *       plan §2.5's rule: absence means "unknown", never "out of reach". The card omits its reach
 *       line in exactly that case, so a leave-by line derived from a drive nobody measured would
 *       be the one figure on the card with nothing behind it.</li>
 *   <li><b>No event time.</b> Defensive rather than observed, and worth saying which: every live
 *       slot carries one — {@code solarEventTime} has been a {@code BriefingSlot} component since
 *       the first briefing commit, and {@code BriefingSlotBuilder} returns <em>null</em> rather
 *       than a slot it could not time — so this guards a payload shape nobody has seen, not one
 *       the schema used to emit. {@code parseUtcInstant} answers null for an absent or
 *       unparseable instant, and {@code departure} returns null the moment it does — the subtraction
 *       and {@code formatInstantUk} are never reached with a bad value.</li>
 * </ul>
 *
 * <h2>The event time is the SPOT's, not the window's</h2>
 *
 * <p>{@code buildWindowSpots} carries each slot's own {@code solarEventTime}, and that is what the
 * callers pass. Sunrise on this roster spans tens of minutes across the country, and the leave-by
 * line is advice to one person driving to one place — the window header's single time is chosen
 * for determinism across a region set ({@code BriefingEventSummary.earliestEventTime}), which is
 * the right answer to a different question. The since-deleted {@code solarEventTimes.js} recorded the same
 * distinction for the run dialog.
 *
 * <h2>London, and the wrap that follows from it</h2>
 *
 * <p>The result is formatted on {@code Europe/London} by {@code formatInstantUk}, which is
 * the calendar and clock every other time on this screen is stated in. That matters most exactly
 * where the arithmetic crosses midnight: a 04:40 BST sunrise is 03:40 UTC, and a 3h45 drive leaves
 * at 23:35 <em>UTC on the previous day</em> — which is <b>00:35</b> on the reader's clock. Doing
 * the subtraction and then printing the UTC digits would put a leave time an hour out and on the
 * wrong side of midnight, which is the whole reason this delegates rather than formatting itself.
 *
 * <h2>The day, and what a card line does not say</h2>
 *
 * <p><b>This function answers the time alone.</b> A departure can fall on the evening before the light: a long drive
 * to an early sunrise, more so with a long walk allowed for (a 04:30 sunrise, 90 minutes' driving and a 180-minute
 * walk leave at 23:50). So a surface that prints a departure reads {@link leaveByParts}, through
 * {@code departureWithDay}, and shows the day word when it differs from the event's.
 *
 * <p><b>No mention of the allowance on these lines.</b> A reader checking the arithmetic against the
 * card's own figures (event time minus drive) lands the allowance after this answer, and the card
 * line does not name the difference. That is the design's own line ({@code ↰ leave 03:50}, bundle §3).
 * The one place that says why is the place card's go button, and only where a recorded walk made the
 * allowance longer than {@link SETUP_MINUTES} ({@code mapPlaceGo.js}; parking-spots-plan).
 */

/**
 * Minutes to park, walk in and set up, before the light matters.
 *
 * <p>The floor of the allowance ({@link setupMinutesFor}), per plan §3: what a place with a short walk,
 * or none recorded, gets. A client constant — nothing on the backend knows it, and the drive time it is
 * added to is per-user data that never rides the shared briefing payload. Making it a user setting is
 * deferred with {@code GLANCE} (§9.5).
 */
export const SETUP_MINUTES = 20;

/** Minutes to set up, on top of a recorded walk. */
const SETUP_AFTER_WALK_MINUTES = 10;

/**
 * The minutes to allow between parking and being ready: the walk from the drive point plus time to set up,
 * never less than {@link SETUP_MINUTES}. So a walk of up to ten minutes changes nothing
 * (parking-spots-plan.md "Leave by"; a client derivation licensed in `architecture-decisions.md`).
 *
 * @param {?number} walkMinutes the walk that goes with the drive minutes; null or non-finite when none is recorded
 * @returns {number} the allowance in minutes
 */
export function setupMinutesFor(walkMinutes) {
  if (!Number.isFinite(walkMinutes)) return SETUP_MINUTES;
  return Math.max(SETUP_MINUTES, walkMinutes + SETUP_AFTER_WALK_MINUTES);
}

/**
 * The allowance a caller passed. There is no default on purpose: a caller that forgets it would otherwise
 * print a time that ignores the walk, so it throws under test; a reader gets the usual twenty minutes.
 */
function givenSetup(setupMinutes) {
  if (Number.isFinite(setupMinutes)) return setupMinutes;
  if (import.meta.env.MODE === 'test') throw new Error('leaveBy: setupMinutes is required (setupMinutesFor(walk))');
  return SETUP_MINUTES;
}

/**
 * The time to leave for a spot, on the UK clock, or null when it cannot be known.
 *
 * @param {string|Date|null} eventTimeUtc the slot's own {@code solarEventTime} — a bare UTC
 *        instant as the backend serialises {@code LocalDateTime}, a {@code Z}-suffixed one, or a
 *        {@code Date}. Absent or unparseable yields null.
 * @param {?number} driveMinutes this user's drive time to the spot. Null, absent, non-numeric or
 *        negative yields null — an unmeasured or impossible drive is not a departure time. It comes
 *        from {@code spot.driveMinutes}, which has exactly one producer (the reach join in
 *        {@code buildWindowSpots}) and is the same field the card's reach line prints — so P7's
 *        origin move reaches this line for free <em>if</em> it overwrites that value, and silently
 *        misses it if it adds {@code localDriveMinutes} beside it. It overwrites: P7 swaps the
 *        whole reach map at the provider ({@code planOrigin.originReachMap}), so the reach line
 *        and the leave line read one journey by construction.
 * @param {number} setupMinutes minutes to allow on arrival, from {@link setupMinutesFor}
 * @returns {?string} `HH:mm` on {@code Europe/London}, or null
 */
export function leaveBy(eventTimeUtc, driveMinutes, setupMinutes) {
  const moment = departure(eventTimeUtc, driveMinutes, givenSetup(setupMinutes));
  return moment ? formatInstantUk(moment.leave, HH_MM) : null;
}

/** The one field set both renderings ask `Intl` for. */
const HH_MM = { hour: '2-digit', minute: '2-digit' };

/**
 * The event instant and the departure instant, or null when either term is unknown.
 *
 * <p>Both exported functions read this, so the arithmetic exists once. That matters more than the
 * three lines it saves: {@link leaveBy} and {@link leaveByParts} print the same departure on two
 * surfaces of the same screen, and a second subtraction would be a second chance to answer
 * differently. {@code leaveByParts}' own test pins the two against each other across a table that
 * includes a wrap, so the sharing is proven rather than asserted.
 *
 * @param {string|Date|null} eventTimeUtc the slot's own event instant
 * @param {?number} driveMinutes          this user's drive to the spot
 * @param {number} setupMinutes           minutes to allow on arrival
 * @returns {?{event: Date, leave: Date}} the pair, or null
 */
function departure(eventTimeUtc, driveMinutes, setupMinutes) {
  // Finite AND non-negative. A negative drive cannot come from `GET /api/user/settings/reach`, but
  // the descriptor this reads is joined from a payload rather than computed here, and "leave AFTER
  // the sun is up" is the one wrong answer that would look like a real one.
  if (!Number.isFinite(driveMinutes) || driveMinutes < 0) return null;
  const event = parseUtcInstant(eventTimeUtc);
  if (!event) return null;
  return { event, leave: new Date(event.getTime() - (driveMinutes + setupMinutes) * 60000) };
}

/**
 * When you arrive: the event instant minus the setup buffer, on the UK clock.
 *
 * @param {string|Date|null} eventTimeUtc the slot's own {@code solarEventTime}
 * @param {number} setupMinutes minutes allowed on arrival, from {@link setupMinutesFor}
 * @returns {?string} `HH:mm` on {@code Europe/London}, or null for an absent or unparseable event
 */
export function arrivalTime(eventTimeUtc, setupMinutes) {
  const setup = givenSetup(setupMinutes);
  const event = parseUtcInstant(eventTimeUtc);
  if (!event) return null;
  return formatInstantUk(new Date(event.getTime() - setup * 60000), HH_MM);
}

/**
 * The departure, with the UK day it falls on — for the one surface that can outrun the ceiling
 * {@link leaveBy}'s bare {@code HH:mm} rests on.
 *
 * <h2>Why this exists, and the exact condition that called it into being</h2>
 *
 * <p>{@link leaveBy} answers a bare clock time, and a departure can be on another day than the light: a matrix or
 * reach drive covers the whole roster, so hours of driving (and now a long walk) before a 04:2x sunrise land on the
 * previous evening. Every surface that prints a departure therefore reads this.
 *
 * <p>So the day is <b>derived, never assumed</b>: this returns the departure's own UK date beside
 * the clock time and lets the caller compare it with the event's. Nothing is conditioned on a
 * measured ceiling, because a ceiling that has already moved twice is not a thing to condition on.
 *
 * <h2>Two dates rather than one flag</h2>
 *
 * <p>{@code sameDay} is what a renderer branches on; {@code date} is what it needs to <em>name</em>
 * the day, and the caller has the vocabulary for that ({@code Today}/{@code Tomorrow}/{@code Sat})
 * while this module has none. Both are read on {@code Europe/London}, the calendar the clock time
 * beside them is already formatted on — comparing a London clock against a browser-local date is
 * how a card ends up naming the wrong side of midnight, which is the whole failure this prevents.
 *
 * @param {string|Date|null} eventTimeUtc the slot's own {@code solarEventTime}
 * @param {?number} driveMinutes          this user's drive to the spot; see {@link leaveBy}
 * @param {number} setupMinutes           minutes to allow on arrival, from {@link setupMinutesFor}
 * @returns {?{time: string, date: string, sameDay: boolean}} the departure's UK clock time, the UK
 *          date it falls on, and whether that is the event's own date — or null on the same terms
 *          {@link leaveBy} answers null
 */
export function leaveByParts(eventTimeUtc, driveMinutes, setupMinutes) {
  const moment = departure(eventTimeUtc, driveMinutes, givenSetup(setupMinutes));
  if (!moment) return null;
  const date = ukDateStr(moment.leave);
  return { time: formatInstantUk(moment.leave, HH_MM), date, sameDay: date === ukDateStr(moment.event) };
}
