package com.gregochr.goldenhour.model;

import java.time.Instant;

/**
 * One recorded {@code SKIPPED_STABILITY} disposition of a slot.
 *
 * @param at        when the disposition was recorded
 * @param daysAhead days from that day to the slot's date, or null when not recorded
 */
public record StabilitySkip(Instant at, Integer daysAhead) {
}
