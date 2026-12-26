package com.gregochr.goldenhour.service;

import static org.mockito.ArgumentMatchers.anyBoolean;
import com.anthropic.errors.BadRequestException;
import com.gregochr.goldenhour.AnthropicErrorFixtures;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SkyRatingEvalModelExclusionEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalResultEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.eval.MissDirection;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixture;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.exception.ClaudeEvaluationFailedException;
import com.gregochr.goldenhour.exception.ClaudeRefusalException;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.EvaluationDetail;
import com.gregochr.goldenhour.model.ScheduledModelView;
import com.gregochr.goldenhour.model.SkyRatingEvalTrendPoint;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.SkyRatingEvalModelExclusionRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalResultRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalRunRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.dao.DataIntegrityViolationException;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;
import java.util.stream.Collectors;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link SkyRatingEvalService} — the persistence + aggregation wiring around the
 * scorer. Real Claude is stubbed: every call returns a controlled rating, so the test verifies the
 * service classifies against each fixture's band, buckets misses, sums cost, and finalises the run
 * correctly. Expected pass/miss counts are derived from {@link SkyRatingEvalFixtures#ALL} itself
 * (the same source of truth), so the assertions don't hardcode band values that could later change.
 */
@ExtendWith(MockitoExtension.class)
class SkyRatingEvalServiceTest {

    @Test
    void scheduledModels_withNoExclusions_areEverySelectableModel_includingThe55Pair() {
        when(exclusionRepository.findAll()).thenReturn(List.of());

        assertThat(service().scheduledModels()).isEqualTo(EvaluationModel.selectable());
        assertThat(service().scheduledModels()).contains(EvaluationModel.HAIKU_55, EvaluationModel.SONNET_55);
    }

    @Test
    void scheduledModels_dropsAnExcludedModel_andKeepsSelectableOrder() {
        when(exclusionRepository.findAll()).thenReturn(List.of(exclusion("OPUS")));

        List<EvaluationModel> expected = EvaluationModel.selectable().stream()
                .filter(m -> m != EvaluationModel.OPUS).toList();
        assertThat(service().scheduledModels()).containsExactlyElementsOf(expected);
    }

    @Test
    void scheduledModels_ignoresAnExclusionForANonSelectableModel() {
        when(exclusionRepository.findAll()).thenReturn(List.of(exclusion("WILDLIFE")));

        assertThat(service().scheduledModels()).isEqualTo(EvaluationModel.selectable());
    }

    @Test
    void schedule_hasOneRowPerSelectableModel_withExcludedOnesOff() {
        when(exclusionRepository.findAll()).thenReturn(List.of(exclusion("SONNET")));

        List<ScheduledModelView> rows = service().schedule();

        assertThat(rows).extracting(ScheduledModelView::model)
                .containsExactlyElementsOf(EvaluationModel.selectable());
        assertThat(rows).filteredOn(r -> !r.scheduled())
                .extracting(ScheduledModelView::model).containsExactly(EvaluationModel.SONNET);
    }

    @Test
    void setScheduled_false_insertsAnExclusionRow() {
        when(exclusionRepository.existsById("OPUS")).thenReturn(false);

        ScheduledModelView view = service().setScheduled(EvaluationModel.OPUS, false);

        assertThat(view).isEqualTo(new ScheduledModelView(EvaluationModel.OPUS, false));
        ArgumentCaptor<SkyRatingEvalModelExclusionEntity> saved =
                ArgumentCaptor.forClass(SkyRatingEvalModelExclusionEntity.class);
        verify(exclusionRepository).saveAndFlush(saved.capture());
        assertThat(saved.getValue().getModel()).isEqualTo("OPUS");
        assertThat(saved.getValue().getExcludedAt()).isNotNull();
    }

    @Test
    void setScheduled_false_whenAlreadyExcluded_isIdempotent() {
        when(exclusionRepository.existsById("OPUS")).thenReturn(true);

        ScheduledModelView view = service().setScheduled(EvaluationModel.OPUS, false);

        assertThat(view.scheduled()).isFalse();
        verify(exclusionRepository).existsById("OPUS");
        verifyNoMoreInteractions(exclusionRepository);
    }

    @Test
    void setScheduled_false_whenAConcurrentRequestInsertedFirst_stillReportsExcluded() {
        when(exclusionRepository.existsById("OPUS")).thenReturn(false);
        when(exclusionRepository.saveAndFlush(any(SkyRatingEvalModelExclusionEntity.class)))
                .thenThrow(new DataIntegrityViolationException("duplicate key"));

        ScheduledModelView view = service().setScheduled(EvaluationModel.OPUS, false);

        assertThat(view).isEqualTo(new ScheduledModelView(EvaluationModel.OPUS, false));
    }

    @Test
    void anExclusionRowForARetiredModelIsIgnoredByScheduledModelsAndSchedule() {
        when(exclusionRepository.findAll()).thenReturn(List.of(exclusion("RETIRED_MODEL")));

        assertThat(service().scheduledModels()).isEqualTo(EvaluationModel.selectable());
        assertThat(service().schedule()).allSatisfy(row -> assertThat(row.scheduled()).isTrue());
    }

    @Test
    void setScheduled_true_deletesTheExclusionRow() {
        when(exclusionRepository.existsById("OPUS")).thenReturn(true);

        ScheduledModelView view = service().setScheduled(EvaluationModel.OPUS, true);

        assertThat(view).isEqualTo(new ScheduledModelView(EvaluationModel.OPUS, true));
        verify(exclusionRepository).deleteById("OPUS");
    }

    @Test
    void setScheduled_true_whenNotExcluded_isIdempotent() {
        when(exclusionRepository.existsById("OPUS")).thenReturn(false);

        service().setScheduled(EvaluationModel.OPUS, true);

        verify(exclusionRepository).existsById("OPUS");
        verifyNoMoreInteractions(exclusionRepository);
    }

    @Test
    void setScheduled_rejectsANonSelectableModel() {
        assertThatThrownBy(() -> service().setScheduled(EvaluationModel.WILDLIFE, false))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service().setScheduled(null, false))
                .isInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(exclusionRepository);
    }

    @Test
    void runScheduled_withEveryModelExcluded_createsNoRuns() {
        when(exclusionRepository.findAll()).thenReturn(
                EvaluationModel.selectable().stream().map(m -> exclusion(m.name())).toList());

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(
                () -> assertThat(service().runScheduled()).isEmpty());

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Every model is switched off");
        verifyNoInteractions(runRepository);
        verifyNoInteractions(evaluationService);
    }

    @Test
    void runScheduled_skipsAnExcludedModel() {
        when(exclusionRepository.findAll()).thenReturn(List.of(exclusion("OPUS")));
        EvaluationDetail detail = new EvaluationDetail(
                new SunsetEvaluation(3, 50, 60, "A controlled summary."),
                "prompt", "raw", 100L, new TokenUsage(100, 20, 0, 0));
        List<EvaluationModel> scheduled = EvaluationModel.selectable().stream()
                .filter(m -> m != EvaluationModel.OPUS).toList();
        for (EvaluationModel model : scheduled) {
            when(evaluationService.evaluateWithDetails(oneOfTheFixtures(), eq(model)))
                    .thenReturn(detail);
            when(costCalculator.calculateCostMicroDollars(eq(model), any(), eq(false)))
                    .thenReturn(COST_PER_CALL);
        }
        Map<Long, SkyRatingEvalRunEntity> store = new HashMap<>();
        AtomicLong ids = new AtomicLong(0);
        when(runRepository.save(any())).thenAnswer(inv -> {
            SkyRatingEvalRunEntity r = inv.getArgument(0);
            if (r.getId() == null) {
                r.setId(ids.incrementAndGet());
            }
            store.put(r.getId(), r);
            return r;
        });
        when(runRepository.findById(any()))
                .thenAnswer(inv -> Optional.ofNullable(store.get(inv.getArgument(0))));

        List<SkyRatingEvalRunEntity> runs = service().runScheduled();

        assertThat(runs).extracting(SkyRatingEvalRunEntity::getModel).containsExactlyElementsOf(scheduled);
        int callsPerModel = SkyRatingEvalFixtures.ALL.size() * SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE;
        for (EvaluationModel model : scheduled) {
            verify(evaluationService, times(callsPerModel))
                    .evaluateWithDetails(oneOfTheFixtures(), eq(model));
        }
        verify(evaluationService, never())
                .evaluateWithDetails(oneOfTheFixtures(), eq(EvaluationModel.OPUS));
    }

    private static SkyRatingEvalModelExclusionEntity exclusion(String model) {
        return SkyRatingEvalModelExclusionEntity.builder()
                .model(model).excludedAt(LocalDateTime.of(2026, 11, 2, 9, 0)).build();
    }

    /** The atmospheric data of one of the registered fixtures. */
    private static AtmosphericData oneOfTheFixtures() {
        List<AtmosphericData> loaded = SkyRatingEvalFixtures.ALL.stream().map(SkyRatingEvalFixtures::load).toList();
        return argThat(loaded::contains);
    }

    private static final int RUNS = 2;
    private static final long COST_PER_CALL = 1_234L;

    @Mock
    private EvaluationService evaluationService;
    @Mock
    private CostCalculator costCalculator;
    @Mock
    private GitInfoService gitInfoService;
    @Mock
    private SkyRatingEvalRunRepository runRepository;
    @Mock
    private SkyRatingEvalResultRepository resultRepository;
    @Mock
    private SkyRatingEvalModelExclusionRepository exclusionRepository;

    private SkyRatingEvalService service() {
        return new SkyRatingEvalService(evaluationService, costCalculator, gitInfoService,
                runRepository, resultRepository, exclusionRepository);
    }

    @Test
    void startRunStampsGitAndPersistsRunningRow() {
        when(gitInfoService.getCommitHash()).thenReturn("abc1234");
        when(gitInfoService.getCommitDate()).thenReturn(LocalDateTime.of(2026, 6, 27, 15, 0));
        when(gitInfoService.isDirty()).thenReturn(false);
        when(gitInfoService.getBranch()).thenReturn("main");
        when(runRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        SkyRatingEvalRunEntity run = service().startRun(
                EvaluationModel.SONNET, SkyRatingEvalTrigger.MANUAL, 8);

        assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.RUNNING);
        assertThat(run.getModel()).isEqualTo(EvaluationModel.SONNET);
        assertThat(run.getTriggerSource()).isEqualTo(SkyRatingEvalTrigger.MANUAL);
        assertThat(run.getRunsPerFixture()).isEqualTo(8);
        assertThat(run.getGitCommitHash()).isEqualTo("abc1234");
        assertThat(run.getGitBranch()).isEqualTo("main");
        assertThat(run.getCompletedAt()).isNull();
    }

    @Test
    void findRunningDelegatesToRepositoryByStatus() {
        SkyRatingEvalRunEntity run = SkyRatingEvalRunEntity.builder()
                .id(1L).status(SkyRatingEvalStatus.RUNNING).build();
        when(runRepository.findByStatus(SkyRatingEvalStatus.RUNNING)).thenReturn(List.of(run));

        assertThat(service().findRunning()).containsExactly(run);
    }

    @Test
    void attachBatchIdSetsIdAndSaves() {
        SkyRatingEvalRunEntity run = SkyRatingEvalRunEntity.builder().id(1L).build();
        when(runRepository.save(any())).thenAnswer(inv -> inv.getArgument(0));

        service().attachBatchId(run, "msgbatch_42");

        assertThat(run.getBatchId()).isEqualTo("msgbatch_42");
        verify(runRepository).save(run);
    }

    @Test
    void deleteResultsForRunDelegatesToRepository() {
        service().deleteResultsForRun(99L);

        verify(resultRepository).deleteByRunId(99L);
    }

    @Test
    void executeRunScoresEveryFixtureNTimesAndBucketsAgainstEachBand() {
        int rating = 3;
        stubScorer(rating);
        SkyRatingEvalRunEntity run = runningRun();
        when(runRepository.findById(run.getId())).thenReturn(Optional.of(run));

        ArgumentCaptor<SkyRatingEvalResultEntity> results =
                ArgumentCaptor.forClass(SkyRatingEvalResultEntity.class);

        service().executeRun(run.getId());

        // one result per (fixture x run index)
        verify(resultRepository, atLeastOnce()).save(results.capture());
        int fixtures = SkyRatingEvalFixtures.ALL.size();
        assertThat(results.getAllValues()).hasSize(fixtures * RUNS);

        // each result's direction matches that fixture's band classification of the rating
        Map<String, SkyRatingEvalFixture> byName = SkyRatingEvalFixtures.ALL.stream()
                .collect(Collectors.toMap(SkyRatingEvalFixture::name, f -> f));
        for (SkyRatingEvalResultEntity r : results.getAllValues()) {
            SkyRatingEvalFixture fixture = byName.get(r.getFixtureName());
            assertThat(r.getMissDirection()).isEqualTo(fixture.band().classify(rating));
            assertThat(r.getExpectedMin()).isEqualTo(fixture.band().min());
            assertThat(r.getExpectedMax()).isEqualTo(fixture.band().max());
            assertThat(r.getRating()).isEqualTo(rating);
            assertThat(r.getFierySky()).isEqualTo(55);
        }

        // run finalised with aggregates consistent with the real fixture bands
        long expectedPasses = SkyRatingEvalFixtures.ALL.stream()
                .filter(f -> f.band().contains(rating)).count() * RUNS;
        assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.COMPLETED);
        assertThat(run.getTotalRuns()).isEqualTo(fixtures * RUNS);
        assertThat(run.getTotalPasses()).isEqualTo((int) expectedPasses);
        assertThat(run.getBelowMisses() + run.getAboveMisses() + run.getTotalPasses())
                .isEqualTo(run.getTotalRuns());
        assertThat(run.getPassRate())
                .isEqualTo((double) expectedPasses / (fixtures * RUNS));
        assertThat(run.getCostMicroDollars()).isEqualTo((long) fixtures * RUNS * COST_PER_CALL);
        assertThat(run.getCompletedAt()).isNotNull();
        assertThat(run.getDurationMs()).isNotNull();
    }

    @Test
    @DisplayName("a Haiku 5.5 (thinking) run is scored, and priced, with the model on its run row")
    void executeRunTakesTheModelFromTheRunRow() {
        SkyRatingEvalRunEntity run = runningRun();
        run.setModel(EvaluationModel.HAIKU_55_T);
        TokenUsage usage = new TokenUsage(3_800, 180, 0, 0);
        when(runRepository.findById(run.getId())).thenReturn(Optional.of(run));
        List<AtmosphericData> fixtureData = SkyRatingEvalFixtures.ALL.stream()
                .map(SkyRatingEvalFixtures::load).toList();
        assertThat(fixtureData).doesNotHaveDuplicates();
        for (AtmosphericData data : fixtureData) {
            when(evaluationService.evaluateWithDetails(eq(data), eq(EvaluationModel.HAIKU_55_T)))
                    .thenReturn(new EvaluationDetail(
                            new SunsetEvaluation(3, 55, 60, "A controlled summary."),
                            "prompt", "raw", 250L, usage));
        }

        service().executeRun(run.getId());

        for (AtmosphericData data : fixtureData) {
            verify(evaluationService, times(RUNS))
                    .evaluateWithDetails(eq(data), eq(EvaluationModel.HAIKU_55_T));
        }
        verifyNoMoreInteractions(evaluationService);
        int calls = fixtureData.size() * RUNS;
        verify(costCalculator, times(calls)).calculateCostMicroDollars(
                eq(EvaluationModel.HAIKU_55_T), eq(usage), eq(false));
    }

    @Test
    void executeRunMarksRunFailedWhenScorerThrows() {
        when(evaluationService.evaluateWithDetails(oneOfTheFixtures(), eq(EvaluationModel.SONNET)))
                .thenThrow(new IllegalStateException("API overloaded"));
        SkyRatingEvalRunEntity run = runningRun();
        when(runRepository.findById(run.getId())).thenReturn(Optional.of(run));

        assertThatThrownBy(() -> service().executeRun(run.getId()))
                .isInstanceOf(IllegalStateException.class);

        assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.FAILED);
        assertThat(run.getErrorMessage()).contains("API overloaded");
        assertThat(run.getCompletedAt()).isNotNull();
    }

    @Test
    void executeRunAppendsAnthropicRequestIdFoundInTheCauseChain() {
        BadRequestException rejection = AnthropicErrorFixtures.badRequest("Spend limit", null);
        when(evaluationService.evaluateWithDetails(eq(SkyRatingEvalFixtures.load(SkyRatingEvalFixtures.ALL.get(0))),
                eq(EvaluationModel.SONNET)))
                .thenThrow(new IllegalStateException("scoring failed", rejection));
        SkyRatingEvalRunEntity run = runningRun();
        when(runRepository.findById(run.getId())).thenReturn(Optional.of(run));

        assertThatThrownBy(() -> service().executeRun(run.getId()))
                .isInstanceOf(IllegalStateException.class);

        assertThat(run.getErrorMessage()).isEqualTo("scoring failed (request req_test)");
    }

    @Test
    void executeRunStoresJustTheRequestIdWhenTheFailureHasNoMessage() {
        BadRequestException rejection = AnthropicErrorFixtures.badRequest("Spend limit", null);
        when(evaluationService.evaluateWithDetails(eq(SkyRatingEvalFixtures.load(SkyRatingEvalFixtures.ALL.get(0))),
                eq(EvaluationModel.SONNET)))
                .thenThrow(new IllegalStateException((String) null, rejection));
        SkyRatingEvalRunEntity run = runningRun();
        when(runRepository.findById(run.getId())).thenReturn(Optional.of(run));

        assertThatThrownBy(() -> service().executeRun(run.getId()))
                .isInstanceOf(IllegalStateException.class);

        assertThat(run.getErrorMessage()).isEqualTo("(request req_test)");
    }

    @Test
    void executeRunLeavesTheMessageAloneWhenNoCauseCarriesARequestId() {
        when(evaluationService.evaluateWithDetails(eq(SkyRatingEvalFixtures.load(SkyRatingEvalFixtures.ALL.get(0))),
                eq(EvaluationModel.SONNET)))
                .thenThrow(new IllegalStateException("scoring failed", new RuntimeException("inner")));
        SkyRatingEvalRunEntity run = runningRun();
        when(runRepository.findById(run.getId())).thenReturn(Optional.of(run));

        assertThatThrownBy(() -> service().executeRun(run.getId()))
                .isInstanceOf(IllegalStateException.class);

        assertThat(run.getErrorMessage()).isEqualTo("scoring failed");
    }

    @Test
    void executeRunRecordsNullDirectionWhenScorerReturnsNoRating() {
        EvaluationDetail noRating = new EvaluationDetail(
                new SunsetEvaluation(null, 40, 50, "No rating produced."),
                "prompt", "raw", 100L, new TokenUsage(10, 5, 0, 0));
        when(evaluationService.evaluateWithDetails(oneOfTheFixtures(), eq(EvaluationModel.SONNET)))
                .thenReturn(noRating);
        when(costCalculator.calculateCostMicroDollars(eq(EvaluationModel.SONNET), any(), eq(false)))
                .thenReturn(0L);
        SkyRatingEvalRunEntity run = runningRun();
        when(runRepository.findById(run.getId())).thenReturn(Optional.of(run));

        ArgumentCaptor<SkyRatingEvalResultEntity> results =
                ArgumentCaptor.forClass(SkyRatingEvalResultEntity.class);
        service().executeRun(run.getId());
        verify(resultRepository, atLeastOnce()).save(results.capture());

        assertThat(results.getAllValues()).allSatisfy(r -> {
            assertThat(r.getMissDirection()).isNull();
            assertThat(r.getRating()).isNull();
        });
        assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.COMPLETED);
        assertThat(run.getTotalPasses()).isZero();
        assertThat(run.getPassRate()).isZero();
    }

    private void stubScorer(int rating) {
        EvaluationDetail detail = new EvaluationDetail(
                new SunsetEvaluation(rating, 55, 60, "A controlled summary."),
                "prompt", "raw", 250L, new TokenUsage(3_800, 180, 0, 0));
        when(evaluationService.evaluateWithDetails(oneOfTheFixtures(),
                eq(EvaluationModel.SONNET))).thenReturn(detail);
        when(costCalculator.calculateCostMicroDollars(eq(EvaluationModel.SONNET), any(), eq(false)))
                .thenReturn(COST_PER_CALL);
    }

    @Test
    void trendAggregatesPerRunPerFixtureOldestFirst() {
        SkyRatingEvalRunEntity r1 = completedRun(1L, LocalDateTime.of(2026, 6, 20, 3, 0));
        SkyRatingEvalRunEntity r2 = completedRun(2L, LocalDateTime.of(2026, 6, 27, 3, 0));
        when(runRepository.findByStatusOrderByRunTimestampAsc(SkyRatingEvalStatus.COMPLETED))
                .thenReturn(List.of(r1, r2));
        when(resultRepository.findByRunIdIn(any())).thenReturn(List.of(
                resultRow(1L, "strong", 1, 4, 50, 60, MissDirection.IN_BAND),
                resultRow(1L, "strong", 2, 4, 60, 70, MissDirection.IN_BAND),
                resultRow(2L, "strong", 1, 5, 80, 90, MissDirection.IN_BAND)));

        List<SkyRatingEvalTrendPoint> trend = service().trend();

        assertThat(trend).hasSize(2);
        SkyRatingEvalTrendPoint p1 = trend.get(0);
        assertThat(p1.runId()).isEqualTo(1L);
        assertThat(p1.fixtureName()).isEqualTo("strong");
        assertThat(p1.avgRating()).isEqualTo(4.0);
        assertThat(p1.avgFierySky()).isEqualTo(55.0);
        assertThat(p1.avgGoldenHour()).isEqualTo(65.0);
        assertThat(p1.runs()).isEqualTo(2);
        assertThat(p1.passes()).isEqualTo(2);
        assertThat(p1.expectedMin()).isEqualTo(4);
        assertThat(p1.expectedMax()).isEqualTo(5);
        assertThat(p1.model()).isEqualTo(EvaluationModel.SONNET);
        assertThat(p1.gitCommitHash()).isEqualTo("abc1234");
        assertThat(trend.get(1).runId()).isEqualTo(2L);
        assertThat(trend.get(1).avgRating()).isEqualTo(5.0);
        assertThat(trend.get(1).passes()).isEqualTo(1);
    }

    @Test
    void trendAveragesIgnoreNullRatingsAndCountOnlyInBandAsPasses() {
        SkyRatingEvalRunEntity r1 = completedRun(1L, LocalDateTime.of(2026, 6, 20, 3, 0));
        when(runRepository.findByStatusOrderByRunTimestampAsc(SkyRatingEvalStatus.COMPLETED))
                .thenReturn(List.of(r1));
        when(resultRepository.findByRunIdIn(any())).thenReturn(List.of(
                resultRow(1L, "strong", 1, 4, 50, 60, MissDirection.IN_BAND),
                resultRow(1L, "strong", 2, null, 0, 0, null)));

        List<SkyRatingEvalTrendPoint> trend = service().trend();

        assertThat(trend).hasSize(1);
        assertThat(trend.get(0).avgRating()).isEqualTo(4.0); // null rating excluded from the mean
        assertThat(trend.get(0).runs()).isEqualTo(2);
        assertThat(trend.get(0).passes()).isEqualTo(1); // only the in-band run counts
    }

    @Test
    void trendIsEmptyWhenNoCompletedRuns() {
        when(runRepository.findByStatusOrderByRunTimestampAsc(SkyRatingEvalStatus.COMPLETED))
                .thenReturn(List.of());
        assertThat(service().trend()).isEmpty();
    }

    @Test
    void recentRunsDelegatesToRepository() {
        SkyRatingEvalRunEntity r = completedRun(1L, LocalDateTime.of(2026, 6, 20, 3, 0));
        when(runRepository.findTop100ByOrderByRunTimestampDesc()).thenReturn(List.of(r));
        assertThat(service().recentRuns()).containsExactly(r);
    }

    @Test
    void getRunReturnsRunOrThrowsWhenMissing() {
        SkyRatingEvalRunEntity r = completedRun(5L, LocalDateTime.of(2026, 6, 20, 3, 0));
        when(runRepository.findById(5L)).thenReturn(Optional.of(r));
        when(runRepository.findById(404L)).thenReturn(Optional.empty());

        assertThat(service().getRun(5L)).isSameAs(r);
        assertThatThrownBy(() -> service().getRun(404L)).isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    void runScheduledScoresEveryModelOnePersistedRunEach() {
        EvaluationDetail detail = new EvaluationDetail(
                new SunsetEvaluation(3, 50, 60, "A controlled summary."),
                "prompt", "raw", 100L, new TokenUsage(100, 20, 0, 0));
        when(evaluationService.evaluateWithDetails(oneOfTheFixtures(),
                argThat(EvaluationModel.selectable()::contains))).thenReturn(detail);
        when(costCalculator.calculateCostMicroDollars(any(EvaluationModel.class), any(), eq(false)))
                .thenReturn(COST_PER_CALL);

        // In-memory run store so each model's startRun gets a distinct id and executeRun finds it.
        Map<Long, SkyRatingEvalRunEntity> store = new HashMap<>();
        AtomicLong ids = new AtomicLong(0);
        when(runRepository.save(any())).thenAnswer(inv -> {
            SkyRatingEvalRunEntity r = inv.getArgument(0);
            if (r.getId() == null) {
                r.setId(ids.incrementAndGet());
            }
            store.put(r.getId(), r);
            return r;
        });
        when(runRepository.findById(any()))
                .thenAnswer(inv -> Optional.ofNullable(store.get(inv.getArgument(0))));

        AtomicReference<List<SkyRatingEvalRunEntity>> result = new AtomicReference<>();
        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(
                () -> result.set(service().runScheduled()));
        List<SkyRatingEvalRunEntity> runs = result.get();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo(
                EvaluationModel.selectable().size() + " of " + EvaluationModel.selectable().size()
                        + " model runs completed");
        // One run per scheduled model, in order, each completed — the cross-model accuracy sweep.
        assertThat(runs).extracting(SkyRatingEvalRunEntity::getModel)
                .containsExactlyElementsOf(EvaluationModel.selectable());
        assertThat(runs).allSatisfy(run -> {
            assertThat(run.getTriggerSource()).isEqualTo(SkyRatingEvalTrigger.SCHEDULED);
            assertThat(run.getRunsPerFixture()).isEqualTo(SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE);
            assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.COMPLETED);
        });
    }

    // ---- billed replies that cannot be scored ------------------------------------------------------------

    private static final TokenUsage SCORED = new TokenUsage(100, 20, 1_000, 3_000);
    private static final TokenUsage REFUSED = new TokenUsage(200, 5, 0, 4_000);

    @Test
    @DisplayName("a billed reply that cannot be scored is a non-pass at the non-batch price, and the run goes on")
    void aFailedReplyIsANonPassAndTheRunCarriesOn() {
        SkyRatingEvalRunEntity run = subsetRun(3);
        SkyRatingEvalFixture fixture = SkyRatingEvalFixtures.ALL.get(0);
        AtmosphericData data = SkyRatingEvalFixtures.load(fixture);
        int inBand = fixture.band().min();
        when(evaluationService.evaluateWithDetails(eq(data), eq(EvaluationModel.SONNET)))
                .thenReturn(scored(inBand))
                .thenThrow(refusal())
                .thenReturn(scored(inBand));
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, SCORED, false)).thenReturn(10L);
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, REFUSED, false)).thenReturn(7L);

        SkyRatingEvalStatus status = service().executeRun(run.getId());

        assertThat(status).isEqualTo(SkyRatingEvalStatus.COMPLETED);
        assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.COMPLETED);
        assertThat(run.getErrorMessage())
                .isEqualTo("1 of 3 evaluations failed and count as non-passes (REFUSAL=1)");
        assertThat(run.getTotalRuns()).isEqualTo(3);
        assertThat(run.getTotalPasses()).isEqualTo(2);
        assertThat(run.getCostMicroDollars()).isEqualTo(27L);
        // prompt = input + cache write + cache read, over all three billed attempts
        assertThat(run.getPromptTokens()).isEqualTo(4_100L + 4_200L + 4_100L);
        assertThat(run.getBilledAttempts()).isEqualTo(3);
        assertThat(run.getInputTokens()).isEqualTo(400L);
        assertThat(run.getOutputTokens()).isEqualTo(45L);
        ArgumentCaptor<SkyRatingEvalResultEntity> rows = ArgumentCaptor.forClass(SkyRatingEvalResultEntity.class);
        verify(resultRepository, times(3)).save(rows.capture());
        assertThat(rows.getAllValues()).extracting(SkyRatingEvalResultEntity::getRunIndex).containsExactly(1, 2, 3);
        assertThat(rows.getAllValues()).extracting(SkyRatingEvalResultEntity::getRating)
                .containsExactly(inBand, null, inBand);
        SkyRatingEvalResultEntity failed = rows.getAllValues().get(1);
        assertThat(failed.getSummary()).isEqualTo("FAILED: REFUSAL");
        assertThat(failed.getInputTokens()).isEqualTo(200L);
        assertThat(failed.getOutputTokens()).isEqualTo(5L);
    }

    @Test
    @DisplayName("a run whose every reply failed is FAILED, with the batch path's wording and no throw")
    void everyReplyFailedMarksTheRunFailed() {
        SkyRatingEvalRunEntity run = subsetRun(2);
        AtmosphericData data = SkyRatingEvalFixtures.load(SkyRatingEvalFixtures.ALL.get(0));
        when(evaluationService.evaluateWithDetails(eq(data), eq(EvaluationModel.SONNET)))
                .thenThrow(refusal());
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, REFUSED, false)).thenReturn(7L);

        SkyRatingEvalStatus status = service().executeRun(run.getId());

        assertThat(status).isEqualTo(SkyRatingEvalStatus.FAILED);
        assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.FAILED);
        assertThat(run.getErrorMessage()).isEqualTo("Every evaluation failed: 2 of 2 (REFUSAL=2)");
        assertThat(run.getTotalRuns()).isEqualTo(2);
        assertThat(run.getCostMicroDollars()).isEqualTo(14L);
        assertThat(run.getBilledAttempts()).isEqualTo(2);
    }

    @Test
    @DisplayName("an API error still fails the run, and a run with nothing billed stores no token divisors")
    void anApiErrorStillFailsTheRun() {
        SkyRatingEvalRunEntity run = subsetRun(2);
        AtmosphericData data = SkyRatingEvalFixtures.load(SkyRatingEvalFixtures.ALL.get(0));
        when(evaluationService.evaluateWithDetails(eq(data), eq(EvaluationModel.SONNET)))
                .thenThrow(new IllegalStateException("API overloaded"));

        assertThatThrownBy(() -> service().executeRun(run.getId()))
                .isInstanceOf(IllegalStateException.class).hasMessage("API overloaded");

        assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.FAILED);
        assertThat(run.getPromptTokens()).isNull();
        assertThat(run.getBilledAttempts()).isNull();
        verifyNoInteractions(resultRepository, costCalculator);
    }

    @Test
    @DisplayName("finalising a run in which nothing was billed stores null, not zero, for both divisors")
    void finaliseWithNothingBilledStoresNoDivisors() {
        SkyRatingEvalRunEntity run = runningRun();
        SkyRatingEvalService.Aggregate agg = new SkyRatingEvalService.Aggregate();
        agg.recordFailure("ERRORED");
        agg.recordFailure("MISSING");

        service().finalise(run, agg, SkyRatingEvalStatus.FAILED, "all failed", System.currentTimeMillis());

        assertThat(run.getTotalRuns()).isEqualTo(2);
        assertThat(run.getPromptTokens()).isNull();
        assertThat(run.getBilledAttempts()).isNull();
        verify(runRepository).save(run);
    }

    @Test
    @DisplayName("one scored attempt and one unanswered one: the divisors count the scored one only")
    void unansweredAttemptStaysOutOfTheDivisors() {
        SkyRatingEvalRunEntity run = runningRun();
        SkyRatingEvalService service = service();
        SkyRatingEvalService.Aggregate agg = new SkyRatingEvalService.Aggregate();
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, SCORED, true)).thenReturn(10L);

        service.persistResult(run, SkyRatingEvalFixtures.ALL.get(0), 1,
                new SkyEvalReply(scored(3).evaluation(), SCORED, null, true), agg);
        agg.recordFailure("MISSING");
        service.finalise(run, agg, SkyRatingEvalStatus.COMPLETED, "1 missing", System.currentTimeMillis());

        assertThat(run.getTotalRuns()).isEqualTo(2);
        assertThat(run.getBilledAttempts()).isEqualTo(1);
        assertThat(run.getPromptTokens()).isEqualTo(4_100L);
        verify(runRepository).save(run);
    }

    @Test
    @DisplayName("runScheduled counts a run that ended FAILED without throwing")
    void runScheduledReadsTheRunStatus() {
        when(exclusionRepository.findAll()).thenReturn(EvaluationModel.selectable().stream()
                .filter(m -> m != EvaluationModel.SONNET).map(m -> exclusion(m.name())).toList());
        AtomicReference<SkyRatingEvalRunEntity> stored = new AtomicReference<>();
        when(runRepository.save(argThat(r -> r != null && r.getModel() == EvaluationModel.SONNET)))
                .thenAnswer(inv -> {
                    SkyRatingEvalRunEntity r = inv.getArgument(0);
                    r.setId(7L);
                    stored.set(r);
                    return r;
                });
        when(runRepository.findById(7L)).thenAnswer(inv -> Optional.of(stored.get()));
        for (SkyRatingEvalFixture fixture : SkyRatingEvalFixtures.ALL) {
            when(evaluationService.evaluateWithDetails(eq(SkyRatingEvalFixtures.load(fixture)),
                    eq(EvaluationModel.SONNET))).thenThrow(refusal());
        }
        when(costCalculator.calculateCostMicroDollars(EvaluationModel.SONNET, REFUSED, false)).thenReturn(7L);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> service().runScheduled());

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("0 of 1 model runs completed");
        assertThat(stored.get().getStatus()).isEqualTo(SkyRatingEvalStatus.FAILED);
    }

    /** A running SONNET run over the first fixture only, {@code repeats} times. */
    private SkyRatingEvalRunEntity subsetRun(int repeats) {
        SkyRatingEvalRunEntity run = runningRun();
        run.setRunsPerFixture(repeats);
        run.setFixtureNames(SkyRatingEvalFixtures.ALL.get(0).name());
        when(runRepository.findById(run.getId())).thenReturn(Optional.of(run));
        return run;
    }

    private static EvaluationDetail scored(int rating) {
        return new EvaluationDetail(new SunsetEvaluation(rating, 55, 60, "s"), "prompt", "raw", 100L, SCORED);
    }

    private static ClaudeEvaluationFailedException refusal() {
        return new ClaudeEvaluationFailedException("REFUSAL", REFUSED, new ClaudeRefusalException("refused"));
    }

    private SkyRatingEvalRunEntity runningRun() {
        return SkyRatingEvalRunEntity.builder()
                .id(42L)
                .runTimestamp(LocalDateTime.of(2026, 6, 27, 3, 0))
                .startedAt(LocalDateTime.of(2026, 6, 27, 3, 0))
                .model(EvaluationModel.SONNET)
                .runsPerFixture(RUNS)
                .triggerSource(SkyRatingEvalTrigger.SCHEDULED)
                .status(SkyRatingEvalStatus.RUNNING)
                .build();
    }

    private static SkyRatingEvalRunEntity completedRun(Long id, LocalDateTime timestamp) {
        return SkyRatingEvalRunEntity.builder()
                .id(id)
                .runTimestamp(timestamp)
                .startedAt(timestamp)
                .model(EvaluationModel.SONNET)
                .runsPerFixture(8)
                .triggerSource(SkyRatingEvalTrigger.SCHEDULED)
                .status(SkyRatingEvalStatus.COMPLETED)
                .passRate(1.0)
                .gitCommitHash("abc1234")
                .build();
    }

    private static SkyRatingEvalResultEntity resultRow(Long runId, String fixture, int idx,
            Integer rating, int fiery, int golden, MissDirection direction) {
        return SkyRatingEvalResultEntity.builder()
                .runId(runId)
                .fixtureName(fixture)
                .runIndex(idx)
                .rating(rating)
                .fierySky(fiery)
                .goldenHour(golden)
                .expectedMin(4)
                .expectedMax(5)
                .missDirection(direction)
                .build();
    }

    @Test
    @org.junit.jupiter.api.DisplayName("finalise: pass rate is passes / attempted; failures count as non-passes")
    void finalise_failedEvaluationsCountInTheDenominator() {
        SkyRatingEvalService.Aggregate agg = new SkyRatingEvalService.Aggregate();
        agg.recordFailure("REFUSAL");
        agg.recordFailure("REFUSAL");
        agg.recordFailure("MAX_TOKENS");
        SkyRatingEvalRunEntity run = SkyRatingEvalRunEntity.builder()
                .id(5L).model(EvaluationModel.SONNET_55).runsPerFixture(1)
                .status(SkyRatingEvalStatus.RUNNING).build();

        service().finalise(run, agg, SkyRatingEvalStatus.COMPLETED, "3 failed", System.currentTimeMillis());

        assertThat(run.getTotalRuns()).isEqualTo(3);
        assertThat(run.getTotalPasses()).isZero();
        assertThat(run.getPassRate()).isZero();
        assertThat(agg.failureSummary()).isEqualTo("MAX_TOKENS=1, REFUSAL=2");
        assertThat(agg.failedCount()).isEqualTo(3);
        assertThat(new SkyRatingEvalService.Aggregate().failureSummary()).isNull();
    }

    @Test
    @org.junit.jupiter.api.DisplayName("persistFailureRow: no rating or band, failure type in summary")
    void persistFailureRow_savesAnAttemptWithNoRating() {
        SkyRatingEvalFixture fixture = SkyRatingEvalFixtures.ALL.get(0);
        ArgumentCaptor<SkyRatingEvalResultEntity> saved =
                ArgumentCaptor.forClass(SkyRatingEvalResultEntity.class);

        service().persistFailureRow(runningRun(), fixture, 3, "REFUSAL", new TokenUsage(700, 70, 0, 0));

        verify(resultRepository).save(saved.capture());
        SkyRatingEvalResultEntity row = saved.getValue();
        assertThat(row.getRunId()).isEqualTo(42L);
        assertThat(row.getFixtureName()).isEqualTo(fixture.name());
        assertThat(row.getRunIndex()).isEqualTo(3);
        assertThat(row.getRating()).isNull();
        assertThat(row.getFierySky()).isNull();
        assertThat(row.getGoldenHour()).isNull();
        assertThat(row.getMissDirection()).isNull();
        assertThat(row.getSummary()).isEqualTo("FAILED: REFUSAL");
        // the billed response's tokens are kept, like a success row's
        assertThat(row.getInputTokens()).isEqualTo(700L);
        assertThat(row.getOutputTokens()).isEqualTo(70L);
        assertThat(row.getExpectedMin()).isEqualTo(fixture.band().min());
        assertThat(row.getExpectedMax()).isEqualTo(fixture.band().max());
    }

    @Test
    @org.junit.jupiter.api.DisplayName("a mixed run reconciles: per-fixture sums equal the run aggregate, "
            + "and failures never become rating values")
    void mixedRun_perFixtureTrendReconcilesWithRunAggregate() {
        List<SkyRatingEvalResultEntity> stored = new java.util.ArrayList<>();
        when(resultRepository.save(any())).thenAnswer(inv -> {
            stored.add(inv.getArgument(0));
            return inv.getArgument(0);
        });
        // hand-computable batch price: 3 micro-dollars per input token, 7 per output token
        when(costCalculator.calculateCostMicroDollars(any(), any(), anyBoolean())).thenAnswer(inv -> {
            TokenUsage u = inv.getArgument(1);
            return u.inputTokens() * 3 + u.outputTokens() * 7;
        });
        SkyRatingEvalService svc = service();
        SkyRatingEvalRunEntity run = SkyRatingEvalRunEntity.builder()
                .id(42L).runTimestamp(LocalDateTime.of(2026, 6, 27, 3, 0))
                .startedAt(LocalDateTime.of(2026, 6, 27, 3, 0)).model(EvaluationModel.SONNET)
                .runsPerFixture(8).triggerSource(SkyRatingEvalTrigger.SCHEDULED)
                .status(SkyRatingEvalStatus.RUNNING).build();
        SkyRatingEvalService.Aggregate agg = new SkyRatingEvalService.Aggregate();
        TokenUsage usage = new TokenUsage(10, 5, 0, 0);
        int fixtures = SkyRatingEvalFixtures.ALL.size();
        for (int f = 0; f < fixtures; f++) {
            SkyRatingEvalFixture fixture = SkyRatingEvalFixtures.ALL.get(f);
            int inBand = fixture.band().min();
            for (int r = 1; r <= 8; r++) {
                boolean fails = (f == 0 && r == 8) || f == 1;
                if (fails && f == 1 && r == 8) {
                    // never answered: nothing billed
                    agg.recordFailure("MISSING");
                    svc.persistFailureRow(run, fixture, r, "MISSING", null);
                } else if (fails) {
                    String type = f == 0 ? "REFUSAL" : "MAX_TOKENS";
                    TokenUsage billed = new TokenUsage(100, 10, 0, 0);
                    agg.recordFailure(type, billed, svc.batchCostMicroDollars(run, billed));
                    svc.persistFailureRow(run, fixture, r, type, billed);
                } else {
                    svc.persistResult(run, fixture, r, new SkyEvalReply(
                            new SunsetEvaluation(inBand, 50, 50, "s"), usage, null, true), agg);
                }
            }
        }
        svc.finalise(run, agg, SkyRatingEvalStatus.COMPLETED, "failures", System.currentTimeMillis());
        when(runRepository.findByStatusOrderByRunTimestampAsc(SkyRatingEvalStatus.COMPLETED))
                .thenReturn(List.of(run));
        when(resultRepository.findByRunIdIn(any())).thenReturn(stored);

        List<SkyRatingEvalTrendPoint> trend = svc.trend();

        assertThat(trend).hasSize(fixtures);
        SkyRatingEvalTrendPoint f0 = trend.stream()
                .filter(p -> p.fixtureName().equals(SkyRatingEvalFixtures.ALL.get(0).name())).findFirst().orElseThrow();
        SkyRatingEvalTrendPoint f1 = trend.stream()
                .filter(p -> p.fixtureName().equals(SkyRatingEvalFixtures.ALL.get(1).name())).findFirst().orElseThrow();
        // 7 passes + 1 refusal: 8 runs, 7 passes, the mean over the 7 real ratings only
        assertThat(f0.runs()).isEqualTo(8);
        assertThat(f0.passes()).isEqualTo(7);
        assertThat(f0.avgRating()).isEqualTo((double) SkyRatingEvalFixtures.ALL.get(0).band().min());
        // an entirely failed fixture still appears: 8 runs, 0 passes, no rating, no sub-scores
        assertThat(f1.runs()).isEqualTo(8);
        assertThat(f1.passes()).isZero();
        assertThat(f1.avgRating()).isNull();
        assertThat(f1.avgFierySky()).isNull();
        // reconciliation with the run aggregate
        assertThat(trend.stream().mapToInt(SkyRatingEvalTrendPoint::runs).sum())
                .isEqualTo(run.getTotalRuns()).isEqualTo(fixtures * 8);
        assertThat(trend.stream().mapToInt(SkyRatingEvalTrendPoint::passes).sum())
                .isEqualTo(run.getTotalPasses()).isEqualTo(7 + (fixtures - 2) * 8);
        assertThat(run.getPassRate()).isEqualTo((7.0 + (fixtures - 2) * 8) / (fixtures * 8));
        assertThat(agg.failedCount()).isEqualTo(1 + 8);
        // tokens and cost reconcile across success AND failure rows: the run totals equal the sums
        long rowInput = stored.stream().mapToLong(r -> r.getInputTokens() == null ? 0 : r.getInputTokens()).sum();
        long rowOutput = stored.stream().mapToLong(r -> r.getOutputTokens() == null ? 0 : r.getOutputTokens()).sum();
        long successes = 7L + (fixtures - 2) * 8L;
        long billedFailures = 1 + 7; // 1 refusal + 7 truncations; the 8th truncation was unanswered
        assertThat(run.getInputTokens()).isEqualTo(rowInput).isEqualTo(successes * 10 + billedFailures * 100);
        assertThat(run.getOutputTokens()).isEqualTo(rowOutput).isEqualTo(successes * 5 + billedFailures * 10);
        // success: 10*3 + 5*7 = 65 each; failure: 100*3 + 10*7 = 370 each
        assertThat(run.getCostMicroDollars()).isEqualTo(successes * 65 + billedFailures * 370);
    }

    // ---- version stamp, fixture subsets, quick checks -----------------------------------------------------

    private static final String FIRST_FIXTURE = SkyRatingEvalFixtures.ALL.get(0).name();
    private static final String SECOND_FIXTURE = SkyRatingEvalFixtures.ALL.get(1).name();

    @Test
    void startRunStampsTheCommitMessageAndLeavesFixtureNamesNullForAllFixtures() {
        when(gitInfoService.getCommitHash()).thenReturn("abc1234");
        when(gitInfoService.getCommitMessage()).thenReturn("Stricter cirrus penalty");
        stubSaveOf(EvaluationModel.SONNET, SkyRatingEvalTrigger.MANUAL);

        SkyRatingEvalRunEntity run = service().startRun(EvaluationModel.SONNET, SkyRatingEvalTrigger.MANUAL, 3);

        SkyRatingEvalRunEntity saved = capturedSave();
        assertThat(saved).isSameAs(run);
        assertThat(saved.getModel()).isEqualTo(EvaluationModel.SONNET);
        assertThat(saved.getTriggerSource()).isEqualTo(SkyRatingEvalTrigger.MANUAL);
        assertThat(saved.getRunsPerFixture()).isEqualTo(3);
        assertThat(saved.getStatus()).isEqualTo(SkyRatingEvalStatus.RUNNING);
        assertThat(saved.getGitCommitHash()).isEqualTo("abc1234");
        assertThat(run.getGitCommitMessage()).isEqualTo("Stricter cirrus penalty");
        assertThat(run.getFixtureNames()).isNull();
        assertThat(run.getFixtureCount()).isEqualTo(SkyRatingEvalFixtures.ALL.size());
    }

    @Test
    void startRunTruncatesALongCommitMessageToTheColumnWidth() {
        when(gitInfoService.getCommitMessage()).thenReturn("x".repeat(600));
        stubSaveOf(EvaluationModel.SONNET, SkyRatingEvalTrigger.MANUAL);

        SkyRatingEvalRunEntity run = service().startRun(EvaluationModel.SONNET, SkyRatingEvalTrigger.MANUAL, 3);

        SkyRatingEvalRunEntity saved = capturedSave();
        assertThat(saved).isSameAs(run);
        assertThat(saved.getGitCommitMessage()).isEqualTo("x".repeat(SkyRatingEvalService.MAX_COMMIT_MESSAGE_LENGTH));
    }

    @Test
    void startRunWithASubsetStoresTheNamesInRegistryOrderAndSetsTheCount() {
        stubSaveOf(EvaluationModel.HAIKU, SkyRatingEvalTrigger.MANUAL);

        SkyRatingEvalRunEntity run = service().startRun(EvaluationModel.HAIKU, SkyRatingEvalTrigger.MANUAL, 1,
                List.of(SECOND_FIXTURE, FIRST_FIXTURE, SECOND_FIXTURE));

        SkyRatingEvalRunEntity saved = capturedSave();
        assertThat(saved).isSameAs(run);
        assertThat(saved.getModel()).isEqualTo(EvaluationModel.HAIKU);
        assertThat(saved.getRunsPerFixture()).isEqualTo(1);
        assertThat(run.getFixtureNames()).isEqualTo(FIRST_FIXTURE + "," + SECOND_FIXTURE);
        assertThat(run.getFixtureCount()).isEqualTo(2);
    }

    @Test
    void startRunRejectsAnUnknownOrEmptyFixtureSubset() {
        assertThatThrownBy(() -> service().startRun(EvaluationModel.HAIKU, SkyRatingEvalTrigger.MANUAL, 1,
                List.of(FIRST_FIXTURE, "no-such-fixture")))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("no-such-fixture");
        assertThatThrownBy(() -> service().startRun(EvaluationModel.HAIKU, SkyRatingEvalTrigger.MANUAL, 1,
                List.of()))
                .isInstanceOf(IllegalArgumentException.class);

        verifyNoInteractions(runRepository);
    }

    @Test
    void executeRunOnASubsetScoresOnlyThoseFixtures() {
        stubScorer(3);
        SkyRatingEvalRunEntity run = runningRun();
        run.setFixtureNames(SECOND_FIXTURE);
        when(runRepository.findById(run.getId())).thenReturn(Optional.of(run));
        ArgumentCaptor<SkyRatingEvalResultEntity> results = ArgumentCaptor.forClass(SkyRatingEvalResultEntity.class);

        service().executeRun(run.getId());

        verify(resultRepository, times(RUNS)).save(results.capture());
        assertThat(results.getAllValues()).extracting(SkyRatingEvalResultEntity::getFixtureName)
                .containsOnly(SECOND_FIXTURE);
        assertThat(run.getFixtureCount()).isEqualTo(1);
        assertThat(run.getTotalRuns()).isEqualTo(RUNS);
        assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.COMPLETED);
    }

    @Test
    void finalisingASubsetRunKeepsTheSubsetCountWhetherItCompletesOrFails() {
        SkyRatingEvalRunEntity completed = runningRun();
        completed.setFixtureNames(FIRST_FIXTURE + "," + SECOND_FIXTURE);
        SkyRatingEvalRunEntity failed = runningRun();
        failed.setFixtureNames(FIRST_FIXTURE);

        service().finalise(completed, new SkyRatingEvalService.Aggregate(), SkyRatingEvalStatus.COMPLETED, null, 0L);
        service().finalise(failed, new SkyRatingEvalService.Aggregate(), SkyRatingEvalStatus.FAILED,
                "Orphaned RUNNING run", 0L);

        assertThat(completed.getFixtureCount()).isEqualTo(2);
        assertThat(failed.getFixtureCount()).isEqualTo(1);
        assertThat(failed.getStatus()).isEqualTo(SkyRatingEvalStatus.FAILED);
    }

    @Test
    void finalisingAnAllFixturesRunCountsEveryRegisteredFixture() {
        SkyRatingEvalRunEntity run = runningRun();

        service().finalise(run, new SkyRatingEvalService.Aggregate(), SkyRatingEvalStatus.FAILED, "boom", 0L);

        assertThat(run.getFixtureCount()).isEqualTo(SkyRatingEvalFixtures.ALL.size());
    }

    @Test
    void startChecksStartsOneManualRunPerModelWithTheSameSubset() {
        stubSaveOf(EvaluationModel.SONNET_55, SkyRatingEvalTrigger.MANUAL);
        stubSaveOf(EvaluationModel.HAIKU, SkyRatingEvalTrigger.MANUAL);

        List<SkyRatingEvalRunEntity> runs = service().startChecks(
                List.of(EvaluationModel.SONNET_55, EvaluationModel.HAIKU), 3, List.of(FIRST_FIXTURE));

        ArgumentCaptor<SkyRatingEvalRunEntity> saved = ArgumentCaptor.forClass(SkyRatingEvalRunEntity.class);
        verify(runRepository, times(2)).save(saved.capture());
        assertThat(saved.getAllValues()).containsExactlyElementsOf(runs);

        assertThat(runs).extracting(SkyRatingEvalRunEntity::getModel)
                .containsExactly(EvaluationModel.SONNET_55, EvaluationModel.HAIKU);
        assertThat(runs).allSatisfy(r -> {
            assertThat(r.getTriggerSource()).isEqualTo(SkyRatingEvalTrigger.MANUAL);
            assertThat(r.getRunsPerFixture()).isEqualTo(3);
            assertThat(r.getFixtureNames()).isEqualTo(FIRST_FIXTURE);
        });
    }

    @Test
    void startChecksAcceptsEveryAllowedRepeatCountAndNullFixtures() {
        stubSaveOf(EvaluationModel.OPUS, SkyRatingEvalTrigger.MANUAL);
        List<SkyRatingEvalRunEntity> all = new ArrayList<>();

        for (int repeats : List.of(1, 3, 8)) {
            List<SkyRatingEvalRunEntity> started = service().startChecks(List.of(EvaluationModel.OPUS), repeats, null);
            assertThat(started).singleElement().satisfies(r -> {
                assertThat(r.getRunsPerFixture()).isEqualTo(repeats);
                assertThat(r.getFixtureNames()).isNull();
            });
            all.addAll(started);
        }

        ArgumentCaptor<SkyRatingEvalRunEntity> saved = ArgumentCaptor.forClass(SkyRatingEvalRunEntity.class);
        verify(runRepository, times(3)).save(saved.capture());
        assertThat(saved.getAllValues()).containsExactlyElementsOf(all);
    }

    @Test
    void startChecksRejectsInvalidRequestsAndStartsNothing() {
        List<EvaluationModel> one = List.of(EvaluationModel.HAIKU);
        assertThatThrownBy(() -> service().startChecks(null, 3, null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service().startChecks(List.of(), 3, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service().startChecks(List.of(EvaluationModel.WILDLIFE), 3, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service().startChecks(List.of(EvaluationModel.SONNET_ET), 3, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service().startChecks(
                List.of(EvaluationModel.HAIKU, EvaluationModel.HAIKU), 3, null))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("once");
        assertThatThrownBy(() -> service().startChecks(one, 2, null)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service().startChecks(one, null, null))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service().startChecks(one, 3, List.of("nope")))
                .isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> service().startChecks(one, 3, List.of()))
                .isInstanceOf(IllegalArgumentException.class);

        verifyNoInteractions(runRepository);
    }

    /** Stubs save to hand back the entity it is given, but only for a run of this model and trigger. */
    private void stubSaveOf(EvaluationModel model, SkyRatingEvalTrigger trigger) {
        when(runRepository.save(argThat(r -> r != null && r.getModel() == model && r.getTriggerSource() == trigger)))
                .thenAnswer(inv -> inv.getArgument(0));
    }

    /** The one run entity the service saved. */
    private SkyRatingEvalRunEntity capturedSave() {
        ArgumentCaptor<SkyRatingEvalRunEntity> saved = ArgumentCaptor.forClass(SkyRatingEvalRunEntity.class);
        verify(runRepository).save(saved.capture());
        return saved.getValue();
    }


}
