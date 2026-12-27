package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * One location's reach for one caller — how far away it is, and how long it takes to get there.
 *
 * <p><b>This is the per-user half of a two-contract join, and it must never ride
 * {@code /api/briefing}.</b> That path is ETag-revalidated, which requires
 * {@code Cache-Control: private, no-cache} and therefore persists the body to a browser HTTP cache
 * JavaScript cannot evict on logout. {@code HttpCachingConfig} keeps {@code /api/user/settings*}
 * out of the revalidatable set for exactly that reason. Shared window content comes from the
 * briefing; reach comes from here; the client joins them on {@code locationId}.
 *
 * <p><b>Both figures are independently nullable, and neither absence alone means "out of reach".</b> A
 * lens is not a gate when it has no data: a location with no drive time is <em>unknown</em>, so it
 * passes every tier and simply renders without its drive line. The one exception is {@code driveStatus}
 * {@code UNROUTABLE}: ORS was asked after the location last moved and had no route, which is a
 * confirmed omission and not an unknown. Emptying the page instead would make
 * the control look broken to the one user who most needs it to be honest — the first-run user, who
 * has no home postcode at all. That is the normal starting state, not a failure.
 *
 * @param locationId    the location this describes; the join key, and never null
 * @param driveMinutes  driving time from the caller's home, or null when none is stored for this
 *                      location — which is every location until drive times are first calculated
 * @param distanceMiles straight-line distance from the caller's home, rounded to whole miles to
 *                      match the spot card that renders it, or null when no home postcode is saved
 * @param driveStatus   whether the drive is measured, not measured yet, or confirmed to have no route
 *                      ({@link DriveStatus}); a finite reach tier drops UNROUTABLE and keeps PENDING.
 *                      Never null: a caller with no stamp reads PENDING for every unmeasured location
 * @param driveTo       the location's drive point name (e.g. "Glenridding") when drive times are routed to a
 *                      point other than the pin, so the drive line can say where the minutes are to; omitted when
 *                      the location has none (reach-scoped-card-plan R1c). The same for every reader, so it adds
 *                      nothing personal to the payload
 * @param walkMinutes   the walk from the drive point to the place in minutes (parking-spots-plan); omitted unless
 *                      {@code driveMinutes} were measured to a drive point that has a recorded walk. Role-free
 */
public record ReachEntry(
        Long locationId,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer driveMinutes,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer distanceMiles,
        DriveStatus driveStatus,
        @JsonInclude(JsonInclude.Include.NON_NULL) String driveTo,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer walkMinutes) {

    /**
     * An entry with no drive point: {@code driveTo} reads as absent.
     *
     * @param locationId    the location this describes
     * @param driveMinutes  driving time from the caller's home, or null
     * @param distanceMiles straight-line distance from the caller's home, or null
     * @param driveStatus   whether the drive is measured, not measured yet, or confirmed to have no route
     */
    public ReachEntry(Long locationId, Integer driveMinutes, Integer distanceMiles, DriveStatus driveStatus) {
        this(locationId, driveMinutes, distanceMiles, driveStatus, null, null);
    }

    /**
     * An entry with no recorded walk: {@code walkMinutes} reads as absent.
     *
     * @param locationId    the location this describes
     * @param driveMinutes  driving time from the caller's home, or null
     * @param distanceMiles straight-line distance from the caller's home, or null
     * @param driveStatus   whether the drive is measured, not measured yet, or confirmed to have no route
     * @param driveTo       the drive point name, or null
     */
    public ReachEntry(Long locationId, Integer driveMinutes, Integer distanceMiles, DriveStatus driveStatus,
            String driveTo) {
        this(locationId, driveMinutes, distanceMiles, driveStatus, driveTo, null);
    }
}
