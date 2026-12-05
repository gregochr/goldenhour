package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.config.AppBuild;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.exception.WeatherDataFetchException;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.ForecastRequest;
import com.gregochr.goldenhour.model.LocationTaskEvent;
import com.gregochr.goldenhour.model.LocationTaskState;
import com.gregochr.goldenhour.model.TriageResult;
import com.gregochr.goldenhour.model.TriageRule;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.service.evaluation.SlotAtmosphereWriter;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatcher;
import org.mockito.InOrder;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.context.ApplicationEvent;
import org.springframework.context.ApplicationEventPublisher;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins the order and the values of {@link ForecastService#fetchWeatherAndTriage}'s side effects: progress
 * events, weather fetch, augmentation, the readings write, the triage check, the stand-down save.
 */
@ExtendWith(MockitoExtension.class)
class ForecastServiceStepOrderTest {

    private static final LocationEntity LOCATION = LocationEntity.builder()
            .id(1L).name("Bamburgh").lat(55.6).lon(-1.7).build();
    private static final LocalDate DATE = LocalDate.of(2026, 6, 21);
    private static final LocalDateTime SUNSET = LocalDateTime.of(2026, 6, 21, 20, 47);
    private static final String TASK_KEY = "Bamburgh|2026-06-21|SUNSET";
    private static final int AZIMUTH = 300;
    private static final int DAYS_AHEAD = -51;

    @Mock
    private SolarService solarService;
    @Mock
    private OpenMeteoService openMeteoService;
    @Mock
    private ForecastDataAugmentor augmentor;
    @Mock
    private ForecastEvaluationRepository repository;
    @Mock
    private ApplicationEventPublisher eventPublisher;
    @Mock
    private WeatherTriageEvaluator weatherTriageEvaluator;
    @Mock
    private SlotAtmosphereWriter slotAtmosphereWriter;
    @Spy
    private Clock clock = Clock.fixed(Instant.parse("2026-08-11T12:00:00Z"), ZoneOffset.UTC);
    @Spy
    private AppBuild appBuild = new AppBuild("v2.28.0");

    @InjectMocks
    private ForecastService forecastService;

    private static ArgumentMatcher<ApplicationEvent> state(LocationTaskState expected) {
        return e -> ((LocationTaskEvent) e).getState() == expected;
    }

    private JobRunEntity jobRun() {
        JobRunEntity jobRun = new JobRunEntity();
        jobRun.setId(7L);
        return jobRun;
    }

    private AtmosphericData data() {
        return TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(TargetType.SUNSET).build();
    }

    /** Every augmentor step passes the data straight through (lenient: a test may stop part-way). */
    private void passThrough(AtmosphericData data) {
        lenient().when(solarService.sunsetUtc(55.6, -1.7, DATE)).thenReturn(SUNSET);
        lenient().when(solarService.sunsetAzimuthDeg(55.6, -1.7, DATE)).thenReturn(AZIMUTH);
        lenient().when(augmentor.augmentWithDirectionalCloud(any(), anyDouble(), anyDouble(), anyInt(), any(),
                any(), any())).thenReturn(data);
        lenient().when(augmentor.augmentWithCloudApproach(any(), anyDouble(), anyDouble(), anyInt(), any(),
                any(), any(), any())).thenReturn(data);
        lenient().when(augmentor.augmentWithTideData(any(), any(), any(), any(), anyDouble(), anyDouble(), any(),
                any())).thenReturn(data);
        lenient().when(augmentor.augmentWithLocationOrientation(any(), any())).thenReturn(data);
        lenient().when(augmentor.augmentWithStormSurge(any(), any(), any(), any(), any())).thenReturn(data);
        lenient().when(augmentor.augmentWithInversionScore(any(), any(), anyBoolean())).thenReturn(data);
        lenient().when(augmentor.augmentWithValleyMist(any(), anyBoolean())).thenReturn(data);
        lenient().when(augmentor.augmentWithCoastalMist(any(), any(), any())).thenReturn(data);
        lenient().when(augmentor.augmentWithBluebellConditions(any(), any(), any(), any())).thenReturn(data);
    }

    private List<LocationTaskEvent> capturedEvents(int expected) {
        ArgumentCaptor<ApplicationEvent> captor = ArgumentCaptor.forClass(ApplicationEvent.class);
        verify(eventPublisher, times(expected)).publishEvent(captor.capture());
        return captor.getAllValues().stream().map(LocationTaskEvent.class::cast).toList();
    }

    private void assertEventsAreForTheSlot(List<LocationTaskEvent> events) {
        assertThat(events).allSatisfy(e -> {
            assertThat(e.getJobRunId()).isEqualTo(7L);
            assertThat(e.getTaskKey()).isEqualTo(TASK_KEY);
            assertThat(e.getLocationName()).isEqualTo("Bamburgh");
            assertThat(e.getTargetDate()).isEqualTo("2026-06-21");
            assertThat(e.getTargetType()).isEqualTo("SUNSET");
        });
    }

    @Test
    @DisplayName("a triaged slot runs its steps in order and publishes and saves the slot's own values")
    void triagedSlot_runsEveryStepInOrder() {
        AtmosphericData data = data();
        passThrough(data);
        when(openMeteoService.getAtmosphericDataWithResponse(any(ForecastRequest.class), any(), any()))
                .thenReturn(new WeatherExtractionResult(data, null));
        when(weatherTriageEvaluator.evaluate(eq(data), eq(DAYS_AHEAD)))
                .thenReturn(Optional.of(new TriageResult("Heavy cloud", TriageRule.HIGH_CLOUD)));
        when(repository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET, Set.of(TideType.HIGH),
                EvaluationModel.SONNET, jobRun());

        InOrder order = inOrder(solarService, eventPublisher, openMeteoService, augmentor,
                slotAtmosphereWriter, weatherTriageEvaluator, repository);
        order.verify(solarService).sunsetUtc(55.6, -1.7, DATE);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_WEATHER)));
        order.verify(openMeteoService).getAtmosphericDataWithResponse(any(ForecastRequest.class), any(), any());
        order.verify(solarService).sunsetAzimuthDeg(55.6, -1.7, DATE);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_CLOUD)));
        order.verify(augmentor).augmentWithDirectionalCloud(any(), anyDouble(), anyDouble(), anyInt(), any(),
                any(), any());
        order.verify(augmentor).augmentWithCloudApproach(any(), anyDouble(), anyDouble(), anyInt(), any(),
                any(), any(), any());
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_TIDES)));
        order.verify(augmentor).augmentWithTideData(any(), any(), any(), any(), anyDouble(), anyDouble(), any(),
                any());
        order.verify(augmentor).augmentWithLocationOrientation(any(), any());
        order.verify(augmentor).augmentWithStormSurge(any(), any(), any(), any(), any());
        order.verify(augmentor).augmentWithInversionScore(any(), any(), anyBoolean());
        order.verify(augmentor).augmentWithValleyMist(any(), anyBoolean());
        order.verify(augmentor).augmentWithCoastalMist(any(), any(), any());
        order.verify(augmentor).augmentWithBluebellConditions(any(), any(), any(), any());
        order.verify(slotAtmosphereWriter).write(any(), any(), any(), any());
        order.verify(weatherTriageEvaluator).evaluate(eq(data), eq(DAYS_AHEAD));
        order.verify(repository).save(any(ForecastEvaluationEntity.class));
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.TRIAGED)));

        List<LocationTaskEvent> events = capturedEvents(4);
        assertThat(events).extracting(LocationTaskEvent::getState).containsExactly(
                LocationTaskState.FETCHING_WEATHER, LocationTaskState.FETCHING_CLOUD,
                LocationTaskState.FETCHING_TIDES, LocationTaskState.TRIAGED);
        assertEventsAreForTheSlot(events);
        verifyNoMoreInteractions(eventPublisher);

        ArgumentCaptor<ForecastEvaluationEntity> saved = ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        verify(repository).save(saved.capture());
        ForecastEvaluationEntity entity = saved.getValue();
        assertThat(entity.getLocation()).isSameAs(LOCATION);
        assertThat(entity.getLocationLat()).isEqualTo(BigDecimal.valueOf(55.6));
        assertThat(entity.getLocationLon()).isEqualTo(BigDecimal.valueOf(-1.7));
        assertThat(entity.getTargetDate()).isEqualTo(DATE);
        assertThat(entity.getTargetType()).isEqualTo(TargetType.SUNSET);
        assertThat(entity.getDaysAhead()).isEqualTo(DAYS_AHEAD);
        assertThat(entity.getSolarEventTime()).isEqualTo(SUNSET);
        assertThat(entity.getEvaluationModel()).isEqualTo(EvaluationModel.SONNET);
        assertThat(entity.getAzimuthDeg()).isEqualTo(AZIMUTH);
        assertThat(entity.getTriage().getMessage()).contains("Heavy cloud");
    }

    @Test
    @DisplayName("a failed weather fetch publishes FETCHING_WEATHER then FAILED and throws, touching nothing else")
    void failedFetch_publishesFailedThenThrows() {
        when(solarService.sunsetUtc(55.6, -1.7, DATE)).thenReturn(SUNSET);
        when(openMeteoService.getAtmosphericDataWithResponse(any(ForecastRequest.class), any(), any()))
                .thenThrow(new RuntimeException("timeout"));

        assertThatThrownBy(() -> forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, jobRun()))
                .isInstanceOf(WeatherDataFetchException.class);

        InOrder order = inOrder(eventPublisher, openMeteoService, solarService);
        order.verify(solarService).sunsetUtc(55.6, -1.7, DATE);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_WEATHER)));
        order.verify(openMeteoService).getAtmosphericDataWithResponse(any(ForecastRequest.class), any(), any());
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FAILED)));
        verifyNoMoreInteractions(eventPublisher, solarService);
        verifyNoInteractions(augmentor, slotAtmosphereWriter, weatherTriageEvaluator, repository);

        List<LocationTaskEvent> events = capturedEvents(2);
        assertEventsAreForTheSlot(events);
        LocationTaskEvent failed = events.get(1);
        assertThat(failed.getErrorMessage()).isEqualTo(ForecastService.truncateForPanel(
                "Weather data fetch failed for Bamburgh SUNSET: timeout"));
        assertThat(failed.getFailedStep()).isEqualTo("FETCHING_WEATHER");
    }

    @Test
    @DisplayName("prefetched weather is read from the cache, never fetched from the API, and the cache is "
            + "handed to the cloud augmentation")
    void prefetchedWeather_usesCacheNotApi() {
        AtmosphericData data = data();
        passThrough(data);
        CloudPointCache cloudCache = new CloudPointCache(Map.of());
        Map<String, WeatherExtractionResult> weather = Map.of("k", new WeatherExtractionResult(data, null));
        when(openMeteoService.getAtmosphericDataFromCache(any(ForecastRequest.class), eq(SUNSET), eq(weather)))
                .thenReturn(new WeatherExtractionResult(data, null));
        when(weatherTriageEvaluator.evaluate(data, DAYS_AHEAD)).thenReturn(Optional.empty());

        ForecastPreEvalResult result = forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, jobRun(), new PrefetchedInputs(weather, cloudCache, null, null));

        assertThat(result.triaged()).isFalse();
        assertThat(result.taskKey()).isEqualTo(TASK_KEY);
        InOrder order = inOrder(eventPublisher, openMeteoService, augmentor);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_WEATHER)));
        order.verify(openMeteoService).getAtmosphericDataFromCache(any(ForecastRequest.class), eq(SUNSET),
                eq(weather));
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_CLOUD)));
        order.verify(augmentor).augmentWithDirectionalCloud(any(), anyDouble(), anyDouble(), anyInt(), any(),
                any(), eq(cloudCache));
        verify(openMeteoService, never()).getAtmosphericDataWithResponse(any(ForecastRequest.class), any(), any());
        assertThat(capturedEvents(2)).extracting(LocationTaskEvent::getState)
                .containsExactly(LocationTaskState.FETCHING_WEATHER, LocationTaskState.FETCHING_CLOUD);
        verifyNoMoreInteractions(eventPublisher);
    }

    @Test
    @DisplayName("an empty prefetched map throws 'could not be fetched' after FETCHING_WEATHER and FAILED")
    void emptyPrefetchedMap_failsSayingWeatherCouldNotBeFetched() {
        when(solarService.sunsetUtc(55.6, -1.7, DATE)).thenReturn(SUNSET);

        assertThatThrownBy(() -> forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, jobRun(),
                new PrefetchedInputs(Map.of(), new CloudPointCache(Map.of()), null, null)))
                .isInstanceOf(WeatherDataFetchException.class)
                .hasMessage("Weather data fetch failed for Bamburgh SUNSET: Weather data could not be fetched.");

        InOrder order = inOrder(eventPublisher, openMeteoService);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_WEATHER)));
        order.verify(openMeteoService).getAtmosphericDataFromCache(any(ForecastRequest.class), eq(SUNSET),
                eq(Map.of()));
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FAILED)));
        verifyNoMoreInteractions(eventPublisher, solarService);
        verifyNoInteractions(augmentor, slotAtmosphereWriter, weatherTriageEvaluator, repository);
        List<LocationTaskEvent> events = capturedEvents(2);
        assertThat(events.get(1).getFailedStep()).isEqualTo("FETCHING_WEATHER");
        assertThat(events.get(1).getErrorMessage())
                .isEqualTo("Weather data fetch failed for Bamburgh SUNSET: Weather data could not be fetched.");
    }

    @Test
    @DisplayName("null atmospheric data publishes FAILED with the untruncated message, a null cause, and stops")
    void nullAtmosphericData_failsWithNullCauseAndStops() {
        when(solarService.sunsetUtc(55.6, -1.7, DATE)).thenReturn(SUNSET);
        when(openMeteoService.getAtmosphericDataWithResponse(any(ForecastRequest.class), any(), any()))
                .thenReturn(new WeatherExtractionResult(null, null));

        assertThatThrownBy(() -> forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, jobRun()))
                .isInstanceOfSatisfying(WeatherDataFetchException.class, e -> {
                    assertThat(e.getMessage()).isEqualTo("Weather service returned null for Bamburgh SUNSET");
                    assertThat(e.getCause()).isNull();
                });

        InOrder order = inOrder(eventPublisher, openMeteoService);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_WEATHER)));
        order.verify(openMeteoService).getAtmosphericDataWithResponse(any(ForecastRequest.class), any(), any());
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FAILED)));
        verifyNoMoreInteractions(eventPublisher, solarService);
        verifyNoInteractions(augmentor, slotAtmosphereWriter, weatherTriageEvaluator, repository);
        LocationTaskEvent failed = capturedEvents(2).get(1);
        assertThat(failed.getErrorMessage()).isEqualTo("Weather service returned null for Bamburgh SUNSET");
        assertThat(failed.getFailedStep()).isEqualTo("FETCHING_WEATHER");
    }

    @Test
    @DisplayName("empty tide types publish no FETCHING_TIDES, yet the tide augmentor still gets the empty set")
    void emptyTideTypes_noTidesEventButAugmentorStillCalled() {
        AtmosphericData data = data();
        passThrough(data);
        when(openMeteoService.getAtmosphericDataWithResponse(any(ForecastRequest.class), any(), any()))
                .thenReturn(new WeatherExtractionResult(data, null));
        when(weatherTriageEvaluator.evaluate(data, DAYS_AHEAD)).thenReturn(Optional.empty());

        forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET, Set.of(),
                EvaluationModel.SONNET, jobRun());

        InOrder order = inOrder(eventPublisher, augmentor);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_CLOUD)));
        order.verify(augmentor).augmentWithTideData(eq(data), eq(1L), eq(SUNSET), eq(Set.of()), eq(55.6),
                eq(-1.7), eq(TargetType.SUNSET), isNull());
        order.verify(augmentor).augmentWithLocationOrientation(any(), any());
        assertThat(capturedEvents(2)).extracting(LocationTaskEvent::getState)
                .containsExactly(LocationTaskState.FETCHING_WEATHER, LocationTaskState.FETCHING_CLOUD);
        verifyNoMoreInteractions(eventPublisher);
    }

    @Test
    @DisplayName("a throwing slot-atmosphere writer is logged and the run carries on to triage and returns")
    void writerThrows_runContinuesToTriage() {
        AtmosphericData data = data();
        passThrough(data);
        when(openMeteoService.getAtmosphericDataWithResponse(any(ForecastRequest.class), any(), any()))
                .thenReturn(new WeatherExtractionResult(data, null));
        doThrow(new RuntimeException("db down")).when(slotAtmosphereWriter).write(any(), any(), any(), any());
        when(weatherTriageEvaluator.evaluate(data, DAYS_AHEAD)).thenReturn(Optional.empty());

        ForecastPreEvalResult result = forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, jobRun());

        assertThat(result.triaged()).isFalse();
        assertThat(result.atmosphericData()).isSameAs(data);
        assertThat(result.azimuth()).isEqualTo(AZIMUTH);
        InOrder order = inOrder(augmentor, slotAtmosphereWriter, weatherTriageEvaluator);
        order.verify(augmentor).augmentWithBluebellConditions(any(), any(), any(), any());
        order.verify(slotAtmosphereWriter).write(LOCATION, DATE, TargetType.SUNSET, data);
        order.verify(weatherTriageEvaluator).evaluate(data, DAYS_AHEAD);
        verifyNoInteractions(repository);
        assertThat(capturedEvents(2)).extracting(LocationTaskEvent::getState)
                .containsExactly(LocationTaskState.FETCHING_WEATHER, LocationTaskState.FETCHING_CLOUD);
        verifyNoMoreInteractions(eventPublisher);
    }
}
