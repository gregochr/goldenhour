package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Pins {@link PrefetchStage}: the calls and counts the weather stage carries, the cloud stage's
 * fail-soft, and the scheduled abort gate's three outcomes.
 */
class PrefetchStageTest {

    private static final double RATIO = 0.5;
    private static final PrefetchCall CALL = new PrefetchCall(ServiceName.OPEN_METEO_FORECAST, "forecast", 2, 2,
            LocalDateTime.of(2026, 6, 1, 4, 0), 120L, 200, true, null, 1);
    private static final OpenMeteoClient.CoolOffState COOL_OFF = new OpenMeteoClient.CoolOffState(
            OpenMeteoClient.CoolOffReason.HOURLY_LIMIT, Instant.parse("2026-06-01T06:00:00Z"));

    private final BatchWeatherPrefetcher prefetcher = mock(BatchWeatherPrefetcher.class);
    private final PrefetchStage stage = new PrefetchStage(prefetcher, RATIO);
    private final List<ForecastCandidate> candidates = List.of(
            new ForecastCandidate(new LocationEntity(), LocalDate.of(2026, 6, 1), TargetType.SUNRISE));

    private static Map<String, WeatherExtractionResult> weather(int size) {
        Map<String, WeatherExtractionResult> map = new HashMap<>();
        for (int i = 0; i < size; i++) {
            map.put("cell" + i, mock(WeatherExtractionResult.class));
        }
        return map;
    }

    @Test
    void prefetchWeather_carriesTheRecordedCallsTheCountAndTheWeather() {
        Map<String, WeatherExtractionResult> weather = weather(2);
        when(prefetcher.countUniqueLocations(candidates)).thenReturn(3);
        doAnswer(inv -> {
            inv.<Consumer<PrefetchCall>>getArgument(1).accept(CALL);
            return weather;
        }).when(prefetcher).prefetchBatchWeather(eq(candidates), any());

        PrefetchStage.Prefetch prefetch = stage.prefetchWeather(candidates);

        assertThat(prefetch.calls()).containsExactly(CALL);
        assertThat(prefetch.uniqueLocationCount()).isEqualTo(3);
        assertThat(prefetch.weather()).isSameAs(weather);
    }

    @Test
    void prefetchCloudPoints_returnsTheCacheAndRecordsItsCallsOnTheSameList() {
        Map<String, WeatherExtractionResult> weather = weather(1);
        CloudPointCache cache = mock(CloudPointCache.class);
        List<PrefetchCall> calls = new java.util.ArrayList<>();
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(calls, 1, weather);
        when(prefetcher.prefetchBatchCloudPoints(eq(candidates), eq(weather), any())).thenAnswer(inv -> {
            inv.<Consumer<PrefetchCall>>getArgument(2).accept(CALL);
            return cache;
        });

        assertThat(stage.prefetchCloudPoints(prefetch, candidates, "unused {}")).isSameAs(cache);

        assertThat(calls).containsExactly(CALL);
    }

    @Test
    void prefetchCloudPoints_failureReadsAsNoCache() {
        Map<String, WeatherExtractionResult> weather = weather(1);
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(), 1, weather);
        when(prefetcher.prefetchBatchCloudPoints(eq(candidates), eq(weather), any()))
                .thenThrow(new IllegalStateException("boom"));

        assertThat(stage.prefetchCloudPoints(prefetch, candidates, "failed: {}")).isNull();
    }

    @Test
    void report_countsReturnedLocationsAndCarriesNoAbort() {
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(CALL), 4, weather(3));

        assertThat(prefetch.report()).isEqualTo(new WeatherPrefetchReport(List.of(CALL), 4, 3, null));
    }

    @Test
    void abortReport_carriesTheReasonAndTheCoolOff() {
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(CALL), 4, weather(1));

        assertThat(prefetch.abortReport("why", COOL_OFF))
                .isEqualTo(new WeatherPrefetchReport(List.of(CALL), 4, 1, "why", COOL_OFF));
    }

    @Test
    void scheduledPrefetchAbort_zeroResults_abortsWithTheCoolOffInForce() {
        when(prefetcher.currentCoolOff()).thenReturn(Optional.of(COOL_OFF));
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(CALL), 5, Map.of());

        assertThat(stage.scheduledPrefetchAbort(prefetch)).isEqualTo(
                new WeatherPrefetchReport(List.of(CALL), 5, 0, "0/5 locations returned", COOL_OFF));
    }

    @Test
    void scheduledPrefetchAbort_belowTheRatio_abortsWithTheRatioInTheReason() {
        when(prefetcher.currentCoolOff()).thenReturn(Optional.empty());
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(), 4, weather(1));

        assertThat(stage.scheduledPrefetchAbort(prefetch)).isEqualTo(new WeatherPrefetchReport(List.of(), 4, 1,
                "1/4 locations returned, ratio 0.25 below threshold 0.50", null));
    }

    @Test
    void scheduledPrefetchAbort_exactlyAtTheRatio_carriesOn() {
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(), 4, weather(2));

        assertThat(stage.scheduledPrefetchAbort(prefetch)).isNull();
    }

    @Test
    void scheduledPrefetchAbort_partialAboveTheRatio_carriesOn() {
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(), 4, weather(3));

        assertThat(stage.scheduledPrefetchAbort(prefetch)).isNull();
    }

    @Test
    void scheduledPrefetchAbort_fullResult_carriesOn() {
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(), 2, weather(2));

        assertThat(stage.scheduledPrefetchAbort(prefetch)).isNull();
    }

    @Test
    void scheduledPrefetchAbort_noLocationsAskedFor_treatsTheRatioAsZero() {
        when(prefetcher.currentCoolOff()).thenReturn(Optional.empty());
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(), 0, weather(1));

        assertThat(stage.scheduledPrefetchAbort(prefetch)).isEqualTo(new WeatherPrefetchReport(List.of(), 0, 1,
                "1/0 locations returned, ratio 0.00 below threshold 0.50", null));
    }
}
