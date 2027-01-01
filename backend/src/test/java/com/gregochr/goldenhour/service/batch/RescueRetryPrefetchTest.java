package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.entity.DirectionalCloudDetails;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LowCloudBlendDetails;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.OpenMeteoService;
import com.gregochr.goldenhour.service.RecentAirQualityCache;
import com.gregochr.goldenhour.service.RecentCloudCache;
import com.gregochr.goldenhour.service.RecentForecastCache;
import com.gregochr.goldenhour.service.SolarService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatcher;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.stubbing.Answer;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.notNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Which failed requests a retry treats as rescued, and the one prefetch it makes for them.
 */
@ExtendWith(MockitoExtension.class)
class RescueRetryPrefetchTest {

    private static final LocalDate DATE = LocalDate.of(2030, 1, 15);

    @Mock
    private ForecastEvaluationRepository evaluationRepository;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private JobRunService jobRunService;
    @Mock
    private OpenMeteoService openMeteoService;
    @Mock
    private SolarService solarService;
    @Mock
    private RecentForecastCache recentForecastCache;
    @Mock
    private RecentCloudCache recentCloudCache;
    @Mock
    private RecentAirQualityCache recentAirQualityCache;

    private RescueRetryPrefetch prefetch(String mode) {
        LowCloudBlendProperties properties = new LowCloudBlendProperties();
        properties.setMode(mode);
        return new RescueRetryPrefetch(properties, evaluationRepository, locationRepository, jobRunService,
                openMeteoService, solarService, Clock.fixed(Instant.parse("2030-01-15T09:00:00Z"),
                        ZoneOffset.UTC), recentForecastCache, recentCloudCache, recentAirQualityCache);
    }

    private static RetrySelection.RetryFailure failure(String id, long locationId, Long rowId) {
        return new RetrySelection.RetryFailure(id, locationId, DATE, TargetType.SUNSET, rowId);
    }

    private static ForecastEvaluationEntity row(int used, boolean rescue) {
        return ForecastEvaluationEntity.builder()
                .directionalCloud(DirectionalCloudDetails.builder().solarLow(used).build())
                .lowCloudBlend(new LowCloudBlendDetails(85, 40, 30, rescue, null, null, null, null, null))
                .build();
    }

    private static LocationEntity location() {
        LocationEntity location = new LocationEntity();
        location.setId(1L);
        location.setName("Bamburgh");
        location.setLat(55.0);
        location.setLon(-1.5);
        return location;
    }

    /** One fetch coordinate: Bamburgh's. */
    private static ArgumentMatcher<List<double[]>> onePlace() {
        return c -> c.size() == 1 && c.getFirst()[0] == 55.0 && c.getFirst()[1] == -1.5;
    }

    /** A weather fetch that reports one call to its sink and returns {@code weather}. */
    private static Answer<Map<String, WeatherExtractionResult>> recordingOneCall(
            Map<String, WeatherExtractionResult> weather) {
        return invocation -> {
            Consumer<PrefetchCall> sink = invocation.getArgument(2);
            sink.accept(call());
            return weather;
        };
    }

    private static List<PrefetchCall> oneCall() {
        return argThat(c -> c.size() == 1);
    }

    private static PrefetchCall call() {
        return new PrefetchCall(ServiceName.OPEN_METEO_FORECAST, "x", 1, 1,
                LocalDateTime.of(2030, 1, 15, 9, 0), 5L, 200, true, null, 1);
    }

    @ParameterizedTest
    @ValueSource(strings = {"off", "record"})
    @DisplayName("off and record read nothing and prefetch nothing")
    void otherModes(String mode) {
        RescueRetryPrefetch.Prepared prepared = prefetch(mode).prepare(List.of(failure("a", 1L, 10L)), 7L);

        assertThat(prepared.rescued()).isEmpty();
        assertThat(prepared.inputs()).isNull();
        verifyNoInteractions(evaluationRepository, locationRepository, openMeteoService, jobRunService);
    }

    @Test
    @DisplayName("only rows that used the blend count, and no prefetch is made when none did")
    void noneRescued() {
        when(evaluationRepository.findById(10L)).thenReturn(Optional.of(row(85, true)));
        when(evaluationRepository.findById(11L)).thenReturn(Optional.empty());

        RescueRetryPrefetch.Prepared prepared = prefetch("rescue").prepare(
                List.of(failure("a", 1L, 10L), failure("b", 1L, 11L), failure("c", 1L, null)), 7L);

        assertThat(prepared.rescued()).isEmpty();
        assertThat(prepared.inputs()).isNull();
        verifyNoInteractions(openMeteoService, jobRunService);
    }

