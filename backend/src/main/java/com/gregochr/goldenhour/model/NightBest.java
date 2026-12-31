package com.gregochr.goldenhour.model;

/**
 * The best place of a night.
 *
 * @param locationId the location
 * @param name       its name
 * @param rating     its rating, 1-5
 */
public record NightBest(Long locationId, String name, int rating) {
}
