package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.ForecastRequest;
import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.TriageRule;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.service.evaluation.SlotAtmosphereWriter;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.AZIMUTH;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LAT;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.LON;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.SUNSET;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.cells;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.flat;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.response;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * {@code rescue} mode through {@link ForecastService}: triage reads the swapped figures, and a retried
 * rescued slot with no blend is neither triaged nor saved.
 */
class ForecastServiceLowCloudRescueTest {

    private static final LocalDate DATE = LocalDate.of(2030, 1, 15);
    private static final LocationEntity LOCATION = LocationEntity.builder()
            .id(1L).name("Bamburgh").lat(LAT).lon(LON).locationType(Set.of(LocationType.LANDSCAPE)).build();

    private final ForecastEvaluationRepository repository = mock(ForecastEvaluationRepository.class);
    private final SlotAtmosphereWriter writer = mock(SlotAtmosphereWriter.class);

    private static TestAtmosphericData today() {
        return TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(TargetType.SUNSET)
                .directionalCloud(new DirectionalCloudData(85, 10, 10, 10, 10, 10, 85));
    }

    private static CloudPointCache cache(int blend) {
        return new CloudPointCache(cells(response(90, 40, 30, flat(blend))));
    }

    private static LowCloudBlendStep step(String mode) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        properties.setMode(mode);
        return new LowCloudBlendStep(properties, new WeatherTriageEvaluator());
    }

    /** A service whose augmentation steps each hand on the data they were given. */
    private ForecastService service(AtmosphericData fetched, LowCloudBlendStep step) {
        SolarService solar = mock(SolarService.class);
        when(solar.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(solar.sunsetAzimuthDeg(LAT, LON, DATE)).thenReturn(AZIMUTH);
        OpenMeteoService openMeteo = mock(OpenMeteoService.class);
        WeatherExtractionResult extraction = new WeatherExtractionResult(fetched, null, null);
        ForecastRequest request = new ForecastRequest(LAT, LON, "Bamburgh", DATE, TargetType.SUNSET);
        when(openMeteo.getAtmosphericDataFromCache(eq(request), eq(SUNSET),
                eq(Map.of("k", extraction)))).thenReturn(extraction);
        ForecastDataAugmentor augmentor = mock(ForecastDataAugmentor.class,
                invocation -> invocation.getArgument(0));
        when(repository.save(argThat((ForecastEvaluationEntity e) -> e != null && DATE.equals(e.getTargetDate()))))
                .thenAnswer(inv -> inv.getArgument(0));
        return new ForecastService(solar, openMeteo, augmentor, repository,
                mock(ApplicationEventPublisher.class), new WeatherTriageEvaluator(), writer,
                Clock.fixed(Instant.parse("2030-01-15T09:00:00Z"), ZoneOffset.UTC), new AppBuild("v1.0.0"), step);
    }

    private static PrefetchedInputs inputs(AtmosphericData fetched, CloudPointCache cache) {
        return new PrefetchedInputs(Map.of("k", new WeatherExtractionResult(fetched, null, null)), cache,
                null, null);
    }

    private ForecastPreEvalResult collect(String mode, AtmosphericData fetched) {
        return service(fetched, step(mode)).fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET, Set.of(),
                EvaluationModel.HAIKU, null, inputs(fetched, cache(30)));
    }

    private Optional<ForecastPreEvalResult> retry(LowCloudBlendStep step, CloudPointCache cache) {
        AtmosphericData fetched = today().build();
        return service(fetched, step).fetchWeatherAndTriageRescued(LOCATION, DATE, TargetType.SUNSET, Set.of(),
                EvaluationModel.HAIKU, inputs(fetched, cache));
    }

    @Test
    @DisplayName("rescue: a slot refused on low cloud goes on to Claude with the blend's figures")
    void rescued() {
        ForecastPreEvalResult record = collect("record", today().build());
        assertThat(record.triaged()).isTrue();

        ForecastPreEvalResult result = collect("rescue", today().build());

        assertThat(result.triaged()).isFalse();
        assertThat(result.atmosphericData().directionalCloud().solarLowCloudPercent())
                .isEqualTo(LowCloudBlend.Tables.ONE_DAY.cone(30));
        ArgumentCaptor<AtmosphericData> reading = ArgumentCaptor.forClass(AtmosphericData.class);
        verify(writer, org.mockito.Mockito.times(2)).write(eq(LOCATION), eq(DATE), eq(TargetType.SUNSET),
                reading.capture());
        assertThat(reading.getValue().directionalCloud().solarLowCloudPercent()).isEqualTo(85);
    }

    @Test
    @DisplayName("rescue: a rescued slot is still refused by rain, and by visibility")
    void rainAndVisibilityStillRefuse() {
        ForecastPreEvalResult rain = collect("rescue", today().precipitation(new BigDecimal("3.0")).build());
        ForecastPreEvalResult fog = collect("rescue", today().visibility(3000).build());

        assertThat(rain.triaged()).isTrue();
        assertThat(rain.triageReason()).isEqualTo("Precipitation 3.0 mm — active rain");
        assertThat(fog.triaged()).isTrue();
        assertThat(fog.triageReason()).isEqualTo("Visibility 3000 m — poor visibility");
    }

    @Test
    @DisplayName("retry: with the blend there, the rescued slot is reconstructed and not triaged")
    void retryRescues() {
        ForecastPreEvalResult result = retry(step("rescue"), cache(30)).orElseThrow();

        assertThat(result.triaged()).isFalse();
        assertThat(result.atmosphericData().directionalCloud().solarLowCloudPercent())
                .isEqualTo(LowCloudBlend.Tables.ONE_DAY.cone(30));
    }

    @Test
    @DisplayName("retry: a blend that now says no stands the slot down as usual")
    void retryBlendSaysNo() {
        ForecastPreEvalResult result = retry(step("rescue"), cache(80)).orElseThrow();

        assertThat(result.triaged()).isTrue();
        assertThat(result.triageCategory()).isEqualTo(
                new WeatherTriageEvaluator().evaluate(today().build(), 0).orElseThrow().triageReason());
        verify(repository).save(argThat((ForecastEvaluationEntity e) -> e.getTriage() != null));
        assertThat(new WeatherTriageEvaluator().evaluate(today().build(), 0).orElseThrow().rule())
                .isEqualTo(TriageRule.HIGH_CLOUD);
    }

    @Test
    @DisplayName("retry: no blend, no cloud cache or no record leaves the slot alone, with no row saved")
    void retryWithoutABlend() {
        CloudPointCache noBlend = new CloudPointCache(cells(response(90, 40, 30, null)));
        Map<String, OpenMeteoForecastResponse> empty = Map.of();

        assertThat(retry(step("rescue"), noBlend)).isEmpty();
        assertThat(retry(step("rescue"), new CloudPointCache(empty))).isEmpty();
        assertThat(retry(step("rescue"), null)).isEmpty();
        assertThat(retry(step("off"), cache(30))).isEmpty();

        verifyNoInteractions(repository);
    }

    @Test
    @DisplayName("retry: a rescue that was called for but not applied leaves the slot alone")
    void retryWithAFailedSwap() {
        LowCloudBlendStep half = mock(LowCloudBlendStep.class, invocation ->
                ((AtmosphericData) invocation.getArgument(0))
                        .withLowCloudBlend(new LowCloudBlendRecord(85, 30, 30, true)));

        assertThat(retry(half, cache(30))).isEmpty();

        verify(repository, never()).save(argThat((ForecastEvaluationEntity e) -> e != null));
        verify(writer).write(eq(LOCATION), eq(DATE), eq(TargetType.SUNSET),
                argThat(d -> d.directionalCloud().solarLowCloudPercent() == 85));
    }
}