    @Test
    @DisplayName("one prefetch covers every rescued slot, and its calls are recorded on the cycle's job run")
    void onePrefetchForTheRescued() {
        when(evaluationRepository.findById(10L)).thenReturn(Optional.of(row(40, true)));
        when(evaluationRepository.findById(11L)).thenReturn(Optional.of(row(40, true)));
        when(evaluationRepository.findById(12L)).thenReturn(Optional.of(row(85, false)));
        when(locationRepository.findById(1L)).thenReturn(Optional.of(location()));
        when(locationRepository.findById(2L)).thenReturn(Optional.empty());
        WeatherExtractionResult weather = new WeatherExtractionResult(null, null, null);
        CloudPointCache cloud = new CloudPointCache(Map.of());
        String key = OpenMeteoService.coordKey(55.0, -1.5);
        when(openMeteoService.prefetchWeatherBatchResilient(argThat(onePlace()), eq(Map.of()), notNull()))
                .thenAnswer(recordingOneCall(Map.of(key, weather)));
        when(openMeteoService.prefetchCloudBatch(eq(List.of()), eq(List.of()), notNull())).thenReturn(cloud);

        RescueRetryPrefetch.Prepared prepared = prefetch("rescue").prepare(List.of(failure("a", 1L, 10L),
                failure("b", 2L, 11L), failure("c", 1L, 12L)), 7L);

        assertThat(prepared.rescued()).containsExactlyInAnyOrder("a", "b");
        assertThat(prepared.inputs().cloudCache()).isSameAs(cloud);
        assertThat(prepared.inputs().weather()).containsOnlyKeys(key);
        assertThat(prepared.inputs().tideSnapshot()).isNull();
        assertThat(prepared.inputs().inversionProfiles()).isNull();
        verify(openMeteoService).prefetchCloudBatch(eq(List.of()), eq(List.of()), notNull());
        ArgumentCaptor<List<PrefetchCall>> calls = ArgumentCaptor.captor();
        verify(jobRunService).logPrefetchCalls(eq(7L), calls.capture());
        assertThat(calls.getValue()).containsExactly(call());
    }

    @Test
    @DisplayName("a row that cannot be read counts as rescued, and a failed prefetch leaves no inputs")
    void failuresNeverUnrescue() {
        doThrow(new IllegalStateException("db")).when(evaluationRepository).findById(10L);
        when(locationRepository.findById(1L)).thenThrow(new IllegalStateException("db"));

        RescueRetryPrefetch.Prepared prepared =
                prefetch("rescue").prepare(List.of(failure("a", 1L, 10L)), 7L);

        assertThat(prepared.rescued()).containsExactly("a");
        assertThat(prepared.inputs()).isNull();
        verifyNoInteractions(jobRunService);
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    @DisplayName("without a job run, or when recording fails, the prefetch still returns its inputs")
    void recordingIsBestEffort(boolean withJobRun) {
        when(evaluationRepository.findById(10L)).thenReturn(Optional.of(row(40, true)));
        when(locationRepository.findById(1L)).thenReturn(Optional.of(location()));
        when(openMeteoService.prefetchWeatherBatchResilient(argThat(onePlace()), eq(Map.of()), notNull()))
                .thenAnswer(recordingOneCall(Map.of()));
        when(openMeteoService.prefetchCloudBatch(eq(List.of()), eq(List.of()), notNull()))
                .thenReturn(new CloudPointCache(Map.of()));
        if (withJobRun) {
            doThrow(new IllegalStateException("db")).when(jobRunService)
                    .logPrefetchCalls(eq(7L), oneCall());
        }

        RescueRetryPrefetch.Prepared prepared =
                prefetch("rescue").prepare(List.of(failure("a", 1L, 10L)), withJobRun ? 7L : null);

        assertThat(prepared.inputs()).isNotNull();
        assertThat(prepared.inputs().weather()).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(ints = {2, 3})
    @DisplayName("a slot two or more days ahead is never rescued, whatever its row says or if it cannot be read")
    void furtherAheadNeverRescued(int daysAhead) {
        RetrySelection.RetryFailure further = new RetrySelection.RetryFailure("a", 1L,
                DATE.plusDays(daysAhead), TargetType.SUNSET, 10L);

        RescueRetryPrefetch.Prepared prepared = prefetch("rescue").prepare(List.of(further), 7L);

        assertThat(prepared.rescued()).isEmpty();
        assertThat(prepared.inputs()).isNull();
        verifyNoInteractions(evaluationRepository, openMeteoService);
    }

    @Test
    @DisplayName("a slot for tomorrow is still looked up and rescued")
    void tomorrowStillRescued() {
        RetrySelection.RetryFailure tomorrow = new RetrySelection.RetryFailure("a", 1L,
                DATE.plusDays(1), TargetType.SUNSET, 10L);
        when(evaluationRepository.findById(10L)).thenReturn(Optional.of(row(40, true)));

        assertThat(prefetch("rescue").prepare(List.of(tomorrow), 7L).rescued()).containsExactly("a");
    }
}
