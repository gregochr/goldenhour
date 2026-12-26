package com.gregochr.goldenhour.model;

import java.time.Instant;
import java.time.LocalDate;

/**
 * A stored access note as served to an admin.
 *
 * @param locationId     the location it is about
 * @param beforeText     "Before you set off", or null
 * @param parkingText    "Parking", or null
 * @param otherHoursText "Outside those hours", or null
 * @param tideText       "Tide", or null
 * @param source         "Where this came from", or null
 * @param checkedOn      the day PhotoCast last checked it, or null
 * @param statusLine     the server's wording of {@code checkedOn}
 * @param updatedAt      when it was last saved
 */
public record AccessNoteDto(
        Long locationId,
        String beforeText,
        String parkingText,
        String otherHoursText,
        String tideText,
        String source,
        LocalDate checkedOn,
        String statusLine,
        Instant updatedAt) {
}
