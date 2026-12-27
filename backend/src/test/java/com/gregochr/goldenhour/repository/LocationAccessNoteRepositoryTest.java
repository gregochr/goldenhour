package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.LocationAccessNoteEntity;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;

import java.time.Instant;
import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The assigned-id mapping of {@link LocationAccessNoteEntity}: saving over a location's note replaces it.
 */
@DataJpaTest
class LocationAccessNoteRepositoryTest {

    @Autowired
    private LocationAccessNoteRepository repository;

    @Test
    @DisplayName("a second save for one location replaces the whole row, nulls included")
    void secondSaveReplaces() {
        repository.saveAndFlush(new LocationAccessNoteEntity(7L, "Before.", "Parking.", null, null, "A visit",
                LocalDate.of(2027, 3, 14), Instant.parse("2027-03-14T09:00:00Z")));

        repository.saveAndFlush(new LocationAccessNoteEntity(7L, null, "New parking.", null, "Tide.", null, null,
                Instant.parse("2027-03-15T09:00:00Z")));

        assertThat(repository.count()).isEqualTo(1);
        LocationAccessNoteEntity stored = repository.findById(7L).orElseThrow();
        assertThat(stored.getBeforeText()).isNull();
        assertThat(stored.getParkingText()).isEqualTo("New parking.");
        assertThat(stored.getTideText()).isEqualTo("Tide.");
        assertThat(stored.getCheckedOn()).isNull();
        assertThat(stored.getUpdatedAt()).isEqualTo(Instant.parse("2027-03-15T09:00:00Z"));
    }
}
