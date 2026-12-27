package com.gregochr.goldenhour.service;

import com.anthropic.models.messages.batches.BatchCreateParams;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixture;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.evaluation.BatchRequestFactory;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.SunsetEvaluationParser;
import org.mockito.ArgumentCaptor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link SkyRatingEvalBatchService} — the Batch API orchestration around the eval.
 * The batch client, request factory, and persistence service are mocked, so the tests verify
 * custom-id round-tripping, batch-id persistence on submit, the restart-safe reconciler's branches
 * (ended → finalise COMPLETED, in-flight → leave, past-deadline → FAIL, orphan-without-batch → FAIL),
 * result→origin mapping, batch-discount persistence, and the submission-failure path — without any
 * real Claude calls or threads.
 */
class SkyRatingEvalBatchServiceTest {

    private static final long POLL_TIMEOUT_SECONDS = 60;

    /** Evaluations a default run attempts: fixtures x runs per fixture. */
    private static final int ATTEMPTED =
            SkyRatingEvalFixtures.ALL.size() * SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE;

    /** The models the stubbed schedule hands the batch path. */
    private static final List<EvaluationModel> SCHEDULED =
            List.of(EvaluationModel.HAIKU, EvaluationModel.SONNET, EvaluationModel.OPUS);

    private SkyRatingEvalService evalService;
    private SkyRatingEvalBatchClient batchClient;
    private BatchRequestFactory batchRequestFactory;
    private DynamicSchedulerService dynamicSchedulerService;
    private SunsetEvaluationParser parser;
    private ObjectMapper objectMapper;
    private SkyRatingEvalBatchService service;

    @BeforeEach
    void setUp() {
        evalService = mock(SkyRatingEvalService.class);
        batchClient = mock(SkyRatingEvalBatchClient.class);
        batchRequestFactory = mock(BatchRequestFactory.class);
        dynamicSchedulerService = mock(DynamicSchedulerService.class);
        parser = mock(SunsetEvaluationParser.class);
        objectMapper = mock(ObjectMapper.class);
        service = new SkyRatingEvalBatchService(evalService, batchClient, batchRequestFactory,
                dynamicSchedulerService, parser, objectMapper, mock(PaidWork.class), true, POLL_TIMEOUT_SECONDS,
                Clock.systemUTC());
    }

    @Test
    @DisplayName("registerJob registers both the weekly job and the reconciler targets")
    void registerJobRegistersBothTargets() {
        service.registerJob();
        ArgumentCaptor<Runnable> weekly = ArgumentCaptor.forClass(Runnable.class);
        ArgumentCaptor<Runnable> poll = ArgumentCaptor.forClass(Runnable.class);
        verify(dynamicSchedulerService).registerOneAtATimeJobTarget(eq(SkyRatingEvalService.JOB_KEY), weekly.capture());
        verify(dynamicSchedulerService).registerOneAtATimeJobTarget(
                eq(SkyRatingEvalBatchService.POLL_JOB_KEY), poll.capture());

        // With batching on, the weekly job is the batched run and the poll is the reconciler.
        weekly.getValue().run();
        verify(evalService).scheduledModels();
        verify(evalService, never()).runScheduled();
        verify(evalService, never()).findRunning();
        poll.getValue().run();
        verify(evalService).findRunning();
    }

    @Test
    @DisplayName("customId and parseCustomId round-trip; malformed ids parse to null")
    void customIdRoundTrips() {
        assertThat(SkyRatingEvalBatchService.customId(7, 2, 5)).isEqualTo("e_7_2_5");

        SkyRatingEvalBatchService.ResultRef ref =
                SkyRatingEvalBatchService.parseCustomId("e_7_2_5");
        assertThat(ref).isNotNull();
        assertThat(ref.runId()).isEqualTo(7L);
        assertThat(ref.fixtureIdx()).isEqualTo(2);
        assertThat(ref.runIndex()).isEqualTo(5);

        assertThat(SkyRatingEvalBatchService.parseCustomId("garbage")).isNull();
        assertThat(SkyRatingEvalBatchService.parseCustomId("e_x_2_5")).isNull();
        assertThat(SkyRatingEvalBatchService.parseCustomId(null)).isNull();
    }

