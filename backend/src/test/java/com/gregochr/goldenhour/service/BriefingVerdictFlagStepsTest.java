package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.service.BriefingVerdictEvaluator.TideContext;
import com.gregochr.goldenhour.service.BriefingVerdictEvaluator.WeatherMetrics;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for the three flag steps {@code buildFlags} is built from: surface, sky and
 * tide. Each step is called on its own so a slip in one cannot hide behind another.
 */
class BriefingVerdictFlagStepsTest {

    private static WeatherMetrics metrics(int low, String precip, int vis, int hum, Integer mid,
            Integer high, boolean building) {
        return new WeatherMetrics(low, new BigDecimal(precip), vis, hum, mid, high, building);
    }

    private static List<String> surface(WeatherMetrics w) {
        List<String> flags = new ArrayList<>();
        BriefingVerdictEvaluator.addSurfaceFlags(flags, w);
        return flags;
    }

    private static List<String> sky(WeatherMetrics w, boolean mistProne) {
        List<String> flags = new ArrayList<>();
        BriefingVerdictEvaluator.addSkyFlags(flags, w, mistProne);
        return flags;
    }

    private static List<String> tide(TideContext t) {
        List<String> flags = new ArrayList<>();
        BriefingVerdictEvaluator.addTideFlags(flags, t);
        return flags;
    }

    @Test
    @DisplayName("surface: calm conditions add nothing")
    void surfaceNone() {
        assertThat(surface(metrics(50, "0.5", 10000, 50, 30, 30, false))).isEmpty();
    }

    @Test
    @DisplayName("surface: low cloud over 80 is 'Sun blocked' and over 50 is 'Partial cloud'")
    void surfaceCloud() {
        assertThat(surface(metrics(81, "0", 20000, 50, 30, 30, false))).containsExactly("Sun blocked");
        assertThat(surface(metrics(80, "0", 20000, 50, 30, 30, false))).containsExactly("Partial cloud");
        assertThat(surface(metrics(51, "0", 20000, 50, 30, 30, false))).containsExactly("Partial cloud");
    }

    @Test
    @DisplayName("surface: precipitation over 2.0 is 'Active rain', over 0.5 is 'Light rain', scale ignored")
    void surfaceRain() {
        assertThat(surface(metrics(10, "2.01", 20000, 50, 30, 30, false))).containsExactly("Active rain");
        assertThat(surface(metrics(10, "2.00", 20000, 50, 30, 30, false))).containsExactly("Light rain");
        assertThat(surface(metrics(10, "0.51", 20000, 50, 30, 30, false))).containsExactly("Light rain");
        assertThat(surface(metrics(10, "0.50", 20000, 50, 30, 30, false))).isEmpty();
    }

    @Test
    @DisplayName("surface: visibility under 5000 is 'Poor visibility', under 10000 is 'Reduced visibility'")
    void surfaceVisibility() {
        assertThat(surface(metrics(10, "0", 4999, 50, 30, 30, false))).containsExactly("Poor visibility");
        assertThat(surface(metrics(10, "0", 5000, 50, 30, 30, false))).containsExactly("Reduced visibility");
        assertThat(surface(metrics(10, "0", 9999, 50, 30, 30, false))).containsExactly("Reduced visibility");
        assertThat(surface(metrics(10, "0", 10000, 50, 30, 30, false))).isEmpty();
    }

    @Test
    @DisplayName("surface: cloud, rain and visibility flags come in that order")
    void surfaceOrder() {
        assertThat(surface(metrics(90, "3", 1000, 50, 30, 30, false)))
                .containsExactly("Sun blocked", "Active rain", "Poor visibility");
    }

    @Test
    @DisplayName("sky: humidity over 90 is 'Mist risk', or 'Mist likely' on a mist-prone site")
    void skyHumidity() {
        assertThat(sky(metrics(60, "0", 20000, 91, 30, 30, false), false)).containsExactly("Mist risk");
        assertThat(sky(metrics(60, "0", 20000, 91, 30, 30, false), true)).containsExactly("Mist likely");
        assertThat(sky(metrics(60, "0", 20000, 90, 30, 30, false), true)).isEmpty();
    }

    @Test
    @DisplayName("sky: mid cloud 80 is 'Grey ceiling', 60 is 'Heavy mid-cloud', 59 and null add nothing")
    void skyMidCloud() {
        assertThat(sky(metrics(60, "0", 20000, 50, 80, 30, false), false)).containsExactly("Grey ceiling");
        assertThat(sky(metrics(60, "0", 20000, 50, 79, 30, false), false)).containsExactly("Heavy mid-cloud");
        assertThat(sky(metrics(60, "0", 20000, 50, 60, 30, false), false)).containsExactly("Heavy mid-cloud");
        assertThat(sky(metrics(60, "0", 20000, 50, 59, 30, false), false)).isEmpty();
        assertThat(sky(metrics(60, "0", 20000, 50, null, 30, false), false)).isEmpty();
    }

    @Test
    @DisplayName("sky: a building trend adds 'Cloud building'")
    void skyBuilding() {
        assertThat(sky(metrics(60, "0", 20000, 50, 30, 30, true), false)).containsExactly("Cloud building");
    }

    @Test
    @DisplayName("sky: every layer under 15 adds 'Clear all layers', null mid and high counting as clear")
    void skyClear() {
        assertThat(sky(metrics(14, "0", 20000, 50, 14, 14, false), false)).containsExactly("Clear all layers");
        assertThat(sky(metrics(14, "0", 20000, 50, null, null, false), false)).containsExactly("Clear all layers");
        assertThat(sky(metrics(15, "0", 20000, 50, 14, 14, false), false)).isEmpty();
        assertThat(sky(metrics(14, "0", 20000, 50, 15, 14, false), false)).isEmpty();
        assertThat(sky(metrics(14, "0", 20000, 50, 14, 15, false), false)).isEmpty();
    }

    @Test
    @DisplayName("sky: a sunward canvas stops 'Clear all layers'")
    void skySunwardCanvas() {
        WeatherMetrics directional = new WeatherMetrics(10, BigDecimal.ZERO, 20000, 50, 5, 5, false,
                10, 40, 0);
        assertThat(sky(directional, false)).isEmpty();
    }

    @Test
    @DisplayName("sky: humidity, mid cloud, trend and clear flags keep their order")
    void skyOrder() {
        assertThat(sky(metrics(60, "0", 20000, 95, 85, 30, true), true))
                .containsExactly("Mist likely", "Grey ceiling", "Cloud building");
        assertThat(sky(metrics(5, "0", 20000, 95, 5, 5, true), false))
                .containsExactly("Mist risk", "Cloud building", "Clear all layers");
    }

    @Test
    @DisplayName("tide: nothing notable adds nothing")
    void tideNone() {
        assertThat(tide(new TideContext(null, false, false, false, null, false))).isEmpty();
    }

    @Test
    @DisplayName("tide: the combined label comes first, then not-aligned, then aligned")
    void tideOrder() {
        assertThat(tide(new TideContext("HIGH", true, true, false, LunarTideType.KING_TIDE, true)))
                .containsExactly("King Tide, Extra Extra High", "Tide not aligned", "Tide aligned");
    }

    @Test
    @DisplayName("tide: not-aligned alone, and aligned alone")
    void tideAlignmentFlags() {
        assertThat(tide(new TideContext("LOW", false, false, false, null, true)))
                .containsExactly("Tide not aligned");
        assertThat(tide(new TideContext("HIGH", true, false, true, null, false)))
                .containsExactly("Extra High", "Tide aligned");
    }
}
