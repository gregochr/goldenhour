/**
 * The two payload shapes `App`'s `openMapTabFromPlan` hands the Map pane on the `mapTabHandoff` channel
 * (`docs/engineering/shell-app-split-plan.md` §2, A1). Pure: the caller owns the shared nonce counter, the
 * `selectDate` call and every setter, and passes the nonce it just drew.
 *
 * <p>Every optional field is ABSENT, never `null` or `undefined`, unless the door carried it: `MapView` reads
 * absence as "not asked", so a plain door's payload must be exactly what it always was.
 */

/**
 * The payload for a door pressed from a sheet that is already OVER the map. It is `source: 'map'`, not an absent
 * source (a source-less payload is no longer a handoff), and carries no lens fields, so `MapView` skips the
 * lens/scope/camera block and the landing strip. A night is carried (the aurora banner pressed on the Map itself).
 *
 * @param {object} door the structured door (`targetType`, `date`, optional `locationName`, `night`)
 * @param {number} nonce the handoff counter value drawn for this payload
 * @returns {object} the map-sourced handoff payload
 */
export function inPlaceMapHandoff(door, nonce) {
  return {
    source: 'map',
    eventType: door.targetType,
    date: door.date,
    locationName: door.locationName ?? null,
    ...(door.night ? { night: door.night } : {}),
    nonce,
  };
}

/**
 * The fields a plan door adds only when it asked for them: a window door's camera (`frame`), the overlay-convergence
 * fields (`night`, `focusNames`, `focusPoints`, `filterAction`, `darkSky`), a warning's places (`warnFilter`) and
 * a Coming up weather chip's `topicType`. Empty focus arrays count as not asked.
 *
 * @param {object} door the structured door
 * @returns {object} an object holding only the fields the door carried, in payload order
 */
export function optionalHandoffFields(door) {
  return {
    ...(door.frame ? { frame: door.frame } : {}),
    ...(door.night ? { night: door.night } : {}),
    ...(door.focusNames?.length ? { focusNames: door.focusNames } : {}),
    ...(door.focusPoints?.length ? { focusPoints: door.focusPoints } : {}),
    ...(door.filterAction ? { filterAction: door.filterAction } : {}),
    ...(door.darkSky ? { darkSky: true } : {}),
    ...(door.warnFilter ? { warnFilter: door.warnFilter } : {}),
    ...(door.topicType ? { topicType: door.topicType } : {}),
  };
}

/**
 * The payload for a door from the Plan tab onto the Map tab: the Plan's own lens values (null when the door
 * carries none) plus whatever `optionalHandoffFields` finds, with the nonce last.
 *
 * @param {object} door the structured door
 * @param {number} nonce the handoff counter value drawn for this payload
 * @returns {object} the plan-sourced handoff payload
 */
export function planMapHandoff(door, nonce) {
  return {
    source: 'plan',
    eventType: door.targetType,
    date: door.date,
    region: door.region ?? null,
    minRating: door.minRating ?? null,
    limitMinutes: door.limitMinutes ?? null,
    locationName: door.locationName ?? null,
    ...optionalHandoffFields(door),
    nonce,
  };
}