    @Test
    @DisplayName("runScheduledBatched with every model switched off creates no runs and submits no batch")
    void runScheduledBatchedWithNoScheduledModelsDoesNothing() {
        when(evalService.scheduledModels()).thenReturn(List.of());
        AtomicReference<List<SkyRatingEvalRunEntity>> result = new AtomicReference<>();

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(
                () -> result.set(service.runScheduledBatched()));
        List<SkyRatingEvalRunEntity> runs = result.get();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Every model is switched off");
        assertThat(runs).isEmpty();
        verify(evalService).scheduledModels();
        verifyNoMoreInteractions(evalService);
        verifyNoInteractions(batchClient);
    }

    @Test
    @DisplayName("runScheduledBatched submits once, persists the batch id on every run, and does not block")
    void runScheduledBatchedPersistsBatchIdWithoutBlocking() {
        AtomicLong ids = new AtomicLong(100);
        when(evalService.scheduledModels()).thenReturn(SCHEDULED);
        when(evalService.startRun(any(), eq(SkyRatingEvalTrigger.SCHEDULED), anyInt()))
                .thenAnswer(inv -> runEntity(ids.getAndIncrement(), inv.getArgument(0)));
        when(batchRequestFactory.buildForecastRequest(any(), any(), any(), anyInt()))
                .thenReturn(mock(BatchCreateParams.Request.class));
        when(batchClient.submit(any())).thenReturn("batchX");
        AtomicReference<List<SkyRatingEvalRunEntity>> result = new AtomicReference<>();

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(
                () -> result.set(service.runScheduledBatched()));
        List<SkyRatingEvalRunEntity> runs = result.get();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("Batch submitted for 3 models");
        assertThat(runs).hasSize(SCHEDULED.size());
        verify(batchClient).submit(any());
        ArgumentCaptor<List<SkyRatingEvalRunEntity>> attached = ArgumentCaptor.captor();
        verify(evalService).attachBatchId(attached.capture(), eq("batchX"));
        assertThat(attached.getValue()).hasSize(SCHEDULED.size());
        // No synchronous await/collect — the reconciler owns completion.
        verify(batchClient, never()).isEnded(any());
        verify(batchClient, never()).collectResults(any());
        verify(evalService, never()).finalise(any(), any(), any(), any(), anyLong());
    }

    @Test
    @DisplayName("runScheduledBatched marks all runs FAILED synchronously when submission throws")
    void runScheduledBatchedSubmissionFailureFinalisesFailed() {
        AtomicLong ids = new AtomicLong(100);
        when(evalService.scheduledModels()).thenReturn(SCHEDULED);
        when(evalService.startRun(any(), eq(SkyRatingEvalTrigger.SCHEDULED), anyInt()))
                .thenAnswer(inv -> runEntity(ids.getAndIncrement(), inv.getArgument(0)));
        when(batchRequestFactory.buildForecastRequest(any(), any(), any(), anyInt()))
                .thenReturn(mock(BatchCreateParams.Request.class));
        when(batchClient.submit(any())).thenThrow(new RuntimeException("submit boom"));
        AtomicReference<List<SkyRatingEvalRunEntity>> result = new AtomicReference<>();

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(
                () -> result.set(service.runScheduledBatched()));
        List<SkyRatingEvalRunEntity> runs = result.get();

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("Batch submission failed: submit boom");
        assertThat(runs).hasSize(SCHEDULED.size());
        verify(evalService, times(SCHEDULED.size()))
                .finalise(any(), any(), eq(SkyRatingEvalStatus.FAILED), contains("submit boom"),
                        anyLong());
        verify(evalService, never()).attachBatchId(any(), any());
        verify(batchClient, never()).isEnded(any());
    }

