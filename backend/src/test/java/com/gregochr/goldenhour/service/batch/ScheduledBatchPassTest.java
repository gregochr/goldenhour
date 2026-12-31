package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.GridCellStabilityResult;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.TideExtremeSnapshot;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.TideSnapshot;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.evaluation.CacheKeyFactory;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Pins {@link ScheduledBatchPass}: one candidate's placement in a bucket or its recorded skip, and the
 * all-empty result when nothing is included.
 */
class ScheduledBatchPassTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 6, 1);
    private static final LocalDate FAR = TODAY.plusDays(3);
    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 6, 1, 4, 45);
    private static final EvaluationModel NEAR = EvaluationModel.SONNET;
    private static final EvaluationModel FAR_MODEL = EvaluationModel.HAIKU;

    private final Clock clock = Clock.fixed(Instant.parse("2026-06-01T05:00:00Z"), ZoneOffset.UTC);
    private final ForecastService forecastService = mock(ForecastService.class);
    private final BatchTriageSupport triage = mock(BatchTriageSupport.class);
    private final GridCellStabilityService gridCells = mock(GridCellStabilityService.class);
    private final ForceEvalHeadlineSelector selector = mock(ForceEvalHeadlineSelector.class);
    private final LocationService locationService = mock(LocationService.class);
    private final EvaluationViewService viewService = mock(EvaluationViewService.class);
    private final List<CandidateDisposition> dispositions = new ArrayList<>();

    private static final DailyBriefingResponse BRIEFING = mock(DailyBriefingResponse.class);
    private static final Map<String, WeatherExtractionResult> WEATHER =
            Map.of("grid", mock(WeatherExtractionResult.class));
    private static final CloudPointCache CLOUD = mock(CloudPointCache.class);
    private static final TideExtremeSnapshot TIDE = mock(TideExtremeSnapshot.class);
    private static final Map<Long, InversionProfile> PROFILES = Map.of(1L, mock(InversionProfile.class));
    private static final Map<String, GridCellStabilityResult> CELLS =
            Map.of("cell", mock(GridCellStabilityResult.class));

    private static LocationEntity location(long id, String name, Set<LocationType> types) {
        LocationEntity loc = new LocationEntity();
        loc.setId(id);
        loc.setName(name);
        loc.setLat(54.9);
        loc.setLon(-1.6);
        loc.setTideType(Set.of());
        loc.setLocationType(types);
        RegionEntity region = new RegionEntity();
        region.setId(1L);
        region.setName("North East");
        loc.setRegion(region);
        return loc;
    }

    private static ForecastPreEvalResult preEval(LocationEntity loc, LocalDate date, AtmosphericData data,
            boolean triaged) {
        return new ForecastPreEvalResult(triaged, triaged ? "cloud" : null, null, data, loc, date,
                TargetType.SUNRISE, EVENT, 60, 0, EvaluationModel.HAIKU, Set.of(), "k", null);
    }

    private static AtmosphericData sky(LocationEntity loc) {
        return TestAtmosphericData.builder().locationName(loc.getName()).solarEventTime(EVENT)
                .targetType(TargetType.SUNRISE).build();
    }

    private static AtmosphericData skyWithCloud(LocationEntity loc, DirectionalCloudData directional) {
        return TestAtmosphericData.builder().locationName(loc.getName()).solarEventTime(EVENT)
                .targetType(TargetType.SUNRISE).lowCloud(12).directionalCloud(directional).build();
    }

    private static AtmosphericData coastal(LocationEntity loc) {
        TideSnapshot tide = new TideSnapshot(TideState.HIGH, EVENT.plusHours(2), BigDecimal.valueOf(5.5),
                EVENT.plusHours(8), BigDecimal.valueOf(0.5), false, EVENT.plusHours(2), EVENT.plusHours(8),
                null, null, null, null);
        return TestAtmosphericData.builder().locationName(loc.getName()).solarEventTime(EVENT)
                .targetType(TargetType.SUNRISE).tide(tide).build();
    }

    private static ForecastCandidate candidate(LocationEntity loc, LocalDate date) {
        return new ForecastCandidate(loc, date, TargetType.SUNRISE);
    }

    private ScheduledBatchPass pass(List<ForecastCandidate> candidates, CandidateCollectionStrategy strategy,
            EligibilityPolicy policy, int forceEvalCap) {
        ScheduledPassDeps deps = new ScheduledPassDeps(triage, forecastService, gridCells, selector,
                forceEvalCap, clock, locationService, viewService);
        PassContext context = new PassContext(NEAR, FAR_MODEL, strategy, policy, false);
        when(gridCells.classifyGridCellsAndPublishSnapshot(eq(candidates), eq(WEATHER), eq(false)))
                .thenReturn(CELLS);
        when(triage.loadTideSnapshot(candidates)).thenReturn(TIDE);
        when(triage.prefetchInversionProfiles(candidates)).thenReturn(PROFILES);
        return new ScheduledBatchPass(deps, context, BRIEFING, candidates, WEATHER, CLOUD, dispositions);
    }

    private ScheduledBatchPass nightlyPass(List<ForecastCandidate> candidates) {
        return pass(candidates, NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, 0);
    }

    /** Stubs the exact triage call (near-term model, the pass's prefetched inputs) and the calls on its result. */
    private void triageReturns(ForecastCandidate c, ForecastPreEvalResult result) {
        when(triage.triageCandidate(eq(c), eq(NEAR), eq(WEATHER), eq(CLOUD), eq(TIDE), eq(PROFILES)))
                .thenReturn(result);
        when(gridCells.stabilityFor(eq(c.location()), eq(result), eq(CELLS))).thenReturn(ForecastStability.SETTLED);
        when(forecastService.persistPendingEvaluation(eq(result))).thenReturn(55L);
    }

    @Test
    void place_nearInlandSkyCandidateLandsInNearInlandWithItsPendingRow() {
        LocationEntity loc = location(1L, "Inland", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, TODAY);
        triageReturns(c, preEval(loc, TODAY, sky(loc), false));
        ScheduledBatchPass pass = nightlyPass(List.of(c));

        pass.place(c);
        ScheduledBatchTasks result = pass.finish(null);

        assertThat(result.nearInland()).hasSize(1);
        EvaluationTask.Forecast task = result.nearInland().get(0);
        assertThat(task.evalRowId()).isEqualTo(55L);
        assertThat(task.promptKind()).isEqualTo(EvaluationTask.Forecast.PromptKind.SKY);
        assertThat(task.forced()).isFalse();
        assertThat(result.totalSize()).isEqualTo(1);
        assertThat(result.dispositions()).extracting(CandidateDisposition::category)
                .containsExactly(DispositionCategory.EVALUATED);
    }

    @Test
    void place_coastalCandidateLandsInNearCoastal() {
        LocationEntity loc = location(1L, "Coast", Set.of(LocationType.SEASCAPE));
        ForecastCandidate c = candidate(loc, TODAY);
        triageReturns(c, preEval(loc, TODAY, coastal(loc), false));
        ScheduledBatchPass pass = nightlyPass(List.of(c));

        pass.place(c);

        assertThat(pass.finish(null).nearCoastal()).hasSize(1);
    }

    @Test
    void place_aTideLessCoastalLocationStaysInlandButIsFlagged() {
        LocationEntity loc = location(1L, "Dry Coast", Set.of(LocationType.SEASCAPE));
        ForecastCandidate c = candidate(loc, TODAY);
        triageReturns(c, preEval(loc, TODAY, sky(loc), false));
        when(locationService.isCoastal(loc)).thenReturn(true);
        ScheduledBatchPass pass = nightlyPass(List.of(c));

        pass.place(c);

        assertThat(pass.finish(null).nearInland()).hasSize(1);
    }

    @Test
    void place_farSettledCandidateLandsInFarInland() {
        LocationEntity loc = location(1L, "Inland", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, FAR);
        triageReturns(c, preEval(loc, FAR, sky(loc), false));
        ScheduledBatchPass pass = pass(List.of(c), NightlyCandidateCollectionStrategy.INSTANCE,
                (days, type, stability, near, far) -> EligibilityDecision.include(far), 0);

        pass.place(c);
        ScheduledBatchTasks result = pass.finish(null);

        assertThat(result.farInland()).hasSize(1);
        assertThat(result.farInland().get(0).model()).isEqualTo(FAR_MODEL);
        // the triage fetch of a far-dated slot still runs on the NEAR-term model, never the far-term one
        verify(triage).triageCandidate(c, NEAR, WEATHER, CLOUD, TIDE, PROFILES);
        verify(triage, never()).triageCandidate(c, FAR_MODEL, WEATHER, CLOUD, TIDE, PROFILES);
    }

    @Test
    void place_policyReceivesTheNearThenFarModelAndAnIncludedNearSlotCarriesTheNearModel() {
        LocationEntity loc = location(1L, "Inland", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, TODAY);
        triageReturns(c, preEval(loc, TODAY, sky(loc), false));
        List<EvaluationModel> seen = new ArrayList<>();
        ScheduledBatchPass pass = pass(List.of(c), NightlyCandidateCollectionStrategy.INSTANCE,
                (days, type, stability, near, far) -> {
                    seen.add(near);
                    seen.add(far);
                    return EligibilityDecision.include(near);
                }, 0);

        pass.place(c);

        assertThat(seen).containsExactly(NEAR, FAR_MODEL);
        assertThat(pass.finish(null).nearInland().get(0).model()).isEqualTo(NEAR);
    }

    @Test
    void place_farCoastalCandidateLandsInFarCoastal() {
        LocationEntity loc = location(1L, "Coast", Set.of(LocationType.SEASCAPE));
        ForecastCandidate c = candidate(loc, FAR);
        triageReturns(c, preEval(loc, FAR, coastal(loc), false));
        ScheduledBatchPass pass = pass(List.of(c), NightlyCandidateCollectionStrategy.INSTANCE,
                (days, type, stability, near, far) -> EligibilityDecision.include(far), 0);

        pass.place(c);

        assertThat(pass.finish(null).farCoastal()).hasSize(1);
    }

    @Test
    void place_triagedSkyCandidateIsSkippedAndNothingIncludedReturnsAllEmptyWithTheTrail() {
        LocationEntity loc = location(1L, "Grey", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, TODAY);
        triageReturns(c, preEval(loc, TODAY, null, true));
        ScheduledBatchPass pass = nightlyPass(List.of(c));

        pass.place(c);
        ScheduledBatchTasks result = pass.finish(null);

        assertThat(result.isEmpty()).isTrue();
        assertThat(result.dispositions()).hasSize(1);
        assertThat(result.dispositions().get(0).category()).isEqualTo(DispositionCategory.SKIPPED_TRIAGED);
        assertThat(result.dispositions().get(0).detail()).isEqualTo("cloud");
    }

    @Test
    void place_aThrowingTriageIsRecordedAsSkippedError() {
        LocationEntity loc = location(1L, "Broken", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, TODAY);
        when(triage.triageCandidate(eq(c), eq(NEAR), eq(WEATHER), eq(CLOUD), eq(TIDE), eq(PROFILES)))
                .thenThrow(new IllegalStateException("weather gone"));
        ScheduledBatchPass pass = nightlyPass(List.of(c));

        pass.place(c);
        ScheduledBatchTasks result = pass.finish(null);

        assertThat(result.isEmpty()).isTrue();
        assertThat(result.dispositions()).extracting(CandidateDisposition::category)
                .containsExactly(DispositionCategory.SKIPPED_ERROR);
        assertThat(result.dispositions().get(0).detail()).isEqualTo("weather gone");
        assertThat(result.dispositions().get(0).solarLowCloud()).isNull();
        assertThat(result.dispositions().get(0).farSolarLowCloud()).isNull();
        assertThat(result.dispositions().get(0).lowCloud()).isNull();
    }

    @Test
    void place_anIneligibleCandidateIsSkippedWithThePolicysCategory() {
        LocationEntity loc = location(1L, "Gated", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, FAR);
        triageReturns(c, preEval(loc, FAR, sky(loc), false));
        ScheduledBatchPass pass = pass(List.of(c), NightlyCandidateCollectionStrategy.INSTANCE,
                (days, type, stability, near, far) -> EligibilityDecision.skip("T+3 UNSETTLED"), 0);

        pass.place(c);

        assertThat(pass.finish(null).dispositions()).extracting(CandidateDisposition::category)
                .containsExactly(DispositionCategory.SKIPPED_STABILITY);
    }

    @Test
    void place_aHeadlineContenderTheGateWouldDropIsForceEvaluatedUpToTheCap() {
        LocationEntity first = location(1L, "First", Set.of(LocationType.LANDSCAPE));
        LocationEntity second = location(2L, "Second", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c1 = candidate(first, FAR);
        ForecastCandidate c2 = candidate(second, FAR);
        triageReturns(c1, preEval(first, FAR, sky(first), false));
        triageReturns(c2, preEval(second, FAR, sky(second), false));
        when(selector.selectForceEvalKeys(eq(BRIEFING))).thenReturn(Set.of(
                ForceEvalHeadlineSelector.forceEvalKey("First", FAR, TargetType.SUNRISE),
                ForceEvalHeadlineSelector.forceEvalKey("Second", FAR, TargetType.SUNRISE)));
        ScheduledBatchPass pass = pass(List.of(c1, c2), NightlyCandidateCollectionStrategy.INSTANCE,
                (days, type, stability, near, far) -> EligibilityDecision.skip("T+3 UNSETTLED"), 1);

        pass.place(c1);
        pass.place(c2);
        ScheduledBatchTasks result = pass.finish(null);

        assertThat(result.farInland()).hasSize(1);
        assertThat(result.farInland().get(0).forced()).isTrue();
        assertThat(result.farInland().get(0).model()).isEqualTo(FAR_MODEL);
        assertThat(result.dispositions()).extracting(CandidateDisposition::category)
                .containsExactly(DispositionCategory.FORCE_EVALUATED, DispositionCategory.SKIPPED_STABILITY);
    }

    @Test
    void place_aCanopySiteGoesToTheWoodlandBucketEvenWhenSkyTriageStoodItDown() {
        LocationEntity loc = location(1L, "Wood", Set.of(LocationType.WOODLAND));
        ForecastCandidate c = candidate(loc, TODAY.plusMonths(3));
        triageReturns(c, preEval(loc, TODAY.plusMonths(3), sky(loc), true));
        ScheduledBatchPass pass = pass(List.of(c), NightlyCandidateCollectionStrategy.INSTANCE,
                (days, type, stability, near, far) -> EligibilityDecision.include(near), 0);

        pass.place(c);
        ScheduledBatchTasks result = pass.finish(null);

        assertThat(result.woodland()).hasSize(1);
        assertThat(result.woodland().get(0).promptKind()).isEqualTo(EvaluationTask.Forecast.PromptKind.WOODLAND);
        assertThat(result.totalSize()).isEqualTo(1);
    }

    /**
     * The five places of the bluebell retirement, inside the old 18 April to 18 May season and outside it:
     * each makes exactly one task, in the lane its other types give it.
     */
    @ParameterizedTest(name = "{0} on {2} -> {3} in {4}")
    @CsvSource({
        "wood,        WOODLAND BLUEBELL,           2026-05-01, WOODLAND, woodland",
        "wood,        WOODLAND BLUEBELL,           2026-08-01, WOODLAND, woodland",
        "mixed wood,  WOODLAND LANDSCAPE BLUEBELL, 2026-05-01, SKY,      inland",
        "mixed wood,  WOODLAND LANDSCAPE BLUEBELL, 2026-08-01, SKY,      inland",
        "hillside,    LANDSCAPE BLUEBELL,          2026-05-01, SKY,      inland",
        "hillside,    LANDSCAPE BLUEBELL,          2026-08-01, SKY,      inland",
        "coast,       SEASCAPE,                    2026-05-01, SKY,      coastal",
        "coast,       SEASCAPE,                    2026-08-01, SKY,      coastal",
        "inland,      LANDSCAPE,                   2026-05-01, SKY,      inland",
        "inland,      LANDSCAPE,                   2026-08-01, SKY,      inland"
    })
    void place_everyPlaceTakesItsLaneInAndOutOfTheOldBluebellSeason(String name, String types, LocalDate date,
            EvaluationTask.Forecast.PromptKind kind, String bucket) {
        Set<LocationType> set = Arrays.stream(types.trim().split(" "))
                .map(LocationType::valueOf)
                .collect(Collectors.toSet());
        LocationEntity loc = location(1L, name, set);
        ForecastCandidate c = candidate(loc, date);
        triageReturns(c, preEval(loc, date, "coastal".equals(bucket) ? coastal(loc) : sky(loc), false));
        ScheduledBatchPass pass = pass(List.of(c), NightlyCandidateCollectionStrategy.INSTANCE,
                (days, type, stability, near, far) -> EligibilityDecision.include(near), 0);

        pass.place(c);
        ScheduledBatchTasks result = pass.finish(null);

        List<EvaluationTask.Forecast> expected = switch (bucket) {
            case "woodland" -> result.woodland();
            case "coastal" -> date.isAfter(TODAY.plusDays(3)) ? result.farCoastal() : result.nearCoastal();
            default -> date.isAfter(TODAY.plusDays(3)) ? result.farInland() : result.nearInland();
        };
        assertThat(expected).singleElement()
                .satisfies(task -> assertThat(task.promptKind()).isEqualTo(kind));
        assertThat(result.totalSize()).isEqualTo(1);
    }

    @Test
    void place_aSlotAlreadyHoldingALiveRatingIsLeftToTheEveningRefresh() {
        LocationEntity loc = location(1L, "Rated", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, TODAY);
        triageReturns(c, preEval(loc, TODAY, sky(loc), false));
        CandidateCollectionStrategy strategy = mock(CandidateCollectionStrategy.class);
        when(strategy.defersRatedSlot(TODAY, TargetType.SUNRISE)).thenReturn(true);
        when(viewService.getLiveScoresForEnrichmentBulk(
                eq(TODAY), eq(TODAY), eq(Set.of(TargetType.SUNRISE, TargetType.SUNSET)))).thenReturn(Map.of(
                CacheKeyFactory.build("North East", TODAY, TargetType.SUNRISE),
                Map.of("Rated", new BriefingEvaluationResult("Rated", 4, null, null, null, null, null, null))));
        ScheduledBatchPass pass = pass(List.of(c), strategy, NightlyEligibilityPolicy.INSTANCE, 0);

        pass.place(c);
        ScheduledBatchTasks result = pass.finish(null);

        assertThat(result.isEmpty()).isTrue();
        assertThat(result.dispositions()).extracting(CandidateDisposition::category)
                .containsExactly(DispositionCategory.SKIPPED_NO_REFRESH_NEEDED);
    }

    @Test
    void place_triagedCandidateKeepsTheLowCloudReadingsTriageUsed() {
        LocationEntity loc = location(1L, "Grey", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, TODAY);
        triageReturns(c, preEval(loc, TODAY, skyWithCloud(loc, new DirectionalCloudData(71, 0, 0, 0, 0, 0, 64)),
                true));
        ScheduledBatchPass pass = nightlyPass(List.of(c));

        pass.place(c);

        CandidateDisposition d = pass.finish(null).dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.SKIPPED_TRIAGED);
        assertThat(d.solarLowCloud()).isEqualTo(71);
        assertThat(d.farSolarLowCloud()).isEqualTo(64);
        assertThat(d.lowCloud()).isEqualTo(12);
    }

    @Test
    void place_triagedCandidateWithNoDirectionalCloudOrFarPointLeavesThemNull() {
        LocationEntity noDirectional = location(1L, "NoDir", Set.of(LocationType.LANDSCAPE));
        LocationEntity noFar = location(2L, "NoFar", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c1 = candidate(noDirectional, TODAY);
        ForecastCandidate c2 = candidate(noFar, TODAY);
        triageReturns(c1, preEval(noDirectional, TODAY, skyWithCloud(noDirectional, null), true));
        triageReturns(c2, preEval(noFar, TODAY, skyWithCloud(noFar, new DirectionalCloudData(70, 0, 0, 0, 0, 0,
                (Integer) null)), true));
        ScheduledBatchPass pass = nightlyPass(List.of(c1, c2));

        pass.place(c1);
        pass.place(c2);

        List<CandidateDisposition> trail = pass.finish(null).dispositions();
        assertThat(trail.get(0).solarLowCloud()).isNull();
        assertThat(trail.get(0).farSolarLowCloud()).isNull();
        assertThat(trail.get(0).lowCloud()).isEqualTo(12);
        assertThat(trail.get(1).solarLowCloud()).isEqualTo(70);
        assertThat(trail.get(1).farSolarLowCloud()).isNull();
    }

    @Test
    void place_aSettledSkipKeepsTheReadingsTriageUsed() {
        LocationEntity loc = location(1L, "Gated", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, FAR);
        triageReturns(c, preEval(loc, FAR, skyWithCloud(loc, new DirectionalCloudData(40, 0, 0, 0, 0, 0, 30)),
                false));
        ScheduledBatchPass pass = pass(List.of(c), NightlyCandidateCollectionStrategy.INSTANCE,
                (days, type, stability, near, far) -> EligibilityDecision.skip("T+3 UNSETTLED"), 0);

        pass.place(c);

        CandidateDisposition d = pass.finish(null).dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.SKIPPED_STABILITY);
        assertThat(d.solarLowCloud()).isEqualTo(40);
        assertThat(d.farSolarLowCloud()).isEqualTo(30);
        assertThat(d.lowCloud()).isEqualTo(12);
    }

    @Test
    void place_anEveningDeferralKeepsTheReadingsTriageUsed() {
        LocationEntity loc = location(1L, "Rated", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, TODAY);
        triageReturns(c, preEval(loc, TODAY, skyWithCloud(loc, new DirectionalCloudData(59, 0, 0, 0, 0, 0, 20)),
                false));
        CandidateCollectionStrategy strategy = mock(CandidateCollectionStrategy.class);
        when(strategy.defersRatedSlot(TODAY, TargetType.SUNRISE)).thenReturn(true);
        when(viewService.getLiveScoresForEnrichmentBulk(
                eq(TODAY), eq(TODAY), eq(Set.of(TargetType.SUNRISE, TargetType.SUNSET)))).thenReturn(Map.of(
                CacheKeyFactory.build("North East", TODAY, TargetType.SUNRISE),
                Map.of("Rated", new BriefingEvaluationResult("Rated", 4, null, null, null, null, null, null))));
        ScheduledBatchPass pass = pass(List.of(c), strategy, NightlyEligibilityPolicy.INSTANCE, 0);

        pass.place(c);

        CandidateDisposition d = pass.finish(null).dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.SKIPPED_NO_REFRESH_NEEDED);
        assertThat(d.solarLowCloud()).isEqualTo(59);
        assertThat(d.farSolarLowCloud()).isEqualTo(20);
        assertThat(d.lowCloud()).isEqualTo(12);
    }

    @Test
    void place_aSubmittedCandidateKeepsTheReadingsTriageUsed() {
        LocationEntity loc = location(1L, "Inland", Set.of(LocationType.LANDSCAPE));
        ForecastCandidate c = candidate(loc, TODAY);
        triageReturns(c, preEval(loc, TODAY, skyWithCloud(loc, new DirectionalCloudData(10, 0, 0, 0, 0, 0, 5)),
                false));
        ScheduledBatchPass pass = nightlyPass(List.of(c));

        pass.place(c);

        CandidateDisposition d = pass.finish(null).dispositions().get(0);
        assertThat(d.category()).isEqualTo(DispositionCategory.EVALUATED);
        assertThat(d.solarLowCloud()).isEqualTo(10);
        assertThat(d.farSolarLowCloud()).isEqualTo(5);
        assertThat(d.lowCloud()).isEqualTo(12);
    }

    @Test
    void emptyTasks_keepsTheDispositionTrailAndTheReport() {
        CandidateDisposition d = new CandidateDisposition(1L, "A", TODAY, TargetType.SUNRISE, 0,
                DispositionCategory.SKIPPED_ERROR, "x");

        ScheduledBatchTasks result = ScheduledBatchPass.emptyTasks(List.of(d), null);

        assertThat(result.isEmpty()).isTrue();
        assertThat(result.dispositions()).containsExactly(d);
        assertThat(result.weatherPrefetch()).isNotNull();
    }
}
