package com.gregochr.goldenhour.model;

import java.time.Instant;
import java.util.List;

/**
 * Body of {@code GET /api/nights}: one entry per night in the horizon, personal to the reader.
 *
 * @param currentNightEndsAt the instant the current night stops being the current one
 * @param nights             the nights, ascending: the running night first while it is before dawn, then the UK
 *                           civil today and the next three
 */
public record NightsResponse(Instant currentNightEndsAt, List<NightSummary> nights) {
}