    @Test
    @DisplayName("processResults clears prior rows, persists each success (batch cost), finalises COMPLETED")
    void processResultsPersistsSuccessesAndFinalises() {
        SkyRatingEvalRunEntity run = runningRun(10L, EvaluationModel.SONNET, "batch1", recentStart());

        TokenUsage usage = new TokenUsage(3_800, 180, 0, 0);
        when(batchClient.collectResults("batch1")).thenReturn(List.of(
                ClaudeBatchOutcome.success("e_10_0_1", "{\"rating\":3}", usage, null),
                ClaudeBatchOutcome.success("e_10_0_2", "{\"rating\":3}", usage, null),
                ClaudeBatchOutcome.failure("e_10_1_1", "ERRORED", "batch_error", "nope"),
                ClaudeBatchOutcome.failure("junk", "ERRORED", "batch_error", "nope")));
        SunsetEvaluation eval = new SunsetEvaluation(3, 55, 60, "summary");
        when(parser.parseEvaluation(any(), any())).thenReturn(eval);

        service.processResults("batch1", List.of(run));

        // Prior rows cleared for idempotency, then two successes persisted with isBatch=true and no
        // per-call duration; the two failures and the unparseable id are skipped.
        verify(evalService).deleteResultsForRun(10L);
        verify(evalService).persistResult(eq(run), eq(SkyRatingEvalFixtures.ALL.get(0)), eq(1),
                eq(new SkyEvalReply(eval, usage, null, true)),
                argThat(a -> a.totalRuns() == ATTEMPTED - 2 && a.failedCount() == ATTEMPTED - 2));
        verify(evalService).persistResult(eq(run), eq(SkyRatingEvalFixtures.ALL.get(0)), eq(2),
                eq(new SkyEvalReply(eval, usage, null, true)),
                argThat(a -> a.totalRuns() == ATTEMPTED - 2 && a.failedCount() == ATTEMPTED - 2));
        assertThat(calls("persistResult")).hasSize(2);
        // Of ATTEMPTED evaluations, 2 were scored; the errored one is a recorded failure and every
        // fixture the batch never answered is a MISSING failure, so the denominator stays honest.
        SkyRatingEvalService.Aggregate agg = finalisedAggregate(run, SkyRatingEvalStatus.COMPLETED,
                (ATTEMPTED - 2) + " of " + ATTEMPTED
                        + " evaluations failed and count as non-passes (ERRORED=1, MISSING="
                        + (ATTEMPTED - 3) + ")");
        assertThat(agg.failedCount()).isEqualTo(ATTEMPTED - 2);
        // an errored result and an unanswered evaluation were never billed: no tokens, no cost
        assertThat(agg.inputTokens()).isZero();
        assertThat(agg.outputTokens()).isZero();
        assertThat(agg.costMicroDollars()).isZero();
        assertThat(failureRows()).hasSize(ATTEMPTED - 2);
        verify(evalService).persistFailureRow(run, SkyRatingEvalFixtures.ALL.get(1), 1, "ERRORED", null);
        assertThat(failureRows().stream().filter(a -> "MISSING".equals(a[3])).count())
                .isEqualTo(ATTEMPTED - 3);
        assertThat(failureRows().stream().filter(a -> a[2].equals(1)
                && a[1] == SkyRatingEvalFixtures.ALL.get(0))).isEmpty();
    }

