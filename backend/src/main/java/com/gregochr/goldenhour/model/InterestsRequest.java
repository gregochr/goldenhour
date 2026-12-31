package com.gregochr.goldenhour.model;

import jakarta.validation.constraints.NotNull;

/**
 * Request body for saving the caller's interests (night-nav plan Contract 3). Both are required: a body
 * that omits either is refused with 400 rather than read as false, which would switch night sky events
 * off for a caller who never mentioned them.
 *
 * @param nightSkyEvents whether they want night sky events
 * @param darkSkyNights  whether they want dark sky nights
 */
public record InterestsRequest(@NotNull Boolean nightSkyEvents, @NotNull Boolean darkSkyNights) {
}
