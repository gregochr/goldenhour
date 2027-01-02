package com.gregochr.goldenhour.service.nights;

import java.time.Instant;

/**
 * One place's rating for a night.
 *
 * @param stars        1-5
 * @param triaged      true for a weather-triage (overcast) row: examined, but not a rating for the verdict
 * @param runTimestamp when the stored run was made, or null for a live or dark-sky rating
 */
record NightRating(int stars, boolean triaged, Instant runTimestamp) {
}
