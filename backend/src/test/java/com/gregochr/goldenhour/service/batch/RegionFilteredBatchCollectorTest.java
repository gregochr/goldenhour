package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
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
import com.gregochr.goldenhour.model.TideSnapshot;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.TideExtremeSnapshot;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins {@link RegionFilteredBatchCollector}: the admin region-filtered flow's gates, region filter,
 * canopy exclusion, eligibility and bucketing, each with exact collaborator arguments.
 */
class RegionFilteredBatchCollectorTest {

    private static final LocalDate DATE = LocalDate.of(2026, 6, 1);
    private static final EvaluationModel MODEL = EvaluationModel.SONNET;

    private final BriefingService briefingService = mock(BriefingService.class);
    private final ModelSelectionService modelSelectionService = mock(ModelSelectionService.class);
    private final BriefingCandidateCollector candidateCollector = mock(BriefingCandidateCollector.class);
    private final PrefetchStage prefetchStage = mock(PrefetchStage.class);
    private final BatchTriageSupport triageSupport = mock(BatchTriageSupport.class);
    private final GridCellStabilityService stabilityService = mock(GridCellStabilityService.class);
    private final ForecastService forecastService = mock(ForecastService.class);
    private final DailyBriefingResponse briefing = mock(DailyBriefingResponse.class);
    private final CloudPointCache cloudCache = mock(CloudPointCache.class);
    private final TideExtremeSnapshot tideSnapshot = mock(TideExtremeSnapshot.class);

    private RegionFilteredBatchCollector collector;

