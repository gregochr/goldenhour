package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.exception.IncompleteHourlyDataException;
import com.gregochr.goldenhour.model.OpenMeteoAirQualityResponse;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.BiConsumer;
import java.util.stream.IntStream;
import java.util.stream.LongStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Tests for {@link OpenMeteoResponseParser#extractAtmosphericData}'s handling of the REQUIRED
 * hourly series.
 *
 * <p>Every optional series already falls back to {@code null} via bounds-aware accessors
 * ({@code getDoubleValue}/{@code getIntegerValue}). The required series that back
 * {@code CloudData}, the primitive fields of {@code WeatherData}, and
 * {@code AerosolData.boundaryLayerHeightMetres} used to read the resolved index directly, so a
 * short array threw {@code IndexOutOfBoundsException} and a null element threw
 * {@code NullPointerException} — both surfaced identically to the callers' generic
 * {@code catch (Exception e)} as a misleading "Open-Meteo API failure". This pins that every
 * required field now throws {@link IncompleteHourlyDataException} naming itself, instead.
 */
class OpenMeteoResponseParserAtmosphericDataTest {

    private static final int HOUR_COUNT = 5;
    private static final LocalDateTime SOLAR_EVENT_TIME = LocalDateTime.of(2026, 3, 11, 21, 0);
    private static final TargetType TARGET_TYPE = TargetType.SUNSET;

    private static final LocalDate DAY = LocalDate.of(2026, 3, 10);

    /** {@code findBestIndex} resolves 21:00 sunset against {@link #times()} to this index. */
    private static final int RESOLVED_IDX = 2;

    @Test
    @DisplayName("a fully populated hourly response parses without throwing")
    void fullyPopulatedHourly_parsesSuccessfully() {
        OpenMeteoForecastResponse forecast = new OpenMeteoForecastResponse();
        forecast.setHourly(fullHourly());

        var data = OpenMeteoResponseParser.extractAtmosphericData(
                forecast, emptyAirQuality(), "Test Location", SOLAR_EVENT_TIME, TARGET_TYPE);

        assertThat(data.cloud().lowCloudPercent()).isEqualTo(20);
        assertThat(data.weather().visibilityMetres()).isEqualTo(20000);
        assertThat(data.aerosol().boundaryLayerHeightMetres()).isEqualTo(800);
    }

    @ParameterizedTest(name = "{0} truncated before the resolved index throws naming the field")
    @MethodSource("intFields")
    void requiredIntField_truncated_throwsNamingField(RequiredIntField field) {
        OpenMeteoForecastResponse.Hourly h = fullHourly();
        field.setter().accept(h, intList(1).subList(0, RESOLVED_IDX));

        assertThrowsIncomplete(h, field.name());
    }

    @ParameterizedTest(name = "{0} null at the resolved index throws naming the field")
    @MethodSource("intFields")
    void requiredIntField_nullAtIndex_throwsNamingField(RequiredIntField field) {
        OpenMeteoForecastResponse.Hourly h = fullHourly();
        List<Integer> values = new ArrayList<>(intList(1));
        values.set(RESOLVED_IDX, null);
        field.setter().accept(h, values);

        assertThrowsIncomplete(h, field.name());
    }

    @ParameterizedTest(name = "{0} truncated before the resolved index throws naming the field")
    @MethodSource("doubleFields")
    void requiredDoubleField_truncated_throwsNamingField(RequiredDoubleField field) {
        OpenMeteoForecastResponse.Hourly h = fullHourly();
        field.setter().accept(h, doubleList(1.0).subList(0, RESOLVED_IDX));

        assertThrowsIncomplete(h, field.name());
    }

    @ParameterizedTest(name = "{0} null at the resolved index throws naming the field")
    @MethodSource("doubleFields")
    void requiredDoubleField_nullAtIndex_throwsNamingField(RequiredDoubleField field) {
        OpenMeteoForecastResponse.Hourly h = fullHourly();
        List<Double> values = new ArrayList<>(doubleList(1.0));
        values.set(RESOLVED_IDX, null);
        field.setter().accept(h, values);

        assertThrowsIncomplete(h, field.name());
    }

    @ParameterizedTest(name = "{0}: air quality starting {1} day(s) from the forecast is read at the same hour")
    @CsvSource({"SUNSET, -1", "SUNSET, 1", "SUNSET, 0", "SUNRISE, -1", "SUNRISE, 1", "SUNRISE, 0"})
    void airQualityStartingAnotherDay_readsTheForecastHour(TargetType targetType, int dayShift) {
        // Sunrise 04:30 resolves to 05:00 (first at or after); sunset 20:40 to 20:00 (last at or before).
        int chosenHour = targetType == TargetType.SUNRISE ? 5 : 20;
        LocalDateTime event = targetType == TargetType.SUNRISE
                ? DAY.atTime(4, 30) : DAY.atTime(20, 40);

        var aerosol = OpenMeteoResponseParser.extractAtmosphericData(dayForecast(),
                airQualityFrom(DAY.plusDays(dayShift).atStartOfDay(), 72), "Test Location", event,
                targetType).aerosol();

        // Every series encodes the hour's offset from DAY 00:00, so the value names the hour it was read from.
        int hour = chosenHour;
        if (dayShift > 0) {
            assertThat(aerosol.pm25()).isNull();
            assertThat(aerosol.dustUgm3()).isNull();
            assertThat(aerosol.aerosolOpticalDepth()).isNull();
        } else {
            assertThat(aerosol.pm25()).isEqualByComparingTo(BigDecimal.valueOf(100 + hour));
            assertThat(aerosol.dustUgm3()).isEqualByComparingTo(BigDecimal.valueOf(200 + hour));
            assertThat(aerosol.aerosolOpticalDepth()).isEqualByComparingTo(BigDecimal.valueOf(300 + hour));
        }
    }

    @ParameterizedTest(name = "{0}: an air-quality response starting a day later than the event's day is read "
            + "at the same hour of the second day")
    @CsvSource({"SUNSET, 20", "SUNRISE, 5"})
    void airQualityStartingLater_readsTheSecondDaysHour(TargetType targetType, int chosenHour) {
        LocalDateTime event = targetType == TargetType.SUNRISE
                ? DAY.plusDays(1).atTime(4, 30) : DAY.plusDays(1).atTime(20, 40);

        var aerosol = OpenMeteoResponseParser.extractAtmosphericData(dayForecast(),
                airQualityFrom(DAY.plusDays(1).atStartOfDay(), 48), "Test Location", event,
                targetType).aerosol();

        int hour = 24 + chosenHour;
        assertThat(aerosol.pm25()).isEqualByComparingTo(BigDecimal.valueOf(100 + hour));
        assertThat(aerosol.dustUgm3()).isEqualByComparingTo(BigDecimal.valueOf(200 + hour));
        assertThat(aerosol.aerosolOpticalDepth()).isEqualByComparingTo(BigDecimal.valueOf(300 + hour));
    }

    @Test
    @DisplayName("a chosen hour missing from the air-quality time list reads as null, never a neighbour")
    void chosenHourMissingFromAirQuality_isNull() {
        OpenMeteoAirQualityResponse aq = airQualityFrom(DAY.atStartOfDay(), 72);
        aq.getHourly().getTime().set(20, "2026-03-09T20:00");

        assertNoAerosols(aq);
    }

    @Test
    @DisplayName("an air-quality response with values but no time list reads as null")
    void airQualityWithoutTimeList_isNull() {
        OpenMeteoAirQualityResponse aq = airQualityFrom(DAY.atStartOfDay(), 72);
        aq.getHourly().setTime(null);

        assertNoAerosols(aq);
    }

    @Test
    @DisplayName("series shorter than the air-quality time list read as null at the chosen hour")
    void shortSeries_isNull() {
        OpenMeteoAirQualityResponse aq = airQualityFrom(DAY.atStartOfDay(), 72);
        aq.getHourly().setPm25(aq.getHourly().getPm25().subList(0, 20));
        aq.getHourly().setDust(aq.getHourly().getDust().subList(0, 20));
        aq.getHourly().setAerosolOpticalDepth(null);

        assertNoAerosols(aq);
    }

    private static void assertNoAerosols(OpenMeteoAirQualityResponse aq) {
        var aerosol = OpenMeteoResponseParser.extractAtmosphericData(dayForecast(), aq, "Test Location",
                DAY.atTime(20, 40), TargetType.SUNSET).aerosol();

        assertThat(aerosol.pm25()).isNull();
        assertThat(aerosol.dustUgm3()).isNull();
        assertThat(aerosol.aerosolOpticalDepth()).isNull();
    }

    /** A forecast of 72 hours from {@link #DAY} 00:00 UTC. */
    private static OpenMeteoForecastResponse dayForecast() {
        OpenMeteoForecastResponse.Hourly h = new OpenMeteoForecastResponse.Hourly();
        h.setTime(hoursFrom(DAY.atStartOfDay(), 72));
        h.setCloudCoverLow(Collections.nCopies(72, 20));
        h.setCloudCoverMid(Collections.nCopies(72, 30));
        h.setCloudCoverHigh(Collections.nCopies(72, 10));
        h.setVisibility(Collections.nCopies(72, 20000.0));
        h.setWindSpeed10m(Collections.nCopies(72, 5.0));
        h.setWindDirection10m(Collections.nCopies(72, 220));
        h.setPrecipitation(Collections.nCopies(72, 0.0));
        h.setWeatherCode(Collections.nCopies(72, 1));
        h.setRelativeHumidity2m(Collections.nCopies(72, 65));
        h.setShortwaveRadiation(Collections.nCopies(72, 100.0));
        h.setBoundaryLayerHeight(Collections.nCopies(72, 800.0));
        OpenMeteoForecastResponse forecast = new OpenMeteoForecastResponse();
        forecast.setHourly(h);
        return forecast;
    }

    /** Air quality from {@code start}; each value is 100/200/300 plus the hour's offset from DAY 00:00. */
    private static OpenMeteoAirQualityResponse airQualityFrom(LocalDateTime start, int count) {
        long offset = ChronoUnit.HOURS.between(DAY.atStartOfDay(), start);
        OpenMeteoAirQualityResponse.Hourly h = new OpenMeteoAirQualityResponse.Hourly();
        h.setTime(hoursFrom(start, count));
        h.setPm25(LongStream.range(0, count).mapToObj(i -> (double) (100 + offset + i)).toList());
        h.setDust(LongStream.range(0, count).mapToObj(i -> (double) (200 + offset + i)).toList());
        h.setAerosolOpticalDepth(LongStream.range(0, count).mapToObj(i -> (double) (300 + offset + i)).toList());
        OpenMeteoAirQualityResponse aq = new OpenMeteoAirQualityResponse();
        aq.setHourly(h);
        return aq;
    }

    private static List<String> hoursFrom(LocalDateTime start, int count) {
        DateTimeFormatter format = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm");
        return new ArrayList<>(IntStream.range(0, count)
                .mapToObj(i -> start.plusHours(i).format(format)).toList());
    }

    static Stream<RequiredIntField> intFields() {
        return Stream.of(
                new RequiredIntField("cloudCoverLow",
                        OpenMeteoForecastResponse.Hourly::setCloudCoverLow),
                new RequiredIntField("cloudCoverMid",
                        OpenMeteoForecastResponse.Hourly::setCloudCoverMid),
                new RequiredIntField("cloudCoverHigh",
                        OpenMeteoForecastResponse.Hourly::setCloudCoverHigh),
                new RequiredIntField("windDirection10m",
                        OpenMeteoForecastResponse.Hourly::setWindDirection10m),
                new RequiredIntField("relativeHumidity2m",
                        OpenMeteoForecastResponse.Hourly::setRelativeHumidity2m),
                new RequiredIntField("weatherCode",
                        OpenMeteoForecastResponse.Hourly::setWeatherCode));
    }

    static Stream<RequiredDoubleField> doubleFields() {
        return Stream.of(
                new RequiredDoubleField("visibility",
                        OpenMeteoForecastResponse.Hourly::setVisibility),
                new RequiredDoubleField("windSpeed10m",
                        OpenMeteoForecastResponse.Hourly::setWindSpeed10m),
                new RequiredDoubleField("precipitation",
                        OpenMeteoForecastResponse.Hourly::setPrecipitation),
                new RequiredDoubleField("shortwaveRadiation",
                        OpenMeteoForecastResponse.Hourly::setShortwaveRadiation),
                new RequiredDoubleField("boundaryLayerHeight",
                        OpenMeteoForecastResponse.Hourly::setBoundaryLayerHeight));
    }

    private void assertThrowsIncomplete(OpenMeteoForecastResponse.Hourly h, String expectedField) {
        OpenMeteoForecastResponse forecast = new OpenMeteoForecastResponse();
        forecast.setHourly(h);

        assertThatThrownBy(() -> OpenMeteoResponseParser.extractAtmosphericData(
                forecast, emptyAirQuality(), "Test Location", SOLAR_EVENT_TIME, TARGET_TYPE))
                .isInstanceOf(IncompleteHourlyDataException.class)
                .satisfies(ex -> {
                    IncompleteHourlyDataException incomplete = (IncompleteHourlyDataException) ex;
                    assertThat(incomplete.getFieldName()).isEqualTo(expectedField);
                    assertThat(incomplete.getIndex()).isEqualTo(RESOLVED_IDX);
                });
    }

    private static List<String> times() {
        return List.of(
                "2026-03-11T19:00", "2026-03-11T20:00", "2026-03-11T21:00",
                "2026-03-11T22:00", "2026-03-11T23:00");
    }

    private static OpenMeteoForecastResponse.Hourly fullHourly() {
        OpenMeteoForecastResponse.Hourly h = new OpenMeteoForecastResponse.Hourly();
        h.setTime(times());
        h.setCloudCoverLow(intList(20));
        h.setCloudCoverMid(intList(30));
        h.setCloudCoverHigh(intList(10));
        h.setVisibility(doubleList(20000.0));
        h.setWindSpeed10m(doubleList(5.0));
        h.setWindDirection10m(intList(220));
        h.setPrecipitation(doubleList(0.0));
        h.setWeatherCode(intList(1));
        h.setRelativeHumidity2m(intList(65));
        h.setShortwaveRadiation(doubleList(100.0));
        h.setBoundaryLayerHeight(doubleList(800.0));
        return h;
    }

    private static List<Integer> intList(int value) {
        List<Integer> list = new ArrayList<>();
        for (int i = 0; i < HOUR_COUNT; i++) {
            list.add(value);
        }
        return list;
    }

    private static List<Double> doubleList(double value) {
        List<Double> list = new ArrayList<>();
        for (int i = 0; i < HOUR_COUNT; i++) {
            list.add(value);
        }
        return list;
    }

    private static OpenMeteoAirQualityResponse emptyAirQuality() {
        OpenMeteoAirQualityResponse aq = new OpenMeteoAirQualityResponse();
        aq.setHourly(new OpenMeteoAirQualityResponse.Hourly());
        return aq;
    }

    private record RequiredIntField(String name,
            BiConsumer<OpenMeteoForecastResponse.Hourly, List<Integer>> setter) {
        @Override
        public String toString() {
            return name;
        }
    }

    private record RequiredDoubleField(String name,
            BiConsumer<OpenMeteoForecastResponse.Hourly, List<Double>> setter) {
        @Override
        public String toString() {
            return name;
        }
    }
}
