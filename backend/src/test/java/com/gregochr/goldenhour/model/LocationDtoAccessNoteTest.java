package com.gregochr.goldenhour.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.RecordComponent;
import java.util.Arrays;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Access notes are admin only (access-notes-plan D1): the public location payload must not grow a note field.
 */
class LocationDtoAccessNoteTest {

    private static final String OTHER_PLACES_TO_PARK = "parkingSpots";

    @Test
    @DisplayName("LocationDto has no component carrying any part of an access note")
    void locationDtoCarriesNoNoteField() {
        assertThat(Arrays.stream(LocationDto.class.getRecordComponents()).map(RecordComponent::getName))
                .contains(OTHER_PLACES_TO_PARK)
                // The one exemption, by exact name: the other places to park are public by design
                // (parking-spots-plan.md). Their own shape is pinned below, so no note text can ride on them.
                .filteredOn(name -> !name.equals(OTHER_PLACES_TO_PARK))
                .allSatisfy(name -> assertThat(name.toLowerCase())
                        .doesNotContain("note", "parking", "beforetext", "otherhours", "tidetext", "source",
                                "checked", "access", "statusline"));
    }

    @Test
    @DisplayName("A public parking spot is exactly these five fields, so a new one has to be decided on here")
    void parkingSpotCarriesExactlyTheseFields() {
        assertThat(Arrays.stream(ParkingSpot.class.getRecordComponents()).map(RecordComponent::getName))
                .containsExactly("name", "lat", "lon", "whenToUse", "walkMinutes");
    }
}