    @BeforeEach
    void setUp() {
        collector = new RegionFilteredBatchCollector(briefingService, modelSelectionService, candidateCollector,
                prefetchStage, triageSupport, stabilityService, forecastService);
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM)).thenReturn(MODEL);
    }

    private static LocationEntity location(long id, String name, Long regionId) {
        LocationEntity loc = new LocationEntity();
        loc.setId(id);
        loc.setName(name);
        if (regionId != null) {
            RegionEntity region = new RegionEntity();
            region.setId(regionId);
            loc.setRegion(region);
        }
        loc.setTideType(Set.of());
        return loc;
    }

    private void briefingYields(ForecastCandidate... candidates) {
        when(briefingService.getCachedBriefing()).thenReturn(briefing);
        when(candidateCollector.collectForecastCandidates(briefing, NightlyCandidateCollectionStrategy.INSTANCE))
                .thenReturn(new BriefingCandidateCollector.Result(List.of(candidates),
                        List.<CandidateDisposition>of()));
    }

    private Map<String, WeatherExtractionResult> prefetchedWeather(List<ForecastCandidate> expected) {
        return prefetchedWeather(expected, 1, Map.of());
    }

    private Map<String, WeatherExtractionResult> prefetchedWeather(List<ForecastCandidate> expected,
            int uniqueLocations, Map<Long, InversionProfile> profiles) {
        Map<String, WeatherExtractionResult> weather = Map.of("54.0,-1.0", mock(WeatherExtractionResult.class));
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(), uniqueLocations, weather);
        when(prefetchStage.prefetchWeather(expected)).thenReturn(prefetch);
        when(prefetchStage.prefetchCloudPoints(prefetch, expected,
                "[BATCH] Cloud pre-fetch failed — continuing without: {}")).thenReturn(cloudCache);
        when(triageSupport.prefetchInversionProfiles(expected)).thenReturn(profiles);
        when(triageSupport.loadTideSnapshot(expected)).thenReturn(tideSnapshot);
        return weather;
    }

    private ForecastPreEvalResult preEval(ForecastCandidate c, boolean triaged, int daysAhead,
            AtmosphericData data) {
        return new ForecastPreEvalResult(triaged, triaged ? "triaged" : null, data, c.location(), c.date(),
                c.targetType(), LocalDateTime.of(2026, 6, 1, 5, 0), 90, daysAhead, MODEL, Set.of(), "k", null);
    }

    private void triageReturns(ForecastCandidate c, Map<String, WeatherExtractionResult> weather,
            ForecastPreEvalResult result) {
        when(triageSupport.triageCandidate(c, MODEL, weather, cloudCache, tideSnapshot, Map.of()))
                .thenReturn(result);
    }

    @Test
    void collect_noBriefing_returnsEmptyWithoutTouchingAnythingElse() {
        when(briefingService.getCachedBriefing()).thenReturn(null);

        assertThat(collector.collect(null)).isEqualTo(RegionFilteredBatchTasks.empty());

        verifyNoInteractions(candidateCollector, prefetchStage, triageSupport, stabilityService, forecastService);
    }

    @Test
    void collect_noCandidates_returnsEmptyWithoutPrefetching() {
        briefingYields();

        assertThat(collector.collect(null)).isEqualTo(RegionFilteredBatchTasks.empty());

        verifyNoInteractions(prefetchStage, triageSupport);
    }

    @Test
    void collect_regionFilterWithNoMatch_returnsEmpty() {
        briefingYields(new ForecastCandidate(location(1, "A", 1L), DATE, TargetType.SUNRISE),
                new ForecastCandidate(location(2, "NoRegion", null), DATE, TargetType.SUNRISE));

        assertThat(collector.collect(List.of(9L))).isEqualTo(RegionFilteredBatchTasks.empty());

        verifyNoInteractions(prefetchStage);
    }

    @Test
    void collect_zeroWeather_abortsWithReportAndNeverTriages() {
        ForecastCandidate c = new ForecastCandidate(location(1, "A", 1L), DATE, TargetType.SUNRISE);
        briefingYields(c);
        PrefetchStage.Prefetch prefetch = new PrefetchStage.Prefetch(List.of(), 3, Map.of());
        when(prefetchStage.prefetchWeather(List.of(c))).thenReturn(prefetch);

        RegionFilteredBatchTasks result = collector.collect(null);

        assertThat(result.isEmpty()).isTrue();
        assertThat(result.weatherPrefetch())
                .isEqualTo(new WeatherPrefetchReport(List.of(), 3, 0, "0/3 locations returned"));
        verify(prefetchStage, never()).prefetchCloudPoints(any(), any(), any());
        verifyNoInteractions(triageSupport, forecastService);
    }

    @Test
    void collect_filtersToTheRequestedRegionsAndBucketsInlandAndCoastal() {
        LocationEntity inlandLoc = location(1, "Inland", 1L);
        LocationEntity coastalLoc = location(2, "Coastal", 1L);
        ForecastCandidate inland = new ForecastCandidate(inlandLoc, DATE, TargetType.SUNRISE);
        ForecastCandidate coastal = new ForecastCandidate(coastalLoc, DATE, TargetType.SUNSET);
        ForecastCandidate otherRegion = new ForecastCandidate(location(3, "Other", 2L), DATE, TargetType.SUNRISE);
        ForecastCandidate noRegion = new ForecastCandidate(location(4, "None", null), DATE, TargetType.SUNRISE);
        briefingYields(inland, coastal, otherRegion, noRegion);
        List<ForecastCandidate> kept = List.of(inland, coastal);
        Map<String, WeatherExtractionResult> weather = prefetchedWeather(kept);

        AtmosphericData inlandData = TestAtmosphericData.defaults();
        AtmosphericData coastalData = TestAtmosphericData.builder().tide(mock(TideSnapshot.class)).build();
        ForecastPreEvalResult inlandPre = preEval(inland, false, 0, inlandData);
        ForecastPreEvalResult coastalPre = preEval(coastal, false, 1, coastalData);
        triageReturns(inland, weather, inlandPre);
        triageReturns(coastal, weather, coastalPre);
        when(stabilityService.stabilityFor(inlandLoc, inlandPre, Map.of())).thenReturn(ForecastStability.SETTLED);
        when(stabilityService.stabilityFor(coastalLoc, coastalPre, Map.of())).thenReturn(ForecastStability.SETTLED);
        when(forecastService.persistPendingEvaluation(inlandPre)).thenReturn(11L);
        when(forecastService.persistPendingEvaluation(coastalPre)).thenReturn(22L);

        RegionFilteredBatchTasks result = collector.collect(List.of(1L));

        assertThat(result.inland()).containsExactly(new EvaluationTask.Forecast(inlandLoc, DATE,
                TargetType.SUNRISE, MODEL, inlandData, EvaluationTask.Forecast.PromptKind.SKY, 11L));
        assertThat(result.coastal()).containsExactly(new EvaluationTask.Forecast(coastalLoc, DATE,
                TargetType.SUNSET, MODEL, coastalData, EvaluationTask.Forecast.PromptKind.SKY, 22L));
        assertThat(result.weatherPrefetch()).isEqualTo(
                new WeatherPrefetchReport(List.of(), 1, 1, null));
        verify(triageSupport, never()).triageCandidate(eq(otherRegion), any(), any(), any(), any(), any());
        verify(triageSupport, never()).triageCandidate(eq(noRegion), any(), any(), any(), any(), any());
    }

    @Test
    void collect_emptyRegionList_meansAllRegionsIncludingUnassignedLocations() {
        ForecastCandidate noRegion = new ForecastCandidate(location(4, "None", null), DATE, TargetType.SUNRISE);
        briefingYields(noRegion);
        Map<String, WeatherExtractionResult> weather = prefetchedWeather(List.of(noRegion));
        ForecastPreEvalResult pre = preEval(noRegion, true, 0, TestAtmosphericData.defaults());
        triageReturns(noRegion, weather, pre);

        RegionFilteredBatchTasks result = collector.collect(List.of());

        assertThat(result.isEmpty()).isTrue();
        verify(triageSupport).triageCandidate(noRegion, MODEL, weather, cloudCache, tideSnapshot, Map.of());
    }

    @Test
    void collect_canopyCandidateIsTriagedThenExcludedWithoutPersisting() {
        LocationEntity wood = location(5, "Wood", 1L);
        wood.setLocationType(Set.of(LocationType.WOODLAND));
        ForecastCandidate c = new ForecastCandidate(wood, DATE, TargetType.SUNRISE);
        briefingYields(c);
        Map<String, WeatherExtractionResult> weather = prefetchedWeather(List.of(c));
        // Not triaged: the exclusion is unconditional and must hold for a triaged verdict too.
        triageReturns(c, weather, preEval(c, false, 0, TestAtmosphericData.defaults()));

        assertThat(collector.collect(null).isEmpty()).isTrue();

        verify(triageSupport).triageCandidate(c, MODEL, weather, cloudCache, tideSnapshot, Map.of());
        verifyNoInteractions(stabilityService, forecastService);
    }

    @Test
    void collect_triagedCandidateIsExcludedWithoutPersisting() {
        ForecastCandidate c = new ForecastCandidate(location(1, "A", 1L), DATE, TargetType.SUNRISE);
        briefingYields(c);
        Map<String, WeatherExtractionResult> weather = prefetchedWeather(List.of(c));
        triageReturns(c, weather, preEval(c, true, 0, TestAtmosphericData.defaults()));

        assertThat(collector.collect(null).isEmpty()).isTrue();

        verifyNoInteractions(stabilityService, forecastService);
    }

    @Test
    void collect_beyondTheHorizon_isIneligibleAndNeverPersisted() {
        LocationEntity loc = location(1, "A", 1L);
        ForecastCandidate c = new ForecastCandidate(loc, DATE, TargetType.SUNRISE);
        briefingYields(c);
        Map<String, WeatherExtractionResult> weather = prefetchedWeather(List.of(c));
        ForecastPreEvalResult pre = preEval(c, false, 5, TestAtmosphericData.defaults());
        triageReturns(c, weather, pre);
        when(stabilityService.stabilityFor(loc, pre, Map.of())).thenReturn(ForecastStability.SETTLED);

        assertThat(collector.collect(null).isEmpty()).isTrue();

        verifyNoInteractions(forecastService);
    }

    @Test
    void collect_unsettledTwoDaysOut_usesTheNearTermModelForBothTiersAndSkips() {
        LocationEntity loc = location(1, "A", 1L);
        ForecastCandidate c = new ForecastCandidate(loc, DATE, TargetType.SUNRISE);
        briefingYields(c);
        Map<String, WeatherExtractionResult> weather = prefetchedWeather(List.of(c));
        ForecastPreEvalResult pre = preEval(c, false, 2, TestAtmosphericData.defaults());
        triageReturns(c, weather, pre);
        when(stabilityService.stabilityFor(loc, pre, Map.of())).thenReturn(ForecastStability.UNSETTLED);

        assertThat(collector.collect(null).isEmpty()).isTrue();

        verify(modelSelectionService, never()).getActiveModel(RunType.BATCH_FAR_TERM);
        verifyNoInteractions(forecastService);
    }

    @Test
    void collect_assemblyFailureDropsOnlyThatCandidate() {
        LocationEntity badLoc = location(1, "Bad", 1L);
        LocationEntity goodLoc = location(2, "Good", 1L);
        ForecastCandidate bad = new ForecastCandidate(badLoc, DATE, TargetType.SUNRISE);
        ForecastCandidate good = new ForecastCandidate(goodLoc, DATE, TargetType.SUNSET);
        briefingYields(bad, good);
        Map<String, WeatherExtractionResult> weather = prefetchedWeather(List.of(bad, good));
        when(triageSupport.triageCandidate(bad, MODEL, weather, cloudCache, tideSnapshot, Map.of()))
                .thenThrow(new IllegalStateException("boom"));
        AtmosphericData goodData = TestAtmosphericData.defaults();
        ForecastPreEvalResult goodPre = preEval(good, false, 0, goodData);
        triageReturns(good, weather, goodPre);
        when(stabilityService.stabilityFor(goodLoc, goodPre, Map.of())).thenReturn(ForecastStability.SETTLED);
        when(forecastService.persistPendingEvaluation(goodPre)).thenReturn(7L);

        RegionFilteredBatchTasks result = collector.collect(null);

        assertThat(result.inland()).containsExactly(new EvaluationTask.Forecast(goodLoc, DATE,
                TargetType.SUNSET, MODEL, goodData, EvaluationTask.Forecast.PromptKind.SKY, 7L));
        assertThat(result.coastal()).isEmpty();
        verify(forecastService).persistPendingEvaluation(goodPre);
        verifyNoMoreInteractions(forecastService);
    }

    @Test
    void collect_stabilityMemoStartsEmptyForEachCollection() {
        LocationEntity loc = location(1, "A", 1L);
        ForecastCandidate c = new ForecastCandidate(loc, DATE, TargetType.SUNRISE);
        briefingYields(c);
        Map<String, WeatherExtractionResult> weather = prefetchedWeather(List.of(c));
        ForecastPreEvalResult pre = preEval(c, false, 0, TestAtmosphericData.defaults());
        triageReturns(c, weather, pre);
        List<Integer> sizesOnEntry = new ArrayList<>();
        when(stabilityService.stabilityFor(eq(loc), eq(pre), any())).thenAnswer(inv -> {
            Map<String, GridCellStabilityResult> memo = inv.getArgument(2);
            sizesOnEntry.add(memo.size());
            // Like the real service, fill the memo so a leak into the next collection would show.
            memo.put("cell", mock(GridCellStabilityResult.class));
            return ForecastStability.SETTLED;
        });
        when(forecastService.persistPendingEvaluation(pre)).thenReturn(1L);

        collector.collect(null);
        collector.collect(null);

        assertThat(sizesOnEntry).containsExactly(0, 0);
    }

    @Test
    void collect_partialPrefetchStillYieldsATaskAndNeverConsultsTheScheduledGate() {
        LocationEntity loc = location(1, "A", 1L);
        ForecastCandidate c = new ForecastCandidate(loc, DATE, TargetType.SUNRISE);
        briefingYields(c);
        Map<String, WeatherExtractionResult> weather = prefetchedWeather(List.of(c), 10, Map.of());
        AtmosphericData data = TestAtmosphericData.defaults();
        ForecastPreEvalResult pre = preEval(c, false, 0, data);
        triageReturns(c, weather, pre);
        when(stabilityService.stabilityFor(loc, pre, Map.of())).thenReturn(ForecastStability.SETTLED);
        when(forecastService.persistPendingEvaluation(pre)).thenReturn(3L);

        RegionFilteredBatchTasks result = collector.collect(null);

        assertThat(result.inland()).containsExactly(new EvaluationTask.Forecast(loc, DATE, TargetType.SUNRISE,
                MODEL, data, EvaluationTask.Forecast.PromptKind.SKY, 3L));
        assertThat(result.weatherPrefetch()).isEqualTo(new WeatherPrefetchReport(List.of(), 10, 1, null));
        verify(prefetchStage, never()).scheduledPrefetchAbort(any());
    }

    @Test
    void collect_handsTheInversionProfilesToTriageUnchanged() {
        LocationEntity loc = location(1, "A", 1L);
        ForecastCandidate c = new ForecastCandidate(loc, DATE, TargetType.SUNRISE);
        briefingYields(c);
        Map<Long, InversionProfile> profiles = Map.of(1L, mock(InversionProfile.class));
        Map<String, WeatherExtractionResult> weather = prefetchedWeather(List.of(c), 1, profiles);
        when(triageSupport.triageCandidate(c, MODEL, weather, cloudCache, tideSnapshot, profiles))
                .thenReturn(preEval(c, true, 0, TestAtmosphericData.defaults()));

        assertThat(collector.collect(null).isEmpty()).isTrue();

        verify(triageSupport).triageCandidate(c, MODEL, weather, cloudCache, tideSnapshot, profiles);
    }
}
