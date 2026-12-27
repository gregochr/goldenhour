package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;
import java.util.OptionalDouble;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.within;

/** Tests the pure water-level arithmetic: the height between two extremes, and its rank. */
class TideWaterLevelTest {

    private static final LocalDateTime LOW_AT = LocalDateTime.of(2031, 6, 1, 0, 0);
    private static final LocalDateTime HIGH_AT = LOW_AT.plusHours(6);
    private static final double[] SAMPLE = {1.0, 2.0, 2.0, 3.0};

    private static TideExtremeEntity extreme(LocalDateTime at, TideExtremeType type, String height) {
        TideExtremeEntity e = new TideExtremeEntity();
        e.setEventTime(at);
        e.setType(type);
        e.setHeightMetres(height == null ? null : new BigDecimal(height));
        return e;
    }

    private static List<TideExtremeEntity> risingTide() {
        return List.of(extreme(LOW_AT, TideExtremeType.LOW, "1.0"),
                extreme(HIGH_AT, TideExtremeType.HIGH, "5.0"));
    }

    @Test
    @DisplayName("halfway between low and high is the mean of the two")
    void cosineMidpoint() {
        assertThat(TideWaterLevel.heightAt(risingTide(), LOW_AT.plusHours(3)).getAsDouble())
                .isCloseTo(3.0, within(1e-9));
    }

    @Test
    @DisplayName("a quarter of the way up follows the cosine, not a straight line")
    void cosineAsymmetricPoint() {
        // 1 + 4 * (1 - cos(pi/4)) / 2
        assertThat(TideWaterLevel.heightAt(risingTide(), LOW_AT.plusMinutes(90)).getAsDouble())
                .isCloseTo(1.5857864376, within(1e-9));
    }

    @Test
    @DisplayName("a falling tide interpolates downwards")
    void fallingTide() {
        List<TideExtremeEntity> falling = List.of(extreme(LOW_AT, TideExtremeType.HIGH, "5.0"),
                extreme(HIGH_AT, TideExtremeType.LOW, "1.0"));
        assertThat(TideWaterLevel.heightAt(falling, LOW_AT.plusMinutes(90)).getAsDouble())
                .isCloseTo(4.4142135624, within(1e-9));
    }

    @Test
    @DisplayName("an event exactly on an extreme takes its height, even with no neighbour beyond")
    void exactlyOnAnExtreme() {
        assertThat(TideWaterLevel.heightAt(risingTide(), LOW_AT)).hasValue(1.0);
        assertThat(TideWaterLevel.heightAt(risingTide(), HIGH_AT)).hasValue(5.0);
        assertThat(TideWaterLevel.heightAt(risingTide(), HIGH_AT.plusNanos(400_000_000))).hasValue(5.0);
    }

    @Test
    @DisplayName("no extreme on one side, or none at all, gives no level")
    void missingNeighbour() {
        assertThat(TideWaterLevel.heightAt(risingTide(), LOW_AT.minusSeconds(1))).isEmpty();
        assertThat(TideWaterLevel.heightAt(risingTide(), HIGH_AT.plusSeconds(1))).isEmpty();
        assertThat(TideWaterLevel.heightAt(List.of(), LOW_AT)).isEmpty();
    }

    @Test
    @DisplayName("two extremes of the same kind give no level")
    void sameKindNeighbours() {
        List<TideExtremeEntity> twoHighs = List.of(extreme(LOW_AT, TideExtremeType.HIGH, "4.0"),
                extreme(HIGH_AT, TideExtremeType.HIGH, "5.0"));
        assertThat(TideWaterLevel.heightAt(twoHighs, LOW_AT.plusHours(3))).isEmpty();
    }

    @Test
    @DisplayName("a missing height on either neighbour, or on the exact extreme, gives no level")
    void missingHeight() {
        List<TideExtremeEntity> noFrom = List.of(extreme(LOW_AT, TideExtremeType.LOW, null),
                extreme(HIGH_AT, TideExtremeType.HIGH, "5.0"));
        List<TideExtremeEntity> noTo = List.of(extreme(LOW_AT, TideExtremeType.LOW, "1.0"),
                extreme(HIGH_AT, TideExtremeType.HIGH, null));
        assertThat(TideWaterLevel.heightAt(noFrom, LOW_AT.plusHours(3))).isEmpty();
        assertThat(TideWaterLevel.heightAt(noTo, LOW_AT.plusHours(3))).isEmpty();
        assertThat(TideWaterLevel.heightAt(noTo, HIGH_AT)).isEmpty();
    }

    @Test
    @DisplayName("extremes nine hours apart are joined, a second more are not")
    void nineHourGap() {
        List<TideExtremeEntity> nine = List.of(extreme(LOW_AT, TideExtremeType.LOW, "1.0"),
                extreme(LOW_AT.plusHours(9), TideExtremeType.HIGH, "5.0"));
        List<TideExtremeEntity> over = List.of(extreme(LOW_AT, TideExtremeType.LOW, "1.0"),
                extreme(LOW_AT.plusHours(9).plusSeconds(1), TideExtremeType.HIGH, "5.0"));
        assertThat(TideWaterLevel.heightAt(nine, LOW_AT.plusMinutes(270)))
                .isEqualTo(OptionalDouble.of(3.0));
        assertThat(TideWaterLevel.heightAt(over, LOW_AT.plusMinutes(270))).isEmpty();
    }

    @Test
    @DisplayName("high-water rank counts samples at or above the level, ties included")
    void rankAtOrAbove() {
        assertThat(TideWaterLevel.rank(SAMPLE, 2.0, true)).isEqualTo(75.0);
        assertThat(TideWaterLevel.rank(SAMPLE, 3.0, true)).isEqualTo(25.0);
        assertThat(TideWaterLevel.rank(SAMPLE, 3.1, true)).isEqualTo(0.0);
        assertThat(TideWaterLevel.rank(SAMPLE, 0.5, true)).isEqualTo(100.0);
    }

    @Test
    @DisplayName("low-water rank counts samples at or below the level, ties included")
    void rankAtOrBelow() {
        assertThat(TideWaterLevel.rank(SAMPLE, 2.0, false)).isEqualTo(75.0);
        assertThat(TideWaterLevel.rank(SAMPLE, 1.0, false)).isEqualTo(25.0);
        assertThat(TideWaterLevel.rank(SAMPLE, 0.9, false)).isEqualTo(0.0);
        assertThat(TideWaterLevel.rank(SAMPLE, 3.5, false)).isEqualTo(100.0);
    }
}
