/**
 * The two payload shapes `App`'s `openMapTabFromPlan` hands the Map pane on the `mapTabHandoff` channel
 * (`docs/engineering/shell-app-split-plan.md` §2, A1). Pure: the caller owns the shared nonce counter, the
 * `selectDate` call and every setter, and adds `nonce` as the last key after the door has been read.
 *
 * <p>Every optional field is ABSENT, never `null` or `undefined`, unless the door carried a truthy value (a
 * non-empty array for `focusNames` and `focusPoints`): `MapView` reads absence as "not asked", so a plain door's
 * payload must be exactly what it always was.
 */

/**
 * The payload (without its nonce) for a door pressed from a sheet that is already OVER the map. It is
 * `source: 'map'`, not an absent source (a source-less payload is no longer a handoff), and carries no lens fields,
 * so `MapView` skips the lens/scope/camera block and the landing strip. A night is carried (the aurora banner
 * pressed on the Map itself); no other optional field is.
 *
 * @param {object} door the structured door (`targetType`, `date`, optional `locationName`, `night`)
 * @returns {object} the map-sourced handoff payload, without its `nonce`
 */
export function inPlaceMapHandoff(door) {
  return {
    source: 'map',
    eventType: door.targetType,
    date: door.date,
    locationName: door.locationName ?? null,
    // The aurora banner pressed on the Map tab itself (overlay convergence C4) names a NIGHT:
    // `MapView` follows its row, and still writes no lens, scope or camera.
    ...(door.night ? { night: door.night } : {}),
    ...(door.keepWindow ? { keepWindow: true } : {}),
  };
}

/**
 * The fields a plan door adds only when it asked for them: a window door's camera (`frame`) and `noBestBet`, the overlay-convergence
 * fields (`night`, `focusNames`, `focusPoints`, `filterAction`, `darkSky`), a warning's places (`warnFilter`) and
 * a Coming up weather chip's `topicType`. Empty focus arrays count as not asked, and a truthy `darkSky` is
 * normalised to the literal `true`; every other value is passed through by reference.
 *
 * @param {object} door the structured door
 * @returns {object} an object holding only the fields the door carried, in payload order
 */
export function optionalHandoffFields(door) {
  return {
    // A window door's camera: home and the best place together. ABSENT unless the door asked.
    ...(door.frame ? { frame: door.frame } : {}),
    // This week's line naming an area: no best bet opens on arrival. ABSENT unless the door asked.
    ...(door.noBestBet ? { noBestBet: true } : {}),
    // A place door with no window of its own: the map keeps the window it is on. ABSENT unless the door asked.
    ...(door.keepWindow ? { keepWindow: true } : {}),
    // The overlay-convergence fields (C1, C4). ABSENT, not null, when the door carries none, so a
    // plain door's payload is exactly what it was and `MapView` reads absence as "not asked".
    ...(door.night ? { night: door.night } : {}),
    ...(door.focusNames?.length ? { focusNames: door.focusNames } : {}),
    ...(door.focusPoints?.length ? { focusPoints: door.focusPoints } : {}),
    // Named places that must all be seen: the map relaxes its own filters for them, in memory.
    ...(door.showAll ? { showAll: true } : {}),
    ...(door.filterAction ? { filterAction: door.filterAction } : {}),
    ...(door.darkSky ? { darkSky: true } : {}),
    // A warning's places picked out on the Map (the warning lens, weather-warnings-plan.md section 16.6).
    ...(door.warnFilter ? { warnFilter: door.warnFilter } : {}),
    // The hot-topic chip the Map selects on arrival (a Coming up weather chip's door); ABSENT otherwise.
    ...(door.topicType ? { topicType: door.topicType } : {}),
  };
}

/**
 * The payload (without its nonce) for a door from the Plan onto the map view: the Plan's own lens values (null when
 * the door carries none) plus whatever `optionalHandoffFields` finds.
 *
 * @param {object} door the structured door
 * @returns {object} the plan-sourced handoff payload, without its `nonce`
 */
export function planMapHandoff(door) {
  return {
    source: 'plan',
    eventType: door.targetType,
    date: door.date,
    region: door.region ?? null,
    minRating: door.minRating ?? null,
    limitMinutes: door.limitMinutes ?? null,
    locationName: door.locationName ?? null,
    ...optionalHandoffFields(door),
  };
}
