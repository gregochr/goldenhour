package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationAccessNoteEntity;
import com.gregochr.goldenhour.model.AccessNoteDto;
import com.gregochr.goldenhour.model.AccessNoteRequest;
import com.gregochr.goldenhour.repository.LocationAccessNoteRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.NoSuchElementException;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link LocationAccessNoteService}: trimming, limits, the status line and the UK-date rule.
 */
@ExtendWith(MockitoExtension.class)
class LocationAccessNoteServiceTest {

    /** 23:30 UTC on 14 March: still the 14th in the UK (no BST yet). */
    private static final Instant NOW = Instant.parse("2027-03-14T23:30:00Z");

    @Mock
    private LocationAccessNoteRepository noteRepository;

    @Mock
    private LocationRepository locationRepository;

    private LocationAccessNoteService service;

    @BeforeEach
    void setUp() {
        service = serviceAt(NOW);
    }

    private LocationAccessNoteService serviceAt(Instant now) {
        return new LocationAccessNoteService(noteRepository, locationRepository,
                Clock.fixed(now, ZoneOffset.UTC));
    }

    private void locationExists() {
        when(locationRepository.existsById(7L)).thenReturn(true);
    }

    private void echoSave() {
        when(noteRepository.save(org.mockito.ArgumentMatchers.any(LocationAccessNoteEntity.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));
    }

    private static AccessNoteRequest parking(String text) {
        return new AccessNoteRequest(null, text, null, null, null, null);
    }

    @Test
    @DisplayName("save trims every field, stores blanks as null and stamps the time")
    void save_trimsAndNullsBlanks() {
        locationExists();
        echoSave();

        AccessNoteDto stored = service.save(7L, new AccessNoteRequest("  Locked overnight.\n", "   ", "",
                " High water suits the old fence. ", "  A visit ", null));

        ArgumentCaptor<LocationAccessNoteEntity> saved = ArgumentCaptor.forClass(LocationAccessNoteEntity.class);
        verify(noteRepository).save(saved.capture());
        assertThat(saved.getValue().getLocationId()).isEqualTo(7L);
        assertThat(saved.getValue().getBeforeText()).isEqualTo("Locked overnight.");
        assertThat(saved.getValue().getParkingText()).isNull();
        assertThat(saved.getValue().getOtherHoursText()).isNull();
        assertThat(saved.getValue().getTideText()).isEqualTo("High water suits the old fence.");
        assertThat(saved.getValue().getSource()).isEqualTo("A visit");
        assertThat(saved.getValue().getUpdatedAt()).isEqualTo(NOW);
        assertThat(stored.statusLine()).isEqualTo("Not checked by PhotoCast yet");
        assertThat(stored.checkedOn()).isNull();
    }

    @ParameterizedTest
    @CsvSource({
        "beforeText, Before you set off, 600",
        "parkingText, Parking, 600",
        "otherHoursText, Outside those hours, 600",
        "tideText, Tide, 600",
        "source, Where this came from, 200",
    })
    @DisplayName("each field is accepted at its limit (after trimming) and refused one over, naming the field")
    void save_limits(String field, String label, int limit) {
        locationExists();
        echoSave();
        String atLimit = "a".repeat(limit);

        AccessNoteDto stored = service.save(7L, request(field, "  " + atLimit + "  "));

        assertThat(valueOf(stored, field)).isEqualTo(atLimit);
        assertThatThrownBy(() -> service.save(7L, request(field, atLimit + "a")))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage(label + " must be " + limit + " characters or fewer");
    }

    /** A request with one field set, plus a parking line so the source case still has a section. */
    private static AccessNoteRequest request(String field, String text) {
        return new AccessNoteRequest(
                "beforeText".equals(field) ? text : null,
                "parkingText".equals(field) ? text : "source".equals(field) ? "Park here." : null,
                "otherHoursText".equals(field) ? text : null,
                "tideText".equals(field) ? text : null,
                "source".equals(field) ? text : null,
                null);
    }

    private static String valueOf(AccessNoteDto dto, String field) {
        return switch (field) {
            case "beforeText" -> dto.beforeText();
            case "parkingText" -> dto.parkingText();
            case "otherHoursText" -> dto.otherHoursText();
            case "tideText" -> dto.tideText();
            default -> dto.source();
        };
    }

    @Test
    @DisplayName("a note with no section filled is refused, even with a source and a date")
    void save_noSection_refused() {
        locationExists();

        assertThatThrownBy(() -> service.save(7L,
                new AccessNoteRequest(" ", null, "", "\n", "A visit", LocalDate.of(2027, 3, 1))))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Fill in at least one of Before you set off, Parking, Outside those hours or Tide");
        verifyNoInteractions(noteRepository);
    }

    @Test
    @DisplayName("checkedOn may be today in the UK and is refused for tomorrow, across the UK midnight")
    void save_checkedOnAgainstUkToday() {
        locationExists();
        echoSave();
        // 23:30 UTC on 30 June is 00:30 on 1 July in the UK.
        LocationAccessNoteService summer = serviceAt(Instant.parse("2027-06-30T23:30:00Z"));

        AccessNoteDto today = summer.save(7L,
                new AccessNoteRequest(null, "Park here.", null, null, null, LocalDate.of(2027, 7, 1)));

        assertThat(today.statusLine()).isEqualTo("Checked by PhotoCast, 1 July 2027");
        assertThatThrownBy(() -> summer.save(7L,
                new AccessNoteRequest(null, "Park here.", null, null, null, LocalDate.of(2027, 7, 2))))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Checked on cannot be in the future");
    }

    @Test
    @DisplayName("find returns the stored note with the server's status line, and empty when there is none")
    void find_returnsNoteOrEmpty() {
        locationExists();
        when(noteRepository.findById(7L)).thenReturn(Optional.of(new LocationAccessNoteEntity(
                7L, null, "Park here.", null, null, null, LocalDate.of(2027, 3, 14), NOW)))
                .thenReturn(Optional.empty());

        assertThat(service.find(7L)).hasValueSatisfying(note -> {
            assertThat(note.parkingText()).isEqualTo("Park here.");
            assertThat(note.statusLine()).isEqualTo("Checked by PhotoCast, 14 March 2027");
        });
        assertThat(service.find(7L)).isEmpty();
    }

    @Test
    @DisplayName("delete removes the row for the location")
    void delete_removes() {
        locationExists();

        service.delete(7L);

        verify(noteRepository).deleteById(7L);
    }

    @Test
    @DisplayName("an unknown location is refused by find, save and delete and the notes are never touched")
    void unknownLocation_allThreeRefused() {
        when(locationRepository.existsById(8L)).thenReturn(false);

        assertThatThrownBy(() -> service.find(8L)).isInstanceOf(NoSuchElementException.class)
                .hasMessage("No location with id 8");
        assertThatThrownBy(() -> service.save(8L, parking("Park here.")))
                .isInstanceOf(NoSuchElementException.class);
        assertThatThrownBy(() -> service.delete(8L)).isInstanceOf(NoSuchElementException.class);
        verifyNoInteractions(noteRepository);
    }
}
