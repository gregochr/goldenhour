package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.model.SpaceWeatherAlert;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.evaluation.AnthropicApiClient;
import com.gregochr.solarutils.LunarCalculator;
import com.gregochr.solarutils.LunarPhase;
import com.gregochr.solarutils.LunarPosition;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isA;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for each named step {@link ClaudeAuroraInterpreter#buildUserMessage} is
 * assembled from, one case per branch.
 */
class ClaudeAuroraInterpreterPromptStepsTest {

    private static final double DURHAM_LAT = 54.776;
    private static final double DURHAM_LON = -1.575;

    private LunarCalculator lunarCalculator;
    private ClaudeAuroraInterpreter interpreter;

    @BeforeEach
    void setUp() {
        lunarCalculator = mock(LunarCalculator.class);
        interpreter = new ClaudeAuroraInterpreter(mock(AnthropicApiClient.class), new ObjectMapper(),
                mock(ModelSelectionService.class), lunarCalculator);
    }

    private static SpaceWeatherData weather(List<KpReading> kp, List<KpForecast> forecast,
            OvationReading ovation, List<SolarWindReading> wind, List<SpaceWeatherAlert> alerts) {
        return new SpaceWeatherData(kp, forecast, ovation, wind, alerts);
    }

    private static ZonedDateTime utc(int hour, int minute) {
        return ZonedDateTime.of(2026, 3, 1, hour, minute, 0, 0, ZoneOffset.UTC);
    }

    private static SpaceWeatherData empty() {
        return weather(List.of(), List.of(), null, List.of(), List.of());
    }

    @Test
    @DisplayName("trigger step writes the lower-cased trigger, the UTC clock line and a blank line when no window")
    void triggerStep_noWindow() {
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendTriggerAndTime(sb, TriggerType.REALTIME, null);
        assertThat(sb.toString()).matches("TRIGGER TYPE: realtime\nCURRENT TIME \\(UTC\\): "
                + "\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}\n\n");
    }

    @Test
    @DisplayName("trigger step adds the dark window in UK time when a window is given")
    void triggerStep_withWindow() {
        StringBuilder sb = new StringBuilder();
        ZonedDateTime dusk = ZonedDateTime.of(2026, 7, 1, 21, 30, 0, 0, ZoneOffset.UTC);
        ZonedDateTime dawn = ZonedDateTime.of(2026, 7, 2, 3, 15, 0, 0, ZoneOffset.UTC);
        ClaudeAuroraInterpreter.appendTriggerAndTime(sb, TriggerType.FORECAST_LOOKAHEAD,
                new TonightWindow(dusk, dawn));
        assertThat(sb.toString()).matches("TRIGGER TYPE: forecast_lookahead\nCURRENT TIME \\(UTC\\): "
                + "\\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2}\n"
                + "TONIGHT'S DARK WINDOW \\(UK\\): 22:30 – 04:15 \\(nautical dusk to dawn\\)\n\n");
    }

    @Test
    @DisplayName("trigger step rejects a null trigger type")
    void triggerStep_nullTrigger() {
        assertThatThrownBy(() -> ClaudeAuroraInterpreter.appendTriggerAndTime(
                new StringBuilder(), null, null)).isInstanceOf(NullPointerException.class);
    }

    @Test
    @DisplayName("alert level step writes the name, an em dash and the description")
    void alertLevelStep() {
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendAlertLevel(sb, AlertLevel.STRONG);
        assertThat(sb.toString()).isEqualTo(
                "CURRENT ALERT LEVEL: STRONG — Strong storm — aurora likely across the UK\n\n");
    }

    @Test
    @DisplayName("Kp trend step writes only the last five readings")
    void kpTrend_lastFive() {
        List<KpReading> readings = new ArrayList<>();
        for (int i = 0; i < 7; i++) {
            readings.add(new KpReading(utc(i, 0), i + 0.5));
        }
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendKpTrend(sb,
                weather(readings, List.of(), null, List.of(), List.of()));
        assertThat(sb.toString()).isEqualTo("KP TREND (recent, oldest→newest):\n"
                + "  02:00  Kp=2.5\n  03:00  Kp=3.5\n  04:00  Kp=4.5\n  05:00  Kp=5.5\n  06:00  Kp=6.5\n\n");
    }

    @Test
    @DisplayName("Kp trend step writes just the heading when there are no readings")
    void kpTrend_empty() {
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendKpTrend(sb, empty());
        assertThat(sb.toString()).isEqualTo("KP TREND (recent, oldest→newest):\n\n");
    }

    @Test
    @DisplayName("Kp forecast step skips ended periods, keeps current ones and stops after the 24 h cutoff")
    void kpForecast_filtering() {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC).withSecond(0).withNano(0);
        ZonedDateTime pastFrom = now.minusHours(10).withMinute(0);
        ZonedDateTime pastTo = now.minusHours(7).withMinute(0);
        ZonedDateTime curFrom = now.minusHours(1).withMinute(15);
        ZonedDateTime curTo = now.plusHours(2).withMinute(45);
        ZonedDateTime farFrom = now.plusHours(30).withMinute(5);
        ZonedDateTime farTo = now.plusHours(33).withMinute(5);
        ZonedDateTime afterFrom = now.plusHours(40).withMinute(0);
        ZonedDateTime afterTo = now.plusHours(43).withMinute(0);
        SpaceWeatherData data = weather(List.of(), List.of(
                new KpForecast(pastFrom, pastTo, 1.0),
                new KpForecast(curFrom, curTo, 4.25),
                new KpForecast(farFrom, farTo, 9.0),
                new KpForecast(afterFrom, afterTo, 8.0)), null, List.of(), List.of());
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendKpForecast(sb, data);
        assertThat(sb.toString()).isEqualTo("KP FORECAST (next 24 hours):\n  "
                + curFrom.toLocalTime() + "–" + curTo.toLocalTime() + "  Kp=4.3\n\n");
    }

    @Test
    @DisplayName("Kp forecast step writes just the heading when the forecast is empty")
    void kpForecast_empty() {
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendKpForecast(sb, empty());
        assertThat(sb.toString()).isEqualTo("KP FORECAST (next 24 hours):\n\n");
    }

    @Test
    @DisplayName("OVATION step writes the probability to one decimal place")
    void ovation_present() {
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendOvation(sb, weather(List.of(), List.of(),
                new OvationReading(utc(1, 0), 62.34, 55.0), List.of(), List.of()));
        assertThat(sb.toString()).isEqualTo("OVATION AURORA PROBABILITY at 55°N: 62.3%\n\n");
    }

    @Test
    @DisplayName("OVATION step writes nothing when there is no reading")
    void ovation_absent() {
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendOvation(sb, empty());
        assertThat(sb.toString()).isEmpty();
    }

    @Test
    @DisplayName("solar wind step writes the last 15 readings, with speed only when above zero")
    void solarWind_lastFifteenAndSpeed() {
        List<SolarWindReading> wind = new ArrayList<>();
        for (int i = 0; i < 16; i++) {
            wind.add(new SolarWindReading(utc(0, i), -i, i == 15 ? 0 : 400 + i, 5.0));
        }
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendSolarWind(sb,
                weather(List.of(), List.of(), null, wind, List.of()));
        StringBuilder expected = new StringBuilder("SOLAR WIND Bz (last 15 min, oldest→newest):\n");
        for (int i = 1; i < 15; i++) {
            expected.append(String.format("  Bz=%.1f nT, speed=%d km/s\n", (double) -i, 400 + i));
        }
        expected.append("  Bz=-15.0 nT\n\n");
        assertThat(sb.toString()).isEqualTo(expected.toString());
    }

    @Test
    @DisplayName("solar wind step writes nothing when there are no readings")
    void solarWind_empty() {
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendSolarWind(sb, empty());
        assertThat(sb.toString()).isEmpty();
    }

    @Test
    @DisplayName("alerts step cuts a long message to 200 characters and keeps a short one whole")
    void activeAlerts_truncation() {
        String longMsg = "x".repeat(250);
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendActiveAlerts(sb, weather(List.of(), List.of(), null, List.of(),
                List.of(new SpaceWeatherAlert("WARNING", "id1", utc(1, 0), longMsg),
                        new SpaceWeatherAlert("WATCH", "id2", utc(2, 0), "short"))));
        assertThat(sb.toString()).isEqualTo("ACTIVE NOAA ALERTS:\n  [WARNING] " + "x".repeat(200)
                + "\n  [WATCH] short\n\n");
    }

    @Test
    @DisplayName("alerts step writes nothing when there are no alerts")
    void activeAlerts_empty() {
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendActiveAlerts(sb, empty());
        assertThat(sb.toString()).isEmpty();
    }

    @Test
    @DisplayName("lunar step with a window writes rise time, no set time, and start/end flags")
    void lunar_riseOnly() {
        ZonedDateTime dusk = utc(20, 0);
        ZonedDateTime dawn = utc(22, 0);
        when(lunarCalculator.calculate(eq(dusk), eq(DURHAM_LAT), eq(DURHAM_LON)))
                .thenReturn(new LunarPosition(-10.0, 90.0, 0.62, LunarPhase.WAXING_GIBBOUS, 384400));
        when(lunarCalculator.calculate(eq(dusk.plusHours(1)), eq(DURHAM_LAT), eq(DURHAM_LON)))
                .thenReturn(new LunarPosition(5.0, 90.0, 0.62, LunarPhase.WAXING_GIBBOUS, 384400));
        when(lunarCalculator.calculate(eq(dawn), eq(DURHAM_LAT), eq(DURHAM_LON)))
                .thenReturn(new LunarPosition(15.0, 90.0, 0.62, LunarPhase.WAXING_GIBBOUS, 384400));
        StringBuilder sb = new StringBuilder();
        interpreter.appendLunarConditions(sb, new TonightWindow(dusk, dawn));
        assertThat(sb.toString()).isEqualTo("LUNAR CONDITIONS:\n  Phase: WAXING_GIBBOUS\n"
                + "  Illumination: 62%\n  Window quality: DARK_THEN_MOONLIT\n"
                + "  Moon rises: 2026-03-01T21:00:00 (within tonight's window)\n"
                + "  Moon up at window start: NO\n  Moon up at window end: YES\n\n");
    }

    @Test
    @DisplayName("lunar step with a window writes set time, no rise time, and start/end flags")
    void lunar_setOnly() {
        ZonedDateTime dusk = utc(20, 0);
        ZonedDateTime dawn = utc(22, 0);
        when(lunarCalculator.calculate(eq(dusk), eq(DURHAM_LAT), eq(DURHAM_LON)))
                .thenReturn(new LunarPosition(10.0, 90.0, 0.30, LunarPhase.WANING_CRESCENT, 384400));
        when(lunarCalculator.calculate(eq(dusk.plusHours(1)), eq(DURHAM_LAT), eq(DURHAM_LON)))
                .thenReturn(new LunarPosition(-5.0, 90.0, 0.30, LunarPhase.WANING_CRESCENT, 384400));
        when(lunarCalculator.calculate(eq(dawn), eq(DURHAM_LAT), eq(DURHAM_LON)))
                .thenReturn(new LunarPosition(-15.0, 90.0, 0.30, LunarPhase.WANING_CRESCENT, 384400));
        StringBuilder sb = new StringBuilder();
        interpreter.appendLunarConditions(sb, new TonightWindow(dusk, dawn));
        assertThat(sb.toString()).isEqualTo("LUNAR CONDITIONS:\n  Phase: WANING_CRESCENT\n"
                + "  Illumination: 30%\n  Window quality: MOONLIT_THEN_DARK\n"
                + "  Moon sets: 2026-03-01T21:00:00 (within tonight's window)\n"
                + "  Moon up at window start: YES\n  Moon up at window end: NO\n\n");
    }

    @Test
    @DisplayName("lunar step without a window writes neither rise nor set line")
    void lunar_noWindowDark() {
        when(lunarCalculator.calculate(isA(ZonedDateTime.class), eq(DURHAM_LAT), eq(DURHAM_LON)))
                .thenReturn(new LunarPosition(-20.0, 90.0, 0.10, LunarPhase.NEW_MOON, 384400));
        StringBuilder sb = new StringBuilder();
        interpreter.appendLunarConditions(sb, null);
        assertThat(sb.toString()).isEqualTo("LUNAR CONDITIONS:\n  Phase: NEW_MOON\n"
                + "  Illumination: 10%\n  Window quality: DARK_ALL_WINDOW\n"
                + "  Moon up at window start: NO\n  Moon up at window end: NO\n\n");
    }

    @Test
    @DisplayName("lunar step writes nothing when the moon calculation fails")
    void lunar_failure() {
        when(lunarCalculator.calculate(isA(ZonedDateTime.class), eq(DURHAM_LAT), eq(DURHAM_LON)))
                .thenThrow(new IllegalStateException("boom"));
        StringBuilder sb = new StringBuilder();
        interpreter.appendLunarConditions(sb, null);
        assertThat(sb.toString()).isEmpty();
    }

    @Test
    @DisplayName("location step numbers locations, defaults cloud to 50 and Bortle to unknown")
    void locationList() {
        LocationEntity a = LocationEntity.builder().id(1L).name("Alpha").lat(55.12345).lon(-2.0)
                .bortleClass(3).build();
        LocationEntity b = LocationEntity.builder().id(2L).name("Beta").lat(54.0).lon(-3.0).build();
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendLocationList(sb, List.of(a, b), Map.of(a, 20));
        assertThat(sb.toString()).isEqualTo("LOCATIONS TO SCORE (2 locations):\n"
                + "  1. Alpha — lat=55.123, Bortle=3, cloud=20%\n"
                + "  2. Beta — lat=54.000, Bortle=unknown, cloud=50%\n"
                + "\nReturn a JSON array with 2 objects in the same order.");
    }

    @Test
    @DisplayName("location step with no locations writes the heading and closing line only")
    void locationList_empty() {
        StringBuilder sb = new StringBuilder();
        ClaudeAuroraInterpreter.appendLocationList(sb, List.of(), Map.of());
        assertThat(sb.toString()).isEqualTo("LOCATIONS TO SCORE (0 locations):\n"
                + "\nReturn a JSON array with 0 objects in the same order.");
    }
}
