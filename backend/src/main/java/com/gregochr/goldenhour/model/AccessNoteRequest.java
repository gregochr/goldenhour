package com.gregochr.goldenhour.model;

import java.time.LocalDate;

/**
 * The whole access note as an admin writes it; a save replaces every field. Any field may be null or blank.
 *
 * @param beforeText     "Before you set off"
 * @param parkingText    "Parking"
 * @param otherHoursText "Outside those hours"
 * @param tideText       "Tide"
 * @param source         "Where this came from", private to Operations
 * @param checkedOn      the day PhotoCast last checked the note, or null when it has not
 */
public record AccessNoteRequest(
        String beforeText,
        String parkingText,
        String otherHoursText,
        String tideText,
        String source,
        LocalDate checkedOn) {
}
