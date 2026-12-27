package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.evaluation.BatchRequestFactory;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.SunsetEvaluationParser;
import com.gregochr.goldenhour.util.CapturedLog;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.EnumSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins one reconciler tick of {@link SkyRatingEvalBatchService} over every mix of pending runs: which calls it
 * makes and in what order, what it logs, what it reports to the scheduler, and that one failing unit never stops
 * the rest. No Claude call is made.
 */
@ExtendWith(MockitoExtension.class)
class SkyRatingEvalReconcilePinTest {

    private static final long TIMEOUT_SECONDS = 60;
    private static final LocalDateTime OLD_START = LocalDateTime.of(2026, 1, 1, 0, 0);
    private static final LocalDateTime FRESH_START = LocalDateTime.of(2999, 1, 1, 0, 0);
    private static final String LOGGER = SkyRatingEvalBatchService.class.getName() + " ";
    private static final String ORPHAN_MESSAGE =
            "Orphaned RUNNING run with no batch id (submission likely died before the id was persisted)";

    /** What one pending unit (a run, with its batch) is like. */
    enum Kind {
        ORPHAN_FRESH, ORPHAN_STALE, ORPHAN_FINALISE_FAILS,
        GOING, EXPIRED, EXPIRED_FINALISE_FAILS,
        CHECK_FAILS_FRESH, CHECK_FAILS_STALE,
        ENDED, ENDED_DELETE_FAILS, ENDED_COLLECT_FAILS;

        boolean orphan() {
            return name().startsWith("ORPHAN");
        }

        boolean failsUnit() {
            return this == ORPHAN_FINALISE_FAILS || this == EXPIRED_FINALISE_FAILS
                    || this == ENDED_DELETE_FAILS || this == ENDED_COLLECT_FAILS;
        }

        boolean stale() {
            return this == ORPHAN_STALE || this == ORPHAN_FINALISE_FAILS || this == EXPIRED
                    || this == EXPIRED_FINALISE_FAILS || this == CHECK_FAILS_STALE;
        }
    }

    @Mock private SkyRatingEvalService evalService;
    @Mock private SkyRatingEvalBatchClient batchClient;
    @Mock private BatchRequestFactory requestFactory;
    @Mock private DynamicSchedulerService scheduler;
    @Mock private SunsetEvaluationParser parser;
    @Mock private ObjectMapper objectMapper;

    private final List<String> calls = new ArrayList<>();
    private final List<String> orphanCalls = new ArrayList<>();
    private final List<String> batchCalls = new ArrayList<>();
    private final List<String> orphanLog = new ArrayList<>();
    private final List<String> batchLog = new ArrayList<>();
    private SkyRatingEvalBatchService service;
    private CapturedLog log;

    @BeforeEach
    void setUp() {
        service = new SkyRatingEvalBatchService(evalService, batchClient, requestFactory, scheduler, parser,
                objectMapper, mock(PaidWork.class), true, TIMEOUT_SECONDS, Clock.systemUTC());
        log = new CapturedLog(SkyRatingEvalBatchService.class);
    }

    @AfterEach
    void tearDown() {
        log.close();
    }

    private static SkyRatingEvalRunEntity run(long id, String batchId, boolean stale, int runsPerFixture) {
        return SkyRatingEvalRunEntity.builder().id(id).model(EvaluationModel.HAIKU).runsPerFixture(runsPerFixture)
                .status(SkyRatingEvalStatus.RUNNING).batchId(batchId)
                .startedAt(stale ? OLD_START : FRESH_START).build();
    }

    private static long millis(SkyRatingEvalRunEntity run) {
        return run.getStartedAt().toInstant(ZoneOffset.UTC).toEpochMilli();
    }

    private void stubFinalise(SkyRatingEvalRunEntity run, SkyRatingEvalStatus status, String message,
            RuntimeException failure) {
        doAnswer(invocation -> {
            calls.add("finalise " + run.getId());
            if (failure != null) {
                throw failure;
            }
            return null;
        }).when(evalService).finalise(eq(run), argThat(a -> a != null && a.totalRuns() == 0), eq(status),
                eq(message), eq(millis(run)));
    }

    private void stubEnded(String batchId, boolean ended, RuntimeException failure) {
        doAnswer(invocation -> {
            calls.add("isEnded " + batchId);
            if (failure != null) {
                throw failure;
            }
            return ended;
        }).when(batchClient).isEnded(batchId);
    }

