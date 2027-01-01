package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.service.evaluation.SlotAtmosphereWriter;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * A slot whose air-quality fetch failed still goes through {@link ForecastService#fetchWeatherAndTriage}: the
 * real {@link OpenMeteoService} and triage rules over a mocked client, so no rating is lost to a missing
 * aerosol reading.
 */
class ForecastServiceAirQualityTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 21);
    private static final LocalDateTime SUNSET = LocalDateTime.of(2026, 6, 21, 20, 47);

    @Test
    @DisplayName("a slot with no air quality is triaged and returned rather than thrown")
    void fetchWeatherAndTriage_airQualityFailed_triagesAndReturns() {
        LocationEntity location = LocationEntity.builder()
                .id(1L).name("Durham UK").lat(54.7753).lon(-1.5849).build();
        OpenMeteoClient client = mock(OpenMeteoClient.class);
        when(client.fetchForecast(54.7753, -1.5849)).thenReturn(overcast());
        when(client.fetchAirQuality(54.7753, -1.5849)).thenThrow(new RuntimeException("AQ endpoint down"));
        SolarService solar = mock(SolarService.class);
        when(solar.sunsetUtc(54.7753, -1.5849, DATE)).thenReturn(SUNSET);
        when(solar.sunsetAzimuthDeg(54.7753, -1.5849, DATE)).thenReturn(310);
        // Every augmentation step passes its data through; the location is not eligible for any of them.
        ForecastDataAugmentor augmentor = mock(ForecastDataAugmentor.class,
                invocation -> invocation.getArgument(0));
        ForecastEvaluationRepository repository = mock(ForecastEvaluationRepository.class);
        ForecastService service = new ForecastService(solar,
                new OpenMeteoService(client, mock(JobRunService.class)), augmentor, repository,
                mock(ApplicationEventPublisher.class), new WeatherTriageEvaluator(),
                mock(SlotAtmosphereWriter.class),
                Clock.fixed(Instant.parse("2026-06-21T12:00:00Z"), ZoneOffset.UTC), new AppBuild("v1.0.0"),
                new LowCloudBlendRecorder(new LowCloudBlendProperties(), new WeatherTriageEvaluator()));

        ForecastPreEvalResult result = service.fetchWeatherAndTriage(location, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, null);

        assertThat(result.triaged()).isTrue();
        assertThat(result.triageReason()).isEqualTo("Low cloud cover 95% — sun blocked");
        assertThat(result.atmosphericData().aerosol().pm25()).isNull();
        ArgumentCaptor<ForecastEvaluationEntity> saved = ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(repository).save(saved.capture());
        assertThat(saved.getValue().getPm25()).isNull();
        assertThat(saved.getValue().getDust()).isNull();
        assertThat(saved.getValue().getAerosolOpticalDepth()).isNull();
        assertThat(saved.getValue().getBoundaryLayerHeight()).isEqualTo(1200);
    }

    private static OpenMeteoForecastResponse overcast() {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(List.of("2026-06-21T20:47"));
        hourly.setCloudCoverLow(List.of(95));
        hourly.setCloudCoverMid(List.of(50));
        hourly.setCloudCoverHigh(List.of(30));
        hourly.setVisibility(List.of(22000.0));
        hourly.setWindSpeed10m(List.of(4.0));
        hourly.setWindDirection10m(List.of(225));
        hourly.setPrecipitation(List.of(0.0));
        hourly.setWeatherCode(List.of(3));
        hourly.setRelativeHumidity2m(List.of(62));
        hourly.setBoundaryLayerHeight(List.of(1200.0));
        hourly.setShortwaveRadiation(List.of(180.0));
        response.setHourly(hourly);
        return response;
    }
}
