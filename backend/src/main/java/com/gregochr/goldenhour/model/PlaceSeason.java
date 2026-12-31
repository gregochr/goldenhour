package com.gregochr.goldenhour.model;

/**
 * A season a place has, as served on a location and sent on an add or update.
 *
 * @param code the season's code
 * @param note an optional note about it at this place, or null
 */
public record PlaceSeason(String code, String note) {
}
