package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.model.SeasonalWindow;
import java.time.MonthDay;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.BluebellConditionScore;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.GridCellStabilityResult;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.OpenMeteoAirQualityResponse;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.StabilitySummaryResponse;
import com.gregochr.goldenhour.model.TideSnapshot;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.ForecastStabilityClassifier;
import com.gregochr.goldenhour.service.FreshnessResolver;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.OpenMeteoService;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.service.StabilitySnapshotProvider;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatcher;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.Optional;
import java.util.Arrays;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link ForecastTaskCollector} introduced in v2.12.5 (Pass 3.2.1).
 *
 * <p>The collector encapsulates briefing read, weather pre-fetch, cloud-point
 * pre-fetch, per-task triage, stability gating, and near/far × inland/coastal
 * bucketing — i.e. everything that used to live inline inside
 * {@code ScheduledBatchEvaluationService.doSubmitForecastBatch}. These tests
 * verify the legacy behaviour is preserved byte-for-byte.
 *
 * <p>Concurrency guards and submission orchestration remain in the scheduled
 * service and are tested in {@code ScheduledBatchEvaluationServiceTest}.
 */
@ExtendWith(MockitoExtension.class)
class ForecastTaskCollectorTest {

    /** April 10 - May 20: matches the production bluebell window shape. */
    private static final SeasonalWindow BLUEBELL_SEASON =
            new SeasonalWindow(MonthDay.of(4, 10), MonthDay.of(5, 20), "BLUEBELL");


    // Fixed date + clock so "today" is deterministic (previously flaked in the 23:00-24:00 UTC
    // window when the test's UTC today diverged from the collector's Europe/London today).
    private static final LocalDate TODAY = LocalDate.of(2026, 1, 15);
    private static final java.time.Clock CLOCK = java.time.Clock.fixed(
            TODAY.atTime(12, 0).toInstant(java.time.ZoneOffset.UTC), java.time.ZoneOffset.UTC);
    private static final LocalDateTime EVENT_TIME = TODAY.atTime(5, 30);
    private static final double MIN_PREFETCH_RATIO = 0.5;

    @Mock
    private LocationService locationService;
    @Mock
    private BriefingService briefingService;
    @Mock
    private BriefingEvaluationService briefingEvaluationService;
    @Mock
    private ForecastService forecastService;
    @Mock
    private ForecastStabilityClassifier stabilityClassifier;
    @Mock
    private ModelSelectionService modelSelectionService;
    @Mock
    private OpenMeteoService openMeteoService;
    @Mock
    private SolarService solarService;
    @Mock
    private FreshnessResolver freshnessResolver;
    @Mock
    private StabilitySnapshotProvider stabilitySnapshotProvider;
    @Mock
    private com.gregochr.goldenhour.service.TravelDayService travelDayService;

    private ForecastTaskCollector collector;

    @BeforeEach
    void setUp() {
        // Force-eval disabled (cap 0) so these legacy-behaviour cases assert the
        // pure Gate 4 stability economics. Force-eval is covered separately in
        // ForecastTaskCollectorForceEvalTest.
        collector = new ForecastTaskCollector(
                locationService, briefingService, briefingEvaluationService,
                org.mockito.Mockito.mock(com.gregochr.goldenhour.service.EvaluationViewService.class),
                forecastService, stabilityClassifier, modelSelectionService,
                openMeteoService, solarService, freshnessResolver,
                stabilitySnapshotProvider, travelDayService,
                MIN_PREFETCH_RATIO, 0, CLOCK,
                BLUEBELL_SEASON, new com.gregochr.goldenhour.service.RecentForecastCache(),
                new com.gregochr.goldenhour.service.RecentCloudCache(),
                new com.gregochr.goldenhour.service.RecentAirQualityCache(CLOCK,
                        org.mockito.Mockito.mock(com.gregochr.goldenhour.service.AirQualityModelRuns.class)));
        // Default freshness threshold (matches UNSETTLED-equivalent default in legacy code).
        // Both overloads are stubbed: the CACHED gate calls the horizon-aware 2-arg form, while
        // the two stability-breakdown log lines still call the 1-arg one. Stubbing only the
        // latter makes the mock return null for the gate, and BriefingCandidateCollector's
        // freshness.toHours() then NPEs inside the skip branch.
        lenient().when(freshnessResolver.maxAgeFor(any())).thenReturn(Duration.ofHours(6));
        lenient().when(freshnessResolver.maxAgeFor(anyInt(), any()))
                .thenReturn(Duration.ofHours(6));
    }

