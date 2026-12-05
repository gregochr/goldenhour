package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link TopicReading}, the per-region accumulator the topic log readers share.
 */
@DisplayName("TopicReading")
class TopicReadingTest {

    @Test
    @DisplayName("a fresh reading is absent, has no intensity and no landed answer")
    void freshReading_isEmpty() {
        TopicReading reading = new TopicReading();

        assertThat(reading.present()).isFalse();
        assertThat(reading.maxIntensity()).isNull();
        assertThat(reading.landedOnWindow()).isNull();
    }

    @Test
    @DisplayName("markLanded sets present and landed_on_window to TRUE")
    void markLanded_setsPresentAndLanded() {
        TopicReading reading = new TopicReading();

        reading.markLanded();

        assertThat(reading.present()).isTrue();
        assertThat(reading.landedOnWindow()).isEqualTo(Boolean.TRUE);
    }

    @Test
    @DisplayName("markPresent sets present and leaves landed_on_window null")
    void markPresent_leavesLandedNull() {
        TopicReading reading = new TopicReading();

        reading.markPresent();

        assertThat(reading.present()).isTrue();
        assertThat(reading.landedOnWindow()).isNull();
    }

    @Test
    @DisplayName("setPresent(true) and setPresent(false) set the flag and never touch landed_on_window")
    void setPresent_setsFlagOnly() {
        TopicReading reading = new TopicReading();

        reading.setPresent(true);
        assertThat(reading.present()).isTrue();
        reading.setPresent(false);

        assertThat(reading.present()).isFalse();
        assertThat(reading.landedOnWindow()).isNull();
    }

    @Test
    @DisplayName("raiseTo ignores a null candidate and keeps an absent intensity absent")
    void raiseTo_nullCandidate_changesNothing() {
        TopicReading reading = new TopicReading();

        reading.raiseTo(null);

        assertThat(reading.maxIntensity()).isNull();
    }

    @Test
    @DisplayName("raiseTo keeps the existing value when the candidate is null")
    void raiseTo_nullCandidate_keepsExisting() {
        TopicReading reading = new TopicReading();
        reading.raiseTo(new BigDecimal("1.5"));

        reading.raiseTo(null);

        assertThat(reading.maxIntensity()).isEqualTo(new BigDecimal("1.5"));
    }

    @Test
    @DisplayName("raiseTo takes the candidate when there is no current value")
    void raiseTo_noCurrent_takesCandidate() {
        TopicReading reading = new TopicReading();

        reading.raiseTo(new BigDecimal("0.40"));

        assertThat(reading.maxIntensity()).isEqualTo(new BigDecimal("0.40"));
    }

    @Test
    @DisplayName("raiseTo takes a larger candidate and ignores a smaller one")
    void raiseTo_keepsTheMaximum() {
        TopicReading reading = new TopicReading();
        reading.raiseTo(new BigDecimal("2.5"));

        reading.raiseTo(new BigDecimal("7.25"));
        reading.raiseTo(new BigDecimal("3.0"));

        assertThat(reading.maxIntensity()).isEqualTo(new BigDecimal("7.25"));
    }

    @Test
    @DisplayName("on an equal value raiseTo keeps the first reading, scale and all")
    void raiseTo_equalValue_keepsFirstScale() {
        TopicReading reading = new TopicReading();
        reading.raiseTo(new BigDecimal("2.0"));

        reading.raiseTo(new BigDecimal("2.00"));

        assertThat(reading.maxIntensity().toPlainString()).isEqualTo("2.0");
    }

    @Test
    @DisplayName("regionIdOf is null for a null location")
    void regionIdOf_nullLocation() {
        assertThat(TopicReading.regionIdOf(null)).isNull();
    }

    @Test
    @DisplayName("regionIdOf is null for a location with no region")
    void regionIdOf_noRegion() {
        LocationEntity location = LocationEntity.builder().id(10L).name("Loc").build();

        assertThat(TopicReading.regionIdOf(location)).isNull();
    }

    @Test
    @DisplayName("regionIdOf is null for a region with no id")
    void regionIdOf_regionWithoutId() {
        LocationEntity location = LocationEntity.builder().id(10L).name("Loc")
                .region(RegionEntity.builder().name("Unsaved").build()).build();

        assertThat(TopicReading.regionIdOf(location)).isNull();
    }

    @Test
    @DisplayName("regionIdOf is the region's id")
    void regionIdOf_returnsRegionId() {
        LocationEntity location = LocationEntity.builder().id(10L).name("Loc")
                .region(RegionEntity.builder().id(7L).name("Region 7").build()).build();

        assertThat(TopicReading.regionIdOf(location)).isEqualTo(7L);
    }

    @Test
    @DisplayName("of creates a reading on first use and returns the same instance afterwards")
    void of_createsOnceThenReuses() {
        Map<Long, TopicReading> byRegion = new LinkedHashMap<>();

        TopicReading first = TopicReading.of(byRegion, 4L);
        TopicReading again = TopicReading.of(byRegion, 4L);

        assertThat(again).isSameAs(first);
        assertThat(byRegion).containsOnlyKeys(4L);
    }

    @Test
    @DisplayName("the event windows are SUNRISE then SUNSET, in that order")
    void eventTargetTypes_areSunriseThenSunset() {
        assertThat(TopicReading.EVENT_TARGET_TYPES).isEqualTo(List.of(TargetType.SUNRISE, TargetType.SUNSET));
    }
}
