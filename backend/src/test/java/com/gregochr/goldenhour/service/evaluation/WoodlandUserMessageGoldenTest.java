package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudData;
import com.gregochr.goldenhour.model.ComfortData;
import com.gregochr.goldenhour.model.WeatherData;
import com.gregochr.goldenhour.service.WoodlandVerdictEvaluator;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Byte-for-byte characterisation of {@link WoodlandPromptBuilder#buildUserMessage}, written before
 * the null-tolerant formatting was pulled into helpers so the refactor provably changes nothing.
 */
class WoodlandUserMessageGoldenTest {

    private static final String NL = System.lineSeparator();

    private final WoodlandPromptBuilder builder =
            new WoodlandPromptBuilder(new WoodlandVerdictEvaluator());

    private static AtmosphericData data(BigDecimal wind, BigDecimal precip, Double preceding,
            Double dewPoint, Double snowDepth, Double temperature) {
        return new AtmosphericData(
                "Bluebell Wood",
                LocalDateTime.of(2026, 10, 20, 7, 30),
                TargetType.SUNRISE,
                new CloudData(90, 60, 20),
                new WeatherData(800, wind, 180, precip, 95, 3, null, dewPoint, 1015.0, null,
                        snowDepth, null, null, null, preceding),
                null,
                new ComfortData(temperature, null, null),
                null, null, null, null, null, null, null, null, null, null, null, null, null);
    }

    private String expected(String windLine, String temperatureLine, String precipLine,
            String precedingLine, String snowLine) {
        return "Location: Bluebell Wood. SUNRISE: 2026-10-20T07:30 UTC." + NL
                + "Date: 2026-10-20 (month: OCTOBER)" + NL
                + windLine + NL
                + "Cloud cover: low 90%, mid 60% (combined diffuse cover 100%), high 20%" + NL
                + "Visibility: 800m" + NL
                + temperatureLine + NL
                + precipLine + NL
                + precedingLine + NL
                + snowLine
                + "WOODLAND CONDITIONS (deterministic hint, season-blind):" + NL
                + "Verdict: GO" + NL
                + "Flags: Mist, Soft even light" + NL
                + builder.getPromptSuffix();
    }

    @Test
    @DisplayName("the full reading is pinned byte for byte")
    void fullReading() {
        String actual = builder.buildUserMessage(data(new BigDecimal("1.0"),
                new BigDecimal("0.00"), 3.4, 8.0, null, 9.0));

        assertThat(actual).isEqualTo(expected(
                "Wind: 3.6 km/h (1.00 m/s)",
                "Temperature: 9.0°C, Dew point: 8.0°C, Humidity: 95%",
                "Precipitation at the slot: 0.00 mm",
                "Rain in the preceding hours: 3.40 mm",
                ""));
    }

    @Test
    @DisplayName("every nullable reading missing is pinned byte for byte")
    void everyNullableNull() {
        String actual = builder.buildUserMessage(data(null, null, null, null, null, null));

        assertThat(actual).isEqualTo(expected(
                "Wind: 0.0 km/h (0.00 m/s)",
                "Temperature: N/A, Dew point: N/A, Humidity: 95%",
                "Precipitation at the slot: 0.00 mm",
                "Rain in the preceding hours: not available",
                ""));
    }

    @Test
    @DisplayName("snow on the ground adds the snow line, pinned byte for byte")
    void snowDepth() {
        String actual = builder.buildUserMessage(data(new BigDecimal("1.0"),
                new BigDecimal("0.00"), 3.4, 8.0, 0.15, 9.0));

        assertThat(actual).isEqualTo(expected(
                "Wind: 3.6 km/h (1.00 m/s)",
                "Temperature: 9.0°C, Dew point: 8.0°C, Humidity: 95%",
                "Precipitation at the slot: 0.00 mm",
                "Rain in the preceding hours: 3.40 mm",
                "Snow depth: 0.15 m" + NL));
    }
}