    @Test
    @DisplayName("a fully answered run with a refusal, a truncation and an unreadable reply stays "
            + "COMPLETED but records 3 failures by type")
    void processResultsCountsRefusedTruncatedAndUnreadableAsFailures() {
        SkyRatingEvalRunEntity run = runningRun(11L, EvaluationModel.SONNET_55, "batch2", recentStart());
        TokenUsage usage = new TokenUsage(3_800, 180, 0, 0);
        TokenUsage refusedUsage = new TokenUsage(500, 50, 0, 0);
        TokenUsage truncatedUsage = new TokenUsage(600, 60, 0, 0);
        when(evalService.batchCostMicroDollars(run, refusedUsage)).thenReturn(1_100L);
        when(evalService.batchCostMicroDollars(run, truncatedUsage)).thenReturn(2_200L);
        when(evalService.batchCostMicroDollars(run, usage)).thenReturn(3_300L);
        List<ClaudeBatchOutcome> outcomes = new java.util.ArrayList<>();
        for (int f = 0; f < SkyRatingEvalFixtures.ALL.size(); f++) {
            for (int r = 1; r <= SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE; r++) {
                String id = "e_11_" + f + "_" + r;
                if (f == 0 && r == 1) {
                    outcomes.add(ClaudeBatchOutcome.failure(id, "REFUSAL", "refusal", "refused",
                            refusedUsage));
                } else if (f == 0 && r == 2) {
                    outcomes.add(ClaudeBatchOutcome.failure(id, "MAX_TOKENS", "truncation_error", "cut",
                            truncatedUsage));
                } else if (f == 0 && r == 3) {
                    outcomes.add(ClaudeBatchOutcome.success(id, "not json", usage, null));
                } else {
                    outcomes.add(ClaudeBatchOutcome.success(id, "{\"rating\":3}", usage, null));
                }
            }
        }
        when(batchClient.collectResults("batch2")).thenReturn(outcomes);
        when(parser.parseEvaluation(eq("not json"), any())).thenThrow(new IllegalStateException("bad"));
        when(parser.parseEvaluation(eq("{\"rating\":3}"), any()))
                .thenReturn(new SunsetEvaluation(3, 55, 60, "s"));

        service.processResults("batch2", List.of(run));

        SkyRatingEvalService.Aggregate agg = finalisedAggregate(run, SkyRatingEvalStatus.COMPLETED,
                "3 of " + ATTEMPTED + " evaluations failed and count as non-passes "
                        + "(MAX_TOKENS=1, PARSE_ERROR=1, REFUSAL=1)");
        assertThat(agg.failedCount()).isEqualTo(3);
        assertThat(calls("persistResult")).hasSize(ATTEMPTED - 3);
        // each failed attempt is persisted as a child row at its own fixture and run index, with the
        // billed response's usage; the unreadable reply's usage is no longer discarded
        SkyRatingEvalFixture first = SkyRatingEvalFixtures.ALL.get(0);
        verify(evalService).persistFailureRow(run, first, 1, "REFUSAL", refusedUsage);
        verify(evalService).persistFailureRow(run, first, 2, "MAX_TOKENS", truncatedUsage);
        verify(evalService).persistFailureRow(run, first, 3, "PARSE_ERROR", usage);
        assertThat(failureRows()).hasSize(3);
        // and the run aggregate carries exactly those tokens and their batch cost
        assertThat(agg.inputTokens()).isEqualTo(500 + 600 + 3_800);
        assertThat(agg.outputTokens()).isEqualTo(50 + 60 + 180);
        assertThat(agg.costMicroDollars()).isEqualTo(1_100 + 2_200 + 3_300);
    }

    @Test
    @DisplayName("a run in which every evaluation failed is FAILED, not COMPLETED")
    void processResultsAllFailedFailsRun() {
        SkyRatingEvalRunEntity run = runningRun(12L, EvaluationModel.SONNET_55, "batch3", recentStart());
        TokenUsage refusedUsage = new TokenUsage(500, 50, 0, 0);
        when(evalService.batchCostMicroDollars(run, refusedUsage)).thenReturn(1_100L);
        List<ClaudeBatchOutcome> outcomes = new java.util.ArrayList<>();
        for (int f = 0; f < SkyRatingEvalFixtures.ALL.size(); f++) {
            for (int r = 1; r <= SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE; r++) {
                outcomes.add(ClaudeBatchOutcome.failure("e_12_" + f + "_" + r, "REFUSAL", "refusal", "x",
                        refusedUsage));
            }
        }
        when(batchClient.collectResults("batch3")).thenReturn(outcomes);

        service.processResults("batch3", List.of(run));

        SkyRatingEvalService.Aggregate agg = finalisedAggregate(run, SkyRatingEvalStatus.FAILED,
                "Every evaluation failed: " + ATTEMPTED + " of " + ATTEMPTED + " (REFUSAL=" + ATTEMPTED + ")");
        assertThat(agg.failedCount()).isEqualTo(ATTEMPTED);
        assertThat(calls("persistResult")).isEmpty();
        // an entirely failed fixture still gets all 8 rows, so it appears in the trend with 0 passes
        for (int r = 1; r <= SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE; r++) {
            verify(evalService).persistFailureRow(run, SkyRatingEvalFixtures.ALL.get(1), r, "REFUSAL",
                    refusedUsage);
        }
        assertThat(failureRows()).hasSize(ATTEMPTED);
        // a FAILED run still records every billed response: summed tokens and batch cost, not zero
        assertThat(agg.inputTokens()).isEqualTo(ATTEMPTED * 500L);
        assertThat(agg.outputTokens()).isEqualTo(ATTEMPTED * 50L);
        assertThat(agg.costMicroDollars()).isEqualTo(ATTEMPTED * 1_100L);
    }

