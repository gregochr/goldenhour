package com.gregochr.goldenhour.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins every row, boundary and precedence of {@link SkyCondition#of}.
 */
class SkyConditionTest {

    private static final int CLEAR_VIS = 20000;

    private static BriefingSlot.WeatherConditions weather(Integer code, String precip, int vis,
            int low, int mid, int high) {
        return new BriefingSlot.WeatherConditions(low, precip == null ? null : new BigDecimal(precip), vis, 60,
                10.0, 8.0, code, BigDecimal.valueOf(3.0), mid, high);
    }

    @ParameterizedTest(name = "[{index}] code={0} precip={1} vis={2} low={3} mid={4} high={5} -> {6}")
    @CsvSource(nullValues = "null", value = {
            // WMO code rows and their edges
            "95, 0, 20000, 0, 0, 0, THUNDER",
            "99, 0, 20000, 0, 0, 0, THUNDER",
            "94, 0, 20000, 0, 0, 0, CLEAR",
            "71, 0, 20000, 0, 0, 0, SNOW",
            "77, 0, 20000, 0, 0, 0, SNOW",
            "85, 0, 20000, 0, 0, 0, SNOW",
            "86, 0, 20000, 0, 0, 0, SNOW",
            "78, 0, 20000, 0, 0, 0, CLEAR",
            "66, 0, 20000, 0, 0, 0, SLEET",
            "67, 0, 20000, 0, 0, 0, SLEET",
            "61, 0, 20000, 0, 0, 0, RAIN",
            "65, 0, 20000, 0, 0, 0, RAIN",
            "80, 0, 20000, 0, 0, 0, SHOWERS",
            "82, 0, 20000, 0, 0, 0, SHOWERS",
            "83, 0, 20000, 0, 0, 0, CLEAR",
            "51, 0, 20000, 0, 0, 0, DRIZZLE",
            "57, 0, 20000, 0, 0, 0, DRIZZLE",
            "58, 0, 20000, 0, 0, 0, CLEAR",
            "45, 0, 20000, 0, 0, 0, FOG",
            "48, 0, 20000, 0, 0, 0, FOG",
            "46, 0, 20000, 0, 0, 0, CLEAR",
            // precipitation boundary
            "0, 0.99, 20000, 0, 0, 0, DRIZZLE",
            "0, 1.0, 20000, 0, 0, 0, RAIN",
            "0, 0.01, 20000, 0, 0, 0, DRIZZLE",
            "0, 0, 20000, 0, 0, 0, CLEAR",
            // visibility boundaries
            "0, 0, 999, 0, 0, 0, FOG",
            "0, 0, 1000, 0, 0, 0, MIST",
            "0, 0, 4999, 0, 0, 0, MIST",
            "0, 0, 5000, 0, 0, 0, CLEAR",
            // high cloud canvas boundaries
            "0, 0, 20000, 19, 0, 40, HIGH_CLOUD",
            "0, 0, 20000, 20, 0, 40, MOSTLY_CLEAR",
            "0, 0, 20000, 0, 29, 40, HIGH_CLOUD",
            "0, 0, 20000, 0, 30, 40, PARTLY_CLOUDY",
            "0, 0, 20000, 0, 0, 39, MOSTLY_CLEAR",
            "0, 0, 20000, 0, 0, 40, HIGH_CLOUD",
            // effective cover boundaries (low drives it)
            "0, 0, 20000, 9, 0, 0, CLEAR",
            "0, 0, 20000, 10, 0, 0, MOSTLY_CLEAR",
            "0, 0, 20000, 29, 0, 0, MOSTLY_CLEAR",
            "0, 0, 20000, 30, 0, 0, PARTLY_CLOUDY",
            "0, 0, 20000, 69, 0, 0, PARTLY_CLOUDY",
            "0, 0, 20000, 70, 0, 0, CLOUDY",
            "0, 0, 20000, 90, 0, 0, CLOUDY",
            "0, 0, 20000, 91, 0, 0, OVERCAST",
            // effective cover from mid cloud
            "0, 0, 20000, 0, 95, 0, OVERCAST",
            // high cloud weighted by half
            "0, 0, 20000, 25, 0, 100, PARTLY_CLOUDY",
            "0, 0, 20000, 0, 0, 18, CLEAR",
            "0, 0, 20000, 0, 0, 19, CLEAR",
            "0, 0, 20000, 0, 0, 20, MOSTLY_CLEAR",
            "0, 0, 20000, 0, 0, 100, HIGH_CLOUD",
            "0, 0, 20000, 15, 29, 99, HIGH_CLOUD",
            "0, 0, 20000, 20, 25, 100, PARTLY_CLOUDY",
            // precedence
            "95, 5, 20000, 0, 0, 0, THUNDER",
            "80, 2, 20000, 0, 0, 0, RAIN",
            "61, 0, 500, 0, 0, 0, RAIN",
            "51, 0, 500, 0, 0, 0, DRIZZLE",
            "0, 0, 3000, 0, 0, 100, MIST",
            "71, 3, 500, 100, 100, 100, SNOW",
            "66, 3, 20000, 0, 0, 0, SLEET",
            "0, 0.5, 500, 0, 0, 0, DRIZZLE",
            // null weather code skips every code test
            "null, 0, 20000, 0, 0, 0, CLEAR",
            "null, 1.0, 20000, 0, 0, 0, RAIN",
            "null, 0.5, 20000, 0, 0, 0, DRIZZLE",
            // null precipitation counts as zero
            "0, null, 20000, 0, 0, 0, CLEAR",
            "null, null, 20000, 50, 0, 0, PARTLY_CLOUDY"
    })
    @DisplayName("classifies the weather, first match winning")
    void classifies(Integer code, String precip, int vis, int low, int mid, int high, SkyCondition expected) {
        assertThat(SkyCondition.of(weather(code, precip, vis, low, mid, high))).isEqualTo(expected);
    }

    @Test
    @DisplayName("null weather gives a null condition")
    void nullWeather() {
        assertThat(SkyCondition.of(null)).isNull();
    }

    @Test
    @DisplayName("the clear-sky fixture constant is a clear sky")
    void clearFixture() {
        assertThat(SkyCondition.of(weather(null, null, CLEAR_VIS, 0, 0, 0))).isEqualTo(SkyCondition.CLEAR);
    }

    // ── commonOf ──────────────────────────────────────────────────────────────

    private static BriefingSlot slotWithCode(Integer code) {
        return new BriefingSlot("Place", java.time.LocalDateTime.of(2026, 12, 20, 7, 0), Verdict.GO,
                weather(code, null, CLEAR_VIS, 0, 0, 0), BriefingSlot.TideInfo.NONE, java.util.List.of());
    }

    private static BriefingSlot slotWithNoWeather() {
        return new BriefingSlot("Place", java.time.LocalDateTime.of(2026, 12, 20, 7, 0), Verdict.GO, null,
                BriefingSlot.TideInfo.NONE, java.util.List.of());
    }

    @org.junit.jupiter.api.Test
    @DisplayName("commonOf takes the most common sky")
    void commonOfTakesTheMajority() {
        assertThat(SkyCondition.commonOf(java.util.List.of(slotWithCode(61), slotWithCode(61), slotWithCode(0))))
                .isEqualTo(SkyCondition.RAIN);
    }

    @org.junit.jupiter.api.Test
    @DisplayName("commonOf breaks a tie to the earlier declaration, so wet beats dry")
    void commonOfTieGoesToTheEarlierDeclaration() {
        assertThat(SkyCondition.commonOf(java.util.List.of(slotWithCode(0), slotWithCode(61))))
                .isEqualTo(SkyCondition.RAIN);
        assertThat(SkyCondition.commonOf(java.util.List.of(slotWithCode(61), slotWithCode(0))))
                .isEqualTo(SkyCondition.RAIN);
    }

    @org.junit.jupiter.api.Test
    @DisplayName("commonOf ignores slots with no weather")
    void commonOfIgnoresSlotsWithNoWeather() {
        assertThat(SkyCondition.commonOf(java.util.List.of(slotWithNoWeather(), slotWithNoWeather(),
                slotWithCode(0)))).isEqualTo(SkyCondition.CLEAR);
    }

    @org.junit.jupiter.api.Test
    @DisplayName("commonOf is null when no slot has a sky, and for no slots")
    void commonOfIsNullWithNothingToRead() {
        assertThat(SkyCondition.commonOf(java.util.List.of(slotWithNoWeather()))).isNull();
        assertThat(SkyCondition.commonOf(java.util.List.of())).isNull();
    }
}