    private void stubDelete(long runId, RuntimeException failure) {
        doAnswer(invocation -> {
            calls.add("delete " + runId);
            if (failure != null) {
                throw failure;
            }
            return null;
        }).when(evalService).deleteResultsForRun(runId);
    }

    private void stubCollect(String batchId, RuntimeException failure) {
        doAnswer(invocation -> {
            calls.add("collect " + batchId);
            if (failure != null) {
                throw failure;
            }
            return List.of();
        }).when(batchClient).collectResults(batchId);
    }

    /** Stubs one unit and records, in expected order, the calls and log lines it must cause. */
    private SkyRatingEvalRunEntity unit(Kind kind, int index) {
        long id = 100 + index;
        String batch = "b" + index;
        if (kind.orphan()) {
            return orphanUnit(kind, id, index);
        }
        SkyRatingEvalRunEntity run = run(id, batch, kind.stale(), 0);
        String wrapped = LOGGER + "ERROR Sky-rating eval reconciler: batch " + batch
                + " failed; will retry next tick";
        switch (kind) {
            case GOING -> {
                stubEnded(batch, false, null);
                batchCalls.add("isEnded " + batch);
            }
            case EXPIRED, EXPIRED_FINALISE_FAILS -> {
                RuntimeException failure = kind == Kind.EXPIRED ? null : new RuntimeException("save down");
                stubEnded(batch, false, null);
                stubFinalise(run, SkyRatingEvalStatus.FAILED, "Batch did not end within PT1M", failure);
                batchCalls.addAll(List.of("isEnded " + batch, "finalise " + id));
                batchLog.add(LOGGER + "WARN Sky-rating eval batch " + batch
                        + " did not end within PT1M; failing 1 run(s)");
                if (failure != null) {
                    batchLog.add(wrapped + " | " + failure);
                }
            }
            case CHECK_FAILS_FRESH, CHECK_FAILS_STALE -> {
                RuntimeException failure = new RuntimeException("api down");
                stubEnded(batch, false, failure);
                batchCalls.add("isEnded " + batch);
                if (kind == Kind.CHECK_FAILS_FRESH) {
                    batchLog.add(LOGGER + "WARN Sky-rating eval batch " + batch
                            + ": status check failed, will retry next tick | " + failure);
                } else {
                    stubFinalise(run, SkyRatingEvalStatus.FAILED,
                            "Batch status check failed past deadline: api down", null);
                    batchCalls.add("finalise " + id);
                    batchLog.add(LOGGER + "ERROR Sky-rating eval batch " + batch
                            + ": status check still failing past deadline; failing 1 run(s) | " + failure);
                }
            }
            default -> endedUnit(kind, run, wrapped);
        }
        return run;
    }

    private void endedUnit(Kind kind, SkyRatingEvalRunEntity run, String wrapped) {
        String batch = run.getBatchId();
        stubEnded(batch, true, null);
        batchCalls.addAll(List.of("isEnded " + batch, "delete " + run.getId()));
        if (kind == Kind.ENDED_DELETE_FAILS) {
            RuntimeException failure = new RuntimeException("delete down");
            stubDelete(run.getId(), failure);
            batchLog.add(wrapped + " | " + failure);
            return;
        }
        stubDelete(run.getId(), null);
        batchCalls.add("collect " + batch);
        if (kind == Kind.ENDED_COLLECT_FAILS) {
            RuntimeException failure = new RuntimeException("results gone");
            stubCollect(batch, failure);
            batchLog.add(wrapped + " | " + failure);
            return;
        }
        stubCollect(batch, null);
        stubFinalise(run, SkyRatingEvalStatus.COMPLETED, null, null);
        batchCalls.add("finalise " + run.getId());
        batchLog.add(LOGGER + "INFO Sky-rating eval batch " + batch
                + " reconciled: 0 scored, 0 failed, 1 run(s) finalised");
    }

    private SkyRatingEvalRunEntity orphanUnit(Kind kind, long id, int index) {
        SkyRatingEvalRunEntity run = run(id, index % 2 == 0 ? null : "  ", kind.stale(), 0);
        if (kind == Kind.ORPHAN_FRESH) {
            return run;
        }
        RuntimeException failure =
                kind == Kind.ORPHAN_STALE ? null : new RuntimeException("db down");
        stubFinalise(run, SkyRatingEvalStatus.FAILED, ORPHAN_MESSAGE, failure);
        orphanCalls.add("finalise " + id);
        orphanLog.add(LOGGER + "WARN Sky-rating eval run " + id
                + " is RUNNING with no batch id past the PT1M deadline; failing it");
        if (failure != null) {
            orphanLog.add(LOGGER + "ERROR Sky-rating eval reconciler: reclaiming orphan run " + id
                    + " failed; will retry next tick | " + failure);
        }
        return run;
    }