    @Test
    @DisplayName("an evaluation the batch never answered is attributed to its own fixture and run index")
    void processResultsAttributesUnansweredEvaluationToItsFixture() {
        SkyRatingEvalRunEntity run = runningRun(13L, EvaluationModel.SONNET_55, "batch4", recentStart());
        TokenUsage usage = new TokenUsage(3_800, 180, 0, 0);
        List<ClaudeBatchOutcome> outcomes = new java.util.ArrayList<>();
        for (int f = 0; f < SkyRatingEvalFixtures.ALL.size(); f++) {
            for (int r = 1; r <= SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE; r++) {
                if (f == 2 && r == 5) {
                    continue; // never answered
                }
                outcomes.add(ClaudeBatchOutcome.success("e_13_" + f + "_" + r, "{\"rating\":3}", usage, null));
            }
        }
        when(batchClient.collectResults("batch4")).thenReturn(outcomes);
        when(parser.parseEvaluation(any(), any())).thenReturn(new SunsetEvaluation(3, 55, 60, "s"));

        service.processResults("batch4", List.of(run));

        verify(evalService).persistFailureRow(run, SkyRatingEvalFixtures.ALL.get(2), 5, "MISSING", null);
        assertThat(failureRows()).hasSize(1);
        SkyRatingEvalService.Aggregate agg = finalisedAggregate(run, SkyRatingEvalStatus.COMPLETED,
                "1 of " + ATTEMPTED + " evaluations failed and count as non-passes (MISSING=1)");
        assertThat(agg.costMicroDollars()).isZero();
    }

    @Test
    @DisplayName("an errored or unanswered evaluation was not billed: it is in neither token divisor")
    void unbilledAttemptsStayOutOfTheDivisors() {
        SkyRatingEvalRunEntity run = runningRun(14L, EvaluationModel.SONNET_55, "batch5", recentStart());
        TokenUsage usage = new TokenUsage(3_800, 180, 500, 2_000);
        when(evalService.batchCostMicroDollars(run, usage)).thenReturn(3_300L);
        when(batchClient.collectResults("batch5")).thenReturn(List.of(
                ClaudeBatchOutcome.failure("e_14_0_1", "REFUSAL", "refusal", "refused", usage),
                ClaudeBatchOutcome.failure("e_14_0_2", "ERRORED", "batch_error", "nope")));

        service.processResults("batch5", List.of(run));

        SkyRatingEvalService.Aggregate agg = finalisedAggregate(run, SkyRatingEvalStatus.FAILED,
                "Every evaluation failed: " + ATTEMPTED + " of " + ATTEMPTED + " (ERRORED=1, MISSING="
                        + (ATTEMPTED - 2) + ", REFUSAL=1)");
        assertThat(agg.billedAttempts()).isEqualTo(1);
        assertThat(agg.promptTokens()).isEqualTo(3_800 + 500 + 2_000);
    }

    private List<org.mockito.invocation.Invocation> calls(String method) {
        return org.mockito.Mockito.mockingDetails(evalService).getInvocations().stream()
                .filter(i -> i.getMethod().getName().equals(method)).toList();
    }

    /** Arguments of every persistFailureRow call: run, fixture, run index, type, usage. */
    private List<Object[]> failureRows() {
        return calls("persistFailureRow").stream().map(i -> i.getArguments()).toList();
    }

    private SkyRatingEvalService.Aggregate finalisedAggregate(SkyRatingEvalRunEntity run,
            SkyRatingEvalStatus status, String message) {
        org.mockito.ArgumentCaptor<SkyRatingEvalService.Aggregate> captor =
                org.mockito.ArgumentCaptor.forClass(SkyRatingEvalService.Aggregate.class);
        verify(evalService).finalise(eq(run), captor.capture(), eq(status), eq(message), anyLong());
        return captor.getValue();
    }

