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
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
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
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.ArgumentMatchers.same;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins the order and the values of {@link ForecastService#fetchWeatherAndTriage}'s side effects: progress
 * events, weather fetch, augmentation, the readings write, the triage check, the stand-down save.
 *
 * <p>Every stub and verification names the slot's own values: the location's latitude and longitude, the
 * azimuth, the solar event time, the date, target type, tide types and job run, and a DISTINCT
 * {@link AtmosphericData} instance at each step of the augmentation chain (matched with {@code same}), so a
 * step that is handed the wrong coordinates, input or time fails. The only wildcard is the "now" the cloud
 * approach step is given, which is the wall clock and cannot be known.
 */
@ExtendWith(MockitoExtension.class)
class ForecastServiceStepOrderTest {

    private static final LocationEntity LOCATION = LocationEntity.builder()
            .id(1L).name("Bamburgh").lat(55.6).lon(-1.7).build();
    private static final double LAT = 55.6;
    private static final double LON = -1.7;
    private static final LocalDate DATE = LocalDate.of(2026, 6, 21);
    private static final LocalDateTime SUNSET = LocalDateTime.of(2026, 6, 21, 20, 47);
    private static final String TASK_KEY = "Bamburgh|2026-06-21|SUNSET";
    private static final String BAMBURGH = "Bamburgh";
    private static final int AZIMUTH = 300;
    private static final int DAYS_AHEAD = -51;
    private static final ForecastRequest REQUEST = new ForecastRequest(LAT, LON, BAMBURGH, DATE, TargetType.SUNSET);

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

    private final JobRunEntity jobRun = newJobRun();
    private final OpenMeteoForecastResponse forecastResponse = new OpenMeteoForecastResponse();

    private static JobRunEntity newJobRun() {
        JobRunEntity run = new JobRunEntity();
        run.setId(7L);
        return run;
    }

    private static ArgumentMatcher<ApplicationEvent> state(LocationTaskState expected) {
        return e -> ((LocationTaskEvent) e).getState() == expected;
    }

    /** A fresh atmospheric data instance: each step of the chain gets its own, matched by identity. */
    private static AtmosphericData stage() {
        return TestAtmosphericData.builder().solarEventTime(SUNSET).targetType(TargetType.SUNSET).build();
    }

    /** The augmentation chain: {@code d[0]} is the fetched data, {@code d[i]} what step i returns. */
    private record Chain(AtmosphericData[] d) {
        AtmosphericData fetched() {
            return d[0];
        }

        AtmosphericData assembled() {
            return d[d.length - 1];
        }
    }

    /**
     * Stubs every augmentor step to take the previous step's exact instance and the slot's exact values, and
     * to return its own new instance. The strict stubs make a step that receives anything else fail.
     */
    private Chain stubChain(Set<TideType> tideTypes, CloudPointCache cloudCache) {
        AtmosphericData[] d = new AtmosphericData[10];
        for (int i = 0; i < d.length; i++) {
            d[i] = stage();
        }
        when(augmentor.augmentWithDirectionalCloud(same(d[0]), eq(LAT), eq(LON), eq(AZIMUTH), eq(SUNSET),
                same(jobRun), same(cloudCache))).thenReturn(d[1]);
        // The one wildcard: "now" is the wall clock.
        when(augmentor.augmentWithCloudApproach(same(d[1]),
                eq(new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET)),
                any(LocalDateTime.class), same(jobRun), same(cloudCache))).thenReturn(d[2]);
        when(augmentor.augmentWithTideData(same(d[2]),
                eq(new ForecastDataAugmentor.TideSlot(1L, SUNSET, LAT, LON, TargetType.SUNSET)),
                eq(tideTypes), isNull())).thenReturn(d[3]);
        when(augmentor.augmentWithLocationOrientation(same(d[3]), eq(LOCATION.getSolarEventType())))
                .thenReturn(d[4]);
        when(augmentor.augmentWithStormSurge(same(d[4]), eq(LOCATION.toCoastalParameters()), eq(1L),
                eq(BAMBURGH), same(forecastResponse))).thenReturn(d[5]);
        when(augmentor.augmentWithInversionScore(same(d[5]), eq(LOCATION.getElevationMetres()),
                eq(LOCATION.isOverlooksWater()))).thenReturn(d[6]);
        when(augmentor.augmentWithValleyMist(same(d[6]), eq(LOCATION.isMistProne()))).thenReturn(d[7]);
        when(augmentor.augmentWithCoastalMist(same(d[7]), same(LOCATION), eq(DATE))).thenReturn(d[8]);
        when(augmentor.augmentWithBluebellConditions(same(d[8]), eq(LOCATION.getLocationType()),
                eq(LOCATION.getBluebellExposure()), eq(DATE))).thenReturn(d[9]);
        return new Chain(d);
    }

    /** Verifies the whole chain in order, each step with the slot's exact values and the previous instance. */
    private void verifyChainInOrder(InOrder order, Chain c, Set<TideType> tideTypes, CloudPointCache cloudCache) {
        AtmosphericData[] d = c.d();
        order.verify(augmentor).augmentWithDirectionalCloud(same(d[0]), eq(LAT), eq(LON), eq(AZIMUTH),
                eq(SUNSET), same(jobRun), same(cloudCache));
        order.verify(augmentor).augmentWithCloudApproach(same(d[1]),
                eq(new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET)),
                any(LocalDateTime.class), same(jobRun), same(cloudCache));
        order.verify(augmentor).augmentWithTideData(same(d[2]),
                eq(new ForecastDataAugmentor.TideSlot(1L, SUNSET, LAT, LON, TargetType.SUNSET)),
                eq(tideTypes), isNull());
        order.verify(augmentor).augmentWithLocationOrientation(same(d[3]), eq(LOCATION.getSolarEventType()));
        order.verify(augmentor).augmentWithStormSurge(same(d[4]), eq(LOCATION.toCoastalParameters()), eq(1L),
                eq(BAMBURGH), same(forecastResponse));
        order.verify(augmentor).augmentWithInversionScore(same(d[5]), eq(LOCATION.getElevationMetres()),
                eq(LOCATION.isOverlooksWater()));
        order.verify(augmentor).augmentWithValleyMist(same(d[6]), eq(LOCATION.isMistProne()));
        order.verify(augmentor).augmentWithCoastalMist(same(d[7]), same(LOCATION), eq(DATE));
        order.verify(augmentor).augmentWithBluebellConditions(same(d[8]), eq(LOCATION.getLocationType()),
                eq(LOCATION.getBluebellExposure()), eq(DATE));
    }

    private void stubSolarAndApiFetch(AtmosphericData fetched) {
        when(solarService.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(solarService.sunsetAzimuthDeg(LAT, LON, DATE)).thenReturn(AZIMUTH);
        when(openMeteoService.getAtmosphericDataWithResponse(eq(REQUEST), eq(SUNSET), same(jobRun)))
                .thenReturn(new WeatherExtractionResult(fetched, forecastResponse));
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
            assertThat(e.getLocationName()).isEqualTo(BAMBURGH);
            assertThat(e.getTargetDate()).isEqualTo("2026-06-21");
            assertThat(e.getTargetType()).isEqualTo("SUNSET");
        });
    }

    @Test
    @DisplayName("a triaged slot runs its steps in order and publishes and saves the slot's own values")
    void triagedSlot_runsEveryStepInOrder() {
        CloudPointCache noCache = null;
        Set<TideType> tides = Set.of(TideType.HIGH);
        Chain chain = stubChain(tides, noCache);
        stubSolarAndApiFetch(chain.fetched());
        when(weatherTriageEvaluator.evaluate(same(chain.assembled()), eq(DAYS_AHEAD)))
                .thenReturn(Optional.of(new TriageResult("Heavy cloud", TriageRule.HIGH_CLOUD)));
        when(repository.save(any(ForecastEvaluationEntity.class))).thenAnswer(inv -> inv.getArgument(0));

        forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET, tides,
                EvaluationModel.SONNET, jobRun);

        InOrder order = inOrder(solarService, eventPublisher, openMeteoService, augmentor,
                slotAtmosphereWriter, weatherTriageEvaluator, repository);
        order.verify(solarService).sunsetUtc(LAT, LON, DATE);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_WEATHER)));
        order.verify(openMeteoService).getAtmosphericDataWithResponse(eq(REQUEST), eq(SUNSET), same(jobRun));
        order.verify(solarService).sunsetAzimuthDeg(LAT, LON, DATE);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_CLOUD)));
        // The tides event sits between the approach and tide augmentations; verify the chain in two halves.
        order.verify(augmentor).augmentWithDirectionalCloud(same(chain.d()[0]), eq(LAT), eq(LON), eq(AZIMUTH),
                eq(SUNSET), same(jobRun), same(noCache));
        order.verify(augmentor).augmentWithCloudApproach(same(chain.d()[1]),
                eq(new ForecastDataAugmentor.SolarPoint(LAT, LON, AZIMUTH, SUNSET)),
                any(LocalDateTime.class), same(jobRun), same(noCache));
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_TIDES)));
        order.verify(augmentor).augmentWithTideData(same(chain.d()[2]),
                eq(new ForecastDataAugmentor.TideSlot(1L, SUNSET, LAT, LON, TargetType.SUNSET)),
                eq(tides), isNull());
        order.verify(augmentor).augmentWithLocationOrientation(same(chain.d()[3]),
                eq(LOCATION.getSolarEventType()));
        order.verify(augmentor).augmentWithStormSurge(same(chain.d()[4]), eq(LOCATION.toCoastalParameters()),
                eq(1L), eq(BAMBURGH), same(forecastResponse));
        order.verify(augmentor).augmentWithInversionScore(same(chain.d()[5]), eq(LOCATION.getElevationMetres()),
                eq(LOCATION.isOverlooksWater()));
        order.verify(augmentor).augmentWithValleyMist(same(chain.d()[6]), eq(LOCATION.isMistProne()));
        order.verify(augmentor).augmentWithCoastalMist(same(chain.d()[7]), same(LOCATION), eq(DATE));
        order.verify(augmentor).augmentWithBluebellConditions(same(chain.d()[8]),
                eq(LOCATION.getLocationType()), eq(LOCATION.getBluebellExposure()), eq(DATE));
        order.verify(slotAtmosphereWriter).write(same(LOCATION), eq(DATE), eq(TargetType.SUNSET),
                same(chain.assembled()));
        order.verify(weatherTriageEvaluator).evaluate(same(chain.assembled()), eq(DAYS_AHEAD));
        ArgumentCaptor<ForecastEvaluationEntity> saved = ArgumentCaptor.forClass(ForecastEvaluationEntity.class);
        order.verify(repository).save(saved.capture());
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.TRIAGED)));

        List<LocationTaskEvent> events = capturedEvents(4);
        assertThat(events).extracting(LocationTaskEvent::getState).containsExactly(
                LocationTaskState.FETCHING_WEATHER, LocationTaskState.FETCHING_CLOUD,
                LocationTaskState.FETCHING_TIDES, LocationTaskState.TRIAGED);
        assertEventsAreForTheSlot(events);
        verifyNoMoreInteractions(eventPublisher);

        ForecastEvaluationEntity entity = saved.getValue();
        assertThat(entity.getLocation()).isSameAs(LOCATION);
        assertThat(entity.getLocationLat()).isEqualTo(BigDecimal.valueOf(LAT));
        assertThat(entity.getLocationLon()).isEqualTo(BigDecimal.valueOf(LON));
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
        when(solarService.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(openMeteoService.getAtmosphericDataWithResponse(eq(REQUEST), eq(SUNSET), same(jobRun)))
                .thenThrow(new RuntimeException("timeout"));

        assertThatThrownBy(() -> forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, jobRun))
                .isInstanceOf(WeatherDataFetchException.class);

        InOrder order = inOrder(eventPublisher, openMeteoService, solarService);
        order.verify(solarService).sunsetUtc(LAT, LON, DATE);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_WEATHER)));
        order.verify(openMeteoService).getAtmosphericDataWithResponse(eq(REQUEST), eq(SUNSET), same(jobRun));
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
        CloudPointCache cloudCache = new CloudPointCache(Map.of());
        Chain chain = stubChain(Set.of(), cloudCache);
        Map<String, WeatherExtractionResult> weather =
                Map.of("k", new WeatherExtractionResult(chain.fetched(), forecastResponse));
        when(solarService.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(solarService.sunsetAzimuthDeg(LAT, LON, DATE)).thenReturn(AZIMUTH);
        when(openMeteoService.getAtmosphericDataFromCache(eq(REQUEST), eq(SUNSET), same(weather)))
                .thenReturn(new WeatherExtractionResult(chain.fetched(), forecastResponse));
        when(weatherTriageEvaluator.evaluate(same(chain.assembled()), eq(DAYS_AHEAD)))
                .thenReturn(Optional.empty());

        ForecastPreEvalResult result = forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, jobRun, new PrefetchedInputs(weather, cloudCache, null, null));

        assertThat(result.triaged()).isFalse();
        assertThat(result.taskKey()).isEqualTo(TASK_KEY);
        assertThat(result.atmosphericData()).isSameAs(chain.assembled());
        InOrder order = inOrder(eventPublisher, openMeteoService, augmentor);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_WEATHER)));
        order.verify(openMeteoService).getAtmosphericDataFromCache(eq(REQUEST), eq(SUNSET), same(weather));
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_CLOUD)));
        verifyChainInOrder(order, chain, Set.of(), cloudCache);
        verify(openMeteoService, never()).getAtmosphericDataWithResponse(any(ForecastRequest.class), any(), any());
        assertThat(capturedEvents(2)).extracting(LocationTaskEvent::getState)
                .containsExactly(LocationTaskState.FETCHING_WEATHER, LocationTaskState.FETCHING_CLOUD);
        verifyNoMoreInteractions(eventPublisher);
    }

    @Test
    @DisplayName("an empty prefetched map throws 'could not be fetched' after FETCHING_WEATHER and FAILED")
    void emptyPrefetchedMap_failsSayingWeatherCouldNotBeFetched() {
        Map<String, WeatherExtractionResult> empty = Map.of();
        when(solarService.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);

        assertThatThrownBy(() -> forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, jobRun,
                new PrefetchedInputs(empty, new CloudPointCache(Map.of()), null, null)))
                .isInstanceOf(WeatherDataFetchException.class)
                .hasMessage("Weather data fetch failed for Bamburgh SUNSET: Weather data could not be fetched.");

        InOrder order = inOrder(eventPublisher, openMeteoService);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_WEATHER)));
        order.verify(openMeteoService).getAtmosphericDataFromCache(eq(REQUEST), eq(SUNSET), same(empty));
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FAILED)));
        verifyNoMoreInteractions(eventPublisher, solarService);
        verifyNoInteractions(augmentor, slotAtmosphereWriter, weatherTriageEvaluator, repository);
        List<LocationTaskEvent> events = capturedEvents(2);
        assertEventsAreForTheSlot(events);
        assertThat(events.get(1).getFailedStep()).isEqualTo("FETCHING_WEATHER");
        assertThat(events.get(1).getErrorMessage())
                .isEqualTo("Weather data fetch failed for Bamburgh SUNSET: Weather data could not be fetched.");
    }

    @Test
    @DisplayName("null atmospheric data publishes FAILED with the untruncated message, a null cause, and stops")
    void nullAtmosphericData_failsWithNullCauseAndStops() {
        when(solarService.sunsetUtc(LAT, LON, DATE)).thenReturn(SUNSET);
        when(openMeteoService.getAtmosphericDataWithResponse(eq(REQUEST), eq(SUNSET), same(jobRun)))
                .thenReturn(new WeatherExtractionResult(null, forecastResponse));

        assertThatThrownBy(() -> forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, jobRun))
                .isInstanceOfSatisfying(WeatherDataFetchException.class, e -> {
                    assertThat(e.getMessage()).isEqualTo("Weather service returned null for Bamburgh SUNSET");
                    assertThat(e.getCause()).isNull();
                });

        InOrder order = inOrder(eventPublisher, openMeteoService);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_WEATHER)));
        order.verify(openMeteoService).getAtmosphericDataWithResponse(eq(REQUEST), eq(SUNSET), same(jobRun));
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FAILED)));
        verifyNoMoreInteractions(eventPublisher, solarService);
        verifyNoInteractions(augmentor, slotAtmosphereWriter, weatherTriageEvaluator, repository);
        List<LocationTaskEvent> events = capturedEvents(2);
        assertEventsAreForTheSlot(events);
        LocationTaskEvent failed = events.get(1);
        assertThat(failed.getErrorMessage()).isEqualTo("Weather service returned null for Bamburgh SUNSET");
        assertThat(failed.getFailedStep()).isEqualTo("FETCHING_WEATHER");
    }

    @Test
    @DisplayName("empty tide types publish no FETCHING_TIDES, yet the tide augmentor still gets the empty set")
    void emptyTideTypes_noTidesEventButAugmentorStillCalled() {
        Chain chain = stubChain(Set.of(), null);
        stubSolarAndApiFetch(chain.fetched());
        when(weatherTriageEvaluator.evaluate(same(chain.assembled()), eq(DAYS_AHEAD)))
                .thenReturn(Optional.empty());

        forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET, Set.of(),
                EvaluationModel.SONNET, jobRun);

        InOrder order = inOrder(eventPublisher, augmentor);
        order.verify(eventPublisher).publishEvent(argThat(state(LocationTaskState.FETCHING_CLOUD)));
        verifyChainInOrder(order, chain, Set.of(), null);
        assertThat(capturedEvents(2)).extracting(LocationTaskEvent::getState)
                .containsExactly(LocationTaskState.FETCHING_WEATHER, LocationTaskState.FETCHING_CLOUD);
        verifyNoMoreInteractions(eventPublisher);
    }

    @Test
    @DisplayName("augment hands the augmentor records carrying the slot's exact lat, lon, azimuth, event "
            + "time, location id and target type")
    void augment_handsAugmentorTheSlotsExactRecords() {
        Set<TideType> tides = Set.of(TideType.HIGH);
        Chain chain = stubChain(tides, null);
        stubSolarAndApiFetch(chain.fetched());
        when(weatherTriageEvaluator.evaluate(same(chain.assembled()), eq(DAYS_AHEAD)))
                .thenReturn(Optional.empty());

        forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET, tides,
                EvaluationModel.SONNET, jobRun);

        ArgumentCaptor<ForecastDataAugmentor.SolarPoint> point =
                ArgumentCaptor.forClass(ForecastDataAugmentor.SolarPoint.class);
        verify(augmentor).augmentWithCloudApproach(same(chain.d()[1]), point.capture(),
                any(LocalDateTime.class), same(jobRun), isNull());
        assertThat(point.getValue().lat()).isEqualTo(LAT);
        assertThat(point.getValue().lon()).isEqualTo(LON);
        assertThat(point.getValue().solarAzimuth()).isEqualTo(AZIMUTH);
        assertThat(point.getValue().eventTime()).isEqualTo(SUNSET);
        ArgumentCaptor<ForecastDataAugmentor.TideSlot> slot =
                ArgumentCaptor.forClass(ForecastDataAugmentor.TideSlot.class);
        verify(augmentor).augmentWithTideData(same(chain.d()[2]), slot.capture(), eq(tides), isNull());
        assertThat(slot.getValue().locationId()).isEqualTo(1L);
        assertThat(slot.getValue().eventTime()).isEqualTo(SUNSET);
        assertThat(slot.getValue().lat()).isEqualTo(LAT);
        assertThat(slot.getValue().lon()).isEqualTo(LON);
        assertThat(slot.getValue().targetType()).isEqualTo(TargetType.SUNSET);
    }

    @Test
    @DisplayName("a throwing slot-atmosphere writer is logged and the run carries on to triage and returns")
    void writerThrows_runContinuesToTriage() {
        Chain chain = stubChain(Set.of(), null);
        stubSolarAndApiFetch(chain.fetched());
        doThrow(new RuntimeException("db down")).when(slotAtmosphereWriter)
                .write(same(LOCATION), eq(DATE), eq(TargetType.SUNSET), same(chain.assembled()));
        when(weatherTriageEvaluator.evaluate(same(chain.assembled()), eq(DAYS_AHEAD)))
                .thenReturn(Optional.empty());

        ForecastPreEvalResult result = forecastService.fetchWeatherAndTriage(LOCATION, DATE, TargetType.SUNSET,
                Set.of(), EvaluationModel.SONNET, jobRun);

        assertThat(result.triaged()).isFalse();
        assertThat(result.atmosphericData()).isSameAs(chain.assembled());
        assertThat(result.azimuth()).isEqualTo(AZIMUTH);
        InOrder order = inOrder(augmentor, slotAtmosphereWriter, weatherTriageEvaluator);
        order.verify(augmentor).augmentWithBluebellConditions(same(chain.d()[8]),
                eq(LOCATION.getLocationType()), eq(LOCATION.getBluebellExposure()), eq(DATE));
        order.verify(slotAtmosphereWriter).write(same(LOCATION), eq(DATE), eq(TargetType.SUNSET),
                same(chain.assembled()));
        order.verify(weatherTriageEvaluator).evaluate(same(chain.assembled()), eq(DAYS_AHEAD));
        verifyNoInteractions(repository);
        assertThat(capturedEvents(2)).extracting(LocationTaskEvent::getState)
                .containsExactly(LocationTaskState.FETCHING_WEATHER, LocationTaskState.FETCHING_CLOUD);
        verifyNoMoreInteractions(eventPublisher);
    }
}
