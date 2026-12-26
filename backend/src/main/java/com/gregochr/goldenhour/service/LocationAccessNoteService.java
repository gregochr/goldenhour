package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationAccessNoteEntity;
import com.gregochr.goldenhour.model.AccessNoteDto;
import com.gregochr.goldenhour.model.AccessNoteRequest;
import com.gregochr.goldenhour.repository.LocationAccessNoteRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.Locale;
import java.util.NoSuchElementException;
import java.util.Optional;
import java.util.stream.Stream;

/**
 * The access note of a location: how to get there and what could stop you (access-notes-plan). Admin only; no
 * other payload carries a note.
 *
 * <p>Note text is never logged.
 */
@Service
public class LocationAccessNoteService {

    private static final Logger LOG = LoggerFactory.getLogger(LocationAccessNoteService.class);

    /** The most characters one section may hold (the column width). */
    static final int SECTION_LIMIT = 600;

    /** The most characters the private source may hold. */
    static final int SOURCE_LIMIT = 200;

    private static final DateTimeFormatter CHECKED_ON = DateTimeFormatter.ofPattern("d MMMM yyyy", Locale.UK);

    private final LocationAccessNoteRepository noteRepository;
    private final LocationRepository locationRepository;
    private final Clock clock;

    /**
     * Constructs the service.
     *
     * @param noteRepository     the access notes
     * @param locationRepository the locations, to check the location exists
     * @param clock              the clock "today" and the save time are read from
     */
    public LocationAccessNoteService(LocationAccessNoteRepository noteRepository,
            LocationRepository locationRepository, Clock clock) {
        this.noteRepository = noteRepository;
        this.locationRepository = locationRepository;
        this.clock = clock;
    }

    /**
     * Reads one location's note.
     *
     * @param locationId the location's primary key
     * @return the note, or empty when there is none
     * @throws NoSuchElementException if there is no such location (HTTP 404)
     */
    @Transactional(readOnly = true)
    public Optional<AccessNoteDto> find(Long locationId) {
        requireLocation(locationId);
        return noteRepository.findById(locationId).map(LocationAccessNoteService::toDto);
    }

    /**
     * Creates or replaces the whole note. Text is trimmed and a blank field is stored as null. Last write wins.
     *
     * @param locationId the location's primary key
     * @param request    the note
     * @return the note as stored
     * @throws NoSuchElementException   if there is no such location (HTTP 404)
     * @throws IllegalArgumentException if a field is over its limit, every section is blank, or {@code checkedOn}
     *                                  is after today (HTTP 400, the message naming the field)
     */
    @Transactional
    public AccessNoteDto save(Long locationId, AccessNoteRequest request) {
        requireLocation(locationId);
        String before = clean(request.beforeText(), "Before you set off", SECTION_LIMIT);
        String parking = clean(request.parkingText(), "Parking", SECTION_LIMIT);
        String otherHours = clean(request.otherHoursText(), "Outside those hours", SECTION_LIMIT);
        String tide = clean(request.tideText(), "Tide", SECTION_LIMIT);
        String source = clean(request.source(), "Where this came from", SOURCE_LIMIT);
        if (Stream.of(before, parking, otherHours, tide).allMatch(text -> text == null)) {
            throw new IllegalArgumentException(
                    "Fill in at least one of Before you set off, Parking, Outside those hours or Tide");
        }
        LocalDate checkedOn = request.checkedOn();
        if (checkedOn != null && checkedOn.isAfter(ForecastHorizon.today(clock))) {
            throw new IllegalArgumentException("Checked on cannot be in the future");
        }
        LocationAccessNoteEntity stored = noteRepository.save(new LocationAccessNoteEntity(
                locationId, before, parking, otherHours, tide, source, checkedOn, clock.instant()));
        LOG.info("Access note saved for location {}", locationId);
        return toDto(stored);
    }

    /**
     * Removes the note; removing one that is not there does nothing.
     *
     * @param locationId the location's primary key
     * @throws NoSuchElementException if there is no such location (HTTP 404)
     */
    @Transactional
    public void delete(Long locationId) {
        requireLocation(locationId);
        noteRepository.deleteById(locationId);
        LOG.info("Access note removed for location {}", locationId);
    }

    private void requireLocation(Long locationId) {
        if (!locationRepository.existsById(locationId)) {
            throw new NoSuchElementException("No location with id " + locationId);
        }
    }

    private static String clean(String value, String field, int limit) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String text = value.strip();
        if (text.length() > limit) {
            throw new IllegalArgumentException(field + " must be " + limit + " characters or fewer");
        }
        return text;
    }

    private static String statusLine(LocalDate checkedOn) {
        return checkedOn == null
                ? "Not checked by PhotoCast yet"
                : "Checked by PhotoCast, " + CHECKED_ON.format(checkedOn);
    }

    private static AccessNoteDto toDto(LocationAccessNoteEntity note) {
        return new AccessNoteDto(note.getLocationId(), note.getBeforeText(), note.getParkingText(),
                note.getOtherHoursText(), note.getTideText(), note.getSource(), note.getCheckedOn(),
                statusLine(note.getCheckedOn()), note.getUpdatedAt());
    }
}