    @Test
    @DisplayName("reconcile finalises an ENDED batch's run COMPLETED via processResults")
    void reconcileProcessesEndedBatch() {
        SkyRatingEvalRunEntity run = runningRun(20L, EvaluationModel.HAIKU, "b-ended", recentStart());
        when(evalService.findRunning()).thenReturn(List.of(run));
        when(batchClient.isEnded("b-ended")).thenReturn(true);
        when(batchClient.collectResults("b-ended")).thenReturn(List.of(
                ClaudeBatchOutcome.success("e_20_0_1", "{\"rating\":4}",
                        new TokenUsage(3_800, 180, 0, 0), null)));
        when(parser.parseEvaluation(any(), any())).thenReturn(new SunsetEvaluation(4, 55, 60, "s"));

        service.reconcilePendingBatches();

        verify(batchClient).collectResults("b-ended");
        verify(evalService).persistResult(eq(run), eq(SkyRatingEvalFixtures.ALL.get(0)), eq(1),
                eq(new SkyEvalReply(new SunsetEvaluation(4, 55, 60, "s"), new TokenUsage(3_800, 180, 0, 0),
                        null, true)),
                argThat(a -> a.totalRuns() == ATTEMPTED - 1 && a.failedCount() == ATTEMPTED - 1));
        verify(evalService).finalise(eq(run), any(), eq(SkyRatingEvalStatus.COMPLETED),
                eq((ATTEMPTED - 1) + " of " + ATTEMPTED + " evaluations failed and count as "
                        + "non-passes (MISSING=" + (ATTEMPTED - 1) + ")"), anyLong());
    }

    @Test
    @DisplayName("reconcile leaves an in-flight batch RUNNING when it has not ended within the deadline")
    void reconcileLeavesInFlightBatchRunning() {
        SkyRatingEvalRunEntity run = runningRun(30L, EvaluationModel.OPUS, "b-slow", recentStart());
        when(evalService.findRunning()).thenReturn(List.of(run));
        when(batchClient.isEnded("b-slow")).thenReturn(false);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::reconcilePendingBatches);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("1 batch checked");

