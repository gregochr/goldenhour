package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.HourlyComfort;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * {@link OpenMeteoResponseParser#extractComfortHours} where hours are missing or repeated in the answer.
 */
class OpenMeteoResponseParserComfortGapsTest {

    private static final LocalDate DAY = LocalDate.of(2026, 10, 2);
    private static final LocalDateTime FROM = DAY.atTime(8, 0);
    private static final LocalDateTime TO = DAY.atTime(11, 0);

    private static List<HourlyComfort> read(OpenMeteoForecastResponse forecast) {
        return OpenMeteoResponseParser.extractComfortHours(forecast, FROM, TO);
    }

    private static List<Integer> hoursOf(List<HourlyComfort> readings) {
        return readings.stream().map(r -> r.hour().getHour()).toList();
    }

    @Test
    @DisplayName("each hour of the window can be missing, and all of them")
    void missingHours() {
        for (int missing = 8; missing <= 11; missing++) {
            OpenMeteoForecastResponse forecast = ComfortForecastFixtures.forecast(DAY, 1);
            forecast.getHourly().getTime().set(missing, "gone");
            List<Integer> expected = new ArrayList<>(List.of(8, 9, 10, 11));
            expected.remove(Integer.valueOf(missing));

            assertThat(hoursOf(read(forecast))).isEqualTo(expected);
        }
        OpenMeteoForecastResponse none = ComfortForecastFixtures.forecast(DAY, 1);
        for (int i = 8; i <= 11; i++) {
            none.getHourly().getTime().set(i, "gone");
        }
        assertThat(read(none)).isEmpty();
        none.getHourly().getTime().clear();
        assertThat(read(none)).isEmpty();
    }

    @Test
    @DisplayName("a null timestamp is an unmatchable hour")
    void nullTimestamp() {
        OpenMeteoForecastResponse forecast = ComfortForecastFixtures.forecast(DAY, 1);
        forecast.getHourly().getTime().set(9, null);

        assertThat(hoursOf(read(forecast))).containsExactly(8, 10, 11);
    }

    @Test
    @DisplayName("a repeated timestamp takes the later position's readings")
    void repeatedTimestampTakesTheLast() {
        OpenMeteoForecastResponse forecast = ComfortForecastFixtures.forecast(DAY, 1);
        forecast.getHourly().getTime().set(10, "2026-10-02T09:00");

        List<HourlyComfort> readings = read(forecast);

        assertThat(hoursOf(readings)).containsExactly(8, 9, 11);
        assertThat(readings.get(1).temperatureCelsius()).isEqualTo(15.0);
    }

    @Test
    @DisplayName("no temperature series at all yields no hours, and no other series is read for them")
    void noTemperatureSeries() {
        OpenMeteoForecastResponse forecast = ComfortForecastFixtures.forecast(DAY, 1);
        forecast.getHourly().setTemperature2m(null);
        forecast.getHourly().getWindSpeed10m().set(8, Double.NaN);

        assertThat(read(forecast)).isEmpty();
    }

    @Test
    @DisplayName("a window that ends before it starts is empty")
    void backwardsWindow() {
        assertThat(OpenMeteoResponseParser.extractComfortHours(ComfortForecastFixtures.forecast(DAY, 1), TO, FROM))
                .isEmpty();
    }

    @Test
    @DisplayName("a wind speed or rainfall that is not a number is refused, as BigDecimal refuses it")
    void notANumberThrows() {
        OpenMeteoForecastResponse wind = ComfortForecastFixtures.forecast(DAY, 1);
        wind.getHourly().getWindSpeed10m().set(9, Double.NaN);
        OpenMeteoForecastResponse rain = ComfortForecastFixtures.forecast(DAY, 1);
        rain.getHourly().getPrecipitation().set(9, Double.POSITIVE_INFINITY);

        assertThatThrownBy(() -> read(wind)).isInstanceOf(NumberFormatException.class);
        assertThatThrownBy(() -> read(rain)).isInstanceOf(NumberFormatException.class);
    }
}