    private static ScheduledBatchTasks collectNightly(ForecastTaskCollector collector) {
        return collector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE);
    }

    // ── Collection short-circuits ─────────────────────────────────────────────

    @Test
    @DisplayName("collectScheduledBatches: no briefing → empty result, no work attempted")
    void collectScheduledBatches_noBriefing_returnsEmpty() {
        when(briefingService.getCachedBriefing()).thenReturn(null);

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.isEmpty()).isTrue();
        verifyNoInteractions(forecastService, openMeteoService);
    }

    @Test
    @DisplayName("collectScheduledBatches: weather-STANDDOWN slot is now eligible (Gate 2 redesign)")
    void collectScheduledBatches_weatherStanddown_reachesTriage() {
        // Under the Gate 2 redesign, weather-condition STANDDOWN slots (heavy cloud,
        // rain, clear sky, sun blocked at horizon, etc.) now reach Claude evaluation.
        // This is the central behaviour change of PR 1.
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        DailyBriefingResponse briefing = buildStanddownBriefing(TODAY, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY, 0));

        ScheduledBatchTasks result = collectNightly(collector);

        // The previously-filtered slot now reaches prefetch + triage and ends up in
        // the near-term inland bucket.
        assertThat(result.nearInland()).hasSize(1);
        CollectorTriageStubs.triageOf(verify(forecastService), loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET);
    }

    // ── Out-of-season canopy sites (the triage fork) ──────────────────────────
    // The sky triage asks sky questions. For a wood the honest answers are inverted, so letting
    // it run selects exactly wrongly: triaged OUT on the misty overcast morning it wants, passed
    // THROUGH on the clear day it does not — where it would then be rated for red-sky potential
    // it structurally cannot have. A canopy site therefore never enters the sky lane; since the
    // woodland prompt landed it goes to the WOODLAND bucket instead of nowhere.

    @Test
    @DisplayName("Out of season, a canopy site produces a WOODLAND task and never a sky task")
    void outOfSeasonWoodland_producesWoodlandTaskOnly() {
        LocationEntity loc = buildWoodlandLocation("Houghall Woods", 54.76, -1.56, true);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY, Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        // Out of season: no bluebell condition score on the payload, and triage passed it
        // (a clear day) — which before this change meant it went to the SKY bucket.
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY, 0));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.nearInland()).as("no sky task for a canopy site").isEmpty();
        assertThat(result.nearCoastal()).isEmpty();
        assertThat(result.farInland()).isEmpty();
        assertThat(result.farCoastal()).isEmpty();
        assertThat(result.bluebell()).as("and no bluebell task out of season").isEmpty();

        // The point of the change: exactly one task, in the woodland bucket, carrying the
        // woodland prompt kind. Its own bucket is what keeps the woodland system prompt cached.
        assertThat(result.woodland()).hasSize(1);
        assertThat(result.woodland().get(0).promptKind())
                .isEqualTo(EvaluationTask.Forecast.PromptKind.WOODLAND);
        assertThat(result.woodland().get(0).location().getName()).isEqualTo("Houghall Woods");
        assertThat(result.totalSize()).isEqualTo(1);

        assertThat(result.dispositions())
                .extracting(CandidateDisposition::category)
                .containsExactly(DispositionCategory.EVALUATED);
    }

    @Test
    @DisplayName("A wood with no bluebells at all takes the woodland lane, not the sky lane")
    void woodlandWithoutBluebell_producesWoodlandTask() {
        LocationEntity loc = buildWoodlandLocation("A Gorge", 54.0, -2.0, false);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY, Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY, 0));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.nearInland()).isEmpty();
        assertThat(result.bluebell()).isEmpty();
        assertThat(result.woodland()).hasSize(1);
        assertThat(result.totalSize()).isEqualTo(1);
    }

    // Allen Banks is the case that must NOT be caught: a wood that also has an aspect has a
    // horizon, so its sky evaluation is the one that decides whether to drive there.
    @Test
    @DisplayName("A wood that ALSO has an open type keeps its sky task")
    void woodlandWithAspect_keepsSkyTask() {
        LocationEntity loc = buildInlandLocation("Allen Banks", 54.97, -2.31);
        loc.setLocationType(Set.of(LocationType.WOODLAND, LocationType.LANDSCAPE));
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY, Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY, 0));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.nearInland()).hasSize(1);
    }

    @Test
    @DisplayName("collectScheduledBatches: in-season WOODLAND → bluebell bucket only, no sky bucket")
    void collectScheduledBatches_inSeasonWoodland_bluebellBucketOnly() {
        LocationEntity loc = buildBluebellLocation(
                "Bluebell Wood", 54.5, -3.0, BluebellExposure.WOODLAND);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY, Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(bluebellPreEval(loc, TODAY, 0, BluebellExposure.WOODLAND, false));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.bluebell()).hasSize(1);
        assertThat(result.bluebell().get(0).promptKind())
                .isEqualTo(EvaluationTask.Forecast.PromptKind.BLUEBELL);
        assertThat(result.nearInland()).isEmpty();
        assertThat(result.nearCoastal()).isEmpty();
        assertThat(result.farInland()).isEmpty();
        assertThat(result.farCoastal()).isEmpty();
    }

    @Test
    @DisplayName("collectScheduledBatches: in-season WOODLAND stays in bluebell bucket even when "
            + "the colour triage stood it down")
    void collectScheduledBatches_inSeasonWoodlandTriaged_stillBluebell() {
        LocationEntity loc = buildBluebellLocation(
                "Bluebell Wood", 54.5, -3.0, BluebellExposure.WOODLAND);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY, Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        // Colour triage stands it down (overcast) — but woodland is bluebell-only, so it is
        // NOT dropped; the bluebell prompt scores the carpet light itself.
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(bluebellPreEval(loc, TODAY, 0, BluebellExposure.WOODLAND, true));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.bluebell()).hasSize(1);
        assertThat(result.totalSize()).isEqualTo(1);
    }

    @Test
    @DisplayName("collectScheduledBatches: in-season OPEN_FELL → both a sky task and a bluebell task")
    void collectScheduledBatches_inSeasonOpenFell_bothBuckets() {
        LocationEntity loc = buildBluebellLocation(
                "Rannerdale", 54.55, -3.25, BluebellExposure.OPEN_FELL);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY, Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(bluebellPreEval(loc, TODAY, 0, BluebellExposure.OPEN_FELL, false));

        ScheduledBatchTasks result = collectNightly(collector);

        // Sky task in the near-term inland bucket...
        assertThat(result.nearInland()).hasSize(1);
        assertThat(result.nearInland().get(0).promptKind())
                .isEqualTo(EvaluationTask.Forecast.PromptKind.SKY);
        // ...plus a paired bluebell task.
        assertThat(result.bluebell()).hasSize(1);
        assertThat(result.bluebell().get(0).promptKind())
                .isEqualTo(EvaluationTask.Forecast.PromptKind.BLUEBELL);
    }

    @Test
    @DisplayName("collectScheduledBatches: past dates only → empty result, no prefetch")
    void collectScheduledBatches_pastDatesOnly_returnsEmpty() {
        when(briefingService.getCachedBriefing())
                .thenReturn(buildBriefingForVerdict(TODAY.minusDays(1), Verdict.GO));
        stubModels();

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.isEmpty()).isTrue();
        verifyNoInteractions(openMeteoService, forecastService);
    }

    @Test
    @DisplayName("collectScheduledBatches: cached region skipped → no slots collected")
    void collectScheduledBatches_cachedRegion_skipsRegion() {
        when(briefingService.getCachedBriefing())
                .thenReturn(buildBriefingForVerdict(TODAY, Verdict.GO));
        stubModels();
        when(briefingEvaluationService.hasFreshEvaluation(any(), any())).thenReturn(true);

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.isEmpty()).isTrue();
        verifyNoInteractions(openMeteoService, forecastService);
    }

    @Test
    @DisplayName("collectScheduledBatches: unknown location → skipped, not in result")
    void collectScheduledBatches_unknownLocation_skipsTask() {
        when(briefingService.getCachedBriefing())
                .thenReturn(buildBriefingForVerdict(TODAY, Verdict.GO));
        stubModels();
        // No location returned by locationService.findAllEnabled() — slot will be UNKNOWN_LOCATION
        when(locationService.findAllEnabled()).thenReturn(List.of());

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.isEmpty()).isTrue();
        verifyNoInteractions(openMeteoService, forecastService);
    }

    // ── Prefetch gate ─────────────────────────────────────────────────────────

    @Test
    @DisplayName("collectScheduledBatches: zero prefetch → empty result, no triage attempted")
    void collectScheduledBatches_prefetchYieldsZero_returnsEmpty() {
        stubGoBriefingWithLocation("Durham UK");
        stubModels();
        when(openMeteoService.prefetchWeatherBatchResilient(any(), eq(Map.of()), any())).thenReturn(Map.of());

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.isEmpty()).isTrue();
        verifyNoInteractions(forecastService);
    }

    @Test
    @DisplayName("collectScheduledBatches: prefetch ratio below threshold → empty, no triage")
    void collectScheduledBatches_prefetchBelowRatio_returnsEmpty() {
        // Two unique locations seeded; only one comes back from prefetch (ratio 0.5 → equal to
        // threshold, NOT strictly below; we lower threshold by adding a third location)
        LocationEntity loc1 = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        LocationEntity loc2 = buildInlandLocation("Newcastle", 54.9783, -1.6178);
        LocationEntity loc3 = buildInlandLocation("Whitby", 54.4858, -0.6206);

        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY, Verdict.GO,
                loc1.getName(), loc2.getName(), loc3.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        stubModels();
        when(locationService.findAllEnabled()).thenReturn(List.of(loc1, loc2, loc3));

        // Only one location's coords come back — 1/3 = 0.33, below 0.5 threshold
        String key1 = OpenMeteoService.coordKey(loc1.getLat(), loc1.getLon());
        when(openMeteoService.prefetchWeatherBatchResilient(any(), eq(Map.of()), any()))
                .thenReturn(Map.of(key1, dummyExtraction()));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.isEmpty()).isTrue();
        verifyNoInteractions(forecastService);
    }

    @Test
    @DisplayName("collectScheduledBatches: partial-but-above-ratio prefetch → continues to triage")
    void collectScheduledBatches_partialPrefetchAboveRatio_continuesToTriage() {
        LocationEntity loc1 = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        LocationEntity loc2 = buildInlandLocation("Newcastle", 54.9783, -1.6178);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY, Verdict.GO,
                loc1.getName(), loc2.getName());

        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        stubModels();
        when(locationService.findAllEnabled()).thenReturn(List.of(loc1, loc2));

        // 1 of 2 locations prefetched — ratio 0.5, equal to threshold → continues
        String key1 = OpenMeteoService.coordKey(loc1.getLat(), loc1.getLon());
        when(openMeteoService.prefetchWeatherBatchResilient(any(), eq(Map.of()), any()))
                .thenReturn(Map.of(key1, dummyExtraction()));
        when(CollectorTriageStubs.triageOfAny(forecastService, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(triagedPreEval(loc1));

        collectNightly(collector);

        // fetchWeatherAndTriage IS called → triage proceeded
        CollectorTriageStubs.triageOfAny(verify(forecastService, atLeastOnce()), TODAY, TargetType.SUNRISE,
                EvaluationModel.SONNET);
    }

    // ── Weather pre-fetch report (batch-weather-prefetch-logging-plan.md) ─────────────────

    private static final PrefetchCall FORECAST_CALL = new PrefetchCall(
            ServiceName.OPEN_METEO_FORECAST, "batch-prefetch forecast chunk 1/1", 3, 1,
            LocalDateTime.of(2026, 10, 31, 21, 5), 500L, null, false, "boom", 3);
    private static final PrefetchCall CLOUD_CALL = new PrefetchCall(
            ServiceName.OPEN_METEO_FORECAST, "batch-prefetch cloud points (5)", 5, 5,
            LocalDateTime.of(2026, 10, 31, 21, 5, 2), 90L, 200, true, null, 1);

    /** Stubs the weather pre-fetch to emit {@link #FORECAST_CALL} and return {@code result}. */
    private void stubPrefetchEmittingCall(List<LocationEntity> expected,
            Map<String, WeatherExtractionResult> result) {
        // The coordinates are pinned to the locations the collector should ask for, in order, so a collector
        // that sent none or the wrong ones would not receive the fixture. Only the sink is left as any().
        when(openMeteoService.prefetchWeatherBatchResilient(argThat(coordsOf(expected)), eq(Map.of()), any()))
                .thenAnswer(invocation -> {
                    Consumer<PrefetchCall> sink = invocation.getArgument(2);
                    sink.accept(FORECAST_CALL);
                    return result;
                });
    }

    private static ArgumentMatcher<List<double[]>> coordsOf(List<LocationEntity> locations) {
        return points -> points != null && points.size() == locations.size()
                && IntStream.range(0, points.size()).allMatch(i -> Arrays.equals(points.get(i),
                        new double[]{locations.get(i).getLat(), locations.get(i).getLon()}));
    }

    /**
     * Stubs the cloud pre-fetch to emit {@link #CLOUD_CALL}. These tests' mocked solar geometry yields no sample
     * points, so the collector must ask for no cloud points and no far points.
     */
    private void stubCloudPrefetchEmittingCall() {
        when(openMeteoService.prefetchCloudBatch(eq(List.of()), eq(List.of()), any())).thenAnswer(invocation -> {
            Consumer<PrefetchCall> sink = invocation.getArgument(2);
            sink.accept(CLOUD_CALL);
            // null, as an unstubbed mock returns: the triage stubs in these tests match a null cache
            return null;
        });
    }

    @Test
    @DisplayName("collectScheduledBatches: zero prefetch → report carries the calls and 0/N abort reason")
    void collectScheduledBatches_zeroPrefetch_reportCarriesCallsAndAbortReason() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        stubModels();
        stubPrefetchEmittingCall(List.of(loc), Map.of());

        ScheduledBatchTasks result = collectNightly(collector);

        WeatherPrefetchReport report = result.weatherPrefetch();
        assertThat(report.calls()).containsExactly(FORECAST_CALL);
        assertThat(report.locationsRequested()).isEqualTo(1);
        assertThat(report.locationsReturned()).isZero();
        assertThat(report.abortReason()).isEqualTo("0/1 locations returned");
        assertThat(report.aborted()).isTrue();
    }

    @Test
    @DisplayName("collectScheduledBatches: ratio below threshold → report carries the ratio abort reason")
    void collectScheduledBatches_belowThreshold_reportCarriesRatioAbortReason() {
        LocationEntity loc1 = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        LocationEntity loc2 = buildInlandLocation("Newcastle", 54.9783, -1.6178);
        LocationEntity loc3 = buildInlandLocation("Whitby", 54.4858, -0.6206);
        when(briefingService.getCachedBriefing()).thenReturn(buildBriefingWithSlots(TODAY, Verdict.GO,
                loc1.getName(), loc2.getName(), loc3.getName()));
        stubModels();
        when(locationService.findAllEnabled()).thenReturn(List.of(loc1, loc2, loc3));
        stubPrefetchEmittingCall(List.of(loc1, loc2, loc3), Map.of(
                OpenMeteoService.coordKey(loc1.getLat(), loc1.getLon()), dummyExtraction()));

        ScheduledBatchTasks result = collectNightly(collector);

        WeatherPrefetchReport report = result.weatherPrefetch();
        assertThat(report.calls()).containsExactly(FORECAST_CALL);
        assertThat(report.locationsRequested()).isEqualTo(3);
        assertThat(report.locationsReturned()).isEqualTo(1);
        assertThat(report.abortReason())
                .isEqualTo("1/3 locations returned, ratio 0.33 below threshold 0.50");
    }

    @Test
    @DisplayName("collectScheduledBatches: a zero prefetch with a cool-off in force carries the cool-off on the report")
    void collectScheduledBatches_zeroPrefetch_carriesCoolOff() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        stubModels();
        stubPrefetchEmittingCall(List.of(loc), Map.of());
        OpenMeteoClient.CoolOffState coolOff = new OpenMeteoClient.CoolOffState(
                OpenMeteoClient.CoolOffReason.TIMEOUTS, Instant.parse("2026-11-30T21:14:00Z"));
        when(openMeteoService.currentCoolOff()).thenReturn(Optional.of(coolOff));

        WeatherPrefetchReport report = collectNightly(collector).weatherPrefetch();

        assertThat(report.aborted()).isTrue();
        assertThat(report.coolOffAtAbort()).isEqualTo(coolOff);
    }

    @Test
    @DisplayName("collectScheduledBatches: a zero prefetch with no cool-off leaves the report's cool-off null")
    void collectScheduledBatches_zeroPrefetch_noCoolOff() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        stubModels();
        stubPrefetchEmittingCall(List.of(loc), Map.of());
        when(openMeteoService.currentCoolOff()).thenReturn(Optional.empty());

        WeatherPrefetchReport report = collectNightly(collector).weatherPrefetch();

        assertThat(report.aborted()).isTrue();
        assertThat(report.coolOffAtAbort()).isNull();
    }

    @Test
    @DisplayName("collectScheduledBatches: a below-threshold prefetch with a cool-off in force carries it too")
    void collectScheduledBatches_belowThreshold_carriesCoolOff() {
        LocationEntity loc1 = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        LocationEntity loc2 = buildInlandLocation("Newcastle", 54.9783, -1.6178);
        LocationEntity loc3 = buildInlandLocation("Whitby", 54.4858, -0.6206);
        when(briefingService.getCachedBriefing()).thenReturn(buildBriefingWithSlots(TODAY, Verdict.GO,
                loc1.getName(), loc2.getName(), loc3.getName()));
        stubModels();
        when(locationService.findAllEnabled()).thenReturn(List.of(loc1, loc2, loc3));
        stubPrefetchEmittingCall(List.of(loc1, loc2, loc3), Map.of(
                OpenMeteoService.coordKey(loc1.getLat(), loc1.getLon()), dummyExtraction()));
        OpenMeteoClient.CoolOffState coolOff = new OpenMeteoClient.CoolOffState(
                OpenMeteoClient.CoolOffReason.CONCURRENT, Instant.parse("2026-11-30T21:14:00Z"));
        when(openMeteoService.currentCoolOff()).thenReturn(Optional.of(coolOff));

        WeatherPrefetchReport report = collectNightly(collector).weatherPrefetch();

        assertThat(report.aborted()).isTrue();
        assertThat(report.coolOffAtAbort()).isEqualTo(coolOff);
    }

    @Test
    @DisplayName("currentOpenMeteoCoolOff reads the cool-off through the prefetcher")
    void currentOpenMeteoCoolOff_delegates() {
        OpenMeteoClient.CoolOffState coolOff = new OpenMeteoClient.CoolOffState(
                OpenMeteoClient.CoolOffReason.HOURLY_LIMIT, Instant.parse("2026-11-30T21:00:00Z"));
        when(openMeteoService.currentCoolOff()).thenReturn(Optional.of(coolOff));

        assertThat(collector.currentOpenMeteoCoolOff()).contains(coolOff);
    }

    @Test
    @DisplayName("collectScheduledBatches: ratio exactly at the threshold is NOT an abort")
    void collectScheduledBatches_ratioExactlyAtThreshold_notAborted() {
        LocationEntity loc1 = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        LocationEntity loc2 = buildInlandLocation("Newcastle", 54.9783, -1.6178);
        when(briefingService.getCachedBriefing()).thenReturn(buildBriefingWithSlots(TODAY, Verdict.GO,
                loc1.getName(), loc2.getName()));
        stubModels();
        when(locationService.findAllEnabled()).thenReturn(List.of(loc1, loc2));
        stubPrefetchEmittingCall(List.of(loc1, loc2), Map.of(
                OpenMeteoService.coordKey(loc1.getLat(), loc1.getLon()), dummyExtraction()));
        stubCloudPrefetchEmittingCall();
        when(CollectorTriageStubs.triageOfAny(forecastService, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(triagedPreEval(loc1));

        ScheduledBatchTasks result = collectNightly(collector);

        // Everything is triaged out, which is the "nothing left after triage" return: it still
        // carries the report, with both the weather and the cloud calls and no abort reason.
        WeatherPrefetchReport report = result.weatherPrefetch();
        assertThat(report.aborted()).isFalse();
        assertThat(report.abortReason()).isNull();
        assertThat(report.calls()).containsExactly(FORECAST_CALL, CLOUD_CALL);
        assertThat(report.locationsRequested()).isEqualTo(2);
        assertThat(report.locationsReturned()).isEqualTo(1);
    }

    @Test
    @DisplayName("collectScheduledBatches: normal return carries the weather and cloud calls")
    void collectScheduledBatches_normalReturn_reportCarriesCalls() {
        LocationEntity loc = stubGoBriefingWithLocation(TODAY.plusDays(1), "Durham UK");
        stubModels();
        stubPrefetchEmittingCall(List.of(loc), Map.of(
                OpenMeteoService.coordKey(loc.getLat(), loc.getLon()), dummyExtraction()));
        stubCloudPrefetchEmittingCall();
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.nearInland()).hasSize(1);
        assertThat(result.weatherPrefetch().calls()).containsExactly(FORECAST_CALL, CLOUD_CALL);
        assertThat(result.weatherPrefetch().aborted()).isFalse();
        assertThat(result.weatherPrefetch().locationsRequested()).isEqualTo(1);
        assertThat(result.weatherPrefetch().locationsReturned()).isEqualTo(1);
    }

    @Test
    @DisplayName("collectScheduledBatches: a cloud pre-fetch that throws keeps the calls recorded before it")
    void collectScheduledBatches_cloudPrefetchThrows_callsRecordedBeforeItSurvive() {
        LocationEntity loc = stubGoBriefingWithLocation(TODAY.plusDays(1), "Durham UK");
        stubModels();
        stubPrefetchEmittingCall(List.of(loc), Map.of(
                OpenMeteoService.coordKey(loc.getLat(), loc.getLon()), dummyExtraction()));
        when(openMeteoService.prefetchCloudBatch(eq(List.of()), eq(List.of()), any())).thenAnswer(invocation -> {
            Consumer<PrefetchCall> sink = invocation.getArgument(2);
            sink.accept(CLOUD_CALL);
            throw new IllegalStateException("cloud blew up");
        });
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.weatherPrefetch().calls()).containsExactly(FORECAST_CALL, CLOUD_CALL);
    }

    @Test
    @DisplayName("collectRegionFilteredBatches: zero prefetch → aborted result carrying the report")
    void collectRegionFilteredBatches_zeroPrefetch_abortedWithReport() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        stubPrefetchEmittingCall(List.of(loc), Map.of());

        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(null);

        assertThat(result.isEmpty()).isTrue();
        assertThat(result.weatherPrefetch().aborted()).isTrue();
        assertThat(result.weatherPrefetch().abortReason()).isEqualTo("0/1 locations returned");
        assertThat(result.weatherPrefetch().calls()).containsExactly(FORECAST_CALL);
    }

    @Test
    @DisplayName("collectRegionFilteredBatches: normal return carries the weather and cloud calls")
    void collectRegionFilteredBatches_normalReturn_reportCarriesCalls() {
        LocationEntity loc = stubGoBriefingWithLocation(TODAY, "Durham UK");
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        stubPrefetchEmittingCall(List.of(loc), Map.of(
                OpenMeteoService.coordKey(loc.getLat(), loc.getLon()), dummyExtraction()));
        stubCloudPrefetchEmittingCall();
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.HAIKU))
                .thenReturn(inlandPreEval(loc, TODAY, 0));

        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(List.of(1L));

        assertThat(result.inland()).hasSize(1);
        assertThat(result.weatherPrefetch().calls()).containsExactly(FORECAST_CALL, CLOUD_CALL);
        assertThat(result.weatherPrefetch().aborted()).isFalse();
    }

    @Test
    @DisplayName("collectRegionFilteredBatches: the early empty returns carry no report")
    void collectRegionFilteredBatches_noCandidates_noReport() {
        when(briefingService.getCachedBriefing()).thenReturn(null);

        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(null);

        assertThat(result.weatherPrefetch()).isEqualTo(WeatherPrefetchReport.none());
        assertThat(result.weatherPrefetch().attempted()).isFalse();
    }

    // ── Triage / stability gates ──────────────────────────────────────────────

    @Test
    @DisplayName("collectScheduledBatches: triaged location excluded from result")
    void collectScheduledBatches_triagedLocation_excluded() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(triagedPreEval(loc));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.isEmpty()).isTrue();
    }

    @Test
    @DisplayName("collectScheduledBatches: task beyond stability window excluded")
    void collectScheduledBatches_beyondStabilityWindow_excluded() {
        // Location with a grid cell so stability classifier IS consulted
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);

        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(3),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);

        ForecastPreEvalResult farPreEval = inlandPreEval(loc, TODAY.plusDays(3), 3);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(3), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(farPreEval);
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.UNSETTLED, "low confidence", 1));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.isEmpty()).isTrue();
    }

    @Test
    @DisplayName("collectScheduledBatches: per-task exception swallowed, other tasks continue")
    void collectScheduledBatches_perTaskException_swallowed() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenThrow(new RuntimeException("boom"));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.isEmpty()).isTrue();
    }

    // ── Bucketing ─────────────────────────────────────────────────────────────

    @Test
    @DisplayName("collectScheduledBatches: T+1 inland → near-term inland bucket")
    void collectScheduledBatches_nearTermInland_bucketed() {
        LocationEntity loc = stubGoBriefingWithLocation(TODAY.plusDays(1), "Durham UK");
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.nearInland()).hasSize(1);
        assertThat(result.nearCoastal()).isEmpty();
        assertThat(result.farInland()).isEmpty();
        assertThat(result.farCoastal()).isEmpty();
        EvaluationTask.Forecast task = result.nearInland().get(0);
        assertThat(task.location().getName()).isEqualTo("Durham UK");
        assertThat(task.model()).isEqualTo(EvaluationModel.SONNET);
    }

    @Test
    @DisplayName("collectScheduledBatches: T+1 coastal → near-term coastal bucket")
    void collectScheduledBatches_nearTermCoastal_bucketed() {
        LocationEntity loc = stubGoBriefingWithLocation(TODAY.plusDays(1), "Whitby");
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(coastalPreEval(loc, TODAY.plusDays(1), 1));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.nearCoastal()).hasSize(1);
        assertThat(result.nearInland()).isEmpty();
        assertThat(result.farInland()).isEmpty();
        assertThat(result.farCoastal()).isEmpty();
    }

    @Test
    @DisplayName("collectScheduledBatches: T+2 inland with permissive stability → far inland")
    void collectScheduledBatches_farTermInland_bucketed() {
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(2),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(2), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(2), 2));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.SETTLED, "stable", 3));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.farInland()).hasSize(1);
        assertThat(result.nearInland()).isEmpty();
        assertThat(result.nearCoastal()).isEmpty();
        assertThat(result.farCoastal()).isEmpty();
        // Far-term tasks use the far-term model (BATCH_FAR_TERM → HAIKU in production)
        assertThat(result.farInland().get(0).model()).isEqualTo(EvaluationModel.HAIKU);
    }

    @Test
    @DisplayName("collectScheduledBatches: T+2 coastal with permissive stability → far coastal")
    void collectScheduledBatches_farTermCoastal_bucketed() {
        LocationEntity loc = buildInlandLocation("Whitby", 54.4858, -0.6206);
        loc.setGridLat(54.5000);
        loc.setGridLng(-0.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(2),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(2), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(coastalPreEval(loc, TODAY.plusDays(2), 2));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.SETTLED, "stable", 3));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.farCoastal()).hasSize(1);
        assertThat(result.farInland()).isEmpty();
    }

    @Test
    @DisplayName("collectScheduledBatches: T+2 TRANSITIONAL inland → far inland (Gate 4 unlock)")
    void collectScheduledBatches_t2TransitionalInland_included() {
        // Gate 4: TRANSITIONAL is newly eligible at T+2 (previously gated out by the
        // enum's evaluationWindowDays=1). Verifies the policy change directly.
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(2),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(2), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(2), 2));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.TRANSITIONAL, "frontal approach", 1));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.farInland()).hasSize(1);
        assertThat(result.farInland().get(0).model()).isEqualTo(EvaluationModel.HAIKU);
        assertThat(result.nearInland()).isEmpty();
    }

    @Test
    @DisplayName("collectScheduledBatches: T+3 TRANSITIONAL → excluded (still triage-only at T+3)")
    void collectScheduledBatches_t3Transitional_excluded() {
        // Gate 4: TRANSITIONAL remains gated out at T+3 — only SETTLED reaches T+3.
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(3),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(3), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(3), 3));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.TRANSITIONAL, "frontal approach", 1));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.isEmpty()).isTrue();
    }

    // ── Region-filtered ───────────────────────────────────────────────────────

    @Test
    @DisplayName("collectRegionFilteredBatches: no briefing → empty")
    void collectRegionFilteredBatches_noBriefing_returnsEmpty() {
        when(briefingService.getCachedBriefing()).thenReturn(null);

        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(List.of(7L));

        assertThat(result.isEmpty()).isTrue();
        verifyNoInteractions(openMeteoService, forecastService);
    }

    @Test
    @DisplayName("collectRegionFilteredBatches: filters out non-matching regions")
    void collectRegionFilteredBatches_filtersByRegion() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        // Region id is 1L (set in buildInlandLocation), passing regionIds=[99L] filters it out
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);

        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(List.of(99L));

        assertThat(result.isEmpty()).isTrue();
        verifyNoInteractions(openMeteoService, forecastService);
    }

    @Test
    @DisplayName("collectRegionFilteredBatches: matching region uses near-term model for all tasks")
    void collectRegionFilteredBatches_matchingRegion_usesNearTermModel() {
        LocationEntity loc = stubGoBriefingWithLocation(TODAY, "Durham UK");
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.HAIKU))
                .thenReturn(inlandPreEval(loc, TODAY, 0));

        // Region id matches (loc has region id 1L, see buildInlandLocation)
        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(List.of(1L));

        assertThat(result.inland()).hasSize(1);
        assertThat(result.coastal()).isEmpty();
        // Region path uses near-term model — even far-term tasks (not asserted here;
        // far-term in this path is exercised separately).
        assertThat(result.inland().get(0).model()).isEqualTo(EvaluationModel.HAIKU);
    }

    @Test
    @DisplayName("collectRegionFilteredBatches: zero prefetch → empty (no ratio threshold)")
    void collectRegionFilteredBatches_zeroPrefetch_returnsEmpty() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        when(openMeteoService.prefetchWeatherBatchResilient(any(), eq(Map.of()), any())).thenReturn(Map.of());

        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(null);

        assertThat(result.isEmpty()).isTrue();
        verifyNoInteractions(forecastService);
    }

    @Test
    @DisplayName("collectRegionFilteredBatches: null/empty regionIds → all regions included")
    void collectRegionFilteredBatches_nullRegionIds_allIncluded() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.HAIKU))
                .thenReturn(inlandPreEval(loc, TODAY, 0));

        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(null);

        assertThat(result.inland()).hasSize(1);
    }

    // ── Inversion v2 valley profiles (inversion-v2-plan Phase 1b) ─────────────

    private static final InversionProfile A_PROFILE =
            new InversionProfile(54.5, -3.1, 80.0, 80, null, List.of());

    /** One enabled Durham location with a GO briefing for TODAY, weather prefetched, and its extraction. */
    private record Run(LocationEntity loc, Map<String, WeatherExtractionResult> prefetched) {
    }

    private Run stubRun() {
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        when(briefingService.getCachedBriefing()).thenReturn(
                buildBriefingWithSlots(TODAY, Verdict.GO, loc.getName()));
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        Map<String, WeatherExtractionResult> prefetched = Map.of(
                OpenMeteoService.coordKey(loc.getLat(), loc.getLon()), dummyExtraction());
        when(openMeteoService.prefetchWeatherBatchResilient(argThat(onlyPoint(loc)),
                eq(Map.of()), any())).thenReturn(prefetched);
        return new Run(loc, prefetched);
    }

    /** Matches a prefetch request for exactly the one [lat, lon] pair of {@code loc}. */
    private static ArgumentMatcher<List<double[]>> onlyPoint(LocationEntity loc) {
        return points -> points != null && points.size() == 1
                && Arrays.equals(points.get(0), new double[]{loc.getLat(), loc.getLon()});
    }

    /** The collector's triage call for {@code run}, with the profile map and model pinned. */
    private ForecastPreEvalResult triage(ForecastService service, Run run, EvaluationModel model,
            Map<Long, InversionProfile> profiles) {
        return service.fetchWeatherAndTriage(eq(run.loc()), eq(TODAY), eq(TargetType.SUNRISE),
                eq(run.loc().getTideType()), eq(model), isNull(),
                argThat(p -> p != null && java.util.Objects.equals(p.weather(), run.prefetched())
                        && p.cloudCache() == null && p.tideSnapshot() == null
                        && p.inversionProfiles() == profiles));
    }

    private void verifyPrefetchOrder(Run run, Map<Long, InversionProfile> profiles, EvaluationModel model) {
        InOrder order = inOrder(openMeteoService, forecastService);
        order.verify(openMeteoService).prefetchWeatherBatchResilient(argThat(onlyPoint(run.loc())),
                eq(Map.of()), any());
        order.verify(openMeteoService).prefetchCloudBatch(eq(List.of()), eq(List.of()), any());
        order.verify(openMeteoService).prefetchInversionProfiles(List.of(run.loc()));
        triage(order.verify(forecastService), run, model, profiles);
    }

    @Test
    @DisplayName("collectScheduledBatches: prefetches inversion profiles AFTER the weather and cloud prefetches "
            + "and BEFORE any slot, and hands that very map to the slot")
    void collectScheduledBatches_prefetchesInversionProfilesAfterWeatherAndCloud() {
        Run run = stubRun();
        Map<Long, InversionProfile> profiles = Map.of(42L, A_PROFILE);
        when(forecastService.inversionV2Enabled()).thenReturn(true);
        when(openMeteoService.prefetchInversionProfiles(List.of(run.loc()))).thenReturn(profiles);
        when(triage(forecastService, run, EvaluationModel.SONNET, profiles))
                .thenReturn(inlandPreEval(run.loc(), TODAY, 0));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.nearInland()).hasSize(1);
        verifyPrefetchOrder(run, profiles, EvaluationModel.SONNET);
    }

    @Test
    @DisplayName("collectScheduledBatches: a failed profile prefetch is an EMPTY map (never null, so no per-slot "
            + "on-demand fetch) and the slot is still collected")
    void collectScheduledBatches_profilePrefetchFailureIsAnEmptyMap() {
        Run run = stubRun();
        Map<Long, InversionProfile> none = Map.of();
        when(forecastService.inversionV2Enabled()).thenReturn(true);
        when(openMeteoService.prefetchInversionProfiles(List.of(run.loc()))).thenThrow(new RuntimeException("429"));
        when(triage(forecastService, run, EvaluationModel.SONNET, none))
                .thenReturn(inlandPreEval(run.loc(), TODAY, 0));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.nearInland()).hasSize(1);
    }

    @Test
    @DisplayName("collectScheduledBatches: with the v2 switch off no profile is fetched and the map is empty")
    void collectScheduledBatches_switchOffSkipsThePrefetch() {
        Run run = stubRun();
        when(forecastService.inversionV2Enabled()).thenReturn(false);
        when(triage(forecastService, run, EvaluationModel.SONNET, Map.of()))
                .thenReturn(inlandPreEval(run.loc(), TODAY, 0));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.nearInland()).hasSize(1);
        verify(openMeteoService, never()).prefetchInversionProfiles(any());
    }

    @Test
    @DisplayName("collectRegionFilteredBatches: prefetches inversion profiles after weather and cloud, before "
            + "any slot, and hands that very map to the slot")
    void collectRegionFilteredBatches_prefetchesInversionProfiles() {
        Run run = stubRun();
        Map<Long, InversionProfile> profiles = Map.of(42L, A_PROFILE);
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        when(forecastService.inversionV2Enabled()).thenReturn(true);
        when(openMeteoService.prefetchInversionProfiles(List.of(run.loc()))).thenReturn(profiles);
        when(triage(forecastService, run, EvaluationModel.HAIKU, profiles))
                .thenReturn(inlandPreEval(run.loc(), TODAY, 0));

        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(List.of(1L));

        assertThat(result.inland()).hasSize(1);
        verifyPrefetchOrder(run, profiles, EvaluationModel.HAIKU);
    }

    @Test
    @DisplayName("collectRegionFilteredBatches: a throwing profile prefetch is an empty map")
    void collectRegionFilteredBatches_profilePrefetchFailureIsAnEmptyMap() {
        Run run = stubRun();
        Map<Long, InversionProfile> none = Map.of();
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        when(forecastService.inversionV2Enabled()).thenReturn(true);
        when(openMeteoService.prefetchInversionProfiles(List.of(run.loc()))).thenThrow(new RuntimeException("boom"));
        when(triage(forecastService, run, EvaluationModel.HAIKU, none))
                .thenReturn(inlandPreEval(run.loc(), TODAY, 0));

        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(List.of(1L));

        assertThat(result.inland()).hasSize(1);
    }

    // ── Stability snapshot write ──────────────────────────────────────────────

    @Test
    @DisplayName("collectScheduledBatches: publishes stability snapshot for cells with grid cells")
    void collectScheduledBatches_publishesStabilitySnapshot() {
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(1),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.SETTLED, "stable", 3));

        collectNightly(collector);

        ArgumentCaptor<StabilitySummaryResponse> captor =
                ArgumentCaptor.forClass(StabilitySummaryResponse.class);
        verify(stabilitySnapshotProvider).update(captor.capture());
        StabilitySummaryResponse summary = captor.getValue();
        assertThat(summary.totalGridCells()).isEqualTo(1);
        assertThat(summary.cells()).hasSize(1);
        StabilitySummaryResponse.GridCellDetail cell = summary.cells().get(0);
        assertThat(cell.gridCellKey()).isEqualTo(loc.gridCellKey());
        assertThat(cell.stability()).isEqualTo(ForecastStability.SETTLED);
        assertThat(cell.locationNames()).containsExactly("Durham UK");
        assertThat(summary.countsByStability())
                .containsEntry(ForecastStability.SETTLED, 1L);
    }

    @Test
    @DisplayName("collectScheduledBatches: ephemeral=true → classification drives gating "
            + "but snapshot is NOT published (morning snapshot preserved)")
    void collectScheduledBatches_ephemeralTrue_classifiesButDoesNotPublish() {
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(1),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.SETTLED, "stable", 3));

        ScheduledBatchTasks result = collector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                true);

        // The classification still happened (the cell was consulted and the
        // near-term task is bucketed), but the authoritative snapshot was left
        // untouched — the whole point of the ephemeral intraday re-classify.
        assertThat(result.nearInland()).hasSize(1);
        verify(stabilityClassifier, org.mockito.Mockito.times(1))
                .classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                        org.mockito.ArgumentMatchers.anyDouble(), any());
        verify(stabilitySnapshotProvider, never()).update(any());
    }

    @Test
    @DisplayName("collectScheduledBatches: ephemeral=false → snapshot IS published "
            + "(parameter respected both ways)")
    void collectScheduledBatches_ephemeralFalse_publishesSnapshot() {
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(1),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.SETTLED, "stable", 3));

        collector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false);

        verify(stabilitySnapshotProvider).update(any());
    }

    @Test
    @DisplayName("collectScheduledBatches: multiple locations sharing one grid cell → "
            + "snapshot has single cell with both location names")
    void collectScheduledBatches_sharedGridCell_singleCellMultipleNames() {
        LocationEntity loc1 = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc1.setId(42L);
        loc1.setGridLat(54.7500);
        loc1.setGridLng(-1.6250);
        LocationEntity loc2 = buildInlandLocation("Durham Cathedral", 54.7740, -1.5760);
        loc2.setId(43L);
        loc2.setGridLat(54.7500);
        loc2.setGridLng(-1.6250);

        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(1),
                Verdict.GO, loc1.getName(), loc2.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc1, loc2));
        stubModels();
        String key1 = OpenMeteoService.coordKey(loc1.getLat(), loc1.getLon());
        String key2 = OpenMeteoService.coordKey(loc2.getLat(), loc2.getLon());
        when(openMeteoService.prefetchWeatherBatchResilient(any(), eq(Map.of()), any()))
                .thenReturn(Map.of(key1, dummyExtraction(), key2, dummyExtraction()));
        when(CollectorTriageStubs.triageOfAny(forecastService, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc1, TODAY.plusDays(1), 1));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc1.gridCellKey(), loc1.getGridLat(), loc1.getGridLng(),
                        ForecastStability.TRANSITIONAL, "mixed signals", 2));

        collectNightly(collector);

        ArgumentCaptor<StabilitySummaryResponse> captor =
                ArgumentCaptor.forClass(StabilitySummaryResponse.class);
        verify(stabilitySnapshotProvider).update(captor.capture());
        StabilitySummaryResponse summary = captor.getValue();
        assertThat(summary.cells()).hasSize(1);
        assertThat(summary.cells().get(0).locationNames())
                .containsExactlyInAnyOrder("Durham UK", "Durham Cathedral");
    }

    @Test
    @DisplayName("collectScheduledBatches: classifier called once per unique grid cell, "
            + "not per location-task")
    void collectScheduledBatches_classifierCalledPerCellNotPerTask() {
        LocationEntity loc1 = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc1.setId(42L);
        loc1.setGridLat(54.7500);
        loc1.setGridLng(-1.6250);
        LocationEntity loc2 = buildInlandLocation("Durham Cathedral", 54.7740, -1.5760);
        loc2.setId(43L);
        loc2.setGridLat(54.7500);
        loc2.setGridLng(-1.6250);

        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(1),
                Verdict.GO, loc1.getName(), loc2.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc1, loc2));
        stubModels();
        String key1 = OpenMeteoService.coordKey(loc1.getLat(), loc1.getLon());
        String key2 = OpenMeteoService.coordKey(loc2.getLat(), loc2.getLon());
        when(openMeteoService.prefetchWeatherBatchResilient(any(), eq(Map.of()), any()))
                .thenReturn(Map.of(key1, dummyExtraction(), key2, dummyExtraction()));
        when(CollectorTriageStubs.triageOfAny(forecastService, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc1, TODAY.plusDays(1), 1));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc1.gridCellKey(), loc1.getGridLat(), loc1.getGridLng(),
                        ForecastStability.SETTLED, "stable", 3));

        collectNightly(collector);

        verify(stabilityClassifier, org.mockito.Mockito.times(1))
                .classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                        org.mockito.ArgumentMatchers.anyDouble(), any());
    }

    @Test
    @DisplayName("collectScheduledBatches: no candidates have grid cells → snapshot NOT written")
    void collectScheduledBatches_noGridCells_snapshotNotWritten() {
        LocationEntity loc = stubGoBriefingWithLocation(TODAY.plusDays(1), "Durham UK");
        // Deliberately no setGridLat/setGridLng — hasGridCell() returns false
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));

        collectNightly(collector);

        verify(stabilitySnapshotProvider, never()).update(any());
    }

    @Test
    @DisplayName("collectScheduledBatches: empty briefing → snapshot NOT written")
    void collectScheduledBatches_emptyBriefing_snapshotNotWritten() {
        when(briefingService.getCachedBriefing()).thenReturn(null);

        collectNightly(collector);

        verify(stabilitySnapshotProvider, never()).update(any());
    }

    @Test
    @DisplayName("collectScheduledBatches: snapshot built BEFORE triage — includes cells "
            + "that get triaged out")
    void collectScheduledBatches_snapshotIncludesTriagedCells() {
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(1),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        // Triage rejects everything
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(triagedPreEval(loc));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.UNSETTLED, "thick cloud", 1));

        ScheduledBatchTasks result = collectNightly(collector);

        // Result is empty (triaged out)
        assertThat(result.isEmpty()).isTrue();
        // Snapshot still published — covering the triaged cell so the next run's
        // freshness lookup knows this region is UNSETTLED.
        ArgumentCaptor<StabilitySummaryResponse> captor =
                ArgumentCaptor.forClass(StabilitySummaryResponse.class);
        verify(stabilitySnapshotProvider).update(captor.capture());
        assertThat(captor.getValue().cells()).hasSize(1);
        assertThat(captor.getValue().cells().get(0).stability())
                .isEqualTo(ForecastStability.UNSETTLED);
    }

    @Test
    @DisplayName("collectRegionFilteredBatches: does NOT write snapshot (admin path)")
    void collectRegionFilteredBatches_doesNotWriteSnapshot() {
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY,
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.HAIKU))
                .thenReturn(inlandPreEval(loc, TODAY, 0));

        RegionFilteredBatchTasks result = collector.collectRegionFilteredBatches(List.of(1L));

        // The candidate must really be assembled (the model stubbed is the one the region-filtered path
        // uses), or a swallowed per-candidate failure would make the snapshot check below vacuous.
        assertThat(result.inland()).hasSize(1);
        verify(stabilitySnapshotProvider, never()).update(any());
    }

    // ── Disposition recording (V101) ──────────────────────────────────────────

    @Test
    @DisplayName("dispositions: EVALUATED candidate recorded with location id + null detail")
    void dispositions_evaluatedCandidate_recordedWithLocationIdAndNullDetail() {
        LocationEntity loc = stubGoBriefingWithLocation(TODAY.plusDays(1), "Durham UK");
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.dispositions()).hasSize(1);
        CandidateDisposition d = result.dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.EVALUATED);
        assertThat(d.locationName()).isEqualTo("Durham UK");
        assertThat(d.locationId()).isEqualTo(42L);
        assertThat(d.evaluationDate()).isEqualTo(TODAY.plusDays(1));
        assertThat(d.eventType()).isEqualTo(TargetType.SUNRISE);
        assertThat(d.daysAhead()).isEqualTo(1);
        assertThat(d.detail()).isNull();
    }

    @Test
    @DisplayName("dispositions: TRIAGED candidate recorded with triage reason as detail")
    void dispositions_triagedCandidate_recordedWithReason() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(triagedPreEval(loc));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.dispositions()).hasSize(1);
        CandidateDisposition d = result.dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.SKIPPED_TRIAGED);
        assertThat(d.detail()).isEqualTo("cloud");
        assertThat(d.locationId()).isEqualTo(42L);
    }

    @Test
    @DisplayName("dispositions: STABILITY-gated T+3 TRANSITIONAL recorded with skip reason")
    void dispositions_stabilityGated_recordedWithSkipReason() {
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(3),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(3), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(3), 3));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.TRANSITIONAL, "frontal approach", 1));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.dispositions()).hasSize(1);
        CandidateDisposition d = result.dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.SKIPPED_STABILITY);
        assertThat(d.detail()).isEqualTo("T+3 TRANSITIONAL");
        assertThat(d.daysAhead()).isEqualTo(3);
    }

    // ── Record conditions for every place (Phase 1, owner decision 2026-09-30) ────────────────
    // The write itself moved to a single seam inside ForecastService.fetchWeatherAndTriage
    // (a Codex P1 finding against the first cut of this phase, which put the write directly in
    // this collector, in ForceSubmitBatchService's two entry points, and left two other real
    // callers — collectRegionFilteredBatches below and the synchronous engine's runTriagePhase —
    // with no write at all). This collector no longer holds a SlotAtmosphereWriter
    // dependency, so it cannot be verified from here; ForecastServiceTest now pins the seam
    // itself (triaged/stability-irrelevant/thrown-exception/flag-off cases), and
    // dispositions_triagedCandidate_recordedWithReason / dispositions_stabilityGated_
    // recordedWithSkipReason below already pin that this collector calls fetchWeatherAndTriage
    // for exactly the SKIPPED_TRIAGED and SKIPPED_STABILITY candidates the seam needs to reach.

    @Test
    @DisplayName("dispositions: intraday SETTLED at T+1 SUNSET is skipped as "
            + "SKIPPED_NO_REFRESH_NEEDED (through the real collect path)")
    void dispositions_intradaySettledTomorrowSunset_recordedAsNoRefreshNeeded() {
        // Exercises the policy → disposition-category mapping through the real collector, NOT a
        // mocked seam. T+1 SUNSET is the one slot where SETTLED is still skipped: two further
        // looks are guaranteed before it. The category is SKIPPED_NO_REFRESH_NEEDED (what the
        // disposition acceptance bar checks for), distinct from nightly's SKIPPED_STABILITY.
        //
        // Read with its twin below — the pair is what proves candidate.targetType() actually
        // reaches the policy. Either test alone would still pass if the collector passed a
        // constant event.
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(1),
                TargetType.SUNSET, Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNSET,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.SETTLED, "stable", 3));

        ScheduledBatchTasks result = collector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                IntradayEligibilityPolicy.INSTANCE,
                true);

        // Settled and covered later → no Claude call this afternoon; not bucketed.
        assertThat(result.isEmpty()).isTrue();
        assertThat(result.dispositions()).hasSize(1);
        CandidateDisposition d = result.dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.SKIPPED_NO_REFRESH_NEEDED);
        assertThat(d.detail()).contains("settled");
        assertThat(d.locationName()).isEqualTo("Durham UK");
    }

    @Test
    @DisplayName("dispositions: intraday SETTLED at T+1 SUNRISE is EVALUATED — its only later "
            + "run lands while the reader is asleep")
    void dispositions_intradaySettledTomorrowSunrise_recordedAsEvaluated() {
        // The twin of the case above: identical in every respect except the solar event. If
        // ForecastTaskCollector passed a constant TargetType to the policy rather than
        // candidate.targetType(), exactly one of this pair would fail.
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(1),
                TargetType.SUNRISE, Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.SETTLED, "stable", 3));

        ScheduledBatchTasks result = collector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                IntradayEligibilityPolicy.INSTANCE,
                true);

        assertThat(result.isEmpty()).isFalse();
        assertThat(result.dispositions()).hasSize(1);
        CandidateDisposition d = result.dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.EVALUATED);
        assertThat(d.locationName()).isEqualTo("Durham UK");
    }

    @Test
    @DisplayName("dispositions: intraday TRANSITIONAL candidate is EVALUATED (refresh worth it)")
    void dispositions_intradayTransitional_recordedAsEvaluated() {
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        loc.setGridLat(54.7500);
        loc.setGridLng(-1.6250);
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.plusDays(1),
                Verdict.GO, loc.getName());
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY.plusDays(1), 1));
        when(stabilityClassifier.classify(any(), org.mockito.ArgumentMatchers.anyDouble(),
                org.mockito.ArgumentMatchers.anyDouble(), any()))
                .thenReturn(new GridCellStabilityResult(
                        loc.gridCellKey(), loc.getGridLat(), loc.getGridLng(),
                        ForecastStability.TRANSITIONAL, "mixed signals", 1));

        ScheduledBatchTasks result = collector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                IntradayEligibilityPolicy.INSTANCE,
                true);

        assertThat(result.nearInland()).hasSize(1);
        assertThat(result.dispositions()).hasSize(1);
        assertThat(result.dispositions().get(0).category())
                .isEqualTo(DispositionCategory.EVALUATED);
        // Intraday evaluates on the near-term model.
        assertThat(result.nearInland().get(0).model()).isEqualTo(EvaluationModel.SONNET);
    }

    @Test
    @DisplayName("⚠️ dispositions: a tide mismatch is no longer SKIPPED_HARD_CONSTRAINT — it is "
            + "EVALUATED, like any other STANDDOWN reason since the Gate 2 redesign")
    void dispositions_tideMismatch_recordedAsEvaluated() {
        // Before the tide gate lift (2026-09-18, docs/engineering/tide-window-plan.md §6 Q1) this
        // test asserted SKIPPED_HARD_CONSTRAINT with a null location_id (the hard-constraint path
        // never performs a location lookup). The gating policy is gone
        // entirely, so a tide-mismatched slot is eligible, reaches the same triage path a weather
        // STANDDOWN already does, and gets a real location lookup + an EVALUATED disposition.
        LocationEntity loc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        when(briefingService.getCachedBriefing())
                .thenReturn(buildStanddownBriefing(TODAY, loc.getName()));
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(loc, TODAY, 0));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.dispositions()).hasSize(1);
        CandidateDisposition d = result.dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.EVALUATED);
        assertThat(d.locationId()).isEqualTo(loc.getId());
        assertThat(d.locationName()).isEqualTo(loc.getName());
    }

    @Test
    @DisplayName("dispositions: CACHED region records one SKIPPED_CACHED per slot")
    void dispositions_cachedRegion_recordsOnePerSlot() {
        // Two-slot region, fresh cache → both slots get SKIPPED_CACHED
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY, Verdict.GO,
                "Durham UK", "Newcastle");
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        stubModels();
        when(briefingEvaluationService.hasFreshEvaluation(any(), any())).thenReturn(true);

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.dispositions()).hasSize(2);
        assertThat(result.dispositions())
                .extracting(CandidateDisposition::category)
                .containsOnly(DispositionCategory.SKIPPED_CACHED);
        assertThat(result.dispositions())
                .extracting(CandidateDisposition::locationName)
                .containsExactlyInAnyOrder("Durham UK", "Newcastle");
        assertThat(result.dispositions())
                .allMatch(d -> d.detail() != null && d.detail().startsWith("Fresh cached"));
    }

    @Test
    @DisplayName("dispositions: PAST_DATE day records one entry per slot in that day")
    void dispositions_pastDateDay_recordsOnePerSlot() {
        DailyBriefingResponse briefing = buildBriefingWithSlots(TODAY.minusDays(2),
                Verdict.GO, "Durham UK");
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        stubModels();

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.dispositions()).hasSize(1);
        CandidateDisposition d = result.dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.SKIPPED_PAST_DATE);
        assertThat(d.daysAhead()).isEqualTo(-2);
        assertThat(d.locationId()).isNull();
    }

    @Test
    @DisplayName("dispositions: UNKNOWN_LOCATION recorded when slot name has no LocationEntity")
    void dispositions_unknownLocation_recorded() {
        when(briefingService.getCachedBriefing())
                .thenReturn(buildBriefingForVerdict(TODAY, Verdict.GO));
        stubModels();
        when(locationService.findAllEnabled()).thenReturn(List.of()); // no locations registered

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.dispositions()).hasSize(1);
        CandidateDisposition d = result.dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.SKIPPED_UNKNOWN_LOCATION);
        assertThat(d.locationId()).isNull();
        assertThat(d.locationName()).isEqualTo("Durham UK");
    }

    @Test
    @DisplayName("dispositions: per-candidate exception recorded as SKIPPED_ERROR with message")
    void dispositions_perCandidateException_recordedAsError() {
        LocationEntity loc = stubGoBriefingWithLocation("Durham UK");
        stubModels();
        stubPrefetchSuccess(loc);
        when(CollectorTriageStubs.triageOf(forecastService, loc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenThrow(new RuntimeException("boom"));

        ScheduledBatchTasks result = collectNightly(collector);

        assertThat(result.dispositions()).hasSize(1);
        CandidateDisposition d = result.dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.SKIPPED_ERROR);
        assertThat(d.detail()).isEqualTo("boom");
    }

    @Test
    @DisplayName("dispositions: reconciliation — every slot the briefing contained "
            + "produces exactly one disposition row")
    void dispositions_reconciliation_eachSlotProducesOneRow() {
        // The "the totals add up" guarantee. The briefing has six slots split across:
        //   • 1 past-date slot
        //   • 2 cached slots (one region)
        //   • 1 tide-mismatch STANDDOWN slot whose location is not in the enabled roster
        //     (⚠️ SKIPPED_UNKNOWN_LOCATION since the tide gate lift, 2026-09-18,
        //     docs/engineering/tide-window-plan.md §6 Q1 — no longer SKIPPED_HARD_CONSTRAINT,
        //     because nothing gates a slot before the lookup any more and the slot now
        //     reaches the location lookup that used to be short-circuited before it)
        //   • 1 unknown-location slot
        //   • 1 valid GO slot reaching triage → EVALUATED
        // Total dispositions MUST equal 6 — the UI arithmetic depends on this.
        LocationEntity goLoc = buildInlandLocation("Durham UK", 54.7753, -1.5849);
        goLoc.setId(42L);

        BriefingSlot.WeatherConditions weather = new BriefingSlot.WeatherConditions(
                20, BigDecimal.ZERO, 10000, 70, 10.0, 9.0, 1, BigDecimal.valueOf(5), 0, 0);

        // Day 1 (past) — 1 slot
        BriefingDay pastDay = buildSingleSlotDay(TODAY.minusDays(1), "Past Loc",
                Verdict.GO, weather, null);

        // Day 2 (today) — assembled from three regions:
        //   region A: 2 slots, cached
        //   region B: 1 slot, STANDDOWN tide mismatch
        //   region C: 2 slots — one unknown location, one valid GO
        BriefingSlot cached1 = new BriefingSlot("Cached1", TODAY.atTime(5, 30),
                Verdict.GO, weather, BriefingSlot.TideInfo.NONE, List.of());
        BriefingSlot cached2 = new BriefingSlot("Cached2", TODAY.atTime(5, 30),
                Verdict.GO, weather, BriefingSlot.TideInfo.NONE, List.of());
        BriefingRegion regionA = new BriefingRegion(
                "Cached Region", Verdict.GO, "Cached summary", List.of(),
                List.of(cached1, cached2), null, null, null, null, null, null);

        BriefingSlot tideStanddown = new BriefingSlot("Tide Standdown", TODAY.atTime(5, 30),
                Verdict.STANDDOWN, weather, BriefingSlot.TideInfo.NONE, List.of());
        BriefingRegion regionB = new BriefingRegion(
                "Tide Region", Verdict.STANDDOWN, "Tide summary", List.of(),
                List.of(tideStanddown), null, null, null, null, null, null);

        BriefingSlot unknownLoc = new BriefingSlot("Unknown Loc", TODAY.atTime(5, 30),
                Verdict.GO, weather, BriefingSlot.TideInfo.NONE, List.of());
        BriefingSlot goSlot = new BriefingSlot(goLoc.getName(), TODAY.atTime(5, 30),
                Verdict.GO, weather, BriefingSlot.TideInfo.NONE, List.of());
        BriefingRegion regionC = new BriefingRegion(
                "Mixed Region", Verdict.GO, "Mixed summary", List.of(),
                List.of(unknownLoc, goSlot), null, null, null, null, null, null);

        BriefingEventSummary todaySummary = new BriefingEventSummary(
                TargetType.SUNRISE, List.of(regionA, regionB, regionC), List.of());
        BriefingDay today = new BriefingDay(TODAY, List.of(todaySummary));

        DailyBriefingResponse briefing = new DailyBriefingResponse(
                null, null, List.of(pastDay, today), null, null,
                false, List.of(), List.of());

        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(goLoc));
        stubModels();
        // Cached only for regionA — exact key match
        String cachedKey = com.gregochr.goldenhour.service.evaluation.CacheKeyFactory
                .build(regionA.regionName(), TODAY, TargetType.SUNRISE);
        when(briefingEvaluationService.hasFreshEvaluation(org.mockito.ArgumentMatchers.eq(cachedKey),
                any())).thenReturn(true);
        stubPrefetchSuccess(goLoc);
        when(CollectorTriageStubs.triageOf(forecastService, goLoc, TODAY, TargetType.SUNRISE, EvaluationModel.SONNET))
                .thenReturn(inlandPreEval(goLoc, TODAY, 0));

        ScheduledBatchTasks result = collectNightly(collector);

        // Six slots considered → six dispositions, exactly one per slot.
        assertThat(result.dispositions()).hasSize(6);
        Map<DispositionCategory, Long> counts = result.dispositions().stream()
                .collect(java.util.stream.Collectors.groupingBy(
                        CandidateDisposition::category,
                        java.util.stream.Collectors.counting()));
        assertThat(counts).containsEntry(DispositionCategory.SKIPPED_PAST_DATE, 1L);
        assertThat(counts).containsEntry(DispositionCategory.SKIPPED_CACHED, 2L);
        // Both the tide-mismatch slot and the deliberately-unknown one land here now — neither
        // is in `locationService.findAllEnabled()`'s roster (only `goLoc` is), and the tide slot
        // no longer short-circuits before that lookup runs.
        assertThat(counts).containsEntry(DispositionCategory.SKIPPED_UNKNOWN_LOCATION, 2L);
        assertThat(counts).containsEntry(DispositionCategory.EVALUATED, 1L);
        assertThat(counts).doesNotContainKey(DispositionCategory.SKIPPED_HARD_CONSTRAINT);
    }

    private BriefingDay buildSingleSlotDay(LocalDate date, String name, Verdict verdict,
            BriefingSlot.WeatherConditions weather, String standdownReason) {
        BriefingSlot slot = new BriefingSlot(name, date.atTime(5, 30), verdict, weather,
                BriefingSlot.TideInfo.NONE, List.of());
        BriefingRegion region = new BriefingRegion(
                "Region " + name, verdict, "Summary", List.of(), List.of(slot),
                null, null, null, null, null, null);
        BriefingEventSummary eventSummary = new BriefingEventSummary(
                TargetType.SUNRISE, List.of(region), List.of());
        return new BriefingDay(date, List.of(eventSummary));
    }

    // ── Helpers ───────────────────────────────────────────────────────────────

    private void stubModels() {
        // Match production (V92): BATCH_NEAR_TERM = SONNET, BATCH_FAR_TERM = HAIKU.
        // Fixture was inverted prior to Gate 4 — the test only cared about which
        // tier a task landed in, not which model. Asserting against the real
        // tier→model mapping catches accidental tier swaps.
        lenient().when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM))
                .thenReturn(EvaluationModel.SONNET);
        lenient().when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
    }

    /**
     * Stubs a single-slot GO briefing for TODAY pointing at a single inland location,
     * registers that location with locationService, and returns it.
     */
    private LocationEntity stubGoBriefingWithLocation(String name) {
        return stubGoBriefingWithLocation(TODAY, name);
    }

    private LocationEntity stubGoBriefingWithLocation(LocalDate date, String name) {
        LocationEntity loc = buildInlandLocation(name, 54.7753, -1.5849);
        DailyBriefingResponse briefing = buildBriefingWithSlots(date, Verdict.GO, name);
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(locationService.findAllEnabled()).thenReturn(List.of(loc));
        return loc;
    }

    private void stubPrefetchSuccess(LocationEntity loc) {
        String key = OpenMeteoService.coordKey(loc.getLat(), loc.getLon());
        when(openMeteoService.prefetchWeatherBatchResilient(any(), eq(Map.of()), any()))
                .thenReturn(Map.of(key, dummyExtraction()));
    }

    private WeatherExtractionResult dummyExtraction() {
        return new WeatherExtractionResult(
                null, new OpenMeteoForecastResponse(), new OpenMeteoAirQualityResponse());
    }

    private DailyBriefingResponse buildBriefingForVerdict(LocalDate date, Verdict verdict) {
        return buildBriefingWithSlots(date, verdict, "Durham UK");
    }

    private DailyBriefingResponse buildBriefingWithSlots(LocalDate date,
            Verdict verdict, String... locationNames) {
        return buildBriefingWithSlots(date, TargetType.SUNRISE, verdict, locationNames);
    }

    /**
     * Builds a one-region briefing on an explicit solar event.
     *
     * <p>The event used to be hardcoded to SUNRISE, which was invisible until
     * {@code EligibilityPolicy.resolve} started taking a {@link TargetType}: an intraday rule that
     * differs between sunrise and sunset cannot be exercised through a fixture that only ever emits
     * one of them.
     *
     * @param date          the target date
     * @param targetType    the solar event the region's slots belong to
     * @param verdict       the verdict for the region and every slot
     * @param locationNames one slot per name
     * @return a briefing carrying exactly those slots
     */
    private DailyBriefingResponse buildBriefingWithSlots(LocalDate date, TargetType targetType,
            Verdict verdict, String... locationNames) {
        BriefingSlot.WeatherConditions weather = new BriefingSlot.WeatherConditions(
                20, BigDecimal.ZERO, 10000, 70, 10.0, 9.0, 1, BigDecimal.valueOf(5), 0, 0);
        java.util.List<BriefingSlot> slots = new java.util.ArrayList<>();
        for (String name : locationNames) {
            slots.add(new BriefingSlot(name,
                    date.atTime(targetType == TargetType.SUNSET ? 20 : 5, 30),
                    verdict, weather, BriefingSlot.TideInfo.NONE, List.of()));
        }
        BriefingRegion region = new BriefingRegion(
                "North East", verdict, "Summary", List.of(), slots,
                null, null, null, null, null, null);
        BriefingEventSummary eventSummary = new BriefingEventSummary(
                targetType, List.of(region), List.of());
        BriefingDay day = new BriefingDay(date, List.of(eventSummary));
        return new DailyBriefingResponse(null, null, List.of(day), null, null,
                false, List.of(), List.of());
    }

    /**
     * Builds a briefing with a single STANDDOWN slot, used to verify that a stood-down slot
     * still reaches triage.
     */
    private DailyBriefingResponse buildStanddownBriefing(LocalDate date, String locationName) {
        BriefingSlot.WeatherConditions weather = new BriefingSlot.WeatherConditions(
                20, BigDecimal.ZERO, 10000, 70, 10.0, 9.0, 1, BigDecimal.valueOf(5), 0, 0);
        BriefingSlot slot = new BriefingSlot(locationName,
                date.atTime(5, 30),
                Verdict.STANDDOWN, weather, BriefingSlot.TideInfo.NONE, List.of());
        BriefingRegion region = new BriefingRegion(
                "North East", Verdict.STANDDOWN, "Summary", List.of(), List.of(slot),
                null, null, null, null, null, null);
        BriefingEventSummary eventSummary = new BriefingEventSummary(
                TargetType.SUNRISE, List.of(region), List.of());
        BriefingDay day = new BriefingDay(date, List.of(eventSummary));
        return new DailyBriefingResponse(null, null, List.of(day), null, null,
                false, List.of(), List.of());
    }

    private LocationEntity buildInlandLocation(String name, double lat, double lon) {
        LocationEntity location = new LocationEntity();
        location.setId(42L);
        location.setName(name);
        location.setLat(lat);
        location.setLon(lon);
        RegionEntity region = new RegionEntity();
        region.setId(1L);
        region.setName("North East");
        location.setRegion(region);
        location.setTideType(Set.of());
        return location;
    }

    private ForecastPreEvalResult inlandPreEval(LocationEntity loc, LocalDate date,
            int daysAhead) {
        AtmosphericData data = TestAtmosphericData.builder()
                .locationName(loc.getName())
                .solarEventTime(EVENT_TIME)
                .targetType(TargetType.SUNRISE)
                .build();
        // Non-null forecastResponse — required so getStabilityWindowDays() consults
        // the classifier instead of short-circuiting to 1 day.
        return new ForecastPreEvalResult(false, null, null, data, loc, date,
                TargetType.SUNRISE, EVENT_TIME, 60, daysAhead,
                EvaluationModel.HAIKU, Set.of(), "k", new OpenMeteoForecastResponse());
    }

    private ForecastPreEvalResult coastalPreEval(LocationEntity loc, LocalDate date,
            int daysAhead) {
        TideSnapshot tide = new TideSnapshot(
                TideState.HIGH, EVENT_TIME.plusHours(2), BigDecimal.valueOf(5.5),
                EVENT_TIME.plusHours(8), BigDecimal.valueOf(0.5), false,
                EVENT_TIME.plusHours(2), EVENT_TIME.plusHours(8),
                null, null, null, null);
        AtmosphericData data = TestAtmosphericData.builder()
                .locationName(loc.getName())
                .solarEventTime(EVENT_TIME)
                .targetType(TargetType.SUNRISE)
                .tide(tide)
                .build();
        return new ForecastPreEvalResult(false, null, null, data, loc, date,
                TargetType.SUNRISE, EVENT_TIME, 60, daysAhead,
                EvaluationModel.HAIKU, Set.of(), "k", new OpenMeteoForecastResponse());
    }

    private ForecastPreEvalResult triagedPreEval(LocationEntity loc) {
        return new ForecastPreEvalResult(true, "cloud", null, null, loc, TODAY,
                TargetType.SUNRISE, EVENT_TIME, 60, 0,
                EvaluationModel.HAIKU, Set.of(), "k", null);
    }

    /**
     * Builds a canopy location as V134 types them: WOODLAND, optionally with BLUEBELL alongside.
     * No open-sky type, so {@code isWoodlandOnly()} is true.
     */
    private LocationEntity buildWoodlandLocation(String name, double lat, double lon,
            boolean alsoBluebell) {
        LocationEntity location = buildInlandLocation(name, lat, lon);
        location.setLocationType(alsoBluebell
                ? Set.of(LocationType.WOODLAND, LocationType.BLUEBELL)
                : Set.of(LocationType.WOODLAND));
        location.setBluebellExposure(BluebellExposure.WOODLAND);
        return location;
    }

    private LocationEntity buildBluebellLocation(String name, double lat, double lon,
            BluebellExposure exposure) {
        LocationEntity location = buildInlandLocation(name, lat, lon);
        location.setLocationType(Set.of(LocationType.BLUEBELL));
        location.setBluebellExposure(exposure);
        return location;
    }

    /**
     * Builds an in-season bluebell pre-eval: an inland atmospheric payload carrying a non-null
     * bluebell condition score (the augmentor's in-season-bluebell signal). {@code triaged}
     * controls whether the colour triage stood the slot down.
     */
    private ForecastPreEvalResult bluebellPreEval(LocationEntity loc, LocalDate date,
            int daysAhead, BluebellExposure exposure, boolean triaged) {
        BluebellConditionScore conditions = new BluebellConditionScore(
                7, true, true, true, false, false, true, exposure,
                "Bright still light under the canopy.");
        AtmosphericData data = TestAtmosphericData.builder()
                .locationName(loc.getName())
                .solarEventTime(EVENT_TIME)
                .targetType(TargetType.SUNRISE)
                .bluebellConditionScore(conditions)
                .build();
        return new ForecastPreEvalResult(triaged, triaged ? "cloud" : null, null, data, loc, date,
                TargetType.SUNRISE, EVENT_TIME, 60, daysAhead,
                EvaluationModel.HAIKU, Set.of(), "k", new OpenMeteoForecastResponse());
    }
}