        verify(batchClient, never()).collectResults(any());
        verify(evalService, never()).finalise(any(), any(), any(), any(), anyLong());
    }

    @Test
    @DisplayName("reconcile fails a batch that has not ended once its runs are past the deadline")
    void reconcileFailsBatchPastDeadline() {
        SkyRatingEvalRunEntity run = runningRun(40L, EvaluationModel.SONNET, "b-stuck", staleStart());
        when(evalService.findRunning()).thenReturn(List.of(run));
        when(batchClient.isEnded("b-stuck")).thenReturn(false);

        service.reconcilePendingBatches();

        verify(evalService).finalise(eq(run), any(), eq(SkyRatingEvalStatus.FAILED),
                contains("did not end"), anyLong());
        verify(batchClient, never()).collectResults(any());
    }

    @Test
    @DisplayName("reconcile reclaims a past-deadline RUNNING run that never recorded a batch id")
    void reconcileReclaimsOrphanWithoutBatchId() {
        SkyRatingEvalRunEntity orphan = runningRun(50L, EvaluationModel.HAIKU, null, staleStart());
        when(evalService.findRunning()).thenReturn(List.of(orphan));

        service.reconcilePendingBatches();

        verify(evalService).finalise(eq(orphan), any(), eq(SkyRatingEvalStatus.FAILED),
                contains("no batch id"), anyLong());
        verify(batchClient, never()).isEnded(any());
    }

    @Test
    @DisplayName("reconcile leaves a fresh RUNNING run without a batch id alone (id lands momentarily)")
    void reconcileLeavesFreshOrphanWithoutBatchId() {
        SkyRatingEvalRunEntity fresh = runningRun(60L, EvaluationModel.HAIKU, null, recentStart());
        when(evalService.findRunning()).thenReturn(List.of(fresh));

        service.reconcilePendingBatches();

        verify(evalService, never()).finalise(any(), any(), any(), any(), anyLong());
        verify(batchClient, never()).isEnded(any());
    }

    @Test
    @DisplayName("reconcile swallows a status-check error and retries (no finalise) while within deadline")
    void reconcileSwallowsStatusCheckErrorWithinDeadline() {
        SkyRatingEvalRunEntity run = runningRun(70L, EvaluationModel.OPUS, "b-err", recentStart());
        when(evalService.findRunning()).thenReturn(List.of(run));
        when(batchClient.isEnded("b-err")).thenThrow(new RuntimeException("api down"));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::reconcilePendingBatches);

        verify(evalService, never()).finalise(any(), any(), any(), any(), anyLong());
        // A status-check error within the deadline is retried next tick, not a failure of this one.
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("1 batch checked");
    }

    @Test
    @DisplayName("reconcile fails a batch whose status check keeps erroring past the deadline")
    void reconcileFailsBatchWhenStatusCheckErrorsPastDeadline() {
        SkyRatingEvalRunEntity run = runningRun(80L, EvaluationModel.OPUS, "b-err", staleStart());
        when(evalService.findRunning()).thenReturn(List.of(run));
        when(batchClient.isEnded("b-err")).thenThrow(new RuntimeException("api down"));

        service.reconcilePendingBatches();

        verify(evalService).finalise(eq(run), any(), eq(SkyRatingEvalStatus.FAILED),
                contains("status check failed"), anyLong());
    }

    @Test
    @DisplayName("reconcile is a no-op when nothing is RUNNING")
    void reconcileNoOpWhenNothingRunning() {
        when(evalService.findRunning()).thenReturn(List.of());

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::reconcilePendingBatches);

        verify(batchClient, never()).isEnded(any());
        verify(evalService, never()).finalise(any(), any(), any(), any(), anyLong());
        assertThat(calls("persistResult")).isEmpty();
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("No evaluations in flight");
    }

    private static LocalDateTime recentStart() {
        return LocalDateTime.now(ZoneOffset.UTC);
    }

    /** A start well beyond the {@value #POLL_TIMEOUT_SECONDS}s test deadline. */
    private static LocalDateTime staleStart() {
        return LocalDateTime.now(ZoneOffset.UTC).minusSeconds(POLL_TIMEOUT_SECONDS * 4);
    }

    private static SkyRatingEvalRunEntity runEntity(long id, EvaluationModel model) {
        return SkyRatingEvalRunEntity.builder()
                .id(id)
                .model(model)
                .runsPerFixture(SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE)
                .status(SkyRatingEvalStatus.RUNNING)
                .build();
    }

    private static SkyRatingEvalRunEntity runningRun(long id, EvaluationModel model, String batchId,
            LocalDateTime startedAt) {
        return SkyRatingEvalRunEntity.builder()
                .id(id)
                .model(model)
                .runsPerFixture(SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE)
                .status(SkyRatingEvalStatus.RUNNING)
                .batchId(batchId)
                .startedAt(startedAt)
                .build();
    }

    @Test
    @DisplayName("reconcile reports FAILED when the RUNNING runs cannot be loaded")
    void reconcileReportsFailedWhenRunsCannotBeLoaded() {
        when(evalService.findRunning()).thenThrow(new IllegalStateException("db down"));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::reconcilePendingBatches);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("Could not load running evaluations: db down");
    }

    @Test
    @DisplayName("reconcile reports PARTIAL when one batch fails to reconcile and another is fine")
    void reconcileReportsPartialWhenOneBatchFails() {
        SkyRatingEvalRunEntity good = runningRun(90L, EvaluationModel.HAIKU, "b-good", recentStart());
        SkyRatingEvalRunEntity bad = runningRun(91L, EvaluationModel.OPUS, "b-bad", recentStart());
        when(evalService.findRunning()).thenReturn(List.of(good, bad));
        when(batchClient.isEnded("b-good")).thenReturn(false);
        when(batchClient.isEnded("b-bad")).thenReturn(true);
        when(batchClient.collectResults("b-bad")).thenThrow(new IllegalStateException("results gone"));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::reconcilePendingBatches);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.PARTIAL);
        assertThat(report.summary()).isEqualTo("2 batches checked · 1 failed");
    }

    @Test
    @DisplayName("reconcile reports FAILED when every batch fails to reconcile")
    void reconcileReportsFailedWhenEveryBatchFails() {
        SkyRatingEvalRunEntity bad = runningRun(92L, EvaluationModel.OPUS, "b-bad2", recentStart());
        when(evalService.findRunning()).thenReturn(List.of(bad));
        when(batchClient.isEnded("b-bad2")).thenReturn(true);
        when(batchClient.collectResults("b-bad2")).thenThrow(new IllegalStateException("results gone"));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::reconcilePendingBatches);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("1 batch checked · 1 failed");
    }
}
