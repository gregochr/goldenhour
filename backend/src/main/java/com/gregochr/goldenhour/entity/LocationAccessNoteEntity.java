package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.time.LocalDate;

/**
 * One row of {@code location_access_note} (V243): how to get to a location and what could stop you.
 *
 * <p>Admin only. The key is the location's id, assigned by the writer, and there is deliberately no association to
 * {@link LocationEntity}, so no location read can ever serialise a note (access-notes-plan D1). The database
 * removes the row with its location.
 */
@Entity
@Table(name = "location_access_note")
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class LocationAccessNoteEntity {

    /** The location the note is about; also the primary key. */
    @Id
    @Column(name = "location_id")
    private Long locationId;

    /** "Before you set off": what could spoil the trip. */
    @Column(name = "before_text", length = 600)
    private String beforeText;

    /** "Parking". */
    @Column(name = "parking_text", length = 600)
    private String parkingText;

    /** "Outside those hours". */
    @Column(name = "other_hours_text", length = 600)
    private String otherHoursText;

    /** "Tide". */
    @Column(name = "tide_text", length = 600)
    private String tideText;

    /** "Where this came from": shown only in Operations. */
    @Column(name = "source", length = 200)
    private String source;

    /** The day PhotoCast last checked the note, or null when it has not. */
    @Column(name = "checked_on")
    private LocalDate checkedOn;

    /** When the note was last saved. */
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;
}