    private static List<String> joined(List<String> first, List<String> second) {
        return Stream.concat(first.stream(), second.stream()).toList();
    }

    private void tickAndCheck(List<Kind> kinds) {
        List<SkyRatingEvalRunEntity> running = new ArrayList<>();
        for (int i = 0; i < kinds.size(); i++) {
            running.add(unit(kinds.get(i), i));
        }
        when(evalService.findRunning()).thenReturn(running);
        long batches = kinds.stream().filter(k -> !k.orphan()).count();
        long failures = kinds.stream().filter(Kind::failsUnit).count();
        String summary = batches + (batches == 1 ? " batch checked" : " batches checked")
                + (failures > 0 ? " · " + failures + " failed" : "");
        SchedulerFireStatus status = SchedulerFireStatus.PARTIAL;
        if (failures == 0) {
            status = SchedulerFireStatus.SUCCEEDED;
        } else if (failures >= kinds.size()) {
            status = SchedulerFireStatus.FAILED;
        }

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::reconcilePendingBatches);

        assertThat(calls).containsExactlyElementsOf(joined(orphanCalls, batchCalls));
        assertThat(log.lines()).containsExactlyElementsOf(joined(orphanLog, batchLog));
        assertThat(report.status()).isEqualTo(status);
        assertThat(report.summary()).isEqualTo(summary);
    }

    static Stream<Arguments> singlesAndPairs() {
        return Stream.concat(
                Stream.of(Kind.values()).map(k -> Arguments.of(List.of(k))),
                Stream.of(Kind.values()).flatMap(a -> Stream.of(Kind.values())
                        .map(b -> Arguments.of(List.of(a, b)))));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("singlesAndPairs")
    @DisplayName("every single unit and ordered pair: orphans first, each unit's own calls, log and report")
    void mixes(List<Kind> kinds) {
        tickAndCheck(kinds);
    }

    @Test
    @DisplayName("one orphan and one failing batch in one tick: both dealt with, reported PARTIAL")
    void orphanAndFailingBatchInOneTick() {
        tickAndCheck(List.of(Kind.ENDED_COLLECT_FAILS, Kind.ORPHAN_STALE));

        assertThat(calls).containsExactly("finalise 101", "isEnded b0", "delete 100", "collect b0");
    }

    @Test
    @DisplayName("several units of every sort in one tick")
    void everyKindAtOnce() {
        tickAndCheck(List.of(Kind.values()));
    }

    @Test
    @DisplayName("nothing pending: one query, a SUCCEEDED report and no log line")
    void nothingPending() {
        when(evalService.findRunning()).thenReturn(List.of());

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::reconcilePendingBatches);

        assertThat(report).isEqualTo(new SchedulerFireOutcome.Report(
                SchedulerFireStatus.SUCCEEDED, "No evaluations in flight", null));
        assertThat(log.lines()).isEmpty();
        verifyNoInteractions(batchClient);
    }

    @Test
    @DisplayName("a failed query is logged and reported FAILED, and nothing else is called")
    void queryFails() {
        RuntimeException failure = new RuntimeException("db down");
        when(evalService.findRunning()).thenThrow(failure);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::reconcilePendingBatches);

        assertThat(report).isEqualTo(new SchedulerFireOutcome.Report(
                SchedulerFireStatus.FAILED, "Could not load running evaluations: db down", null));
        assertThat(log.lines()).containsExactly(LOGGER
                + "ERROR Sky-rating eval reconciler: failed to load RUNNING runs; skipping tick | " + failure);
        verifyNoInteractions(batchClient);
    }

    @Test
    @DisplayName("an Error from an orphan's finalise leaves the tick at once, with nothing reported")
    void errorPropagates() {
        SkyRatingEvalRunEntity orphan = run(1, null, true, 0);
        SkyRatingEvalRunEntity batched = run(2, "b", false, 0);
        when(evalService.findRunning()).thenReturn(List.of(batched, orphan));
        StackOverflowError deep = new StackOverflowError("deep");
        doAnswer(invocation -> {
            throw deep;
        }).when(evalService).finalise(eq(orphan), argThat(a -> a != null && a.totalRuns() == 0),
                eq(SkyRatingEvalStatus.FAILED), eq(ORPHAN_MESSAGE), eq(millis(orphan)));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(
                () -> assertThatThrownBy(service::reconcilePendingBatches).isSameAs(deep));

        assertThat(report.status()).isNull();
        verifyNoInteractions(batchClient);
    }

    @Test
    @DisplayName("an Error from a batch's status check leaves the tick at once, with nothing reported")
    void errorFromBatchPropagates() {
        SkyRatingEvalRunEntity first = run(1, "a", false, 0);
        SkyRatingEvalRunEntity second = run(2, "b", false, 0);
        when(evalService.findRunning()).thenReturn(List.of(first, second));
        StackOverflowError deep = new StackOverflowError("deep");
        when(batchClient.isEnded("a")).thenThrow(deep);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(
                () -> assertThatThrownBy(service::reconcilePendingBatches).isSameAs(deep));

        assertThat(report.status()).isNull();
        assertThat(log.lines()).isEmpty();
    }

    @Test
    @DisplayName("runs of one batch are failed together only when every one is past the deadline")
    void sharedBatchWaitsForEveryRun() {
        SkyRatingEvalRunEntity old = run(1, "shared", true, 0);
        SkyRatingEvalRunEntity young = run(2, "shared", false, 0);
        when(evalService.findRunning()).thenReturn(List.of(old, young));
        stubEnded("shared", false, null);

        service.reconcilePendingBatches();

        assertThat(calls).containsExactly("isEnded shared");
        assertThat(log.lines()).isEmpty();
    }

    @Test
    @DisplayName("an expired batch of two runs is checked once and both are failed in order")
    void sharedExpiredBatchFailsBoth() {
        SkyRatingEvalRunEntity first = run(1, "shared", true, 0);
        SkyRatingEvalRunEntity second = run(2, "shared", true, 0);
        when(evalService.findRunning()).thenReturn(List.of(first, second));
        stubEnded("shared", false, null);
        stubFinalise(first, SkyRatingEvalStatus.FAILED, "Batch did not end within PT1M", null);
        stubFinalise(second, SkyRatingEvalStatus.FAILED, "Batch did not end within PT1M", null);

        service.reconcilePendingBatches();

        assertThat(calls).containsExactly("isEnded shared", "finalise 1", "finalise 2");
        assertThat(log.lines()).containsExactly(
                LOGGER + "WARN Sky-rating eval batch shared did not end within PT1M; failing 2 run(s)");
    }

    /** The steps of collecting an ended batch that can throw. */
    enum Step { PERSIST_RESULT, PERSIST_PARSE_FAILURE_ROW, PERSIST_FAILED_ROW, PERSIST_MISSING_ROW, COST, FINALISE }

    @ParameterizedTest
    @EnumSource(Step.class)
    @DisplayName("a throw at any step of an ended batch fails that batch only; the next one is still checked")
    void stepThrows(Step step) {
        SkyRatingEvalRunEntity ended = run(1, "first", false, 1);
        SkyRatingEvalRunEntity next = run(2, "second", false, 0);
        when(evalService.findRunning()).thenReturn(List.of(ended, next));
        stubEnded("first", true, null);
        stubDelete(1, null);
        stubEnded("second", false, null);
        RuntimeException failure = new RuntimeException("step down");
        arrange(step, ended, failure);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::reconcilePendingBatches);

        assertThat(report).isEqualTo(new SchedulerFireOutcome.Report(
                SchedulerFireStatus.PARTIAL, "2 batches checked · 1 failed", null));
        assertThat(calls).endsWith("isEnded second");
        assertThat(log.lines()).contains(LOGGER
                + "ERROR Sky-rating eval reconciler: batch first failed; will retry next tick | " + failure);
    }

    private void arrange(Step step, SkyRatingEvalRunEntity ended, RuntimeException failure) {
        TokenUsage usage = new TokenUsage(10, 2, 0, 0);
        ClaudeBatchOutcome good = ClaudeBatchOutcome.success("e_1_0_1", "raw", usage, null);
        ClaudeBatchOutcome refused = ClaudeBatchOutcome.failure("e_1_0_1", "REFUSAL", "refusal", "x", usage);
        SunsetEvaluation evaluation = new SunsetEvaluation(3, 1, 2, "s");
        switch (step) {
            case PERSIST_RESULT -> {
                when(batchClient.collectResults("first")).thenReturn(List.of(good));
                when(parser.parseEvaluation("raw", objectMapper)).thenReturn(evaluation);
                doAnswer(invocation -> {
                    throw failure;
                }).when(evalService).persistResult(eq(ended), eq(SkyRatingEvalFixtures.ALL.get(0)), eq(1),
                        eq(new SkyEvalReply(evaluation, usage, null, true)),
                        argThat(a -> a != null && a.totalRuns() == 0));
            }
            case PERSIST_PARSE_FAILURE_ROW -> {
                when(batchClient.collectResults("first")).thenReturn(List.of(good));
                when(parser.parseEvaluation("raw", objectMapper)).thenThrow(new IllegalStateException("bad"));
                throwFromRow(ended, "PARSE_ERROR", usage, failure);
            }
            case PERSIST_FAILED_ROW -> {
                when(batchClient.collectResults("first")).thenReturn(List.of(refused));
                throwFromRow(ended, "REFUSAL", usage, failure);
            }
            case PERSIST_MISSING_ROW -> {
                when(batchClient.collectResults("first")).thenReturn(List.of());
                throwFromRow(ended, "MISSING", null, failure);
            }
            case COST -> {
                when(batchClient.collectResults("first")).thenReturn(List.of(refused));
                when(evalService.batchCostMicroDollars(ended, usage)).thenThrow(failure);
            }
            default -> {
                when(batchClient.collectResults("first")).thenReturn(List.of());
                doAnswer(invocation -> {
                    throw failure;
                }).when(evalService).finalise(eq(ended),
                        argThat(a -> a != null && a.totalRuns() == SkyRatingEvalFixtures.ALL.size()),
                        eq(SkyRatingEvalStatus.FAILED), eq("Every evaluation failed: 11 of 11 (MISSING=11)"),
                        eq(millis(ended)));
            }
        }
    }

    private void throwFromRow(SkyRatingEvalRunEntity run, String type, TokenUsage usage,
            RuntimeException failure) {
        doAnswer(invocation -> {
            throw failure;
        }).when(evalService).persistFailureRow(run, SkyRatingEvalFixtures.ALL.get(0), 1, type, usage);
    }

    @Test
    @DisplayName("repeated and out-of-range slots are persisted as they come; each unfilled slot is MISSING")
    void wrongCountOfResults() {
        SkyRatingEvalRunEntity run = run(1, "b", false, 1);
        when(evalService.findRunning()).thenReturn(List.of(run));
        stubEnded("b", true, null);
        TokenUsage usage = new TokenUsage(10, 2, 0, 0);
        when(batchClient.collectResults("b")).thenReturn(List.of(
                ClaudeBatchOutcome.success("e_1_0_1", "raw", usage, null),
                ClaudeBatchOutcome.success("e_1_0_1", "raw", usage, null),
                ClaudeBatchOutcome.success("e_1_0_99", "raw", usage, null),
                ClaudeBatchOutcome.failure(null, "ERRORED", "batch_error", "x")));
        when(parser.parseEvaluation("raw", objectMapper)).thenReturn(new SunsetEvaluation(3, 1, 2, "s"));

        service.reconcilePendingBatches();

        List<String> invoked = org.mockito.Mockito.mockingDetails(evalService).getInvocations().stream()
                .filter(i -> i.getMethod().getName().startsWith("persist"))
                .map(i -> i.getMethod().getName() + " " + i.getArgument(1, Object.class).hashCode() + " "
                        + i.getArgument(2))
                .toList();
        List<String> expected = new ArrayList<>();
        for (int runIndex : new int[] {1, 1, 99}) {
            expected.add("persistResult " + SkyRatingEvalFixtures.ALL.get(0).hashCode() + " " + runIndex);
        }
        for (int f = 1; f < SkyRatingEvalFixtures.ALL.size(); f++) {
            expected.add("persistFailureRow " + SkyRatingEvalFixtures.ALL.get(f).hashCode() + " 1");
        }
        assertThat(invoked).containsExactlyElementsOf(expected);
        assertThat(log.lines()).contains(
                LOGGER + "WARN Sky-rating eval batch b: unparseable customId 'null', skipping",
                LOGGER + "INFO Sky-rating eval batch b reconciled: 3 scored, 1 failed, 1 run(s) finalised");
    }
}
