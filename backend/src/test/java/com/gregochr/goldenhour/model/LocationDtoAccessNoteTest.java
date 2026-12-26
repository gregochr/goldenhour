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

    @Test
    @DisplayName("LocationDto has no component carrying any part of an access note")
    void locationDtoCarriesNoNoteField() {
        assertThat(Arrays.stream(LocationDto.class.getRecordComponents()).map(RecordComponent::getName))
                .isNotEmpty()
                .allSatisfy(name -> assertThat(name.toLowerCase())
                        .doesNotContain("note", "parking", "beforetext", "otherhours", "tidetext", "source",
                                "checked", "access", "statusline"));
    }
}
