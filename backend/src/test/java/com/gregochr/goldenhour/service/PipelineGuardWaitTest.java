package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.batch.BatchRetryService;
import com.gregochr.goldenhour.service.batch.BatchSubmissionSummary;
import com.gregochr.goldenhour.service.batch.ForecastBatchSubmissionOutcome;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import com.gregochr.goldenhour.service.batch.WeatherPrefetchReport;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import com.gregochr.goldenhour.service.pipeline.PipelineOrchestrator;
import com.gregochr.goldenhour.service.pipeline.PipelineRunService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.withSettings;

/**
 * A timetabled forecast cycle that finds the submission guard held: it is re-fired every minute, up to ten
 * tries, through the real {@link DynamicSchedulerService} (so pause and the fire log are the real ones) over a
 * recording task scheduler and a manual clock.
 */
class PipelineGuardWaitTest {

    private static final String NIGHTLY = ForecastCycleJobs.NIGHTLY_JOB;
    private static final String EVENING = ForecastCycleJobs.EVENING_JOB;
    private static final String FREE = "submitted";
    private static final String STOPPED_FOR_RUN_1 =
            "end SKIPPED Stopped waiting — pipeline run 1 of this cycle has done or is doing the work";

    private final DynamicSchedulerWorld world = new DynamicSchedulerWorld();
    private final List<CycleType> runs = new ArrayList<>();
    private final List<String> submissions = new ArrayList<>();
    private final List<String> alerts = new ArrayList<>();
    private Instant now = DynamicSchedulerWorld.NOW;
    private boolean guardHeld;
    private int failingReads;
    private boolean failingWrites;
    private final List<String> submittedWith = new ArrayList<>();
    private boolean takenAfterTheCheck;
    private WeatherPrefetchReport abort;
    private PipelineOrchestrator orchestrator;
    private int ran;
    private final List<PipelineRunEntity> rows = new ArrayList<>();
    private final List<ForecastBatchEntity> batchRows = new ArrayList<>();
    private final List<String> failures = new ArrayList<>();

