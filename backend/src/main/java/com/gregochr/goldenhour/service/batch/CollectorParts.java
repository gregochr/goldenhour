package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.ForecastStabilityClassifier;
import com.gregochr.goldenhour.service.FreshnessResolver;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.OpenMeteoService;
import com.gregochr.goldenhour.service.RecentAirQualityCache;
import com.gregochr.goldenhour.service.RecentCloudCache;
import com.gregochr.goldenhour.service.RecentForecastCache;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.service.StabilitySnapshotProvider;
import com.gregochr.goldenhour.service.TravelDayService;

import java.time.Clock;

/**
 * The instance-scoped collaborators {@link ForecastTaskCollector} is built from, wired from the
 * collector's own dependencies so they share the exact collaborator instances (important for the
 * interaction-based tests that verify on the injected mocks).
 */
final class CollectorParts {

    private final BatchWeatherPrefetcher prefetcher;
    private final ScheduledBatchCollector scheduled;
    private final RegionFilteredBatchCollector region;

    /**
     * Wires the weather prefetcher, the pre-fetch stage, the triage support and the two collect flows.
     *
     * @param locationService           service for retrieving enabled locations
     * @param briefingService           cached daily briefing accessor
     * @param briefingEvaluationService evaluation cache (read-only, freshness check)
     * @param evaluationViewService     the resolved live view of stored ratings
     * @param forecastService           weather fetch and triage
     * @param stabilityClassifier       per-grid-cell stability classifier
     * @param modelSelectionService     resolves the active Claude model per run type
     * @param openMeteoService          bulk weather and cloud-point pre-fetch
     * @param solarService              solar azimuth and event time helpers
     * @param freshnessResolver         per-stability cache freshness thresholds
     * @param stabilitySnapshotProvider provides the latest stability snapshot
     * @param travelDayService          gates out candidates whose target date is a travel day
     * @param minPrefetchSuccessRatio   minimum prefetch ratio to proceed (scheduled path)
     * @param forceEvalCap              max force-evaluated headline candidates per cycle
     * @param clock                     clock supplying "now" and (via London) "today"
     * @param bluebellSeason            the configured bluebell season window
     * @param recentForecastCache       handed to the weather prefetcher so the briefing can reuse its fetch
     * @param recentCloudCache          handed to the weather prefetcher so the briefing can reuse its cloud cells
     * @param recentAirQualityCache     handed to the weather prefetcher so a cycle can reuse held air quality
     */
    CollectorParts(LocationService locationService, BriefingService briefingService,
            BriefingEvaluationService briefingEvaluationService, EvaluationViewService evaluationViewService,
            ForecastService forecastService, ForecastStabilityClassifier stabilityClassifier,
            ModelSelectionService modelSelectionService, OpenMeteoService openMeteoService,
            SolarService solarService, FreshnessResolver freshnessResolver,
            StabilitySnapshotProvider stabilitySnapshotProvider, TravelDayService travelDayService,
            double minPrefetchSuccessRatio, int forceEvalCap, Clock clock, SeasonalWindow bluebellSeason,
            RecentForecastCache recentForecastCache, RecentCloudCache recentCloudCache,
            RecentAirQualityCache recentAirQualityCache) {
        this.prefetcher = new BatchWeatherPrefetcher(openMeteoService, solarService, clock, recentForecastCache,
                recentCloudCache, recentAirQualityCache);
        ForceEvalHeadlineSelector forceEvalHeadlineSelector = new ForceEvalHeadlineSelector(forceEvalCap, clock);
        BriefingCandidateCollector candidateCollector = new BriefingCandidateCollector(
                travelDayService, locationService, briefingEvaluationService,
                freshnessResolver, stabilitySnapshotProvider, clock);
        GridCellStabilityService gridCellStabilityService = new GridCellStabilityService(
                stabilityClassifier, stabilitySnapshotProvider);
        BatchTriageSupport triageSupport = new BatchTriageSupport(forecastService, prefetcher);
        PrefetchStage prefetchStage = new PrefetchStage(prefetcher, minPrefetchSuccessRatio);
        ScheduledPassDeps passDeps = new ScheduledPassDeps(triageSupport, forecastService,
                gridCellStabilityService, forceEvalHeadlineSelector, forceEvalCap, clock, bluebellSeason,
                locationService, evaluationViewService);
        this.scheduled = new ScheduledBatchCollector(briefingService, modelSelectionService,
                candidateCollector, prefetchStage, passDeps);
        this.region = new RegionFilteredBatchCollector(briefingService, modelSelectionService,
                candidateCollector, prefetchStage, triageSupport, gridCellStabilityService, forecastService);
    }

    /**
     * @return the bulk weather and cloud-point pre-fetcher
     */
    BatchWeatherPrefetcher prefetcher() {
        return prefetcher;
    }

    /**
     * @return the scheduled collect flow
     */
    ScheduledBatchCollector scheduled() {
        return scheduled;
    }

    /**
     * @return the admin region-filtered collect flow
     */
    RegionFilteredBatchCollector region() {
        return region;
    }
}
