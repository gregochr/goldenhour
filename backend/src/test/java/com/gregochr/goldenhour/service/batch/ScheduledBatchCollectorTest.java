package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.GridCellStabilityResult;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.TideExtremeSnapshot;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.InOrder;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.MonthDay;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins {@link ScheduledBatchCollector}: the scheduled flow's early exits, its pre-fetch abort and its
 * hand-off to the pass, each with exact collaborator arguments.
 */
class ScheduledBatchCollectorTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 1);
    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 6, 1, 4, 45);
    private static final EvaluationModel NEAR = EvaluationModel.SONNET;
    private static final EvaluationModel FAR = EvaluationModel.HAIKU;
    private static final SeasonalWindow SEASON =
            new SeasonalWindow(MonthDay.of(4, 10), MonthDay.of(5, 20), "BLUEBELL");

    private final BriefingService briefingService = mock(BriefingService.class);
    private final ModelSelectionService modelSelectionService = mock(ModelSelectionService.class);
    private final BriefingCandidateCollector candidateCollector = mock(BriefingCandidateCollector.class);
    private final PrefetchStage prefetchStage = mock(PrefetchStage.class);
    private final BatchTriageSupport triage = mock(BatchTriageSupport.class);
    private final GridCellStabilityService gridCells = mock(GridCellStabilityService.class);
    private final ForceEvalHeadlineSelector selector = mock(ForceEvalHeadlineSelector.class);
    private final ForecastService forecastService = mock(ForecastService.class);
    private final DailyBriefingResponse briefing = mock(DailyBriefingResponse.class);

    private ScheduledBatchCollector collector;

    @BeforeEach
    void setUp() {
        ScheduledPassDeps deps = new ScheduledPassDeps(triage, forecastService, gridCells, selector, 0,
                Clock.fixed(Instant.parse("2026-06-01T05:00:00Z"), ZoneOffset.UTC), SEASON,
                mock(LocationService.class), mock(EvaluationViewService.class));
        collector = new ScheduledBatchCollector(briefingService, modelSelectionService, candidateCollector,
                prefetchStage, deps);
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM)).thenReturn(NEAR);
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(FAR);
    }

    private static LocationEntity location() {
        LocationEntity loc = new LocationEntity();
        loc.setId(1L);
        loc.setName("Bamburgh");
        loc.setLat(54.9);
        loc.setLon(-1.6);
        loc.setTideType(Set.of());
        RegionEntity region = new RegionEntity();
        region.setId(1L);
        region.setName("North East");
        loc.setRegion(region);
        return loc;
    }

    private void firstPassYields(List<ForecastCandidate> candidates, List<CandidateDisposition> dispositions) {
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(candidateCollector.collectForecastCandidates(briefing, NightlyCandidateCollectionStrategy.INSTANCE))
                .thenReturn(new BriefingCandidateCollector.Result(candidates, dispositions));
    }

    @Test
    void collect_noBriefing_returnsEmpty() {
        when(briefingService.getCachedBriefing()).thenReturn(null);

        assertThat(collector.collect(NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false)).isEqualTo(ScheduledBatchTasks.empty());

        verifyNoInteractions(candidateCollector, prefetchStage, triage);
    }

    @Test
    void collect_noCandidates_returnsTheFirstPassDispositionsAndNoReport() {
        CandidateDisposition disposition = mock(CandidateDisposition.class);
        firstPassYields(List.of(), List.of(disposition));

        ScheduledBatchTasks result = collector.collect(NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false);

        assertThat(result.dispositions()).containsExactly(disposition);
        assertThat(result.weatherPrefetch()).isEqualTo(WeatherPrefetchReport.none());
        verifyNoInteractions(prefetchStage, triage);
    }

    @Test
    void collect_prefetchAbort_returnsTheAbortReportAndNeverReachesThePass() {
        ForecastCandidate c = new ForecastCandidate(location(), DATE, TargetType.SUNRISE);
        CandidateDisposition disposition = mock(CandidateDisposition.class);
        firstPassYields(List.of(c), List.of(disposition));
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(), 2, Map.of());
        WeatherPrefetchReport abort = new WeatherPrefetchReport(List.of(), 2, 0, "0/2 locations returned");
        when(prefetchStage.prefetchWeather(List.of(c))).thenReturn(prefetch);
        when(prefetchStage.scheduledPrefetchAbort(prefetch)).thenReturn(abort);

        ScheduledBatchTasks result = collector.collect(NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false);

        assertThat(result.dispositions()).containsExactly(disposition);
        assertThat(result.weatherPrefetch()).isEqualTo(abort);
        verify(prefetchStage, never()).prefetchCloudPoints(any(), any(), any());
        verifyNoInteractions(triage, gridCells);
    }

    @Test
    void collect_happyPath_runsThePassWithBothModelsAndBucketsTheInlandNearTermTask() {
        LocationEntity loc = location();
        ForecastCandidate c = new ForecastCandidate(loc, DATE, TargetType.SUNRISE);
        firstPassYields(List.of(c), List.of());
        Map<String, WeatherExtractionResult> weather = Map.of("grid", mock(WeatherExtractionResult.class));
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(), 1, weather);
        CloudPointCache cloud = mock(CloudPointCache.class);
        TideExtremeSnapshot tide = mock(TideExtremeSnapshot.class);
        Map<String, GridCellStabilityResult> cells = Map.of("cell", mock(GridCellStabilityResult.class));
        when(prefetchStage.prefetchWeather(List.of(c))).thenReturn(prefetch);
        when(prefetchStage.scheduledPrefetchAbort(prefetch)).thenReturn(null);
        when(prefetchStage.prefetchCloudPoints(prefetch, List.of(c),
                "Forecast batch: cloud pre-fetch failed — continuing without cloud cache: {}")).thenReturn(cloud);
        Map<Long, InversionProfile> profiles = Map.of(1L, mock(InversionProfile.class));
        when(triage.prefetchInversionProfiles(List.of(c))).thenReturn(profiles);
        when(triage.loadTideSnapshot(List.of(c))).thenReturn(tide);
        when(gridCells.classifyGridCellsAndPublishSnapshot(List.of(c), weather, true)).thenReturn(cells);
        when(selector.selectForceEvalKeys(briefing)).thenReturn(Set.of());
        AtmosphericData data = TestAtmosphericData.builder().locationName("Bamburgh").solarEventTime(EVENT)
                .targetType(TargetType.SUNRISE).build();
        ForecastPreEvalResult pre = new ForecastPreEvalResult(false, null, null, data, loc, DATE,
                TargetType.SUNRISE, EVENT, 60, 0, NEAR, Set.of(), "k", null);
        when(triage.triageCandidate(c, NEAR, weather, cloud, tide, profiles)).thenReturn(pre);
        when(gridCells.stabilityFor(loc, pre, cells)).thenReturn(ForecastStability.SETTLED);
        when(forecastService.persistPendingEvaluation(pre)).thenReturn(55L);

        ScheduledBatchTasks result = collector.collect(NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, true);

        assertThat(result.nearInland()).containsExactly(new EvaluationTask.Forecast(loc, DATE,
                TargetType.SUNRISE, NEAR, data, EvaluationTask.Forecast.PromptKind.SKY, 55L));
        assertThat(result.nearCoastal()).isEmpty();
        assertThat(result.farInland()).isEmpty();
        assertThat(result.weatherPrefetch()).isEqualTo(new WeatherPrefetchReport(List.of(), 1, 1, null));
        verify(gridCells).classifyGridCellsAndPublishSnapshot(List.of(c), weather, true);
        verify(triage).triageCandidate(c, NEAR, weather, cloud, tide, profiles);
        InOrder order = inOrder(briefingService, modelSelectionService, candidateCollector, prefetchStage);
        order.verify(briefingService).getCachedBriefing();
        order.verify(modelSelectionService).getActiveModel(RunType.BATCH_NEAR_TERM);
        order.verify(modelSelectionService).getActiveModel(RunType.BATCH_FAR_TERM);
        order.verify(candidateCollector).collectForecastCandidates(briefing,
                NightlyCandidateCollectionStrategy.INSTANCE);
        order.verify(prefetchStage).prefetchWeather(List.of(c));
        order.verify(prefetchStage).scheduledPrefetchAbort(prefetch);
        order.verify(prefetchStage).prefetchCloudPoints(prefetch, List.of(c),
                "Forecast batch: cloud pre-fetch failed — continuing without cloud cache: {}");
    }

    @Test
    void collect_passesTheCallersStrategyToTheFirstPass() {
        IntradayCandidateCollectionStrategy intraday =
                new IntradayCandidateCollectionStrategy(Clock.fixed(Instant.parse("2026-06-01T12:00:00Z"),
                        ZoneOffset.UTC));
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(candidateCollector.collectForecastCandidates(briefing, intraday))
                .thenReturn(new BriefingCandidateCollector.Result(List.of(), List.of()));

        assertThat(collector.collect(intraday, NightlyEligibilityPolicy.INSTANCE, false).dispositions()).isEmpty();

        verify(candidateCollector).collectForecastCandidates(briefing, intraday);
        verify(candidateCollector, never()).collectForecastCandidates(briefing,
                NightlyCandidateCollectionStrategy.INSTANCE);
    }

    @Test
    void collectForecastCandidates_appendsTheFirstPassDispositionsAndReturnsTheCandidates() {
        ForecastCandidate c = new ForecastCandidate(location(), DATE, TargetType.SUNRISE);
        CandidateDisposition disposition = mock(CandidateDisposition.class);
        when(candidateCollector.collectForecastCandidates(briefing, NightlyCandidateCollectionStrategy.INSTANCE))
                .thenReturn(new BriefingCandidateCollector.Result(List.of(c), List.of(disposition)));
        List<CandidateDisposition> sink = new ArrayList<>();

        List<ForecastCandidate> result = collector.collectForecastCandidates(briefing, sink,
                NightlyCandidateCollectionStrategy.INSTANCE);

        assertThat(result).containsExactly(c);
        assertThat(sink).containsExactly(disposition);
    }
}