    private final class ManualClock extends Clock {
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
            return now;
        }
    }

    @BeforeEach
    void setUp() {
        PipelineRunService runService = mock(PipelineRunService.class,
                withSettings().stubOnly().defaultAnswer(call -> {
                    if ("startRun".equals(call.getMethod().getName())) {
                        CycleType type = call.getArgument(0);
                        runs.add(type);
                        PipelineRunEntity run = new PipelineRunEntity(type, now);
                        run.setId((long) runs.size());
                        rows.add(run);
                        return run;
                    }
                    if ("recordFailedRun".equals(call.getMethod().getName())) {
                        if (failingWrites) {
                            throw new IllegalStateException("db down");
                        }
                        PipelineRunEntity run = existingRun(call.getArgument(0), PipelineRunStatus.FAILED);
                        failures.add(call.getArgument(1));
                        return run;
                    }
                    if ("findRunning".equals(call.getMethod().getName())) {
                        if (failingReads > 0) {
                            failingReads--;
                            throw new IllegalStateException("db down");
                        }
                        return rows.stream().filter(r -> r.getStatus() == PipelineRunStatus.RUNNING).toList();
                    }
                    if ("findById".equals(call.getMethod().getName())) {
                        Long id = java.util.Objects.requireNonNull(call.getArgument(0), "findById(null)");
                        return rows.stream().filter(r -> r.getId().equals(id)).findFirst();
                    }
                    if ("failRun".equals(call.getMethod().getName())) {
                        Long id = call.getArgument(0);
                        rows.get((int) (id - 1)).setStatus(PipelineRunStatus.FAILED);
                        failures.add(call.getArgument(1));
                    }
                    if ("anyRunStartedAfter".equals(call.getMethod().getName())) {
                        return false;
                    }
                    return null;
                }));
        ScheduledBatchEvaluationService batches = mock(ScheduledBatchEvaluationService.class);
        when(batches.isForecastSubmissionRunning()).thenAnswer(call -> guardHeld);
        when(batches.currentOpenMeteoCoolOff()).thenReturn(Optional.empty());
        when(batches.submitForecastBatchForPipelineRun(anyLong(), any(), any(), anyBoolean(), any()))
                .thenAnswer(call -> {
                    boolean dropped = guardHeld || takenAfterTheCheck;
                    submittedWith.add(call.getArgument(1).getClass().getSimpleName() + " "
                            + call.getArgument(2).getClass().getSimpleName() + " " + call.getArgument(3));
                    submissions.add(dropped ? "dropped" : FREE);
                    if (dropped) {
                        return ForecastBatchSubmissionOutcome.dropped();
                    }
                    BatchSubmissionSummary summary = new BatchSubmissionSummary(0, 0, List.of());
                    return abort == null ? ForecastBatchSubmissionOutcome.ran(summary)
                            : ForecastBatchSubmissionOutcome.ran(summary, abort);
                });
        AdminAlertService alertService = mock(AdminAlertService.class, withSettings().stubOnly()
                .defaultAnswer(call -> {
                    if ("sendCycleNotSubmittedAlert".equals(call.getMethod().getName())) {
                        alerts.add(call.getArgument(0) + " | " + call.getArgument(1));
                    }
                    return null;
                }));
        ForecastBatchRepository batchRepository = mock(ForecastBatchRepository.class);
        when(batchRepository.findTop20ByOrderBySubmittedAtDesc()).thenAnswer(call -> List.copyOf(batchRows));
        orchestrator = new PipelineOrchestrator(runService, batches, mock(BriefingService.class),
                batchRepository, new ManualClock(), task -> { }, Duration.ofMillis(1),
                Duration.ofHours(1), world.service, mock(BatchRetryService.class), alertService,
                mock(LocationFailureService.class));
        world.service.registerJobTarget(NIGHTLY, orchestrator::runNightlyCycle);
        world.service.registerJobTarget(EVENING, orchestrator::runEveningCycle);
    }

    /** A run of a cycle, started elsewhere, in the given state. */
    private PipelineRunEntity existingRun(CycleType type, PipelineRunStatus status) {
        PipelineRunEntity run = new PipelineRunEntity(type, now);
        run.setId((long) rows.size() + 1);
        run.setStatus(status);
        rows.add(run);
        runs.add(type);
        return run;
    }

    private void submittedBatch(Long pipelineRunId, Instant at) {
        ForecastBatchEntity batch = new ForecastBatchEntity("msgbatch_" + batchRows.size(), BatchType.FORECAST, 1,
                at.plusSeconds(86400));
        batch.setPipelineRunId(pipelineRunId);
        batch.setSubmittedAt(at);
        batchRows.add(batch);
    }

    /** Arms the job's timetable and answers the run of its next timetabled fire. */
    private Runnable timetabled(String jobKey) {
        if (!world.rows.containsKey(jobKey)) {
            world.add(jobKey, SchedulerJobStatus.ACTIVE);
        }
        int before = world.armed.size();
        world.service.scheduleJob(world.rows.get(jobKey));
        return world.armed.get(before).task();
    }

    /** Runs the one-shot armed last, moving the clock to when it was due, and answers whether there was one. */
    private boolean tryAgain() {
        if (world.armed.size() <= ran) {
            return false;
        }
        ran = world.armed.size();
        now = now.plus(Duration.ofMinutes(1));
        world.armed.get(ran - 1).task().run();
        return true;
    }

    private void fire(Runnable task) {
        int before = world.armed.size();
        ran = before;
        task.run();
    }

    private long oneShots() {
        return world.fireLog.stream().filter(line -> line.equals("start " + NIGHTLY + " RETRY")).count();
    }

    private String lastEnd() {
        return world.fireLog.get(world.fireLog.size() - 1);
    }

    @ParameterizedTest(name = "guard freed before try {0}")
    @CsvSource({"1", "5", "10"})
    void freedDuringTheWait(int freedAt) {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;

        fire(timetable);

        assertThat(runs).isEmpty();
        assertThat(lastEnd()).isEqualTo("end SKIPPED Waiting for the submission guard — try 1 of 10 at 10:01 UTC");
        for (int i = 1; i < freedAt; i++) {
            assertThat(tryAgain()).isTrue();
        }
        assertThat(runs).isEmpty();
        guardHeld = false;
        assertThat(tryAgain()).isTrue();
        assertThat(tryAgain()).isFalse();
        assertThat(runs).containsExactly(CycleType.NIGHTLY);
        assertThat(submissions).containsExactly(FREE);
        assertThat(oneShots()).isEqualTo(freedAt);
        assertThat(alerts).isEmpty();
    }

    @Test
    @DisplayName("never freed: ten tries one minute apart, then dropped without asking to submit, told once")
    void neverFreed() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;

        fire(timetable);
        while (tryAgain()) {
            assertThat(oneShots()).isLessThanOrEqualTo(10);
        }

        assertThat(oneShots()).isEqualTo(10);
        assertThat(now).isEqualTo(DynamicSchedulerWorld.NOW.plus(Duration.ofMinutes(10)));
        assertThat(runs).containsExactly(CycleType.NIGHTLY);
        assertThat(submissions).isEmpty();
        String reason = "another forecast submission was still running after 10 tries over 10 minutes";
        assertThat(failures).containsExactly("Forecast batch submission dropped — " + reason);
        assertThat(lastEnd()).isEqualTo("end SKIPPED Dropped — " + reason);
        assertThat(alerts).containsExactly(NIGHTLY + " | The NIGHTLY forecast cycle (" + NIGHTLY + ") did not "
                + "submit: " + reason + ". Its pipeline run is FAILED and this fire will not be tried again.");
    }

    @Test
    @DisplayName("the guard taken between a try's check and the claim is today's drop, with no alert")
    void takenBetweenCheckAndClaim() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        guardHeld = false;
        takenAfterTheCheck = true;

        tryAgain();

        assertThat(submissions).containsExactly("dropped");
        assertThat(tryAgain()).isFalse();
        assertThat(alerts).isEmpty();
    }

    @Test
    @DisplayName("Run now with the guard held is dropped at once, as before, with no wait and no alert")
    void runNowNeverWaits() {
        world.add(NIGHTLY, SchedulerJobStatus.ACTIVE);
        guardHeld = true;

        world.service.triggerNow(NIGHTLY);
        tryAgain();

        assertThat(submissions).containsExactly("dropped");
        assertThat(tryAgain()).isFalse();
        assertThat(alerts).isEmpty();
    }

    @Test
    @DisplayName("a catch-up fire waits like a timetabled one")
    void catchUpWaits() {
        world.add(NIGHTLY, SchedulerJobStatus.ACTIVE);
        guardHeld = true;

        SchedulerFireOutcome.capture(SchedulerFireTrigger.CATCH_UP, orchestrator::runNightlyCycle);

        assertThat(runs).isEmpty();
        assertThat(world.armed).hasSize(1);
    }

    @Test
    @DisplayName("paused while waiting: the queued try is dropped and resuming does not bring it back")
    void pausedAndResumed() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        int queued = world.armed.size() - 1;

        world.service.pause(NIGHTLY);
        world.service.resume(NIGHTLY);
        guardHeld = false;
        world.armed.get(queued).task().run();

        assertThat(runs).isEmpty();
        assertThat(lastEnd()).isEqualTo("end SKIPPED Paused after it was queued");
        assertThat(oneShots()).isEqualTo(1);
    }

    @ParameterizedTest(name = "status {0}")
    @CsvSource({"PAUSED", "DISABLED_BY_CONFIG"})
    @DisplayName("a job no longer active stops the wait at the next try")
    void switchedOffWhileWaiting(SchedulerJobStatus status) {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);

        world.rows.get(NIGHTLY).setStatus(status);
        guardHeld = false;
        tryAgain();

        assertThat(runs).isEmpty();
        assertThat(lastEnd()).isEqualTo("end SKIPPED Stopped waiting — the job is paused or switched off");
        assertThat(tryAgain()).isFalse();
    }

    @Test
    @DisplayName("re-timing the job does not end the wait")
    void retimedWhileWaiting() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        int queued = world.armed.size() - 1;

        world.service.updateSchedule(NIGHTLY, "0 30 3 * * MON", null);
        guardHeld = false;
        world.armed.get(queued).task().run();

        assertThat(runs).containsExactly(CycleType.NIGHTLY);
    }

    @Test
    @DisplayName("two waits of one cycle end in one run")
    void secondTimetabledFire() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        Runnable first = world.armed.get(world.armed.size() - 1).task();
        timetable.run();
        Runnable second = world.armed.get(world.armed.size() - 1).task();
        guardHeld = false;

        first.run();
        second.run();

        assertThat(runs).containsExactly(CycleType.NIGHTLY);
        assertThat(submissions).containsExactly(FREE);
        assertThat(lastEnd()).isEqualTo(STOPPED_FOR_RUN_1);
    }

    @Test
    @DisplayName("a fire of the same cycle that goes ahead meanwhile ends the wait")
    void anotherFireStarted() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        Runnable queued = world.armed.get(world.armed.size() - 1).task();
        guardHeld = false;
        timetable.run();

        queued.run();

        assertThat(runs).containsExactly(CycleType.NIGHTLY);
        assertThat(lastEnd()).isEqualTo(STOPPED_FOR_RUN_1);
    }

    @Test
    @DisplayName("a Run now dropped during the wait leaves the wait going")
    void droppedRunNowDuringTheWait() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        Runnable queued = world.armed.get(world.armed.size() - 1).task();
        world.service.triggerNow(NIGHTLY);
        world.armed.get(world.armed.size() - 1).task().run();
        guardHeld = false;

        queued.run();

        assertThat(submissions).containsExactly("dropped", FREE);
    }

    @Test
    @DisplayName("the evening cycle and the morning's wait side by side and each runs once")
    void eveningMeetsMorning() {
        Runnable morning = timetabled(NIGHTLY);
        Runnable evening = timetabled(EVENING);
        guardHeld = true;
        morning.run();
        Runnable morningTry = world.armed.get(world.armed.size() - 1).task();
        evening.run();
        Runnable eveningTry = world.armed.get(world.armed.size() - 1).task();
        guardHeld = false;

        morningTry.run();
        eveningTry.run();

        assertThat(runs).containsExactly(CycleType.NIGHTLY, CycleType.EVENING);
    }

    @ParameterizedTest(name = "try at {0}: runs {1}")
    @CsvSource({"2031-01-06T23:59:00Z, 1", "2031-01-07T00:00:00Z, 0", "2031-01-07T00:00:30Z, 0"})
    @DisplayName("an evening wait ends once the UK day is over")
    void eveningLimit(Instant tryAt, int expected) {
        now = Instant.parse("2031-01-06T23:58:00Z");
        Runnable timetable = timetabled(EVENING);
        guardHeld = true;
        fire(timetable);
        guardHeld = false;
        now = tryAt;

        world.armed.get(world.armed.size() - 1).task().run();

        assertThat(runs).hasSize(expected);
        if (expected == 0) {
            assertThat(lastEnd()).isEqualTo(
                    "end SKIPPED Stopped waiting — it is past 23:59 UK time and the overnight cycle owns tomorrow");
        }
    }

    @Test
    @DisplayName("in summer the UK day ends at 23:00 UTC")
    void eveningLimitInBritishSummerTime() {
        now = Instant.parse("2031-06-06T22:58:00Z");
        Runnable timetable = timetabled(EVENING);
        guardHeld = true;
        fire(timetable);
        guardHeld = false;
        now = Instant.parse("2031-06-06T23:00:00Z");

        world.armed.get(world.armed.size() - 1).task().run();

        assertThat(runs).isEmpty();
    }

    @Test
    @DisplayName("a cool-off abort after a wait still arms its retry, and that retry neither waits nor alerts")
    void coolOffAfterAWait() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        guardHeld = false;
        abort = new WeatherPrefetchReport(List.of(), 42, 0, "none returned",
                new OpenMeteoClient.CoolOffState(OpenMeteoClient.CoolOffReason.TIMEOUTS,
                        DynamicSchedulerWorld.NOW.plus(Duration.ofMinutes(9))));

        tryAgain();

        assertThat(lastEnd()).startsWith("end FAILED Weather pre-fetch aborted, retry at 10:11 UTC");
        Runnable coolOffRetry = world.armed.get(world.armed.size() - 1).task();
        guardHeld = true;
        int armedBefore = world.armed.size();
        coolOffRetry.run();
        assertThat(world.armed).hasSize(armedBefore);
        assertThat(submissions).containsExactly(FREE, "dropped");
        assertThat(alerts).isEmpty();
    }

    @Test
    @DisplayName("a timetabled fire of a job that is no longer active is dropped at once, not put off")
    void notActiveAtTheFirstFire() {
        world.add(NIGHTLY, SchedulerJobStatus.PAUSED);
        guardHeld = true;

        orchestrator.runNightlyCycle();

        assertThat(submissions).containsExactly("dropped");
        assertThat(world.armed).isEmpty();
    }

    @Test
    @DisplayName("when the first try cannot be scheduled the fire is dropped, saying none was made")
    void firstTryCannotBeScheduled() {
        world.add(NIGHTLY, SchedulerJobStatus.ACTIVE);
        guardHeld = true;
        world.failOn("schedule");

        orchestrator.runNightlyCycle();

        assertThat(submissions).isEmpty();
        assertThat(failures).containsExactly("Forecast batch submission dropped — another forecast submission was "
                + "still running after 0 tries over 0 minutes, and no further try could be scheduled");
        assertThat(alerts).hasSize(1);
    }

    @Test
    @DisplayName("when a later try cannot be scheduled the fire is dropped and the alert says what was waited")
    void laterTryCannotBeScheduled() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        world.failOn("schedule");

        tryAgain();

        assertThat(submissions).isEmpty();
        assertThat(alerts).containsExactly(NIGHTLY + " | The NIGHTLY forecast cycle (" + NIGHTLY + ") did not "
                + "submit: another forecast submission was still running after 1 tries over 1 minutes, and no "
                + "further try could be scheduled. Its pipeline run is FAILED and this fire will not be tried again.");
    }

    @Test
    @DisplayName("a morning wait carries on past UK midnight")
    void morningWaitCrossesMidnight() {
        now = Instant.parse("2031-01-06T23:59:30Z");
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        guardHeld = false;

        tryAgain();

        assertThat(runs).containsExactly(CycleType.NIGHTLY);
    }

    @Test
    @DisplayName("a Run now that goes ahead during the wait ends it")
    void runNowDuringTheWait() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        Runnable queued = world.armed.get(world.armed.size() - 1).task();
        guardHeld = false;
        world.service.triggerNow(NIGHTLY);
        world.armed.get(world.armed.size() - 1).task().run();

        queued.run();

        assertThat(runs).containsExactly(CycleType.NIGHTLY);
        assertThat(lastEnd()).isEqualTo(STOPPED_FOR_RUN_1);
    }

    @Test
    @DisplayName("a restart during the wait finds no run to resume and arms nothing")
    void restartDuringTheWait() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        int armed = world.armed.size();

        orchestrator.resumeRunningCyclesOnStartup();

        assertThat(runs).isEmpty();
        assertThat(world.armed).hasSize(armed);
    }

    @Test
    @DisplayName("the same cycle already running: dropped at once, recorded, no wait, no alert, nothing submitted")
    void sameCycleUnfinishedAtTheFire() {
        world.add(NIGHTLY, SchedulerJobStatus.ACTIVE);
        existingRun(CycleType.NIGHTLY, PipelineRunStatus.RUNNING);
        guardHeld = true;

        SchedulerFireOutcome.Report report =
                SchedulerFireOutcome.capture(SchedulerFireTrigger.SCHEDULED, orchestrator::runNightlyCycle);

        assertThat(report.pipelineRunId()).isEqualTo(2L);
        assertThat(report.summary())
                .isEqualTo("Dropped — pipeline run 1 of this cycle has done or is doing the work");
        assertThat(world.armed).isEmpty();
        assertThat(submissions).isEmpty();
        assertThat(failures).containsExactly(
                "Forecast batch submission dropped — pipeline run 1 of this cycle has done or is doing the work");
        assertThat(alerts).isEmpty();
    }

    @Test
    @DisplayName("another cycle running is a different holder: the fire waits")
    void otherCycleUnfinishedAtTheFire() {
        Runnable timetable = timetabled(NIGHTLY);
        existingRun(CycleType.INTRADAY, PipelineRunStatus.RUNNING);
        guardHeld = true;

        fire(timetable);
        guardHeld = false;

        assertThat(tryAgain()).isTrue();
        assertThat(submissions).containsExactly(FREE);
    }

    @ParameterizedTest(name = "{0} run of {1}, batch {2} s after the fire: runs {3}")
    @CsvSource({
        "COMPLETED, NIGHTLY, 30, false",
        "FAILED, NIGHTLY, 30, false",
        "DEGRADED, NIGHTLY, 0, false",
        "COMPLETED, NIGHTLY, -1, true",
        "COMPLETED, INTRADAY, 30, true",
        "FAILED, NIGHTLY, , true"
    })
    @DisplayName("a run that ends between two tries stops the wait only when it submitted since the fire")
    void runEndedBetweenTries(PipelineRunStatus status, CycleType type, Integer after, boolean goesAhead) {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        assertThat(tryAgain()).isTrue();
        PipelineRunEntity other = existingRun(type, status);
        if (after != null) {
            submittedBatch(other.getId(), DynamicSchedulerWorld.NOW.plusSeconds(after));
        }
        guardHeld = false;

        tryAgain();

        assertThat(submissions).hasSize(goesAhead ? 1 : 0);
        if (!goesAhead) {
            assertThat(lastEnd())
                    .isEqualTo(STOPPED_FOR_RUN_1);
        }
    }

    @Test
    @DisplayName("a batch button's submission makes no run: the wait goes on and the cycle runs")
    void buttonBatchDuringTheWait() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        submittedBatch(null, now);
        guardHeld = false;

        tryAgain();

        assertThat(submissions).containsExactly(FREE);
    }

    @Test
    @DisplayName("a try whose read fails is made again, and the cycle goes ahead once it can be checked")
    void failedReadAtATry() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        guardHeld = false;
        failingReads = 1;

        assertThat(tryAgain()).isTrue();
        assertThat(submissions).isEmpty();
        assertThat(tryAgain()).isTrue();

        assertThat(submissions).containsExactly(FREE);
        assertThat(alerts).isEmpty();
        assertThat(failures).isEmpty();
    }

    @ParameterizedTest(name = "the run row cannot be written: {0}")
    @CsvSource({"false, Its pipeline run is FAILED", "true, No pipeline run could be recorded for it"})
    void readsFailUntilTheTriesRunOut(boolean unwritable, String record) {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        guardHeld = false;
        failingReads = Integer.MAX_VALUE;
        failingWrites = unwritable;

        while (tryAgain()) {
            assertThat(oneShots()).isLessThanOrEqualTo(10);
        }

        assertThat(oneShots()).isEqualTo(10);
        assertThat(submissions).isEmpty();
        assertThat(rows).noneMatch(run -> run.getStatus() == PipelineRunStatus.RUNNING);
        assertThat(alerts).containsExactly(NIGHTLY + " | The NIGHTLY forecast cycle (" + NIGHTLY + ") did not "
                + "submit: it could not be checked whether it was safe to submit after 10 tries over 10 minutes. "
                + record + " and this fire will not be tried again.");
    }

    @ParameterizedTest(name = "an unfinished run of the cycle {0} hours old: waits {1}")
    @CsvSource({"23, false", "24, true", "72, true"})
    void stuckRowIsIgnored(int hours, boolean waits) {
        world.add(NIGHTLY, SchedulerJobStatus.ACTIVE);
        existingRun(CycleType.NIGHTLY, PipelineRunStatus.RUNNING);
        now = now.plus(Duration.ofHours(hours));
        guardHeld = true;

        orchestrator.runNightlyCycle();

        assertThat(world.armed).hasSize(waits ? 1 : 0);
        assertThat(failures).hasSize(waits ? 0 : 1);
    }

    @ParameterizedTest(name = "{0} goes ahead with its own candidates and policy")
    @CsvSource({"NIGHTLY, Nightly, false", "INTRADAY, Intraday, true", "EVENING, Evening, true"})
    void reFiresItsOwnCycle(CycleType cycleType, String prefix, boolean ephemeral) {
        world.add(ForecastCycleJobs.jobKeyOf(cycleType), SchedulerJobStatus.ACTIVE);
        guardHeld = true;
        switch (cycleType) {
            case NIGHTLY -> orchestrator.runNightlyCycle();
            case INTRADAY -> orchestrator.runIntradayCycle();
            case EVENING -> orchestrator.runEveningCycle();
        }
        guardHeld = false;

        tryAgain();

        assertThat(runs).containsExactly(cycleType);
        assertThat(submittedWith).containsExactly(prefix + "CandidateCollectionStrategy " + prefix
                + "EligibilityPolicy " + ephemeral);
    }

    @Test
    @DisplayName("a job row that cannot be read at the fire is waited for, not sent on to be dropped")
    void unreadableJobAtTheFire() {
        world.add(NIGHTLY, SchedulerJobStatus.ACTIVE);
        guardHeld = true;
        world.failOn("findByJobKey");

        orchestrator.runNightlyCycle();

        assertThat(world.armed).hasSize(1);
        assertThat(submissions).isEmpty();
        assertThat(runs).isEmpty();
    }

    @Test
    @DisplayName("a job row that cannot be read at a try is not a paused job: the next try is armed")
    void unreadableJobAtATry() {
        Runnable timetable = timetabled(NIGHTLY);
        guardHeld = true;
        fire(timetable);
        guardHeld = false;
        world.failOn("findByJobKey");

        assertThat(tryAgain()).isTrue();
        assertThat(submissions).isEmpty();
        assertThat(tryAgain()).isTrue();

        assertThat(submissions).containsExactly(FREE);
        assertThat(alerts).isEmpty();
    }
}
