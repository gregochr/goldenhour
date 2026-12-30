package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.service.AirQualityModelRuns;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.ForecastStabilityClassifier;
import com.gregochr.goldenhour.service.FreshnessResolver;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.OpenMeteoService;
import com.gregochr.goldenhour.service.RecentAirQualityCache;
import com.gregochr.goldenhour.service.RecentCloudCache;
import com.gregochr.goldenhour.service.RecentForecastCache;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.service.StabilitySnapshotProvider;
import com.gregochr.goldenhour.service.TravelDayService;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Instant;
import java.time.MonthDay;
import java.time.ZoneOffset;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Pins {@link CollectorParts}: the wiring builds both collect flows over the one set of injected
 * collaborators, so a call through a flow lands on the injected mock.
 */
class CollectorPartsTest {

    private static final OpenMeteoClient.CoolOffState COOL_OFF = new OpenMeteoClient.CoolOffState(
            OpenMeteoClient.CoolOffReason.HOURLY_LIMIT, Instant.parse("2026-06-01T06:00:00Z"));

    private final BriefingService briefingService = mock(BriefingService.class);
    private final OpenMeteoService openMeteoService = mock(OpenMeteoService.class);

    private CollectorParts parts() {
        return new CollectorParts(mock(LocationService.class), briefingService,
                mock(BriefingEvaluationService.class), mock(EvaluationViewService.class),
                mock(ForecastService.class), mock(ForecastStabilityClassifier.class),
                mock(ModelSelectionService.class), openMeteoService, mock(SolarService.class),
                mock(FreshnessResolver.class), mock(StabilitySnapshotProvider.class),
                mock(TravelDayService.class), 0.5, 0,
                Clock.fixed(Instant.parse("2026-06-01T05:00:00Z"), ZoneOffset.UTC),
                new SeasonalWindow(MonthDay.of(4, 10), MonthDay.of(5, 20), "BLUEBELL"),
                new RecentForecastCache(), new RecentCloudCache(),
                new RecentAirQualityCache(Clock.fixed(Instant.parse("2026-06-01T05:00:00Z"), ZoneOffset.UTC),
                        mock(AirQualityModelRuns.class)));
    }

    @Test
    void thePrefetcherReadsTheCoolOffFromTheInjectedOpenMeteoService() {
        when(openMeteoService.currentCoolOff()).thenReturn(Optional.of(COOL_OFF));

        assertThat(parts().prefetcher().currentCoolOff()).contains(COOL_OFF);
    }

    @Test
    void bothFlowsShareTheSamePrefetchStageCandidateCollectorAndTriageSupport() {
        CollectorParts parts = parts();

        assertThat(parts.region()).extracting("prefetchStage")
                .isSameAs(extract(parts.scheduled(), "prefetchStage"));
        assertThat(parts.region()).extracting("briefingCandidateCollector")
                .isSameAs(extract(parts.scheduled(), "briefingCandidateCollector"));
        assertThat(parts.region()).extracting("triageSupport")
                .isSameAs(extract(extract(parts.scheduled(), "passDeps"), "triage"));
    }

    @Test
    void theSharedPrefetchStageAndTriageSupportUseThePartsOwnPrefetcher() {
        CollectorParts parts = parts();
        Object stage = extract(parts.region(), "prefetchStage");
        Object triageSupport = extract(parts.region(), "triageSupport");

        assertThat(extract(stage, "batchWeatherPrefetcher")).isSameAs(parts.prefetcher());
        assertThat(extract(triageSupport, "batchWeatherPrefetcher")).isSameAs(parts.prefetcher());
    }

    @Test
    void theRegionFlowReadsTheBriefingFromTheInjectedService() {
        when(briefingService.getCachedBriefing()).thenReturn(null);

        assertThat(parts().region().collect(null)).isEqualTo(RegionFilteredBatchTasks.empty());

        verify(briefingService).getCachedBriefing();
    }

    @Test
    void theScheduledFlowReadsTheBriefingFromTheInjectedService() {
        DailyBriefingResponse none = null;
        when(briefingService.getCachedBriefing()).thenReturn(none);

        assertThat(parts().scheduled().collect(NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false)).isEqualTo(ScheduledBatchTasks.empty());

        verify(briefingService).getCachedBriefing();
    }

    private static Object extract(Object target, String field) {
        return assertThat(target).extracting(field).actual();
    }
}
