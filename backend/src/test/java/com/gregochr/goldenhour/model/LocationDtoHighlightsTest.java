package com.gregochr.goldenhour.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** {@link LocationDto#withoutHighlights()}. Places and seasons are invented. */
class LocationDtoHighlightsTest {

    private static final List<PlaceSeason> SEASONS = List.of(new PlaceSeason("MOSSFORTNIGHT", "North gate"));

    private static LocationDto place(String knownFor, List<PlaceSeason> seasons) {
        return LocationDto.builder().id(7L).name("Example Wood").lat(54.5).overlooksWater(true)
                .knownFor(knownFor).seasons(seasons).build();
    }

    @Test
    @DisplayName("removes both, flags the place and keeps every other field")
    void stripsBoth() {
        LocationDto locked = place("Old oaks", SEASONS).withoutHighlights();

        assertThat(locked).isEqualTo(LocationDto.builder().id(7L).name("Example Wood").lat(54.5)
                .overlooksWater(true).seasons(List.of()).highlightsLocked(true).build());
    }

    @Test
    @DisplayName("words alone or seasons alone are enough to flag")
    void eitherHalfFlags() {
        assertThat(place("Old oaks", List.of()).withoutHighlights().highlightsLocked()).isTrue();
        assertThat(place(null, SEASONS).withoutHighlights().highlightsLocked()).isTrue();
    }

    @Test
    @DisplayName("a place with neither, or blank words and no season, is returned as it is")
    void nothingToStrip() {
        LocationDto empty = place(null, List.of());
        LocationDto blank = place("  ", null);

        assertThat(empty.withoutHighlights()).isSameAs(empty);
        assertThat(blank.withoutHighlights()).isSameAs(blank);
    }
}
