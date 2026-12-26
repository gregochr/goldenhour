package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelinePhase;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.LocationFailureService;
import com.gregochr.goldenhour.service.batch.BatchRetryService;
import com.gregochr.goldenhour.service.batch.RetrySelection;
import com.gregochr.goldenhour.service.batch.RetrySubmitResult;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static com.gregochr.goldenhour.service.pipeline.OrchestratorJournal.joined;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.RETURNS_DEFAULTS;
import static org.mockito.Mockito.mock;

/**
 * Pins the wait for a cycle's batches by one journal of every clock read, repository call, run write and log
 * line of {@link PipelineOrchestrator}, in order, from a resume of an already-submitted run.
 */
@Timeout(20)
class PipelineOrchestratorBatchWaitTest {

    private static final Long RUN = 42L;

    private static final Instant T0 = Instant.parse("2026-05-26T01:00:00Z");

    private static final Duration BUDGET = Duration.ofMinutes(210);

    private final OrchestratorJournal journal = new OrchestratorJournal();

    /** What each successive poll of the batch table answers; the last one repeats. */
    private final Deque<Poll> polls = new ArrayDeque<>();

    private volatile Instant now = T0;

    private RetrySelection selection = RetrySelection.none(5);

    private boolean retryBatchExists;

    private String waitingOnFailure;

    private PipelineRunEntity run;

    private Duration nightlyBudget = BUDGET;

    private record Poll(Instant clockAfter, RuntimeException failure, List<ForecastBatchEntity> batches) {
    }

