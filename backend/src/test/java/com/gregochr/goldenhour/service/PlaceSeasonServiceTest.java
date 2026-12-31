package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationSeasonEntity;
import com.gregochr.goldenhour.entity.LocationSeasonId;
import com.gregochr.goldenhour.entity.SeasonEntity;
import com.gregochr.goldenhour.model.PlaceSeason;
import com.gregochr.goldenhour.repository.LocationSeasonRepository;
import com.gregochr.goldenhour.repository.SeasonRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** Checking and writing a place's seasons. */
@ExtendWith(MockitoExtension.class)
class PlaceSeasonServiceTest {

    @Mock
    private SeasonRepository seasons;

    @Mock
    private LocationSeasonRepository links;

    @Mock
    private SeasonCalendar calendar;

    private PlaceSeasonService service;

    @BeforeEach
    void setUp() {
        service = new PlaceSeasonService(seasons, links, calendar);
    }

    private void known(String code, long id) {
        when(seasons.findByCode(code)).thenReturn(Optional.of(SeasonEntity.builder().id(id).code(code).build()));
    }

    private static LocationSeasonEntity link(long season, String note) {
        return new LocationSeasonEntity(new LocationSeasonId(7L, season), note);
    }

    @Test
    @DisplayName("notes are trimmed, blank is none, and 90 characters is allowed")
    void resolves() {
        known("a", 1);
        known("b", 2);
        Map<Long, String> notes = service.resolve(
                List.of(new PlaceSeason("a", "  " + "x".repeat(90) + "  "), new PlaceSeason("b", "  ")));

        Map<Long, String> expected = new HashMap<>();
        expected.put(1L, "x".repeat(90));
        expected.put(2L, null);
        assertThat(notes).isEqualTo(expected);
    }

    @Test
    @DisplayName("an unknown code is refused by name")
    void unknownCode() {
        assertThatThrownBy(() -> service.resolve(List.of(new PlaceSeason("snow", null))))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("Unknown season 'snow'");
    }

    @Test
    @DisplayName("a missing entry or code, a repeat and a long note are refused")
    void otherRefusals() {
        known("a", 1);

        assertThatThrownBy(() -> service.resolve(Arrays.asList((PlaceSeason) null)))
                .hasMessage("Each season needs a code");
        assertThatThrownBy(() -> service.resolve(List.of(new PlaceSeason(" ", null))))
                .hasMessage("Each season needs a code");
        assertThatThrownBy(() -> service.resolve(List.of(new PlaceSeason(null, null))))
                .hasMessage("Each season needs a code");
        assertThatThrownBy(() -> service.resolve(List.of(new PlaceSeason("a", null), new PlaceSeason("a", "n"))))
                .hasMessage("The season 'a' is listed twice");
        assertThatThrownBy(() -> service.resolve(List.of(new PlaceSeason("a", "x".repeat(91)))))
                .hasMessage("The note for 'a' must be at most 90 characters");
    }

    @Test
    @DisplayName("an unchanged set writes nothing")
    void unchanged() {
        when(links.findByLocation(7L)).thenReturn(List.of(link(1, "n")));

        service.replace(7L, Map.of(1L, "n"));

        verify(links, never()).updateNote(7L, 1L, "n");
        verify(links, never()).deleteAll(org.mockito.ArgumentMatchers.anyList());
        verify(links, never()).saveAll(org.mockito.ArgumentMatchers.anyList());
        verifyNoInteractions(calendar);
    }

    @Test
    @DisplayName("a changed note is updated in place, with nothing deleted or inserted")
    void changedNote() {
        when(links.findByLocation(7L)).thenReturn(List.of(link(1, "old")));

        service.replace(7L, Map.of(1L, "new"));

        verify(links).updateNote(7L, 1L, "new");
        verify(links).deleteAll(List.of());
        verify(links).saveAll(List.of());
        verify(calendar).invalidate();
    }

    @Test
    @DisplayName("a swapped season deletes only the old link and inserts only the new one")
    void swapped() {
        LocationSeasonEntity kept = link(1, "n");
        LocationSeasonEntity gone = link(2, null);
        when(links.findByLocation(7L)).thenReturn(List.of(kept, gone));
        ArgumentCaptor<List<LocationSeasonEntity>> saved = ArgumentCaptor.captor();

        service.replace(7L, Map.of(1L, "n", 3L, "m"));

        verify(links).deleteAll(List.of(gone));
        verify(links).saveAll(saved.capture());
        assertThat(saved.getValue()).singleElement().satisfies(row -> {
            assertThat(row.getId()).isEqualTo(new LocationSeasonId(7L, 3L));
            assertThat(row.getNote()).isEqualTo("m");
        });
        verify(links, never()).updateNote(7L, 1L, "n");
        verify(calendar).invalidate();
    }

    @Test
    @DisplayName("an emptied set deletes every link and tells the calendar")
    void emptied() {
        LocationSeasonEntity gone = link(1, "n");
        when(links.findByLocation(7L)).thenReturn(List.of(gone));

        service.replace(7L, Map.of());

        verify(links).deleteAll(List.of(gone));
        verify(calendar).invalidate();
    }
}
