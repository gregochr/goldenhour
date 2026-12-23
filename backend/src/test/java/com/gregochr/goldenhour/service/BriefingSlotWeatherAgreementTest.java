package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.OpenMeteoAirQualityResponse;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.function.IntFunction;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;

/**
 * Lock: ONE Open-Meteo response read by {@link BriefingSlotBuilder} (the map panel and the four-day sheet) and by
 * {@link OpenMeteoResponseParser#extractAtmosphericData} (the stored forecast row) gives the same temperature, wind
 * speed, wind direction and rain chance for the same window. Every hour holds its own values, so a reader that
 * indexes a neighbouring hour fails.
 */
@ExtendWith(MockitoExtension.class)
class BriefingSlotWeatherAgreementTest {

    private static final LocalDate DAY = LocalDate.of(2026, 3, 25);
    private static final LocalDateTime SUNSET = LocalDateTime.of(2026, 3, 25, 18, 0);
    private static final int EVENT_INDEX = 18;

    @Mock
    private SolarService solarService;
    @Mock
    private LocationService locationService;
    @Mock
    private TideFactDeriver tideFactDeriver;
    @Mock
    private TideExtremeRepository tideExtremeRepository;
    @Mock
    private EclipseSightAssembler eclipseSightAssembler;

    /** A sky place and a wood: the two slot kinds the builder has. */
    enum Kind {
        SKY, CANOPY
    }

    @ParameterizedTest
    @EnumSource(Kind.class)
    @DisplayName("the slot and the stored-row parser read the same temperature, wind and rain chance")
    void slotAndParserAgree(Kind kind) {
        LocationEntity location = LocationEntity.builder()
                .id(7L).name("Hill").lat(54.8).lon(-1.6)
                .locationType(Set.of(kind == Kind.SKY ? LocationType.LANDSCAPE : LocationType.WOODLAND))
                .tideType(Set.of()).solarEventType(Set.of())
                .enabled(true).createdAt(LocalDateTime.of(2026, 1, 1, 0, 0)).build();
        when(solarService.sunsetUtc(54.8, -1.6, DAY)).thenReturn(SUNSET);
        OpenMeteoForecastResponse forecast = hourlyWithDistinctHours();
        BriefingSlotBuilder builder = new BriefingSlotBuilder(solarService, locationService, tideFactDeriver,
                new BriefingVerdictEvaluator(), new WoodlandVerdictEvaluator(),
                tideExtremeRepository, eclipseSightAssembler);

        BriefingSlot slot = builder.buildSlot(
                new BriefingSlotBuilder.LocationWeather(location, forecast), DAY, TargetType.SUNSET);
        AtmosphericData row = OpenMeteoResponseParser.extractAtmosphericData(
                forecast, airQuality(), "Hill", SUNSET, TargetType.SUNSET);

        assertThat(slot.canopy()).isEqualTo(kind == Kind.CANOPY);
        assertThat(slot.weather().temperatureCelsius()).isEqualTo(row.comfort().temperatureCelsius())
                .isEqualTo(10.0 + EVENT_INDEX);
        assertThat(slot.weather().apparentTemperatureCelsius())
                .isEqualTo(row.comfort().apparentTemperatureCelsius()).isEqualTo(5.0 + EVENT_INDEX);
        assertThat(slot.weather().windSpeedMs()).isEqualByComparingTo(row.weather().windSpeedMs())
                .isEqualByComparingTo(BigDecimal.valueOf(1.0 + EVENT_INDEX));
        assertThat(slot.weather().windDirectionDegrees()).isEqualTo(row.weather().windDirectionDegrees())
                .isEqualTo(EVENT_INDEX * 10);
        assertThat(slot.weather().precipitationProbabilityPercent())
                .isEqualTo(row.comfort().precipitationProbability()).isEqualTo(EVENT_INDEX * 3);
    }

    private static <T> List<T> hours(IntFunction<T> value) {
        List<T> values = new ArrayList<>();
        for (int i = 0; i < 24; i++) {
            values.add(value.apply(i));
        }
        return values;
    }

    /** Every hour of the day holds a value of its own for each series the comparison reads. */
    private static OpenMeteoForecastResponse hourlyWithDistinctHours() {
        OpenMeteoForecastResponse.Hourly h = new OpenMeteoForecastResponse.Hourly();
        h.setTime(hours(i -> DAY.atStartOfDay().plusHours(i).toString()));
        h.setCloudCoverLow(hours(i -> 20));
        h.setCloudCoverMid(hours(i -> 30));
        h.setCloudCoverHigh(hours(i -> 40));
        h.setVisibility(hours(i -> 15000.0));
        h.setRelativeHumidity2m(hours(i -> 70));
        h.setPrecipitation(hours(i -> 0.0));
        h.setWeatherCode(hours(i -> 1));
        h.setShortwaveRadiation(hours(i -> 100.0));
        h.setBoundaryLayerHeight(hours(i -> 500.0));
        h.setTemperature2m(hours(i -> 10.0 + i));
        h.setApparentTemperature(hours(i -> 5.0 + i));
        h.setWindSpeed10m(hours(i -> 1.0 + i));
        h.setWindDirection10m(hours(i -> i * 10));
        h.setPrecipitationProbability(hours(i -> i * 3));
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(h);
        return response;
    }

    private static OpenMeteoAirQualityResponse airQuality() {
        OpenMeteoAirQualityResponse response = new OpenMeteoAirQualityResponse();
        response.setHourly(new OpenMeteoAirQualityResponse.Hourly());
        return response;
    }
}