    /** A clock that records each read and answers whatever the last poll set. */
    private final class JournalClock extends Clock {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            journal.add("clock " + now);
            return now;
        }
    }

    @BeforeEach
    void captureLog() {
        journal.captureLog();
        run = new PipelineRunEntity(CycleType.NIGHTLY, T0);
        run.setId(RUN);
        run.setCurrentPhase(PipelinePhase.FORECAST_BATCH_WAIT);
    }

    @AfterEach
    void releaseLog() {
        journal.releaseLog();
    }

    private PipelineOrchestrator orchestrator(Duration pollInterval) {
        journal.returns("PipelineRunService.findRunning", List.of(run));
        journal.returns("PipelineRunService.findById", Optional.of(run));
        journal.on("PipelineRunService.updateWaitingOn", call -> {
            if (waitingOnFailure != null) {
                throw new IllegalStateException(waitingOnFailure);
            }
            return null;
        });
        journal.on("ForecastBatchRepository.findByPipelineRunId", call -> nextPoll());
        journal.on("ForecastBatchRepository.findByPipelineRunIdAndRetryTrue",
                call -> retryBatchExists ? List.of(batch(BatchStatus.SUBMITTED, T0)) : List.of());
        journal.on("BatchRetryService.selectFailures", call -> selection);
        journal.returns("BatchRetryService.submitRetry", RetrySubmitResult.none());
        journal.returns("BatchRetryService.summariseRecovery", "recovered");
        return new PipelineOrchestrator(journal.mock(PipelineRunService.class),
                journal.mock(ScheduledBatchEvaluationService.class), journal.mock(BriefingService.class),
                journal.mock(ForecastBatchRepository.class), new JournalClock(), Runnable::run, pollInterval,
                BUDGET, null, journal.mock(BatchRetryService.class), journal.mock(AdminAlertService.class),
                journal.mock(LocationFailureService.class), null, null, Map.of(CycleType.NIGHTLY, nightlyBudget));
    }

    private synchronized List<ForecastBatchEntity> nextPoll() {
        Poll poll = polls.size() > 1 ? polls.removeFirst() : polls.getFirst();
        if (poll.clockAfter() != null) {
            now = poll.clockAfter();
        }
        if (poll.failure() != null) {
            throw poll.failure();
        }
        return poll.batches();
    }

    private void poll(Instant clockAfter, ForecastBatchEntity... batches) {
        polls.add(new Poll(clockAfter, null, List.of(batches)));
    }

    private static ForecastBatchEntity batch(BatchStatus status, Instant submittedAt) {
        ForecastBatchEntity b = new ForecastBatchEntity("msgbatch_" + status, BatchType.FORECAST, 10,
                T0.plus(Duration.ofDays(1)));
        b.setStatus(status);
        b.setPipelineRunId(RUN);
        b.setSubmittedAt(submittedAt);
        return b;
    }

    private void resume() {
        orchestrator(Duration.ofMillis(1)).resumeRunningCyclesOnStartup();
    }

    /** The journal of a resume up to the wait's first poll. */
    private static List<String> opening(PipelinePhase phase, Instant entry) {
        List<String> lines = new ArrayList<>(List.of(
                "PipelineRunService.findRunning()",
                "INFO Found 1 RUNNING pipeline run(s) at startup — attempting resume",
                "INFO Resuming pipeline run 42 from phase " + phase,
                "PipelineRunService.findById(42)"));
        if (phase == PipelinePhase.FORECAST_BATCH_WAIT) {
            lines.addAll(waitEntry(entry));
        }
        return lines;
    }

    private static List<String> waitEntry(Instant entry) {
        return List.of("clock " + entry, "ForecastBatchRepository.findByPipelineRunId(42)");
    }

    /** The journal of one wait iteration that found the set incomplete and went round again. */
    private static List<String> again(Instant read, String progress) {
        return List.of("clock " + read, "PipelineRunService.updateWaitingOn(42, forecast batch set ("
                + progress + " complete))", "ForecastBatchRepository.findByPipelineRunId(42)");
    }

    private static List<String> waitComplete(String summary) {
        return List.of("INFO Pipeline run 42: batch set complete — " + summary,
                "PipelineRunService.completePhase(42, FORECAST_BATCH_WAIT, " + summary + ")",
                "BatchRetryService.selectFailures(42)");
    }

    private static List<String> briefingTail() {
        return List.of("PipelineRunService.startPhase(42, BRIEFING)",
                "LocationFailureService.settleCycle(run 42)",
                "BriefingService.refreshBriefing(42)",
                "PipelineRunService.completePhase(42, BRIEFING, null)",
                "PipelineRunService.findLatestPhase(42, FORECAST_BATCH_SUBMIT)",
                "PipelineRunService.findLatestPhase(42, RETRY_FAILED)",
                "PipelineRunService.completeRun(42)",
                "LocationFailureService.sweepUnsettledRuns()");
    }

    private static List<String> timedOut(String phase, String summary) {
        String message = "Batch set did not reach terminal status within PT3H30M of the cycle's first submission — "
                + summary;
        return List.of("PipelineRunService.findById(42)",
                "ERROR Pipeline run 42: SAFETY TIMEOUT hit in phase " + phase + " — " + message,
                "PipelineRunService.failPhase(42, " + phase + ", " + message + ")",
                "PipelineRunService.failRun(42, Safety timeout: " + message + ")",
                "LocationFailureService.sweepUnsettledRuns()");
    }

    private static List<String> tailFailed(String type, String message) {
        return tailFailed(type, message, "");
    }

    private static List<String> tailFailed(String type, String message, String cause) {
        return List.of("ERROR Pipeline run 42: wait/brief tail failed — " + message + " !" + type + ": " + message
                        + cause,
                "PipelineRunService.failRun(42, Wait/brief tail failed: " + message + ")",
                "LocationFailureService.sweepUnsettledRuns()");
    }

    private void assertJournal(List<String> expected) {
        assertThat(journal.lines()).containsExactlyElementsOf(expected);
    }

    @Test
    @DisplayName("batches already terminal (one of each terminal status): one read, no waiting text")
    void alreadyDone() {
        poll(null, batch(BatchStatus.COMPLETED, T0), batch(BatchStatus.FAILED, T0),
                batch(BatchStatus.EXPIRED, T0), batch(BatchStatus.CANCELLED, T0));

        resume();

        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0),
                waitComplete("4 of 4 batches reached a terminal status"), briefingTail()));
    }

    @Test
    @DisplayName("no batches: proceeds on the first read")
    void noneSubmitted() {
        poll(null);

        resume();

        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0),
                waitComplete("no batches submitted"), briefingTail()));
    }

    @Test
    @DisplayName("two incomplete polls then done: the waiting text follows each poll, one clock read per poll")
    void doneDuringTheWait() {
        Instant later = T0.plusSeconds(120);
        poll(T0, batch(BatchStatus.SUBMITTED, T0), batch(BatchStatus.SUBMITTED, T0));
        poll(later, batch(BatchStatus.FAILED, T0), batch(BatchStatus.SUBMITTED, T0));
        poll(null, batch(BatchStatus.FAILED, T0), batch(BatchStatus.COMPLETED, T0));

        resume();

        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0), again(T0, "0 of 2"),
                again(later, "1 of 2"), waitComplete("2 of 2 batches reached a terminal status"), briefingTail()));
    }

    /**
     * The deadline is the earliest submission plus the budget, as instants: across midnight and both UK clock
     * changes it is exactly 210 minutes later, inclusive.
     */
    @ParameterizedTest(name = "first submit {0}")
    @CsvSource({"2026-05-26T01:00:00Z", "2026-03-29T00:30:00Z", "2026-10-25T00:30:00Z",
            "2026-12-31T23:30:00Z"})
    void exactlyAtTheDeadlineKeepsWaiting(Instant first) {
        Instant deadline = first.plus(BUDGET);
        now = first;
        poll(deadline, batch(BatchStatus.SUBMITTED, first.plusSeconds(600)), batch(BatchStatus.SUBMITTED, null),
                batch(BatchStatus.SUBMITTED, first));
        poll(deadline.plusMillis(1), batch(BatchStatus.COMPLETED, first.plusSeconds(600)),
                batch(BatchStatus.SUBMITTED, first));

        resume();

        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, first), again(deadline, "0 of 3"),
                List.of("clock " + deadline.plusMillis(1)),
                timedOut("FORECAST_BATCH_WAIT", "1 of 2 batches reached a terminal status")));
    }

    @Test
    @DisplayName("with no submission instant anywhere the deadline is the entry read plus the budget")
    void noSubmissionInstant() {
        Instant deadline = T0.plus(BUDGET);
        poll(deadline, batch(BatchStatus.SUBMITTED, null));
        poll(deadline.plusMillis(1), batch(BatchStatus.SUBMITTED, null));

        resume();

        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0), again(deadline, "0 of 1"),
                List.of("clock " + deadline.plusMillis(1)),
                timedOut("FORECAST_BATCH_WAIT", "0 of 1 batches reached a terminal status")));
    }

    private static final String POLL_FAILED =
            "WARN Pipeline run 42: a poll of the batch set failed, trying again until the deadline"
                    + " !java.lang.IllegalStateException: ";

    private void failingPoll(Instant clockAfter, String message) {
        polls.add(new Poll(clockAfter, new IllegalStateException(message), List.of()));
    }

    /** The journal of the first failed read and of the next read after it. */
    private static List<String> firstFailure(Instant read, String message) {
        return List.of(POLL_FAILED + message, "clock " + read, "ForecastBatchRepository.findByPipelineRunId(42)");
    }

    /** The journal of a later failed read: not logged again. */
    private static List<String> laterFailure(Instant read) {
        return List.of("clock " + read, "ForecastBatchRepository.findByPipelineRunId(42)");
    }

    @ParameterizedTest(name = "fails on poll {0}")
    @CsvSource({"1", "2"})
    @DisplayName("one failed read is logged, slept on and tried again")
    void oneFailedReadIsTriedAgain(int failing) {
        if (failing == 2) {
            poll(null, batch(BatchStatus.SUBMITTED, T0));
        }
        failingPoll(null, "db down");
        poll(null, batch(BatchStatus.COMPLETED, T0));

        resume();

        List<String> before = opening(PipelinePhase.FORECAST_BATCH_WAIT, T0);
        if (failing == 2) {
            before.addAll(again(T0, "0 of 1"));
        }
        assertJournal(joined(before, firstFailure(T0, "db down"),
                waitComplete("1 of 1 batches reached a terminal status"), briefingTail()));
    }

    @Test
    @DisplayName("many failed reads are logged once, between good reads too")
    void manyFailedReadsLogOnce() {
        failingPoll(null, "db down");
        failingPoll(null, "db down");
        poll(null, batch(BatchStatus.SUBMITTED, T0));
        failingPoll(null, "db down again");
        poll(null, batch(BatchStatus.COMPLETED, T0));

        resume();

        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0), firstFailure(T0, "db down"),
                laterFailure(T0), again(T0, "0 of 1"), laterFailure(T0),
                waitComplete("1 of 1 batches reached a terminal status"), briefingTail()));
    }

    @Test
    @DisplayName("reads that keep failing time out at the deadline last read, naming the last state seen")
    void failingReadsTimeOutAtTheSameDeadline() {
        Instant first = T0.minusSeconds(3600);
        Instant deadline = first.plus(BUDGET);
        poll(T0, batch(BatchStatus.SUBMITTED, first), batch(BatchStatus.COMPLETED, first));
        failingPoll(deadline, "db down");
        failingPoll(deadline.plusMillis(1), "db down");

        resume();

        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0), again(T0, "1 of 2"),
                firstFailure(deadline, "db down"), List.of("clock " + deadline.plusMillis(1)),
                timedOut("FORECAST_BATCH_WAIT", "1 of 2 batches reached a terminal status")));
    }

    @Test
    @DisplayName("with no read ever succeeding the deadline is the entry read plus the budget")
    void neverRead() {
        Instant deadline = T0.plus(BUDGET);
        failingPoll(deadline, "db down");
        failingPoll(deadline.plusMillis(1), "db down");

        resume();

        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0), firstFailure(deadline, "db down"),
                List.of("clock " + deadline.plusMillis(1)),
                timedOut("FORECAST_BATCH_WAIT", "batch status never read")));
    }

    @Test
    @DisplayName("a failed waiting-text write is logged and the wait goes on")
    void waitingTextThatThrows() {
        waitingOnFailure = "no row";
        poll(null, batch(BatchStatus.SUBMITTED, T0));
        poll(null, batch(BatchStatus.COMPLETED, T0));

        resume();

        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0),
                List.of("clock " + T0, "PipelineRunService.updateWaitingOn(42, forecast batch set "
                        + "(0 of 1 complete))", POLL_FAILED + "no row", "clock " + T0,
                        "ForecastBatchRepository.findByPipelineRunId(42)"),
                waitComplete("1 of 1 batches reached a terminal status"), briefingTail()));
    }

    @Test
    @DisplayName("a waiting-text write that always fails still times out at the deadline")
    void waitingTextThatAlwaysThrows() {
        Instant deadline = T0.plus(BUDGET);
        waitingOnFailure = "no row";
        poll(T0, batch(BatchStatus.SUBMITTED, T0));
        poll(deadline.plusMillis(1), batch(BatchStatus.SUBMITTED, T0));

        resume();

        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0),
                List.of("clock " + T0, "PipelineRunService.updateWaitingOn(42, forecast batch set "
                        + "(0 of 1 complete))", POLL_FAILED + "no row", "clock " + T0,
                        "ForecastBatchRepository.findByPipelineRunId(42)", "clock " + deadline.plusMillis(1)),
                timedOut("FORECAST_BATCH_WAIT", "0 of 1 batches reached a terminal status")));
    }

    /** Nothing here waits: both intervals are refused by the sleep before it starts. */
    @ParameterizedTest(name = "poll interval {0}, failed read {2}")
    @CsvSource({"PT-0.001S, java.lang.IllegalArgumentException, false",
            "PT2562047788015215H, java.lang.ArithmeticException, false",
            "PT-0.001S, java.lang.IllegalArgumentException, true"})
    void theSleepTakesThePollIntervalInMilliseconds(Duration interval, String type, boolean failedRead) {
        if (failedRead) {
            failingPoll(null, "db down");
        }
        poll(null, batch(BatchStatus.SUBMITTED, T0));

        orchestrator(interval).resumeRunningCyclesOnStartup();

        List<String> before = joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0), failedRead
                ? List.of(POLL_FAILED + "db down", "clock " + T0)
                : List.of("clock " + T0, "PipelineRunService.updateWaitingOn(42, forecast batch set "
                        + "(0 of 1 complete))"));
        List<String> lines = journal.lines();
        assertThat(lines.subList(0, before.size())).containsExactlyElementsOf(before);
        assertThat(lines.subList(before.size(), lines.size())).satisfiesExactly(
                logged -> assertThat(logged).startsWith("ERROR Pipeline run 42: wait/brief tail failed — ")
                        .contains(" !" + type + ": "),
                failed -> assertThat(failed).startsWith("PipelineRunService.failRun(42, Wait/brief tail failed: "),
                swept -> assertThat(swept).isEqualTo("LocationFailureService.sweepUnsettledRuns()"));
    }

    @Test
    @DisplayName("an interrupt during the sleep fails the run with the interruption as cause and keeps the flag")
    void interruptedSleep() {
        poll(null, batch(BatchStatus.SUBMITTED, T0));
        Thread.currentThread().interrupt();

        orchestrator(Duration.ofSeconds(30)).resumeRunningCyclesOnStartup();

        assertThat(Thread.interrupted()).isTrue();
        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, T0),
                List.of("clock " + T0, "PipelineRunService.updateWaitingOn(42, forecast batch set "
                        + "(0 of 1 complete))"),
                tailFailed("java.lang.IllegalStateException", "Interrupted during batch wait",
                        " !java.lang.InterruptedException: sleep interrupted")));
    }

    private static RetrySelection oneFailure() {
        return RetrySelection.retry(List.of(new RetrySelection.RetryFailure("fc-42-2026-05-26-SUNSET", 42L,
                LocalDate.of(2026, 5, 26), TargetType.SUNSET, null)), 5);
    }

    private static List<String> retrySubmitted() {
        return List.of("PipelineRunService.startPhase(42, RETRY_FAILED)");
    }

    /**
     * WAIT finds the set complete, then the retry reads the budget left: exactly ten minutes submits, a
     * millisecond less does not, and with no submission instant the whole budget is left.
     */
    @ParameterizedTest(name = "{0} ms of budget left, submit instant known: {1}")
    @CsvSource({"600000, true, true", "599999, true, false", "0, false, true"})
    void retryBudgetBoundary(long leftMillis, boolean instantKnown, boolean submits) {
        selection = oneFailure();
        Instant read = instantKnown ? T0.plus(BUDGET).minusMillis(leftMillis) : T0.plus(Duration.ofDays(1));
        now = read;
        Instant submitted = instantKnown ? T0 : null;
        poll(null, batch(BatchStatus.COMPLETED, submitted));

        resume();

        List<String> expected = joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, read),
                waitComplete("1 of 1 batches reached a terminal status"), retrySubmitted(),
                List.of("clock " + read, "ForecastBatchRepository.findByPipelineRunId(42)"));
        if (submits) {
            expected = joined(expected, List.of("BatchRetryService.submitRetry(42, " + selection + ")"),
                    waitEntry(read),
                    List.of("INFO Pipeline run 42: batch set complete — 1 of 1 batches reached a terminal status",
                            "BatchRetryService.summariseRecovery(42, 1)",
                            "PipelineRunService.completePhase(42, RETRY_FAILED, recovered)",
                            "INFO Pipeline run 42: RETRY_FAILED — recovered"));
        } else {
            String detail = "1 failed — NOT retried: only 9 min of the 210 min cycle budget left (minimum 10)";
            expected = joined(expected, List.of("INFO Pipeline run 42: RETRY_FAILED — " + detail,
                    "PipelineRunService.completePhase(42, RETRY_FAILED, " + detail + ")"));
        }
        assertJournal(joined(expected, briefingTail()));
    }

    @Test
    @DisplayName("the retry is budgeted by the cycle type's own wait budget, not the safety timeout")
    void retryUsesTheCycleTypesBudget() {
        selection = oneFailure();
        nightlyBudget = Duration.ofMinutes(60);
        Instant read = T0.plus(Duration.ofMinutes(55));
        now = read;
        poll(null, batch(BatchStatus.COMPLETED, T0));

        resume();

        String detail = "1 failed — NOT retried: only 5 min of the 60 min cycle budget left (minimum 10)";
        assertJournal(joined(opening(PipelinePhase.FORECAST_BATCH_WAIT, read),
                waitComplete("1 of 1 batches reached a terminal status"), retrySubmitted(),
                List.of("clock " + read, "ForecastBatchRepository.findByPipelineRunId(42)",
                        "INFO Pipeline run 42: RETRY_FAILED — " + detail,
                        "PipelineRunService.completePhase(42, RETRY_FAILED, " + detail + ")"),
                briefingTail()));
    }

    @Test
    @DisplayName("resumed inside RETRY_FAILED with its batch outstanding: the same deadline, failing that phase")
    void resumedRetryTimesOut() {
        selection = oneFailure();
        retryBatchExists = true;
        run.setCurrentPhase(PipelinePhase.RETRY_FAILED);
        Instant late = T0.plus(BUDGET).plusMillis(1);
        now = late;
        poll(null, batch(BatchStatus.COMPLETED, T0), batch(BatchStatus.SUBMITTED, T0.plusSeconds(3600)));

        resume();

        assertJournal(joined(opening(PipelinePhase.RETRY_FAILED, late),
                List.of("BatchRetryService.selectFailures(42)", "clock " + late,
                        "ForecastBatchRepository.findByPipelineRunId(42)",
                        "ForecastBatchRepository.findByPipelineRunIdAndRetryTrue(42)",
                        "BatchRetryService.submitRetry(42, " + selection + ")"),
                waitEntry(late), List.of("clock " + late),
                timedOut("RETRY_FAILED", "1 of 2 batches reached a terminal status")));
    }

    @Test
    @DisplayName("two cycles waiting at once keep their own runs and summaries")
    void overlappingCycles() throws Exception {
        CyclicBarrier bothInside = new CyclicBarrier(2);
        List<String> summaries = new CopyOnWriteArrayList<>();
        PipelineRunService runs = mock(PipelineRunService.class, call -> {
            if ("findById".equals(call.getMethod().getName())) {
                PipelineRunEntity other = new PipelineRunEntity(CycleType.NIGHTLY, T0);
                other.setId(call.getArgument(0));
                other.setCurrentPhase(PipelinePhase.FORECAST_BATCH_WAIT);
                return Optional.of(other);
            }
            if ("completePhase".equals(call.getMethod().getName())
                    && call.getArgument(1) == PipelinePhase.FORECAST_BATCH_WAIT) {
                summaries.add(call.getArgument(0) + ": " + call.getArgument(2));
            }
            if ("findRunning".equals(call.getMethod().getName())) {
                return List.of(running(1L), running(2L));
            }
            return RETURNS_DEFAULTS.answer(call);
        });
        List<Long> seen = new CopyOnWriteArrayList<>();
        ForecastBatchRepository batches = mock(ForecastBatchRepository.class, call -> {
            Long id = call.getArgument(0);
            boolean firstRead = !seen.contains(id);
            seen.add(id);
            if (firstRead) {
                bothInside.await(10, TimeUnit.SECONDS);
                return List.of(batch(BatchStatus.SUBMITTED, T0));
            }
            return id == 1L ? List.of(batch(BatchStatus.COMPLETED, T0))
                    : List.of(batch(BatchStatus.FAILED, T0), batch(BatchStatus.COMPLETED, T0));
        });
        try (ExecutorService pool = Executors.newFixedThreadPool(2)) {
            List<CompletableFuture<Void>> tails = new CopyOnWriteArrayList<>();
            PipelineOrchestrator shared = new PipelineOrchestrator(runs,
                    mock(ScheduledBatchEvaluationService.class), mock(BriefingService.class), batches,
                    Clock.fixed(T0, ZoneOffset.UTC),
                    tail -> tails.add(CompletableFuture.runAsync(tail, pool)), Duration.ofMillis(1), BUDGET, null,
                    mock(BatchRetryService.class, call -> "selectFailures".equals(call.getMethod().getName())
                            ? RetrySelection.none(5) : RETURNS_DEFAULTS.answer(call)),
                    mock(AdminAlertService.class), mock(LocationFailureService.class));

            shared.resumeRunningCyclesOnStartup();

            for (CompletableFuture<Void> tail : tails) {
                tail.get(10, TimeUnit.SECONDS);
            }
        }

        assertThat(summaries).containsExactlyInAnyOrder("1: 1 of 1 batches reached a terminal status",
                "2: 2 of 2 batches reached a terminal status");
    }

    private static PipelineRunEntity running(Long id) {
        PipelineRunEntity entity = new PipelineRunEntity(CycleType.NIGHTLY, T0);
        entity.setId(id);
        entity.setCurrentPhase(PipelinePhase.FORECAST_BATCH_WAIT);
        return entity;
    }
}
