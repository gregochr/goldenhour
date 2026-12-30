package com.gregochr.goldenhour.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/** Which kinds This week says together, and which belong to a night. */
class TopicFamiliesTest {

    @Test
    @DisplayName("every kind that can be emitted has an entry, and nothing else does")
    void everyEmittedTypeIsListed() {
        assertThat(TopicFamilies.listedTypes())
                .containsExactlyInAnyOrderElementsOf(TopicRarityTest.EMITTED_TYPES);
    }

    @Test
    @DisplayName("the snow and mist kinds are families; every other kind stands alone")
    void families() {
        for (String type : TopicRarityTest.EMITTED_TYPES) {
            String expected = null;
            if (List.of("SNOW_FRESH", "SNOW_POSSIBLE", "SNOW_TOPS", "SNOW_MIST").contains(type)) {
                expected = "SNOW";
            } else if (List.of("MIST", "FROST_MIST", "SEA_MIST").contains(type)) {
                expected = "MIST";
            }
            assertThat(TopicFamilies.familyOf(type)).as(type).isEqualTo(expected);
        }
        assertThat(TopicFamilies.familyLabelOf("SNOW_TOPS")).isEqualTo("Snow");
        assertThat(TopicFamilies.familyLabelOf("SEA_MIST")).isEqualTo("Mist");
        assertThat(TopicFamilies.familyLabelOf("AURORA")).isNull();
    }

    @Test
    @DisplayName("five kinds are the night's")
    void nights() {
        assertThat(TopicRarityTest.EMITTED_TYPES)
                .filteredOn(type -> TopicFamilies.isNight(type, "NIGHT"))
                .containsExactlyInAnyOrder("AURORA", "NLC", "METEOR", "LUNAR_ECLIPSE", "SUPERMOON");
    }

    @Test
    @DisplayName("a lunar eclipse peaking at a sunrise belongs to that day, not the night after it")
    void sunriseLunarEclipseIsTheDays() {
        assertThat(TopicFamilies.isNight("LUNAR_ECLIPSE", "SUNRISE")).isFalse();
        assertThat(TopicFamilies.isNight("LUNAR_ECLIPSE", "SUNSET")).isTrue();
        assertThat(TopicFamilies.isNight("LUNAR_ECLIPSE", null)).isTrue();
        assertThat(TopicFamilies.isNight("AURORA", "SUNRISE")).isTrue();
    }

    @Test
    @DisplayName("an unknown or null kind stands alone and belongs to the day")
    void unknownKinds() {
        assertThat(TopicFamilies.familyOf("MYSTERY")).isNull();
        assertThat(TopicFamilies.familyLabelOf(null)).isNull();
        assertThat(TopicFamilies.isNight(null, "NIGHT")).isFalse();
    }
}
