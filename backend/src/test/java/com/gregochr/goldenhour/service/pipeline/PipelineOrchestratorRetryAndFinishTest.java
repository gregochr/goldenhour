package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.PipelinePhase;
import com.gregochr.goldenhour.entity.PipelinePhaseStatus;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.PipelineRunPhaseEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.AlmanacService;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.ForecastCycleJobs;
import com.gregochr.goldenhour.service.LocationFailureService;
import com.gregochr.goldenhour.service.OpenMeteoClient.CoolOffReason;
import com.gregochr.goldenhour.service.OpenMeteoClient.CoolOffState;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import com.gregochr.goldenhour.service.ask.AskReadyPrecompute;
import com.gregochr.goldenhour.service.batch.BatchRetryService;
import com.gregochr.goldenhour.service.batch.BatchSubmissionSummary;
import com.gregochr.goldenhour.service.batch.ForecastBatchSubmissionOutcome;
import com.gregochr.goldenhour.service.batch.NightlyCandidateCollectionStrategy;
import com.gregochr.goldenhour.service.batch.NightlyEligibilityPolicy;
import com.gregochr.goldenhour.service.batch.RetrySelection;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import com.gregochr.goldenhour.service.batch.WeatherPrefetchReport;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.Executor;

import static com.gregochr.goldenhour.service.pipeline.OrchestratorJournal.joined;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;

/**
 * Pins the order of an aborted pre-fetch, the cycle retry, the RETRY_FAILED phase and the end of a run in
 * {@link PipelineOrchestrator} by one journal of every collaborator call and log line.
 */
@Timeout(20)
class PipelineOrchestratorRetryAndFinishTest {

    private static final Long RUN = 42L;

    private static final Instant T0 = Instant.parse("2026-05-26T01:00:00Z");

    private static final String ABORT = "Weather pre-fetch aborted, retry at 01:10 UTC — none returned "
            + "(Open-Meteo cooling off until 01:08 UTC (repeated timeouts))";

    private static final RetrySelection ONE_FAILURE = RetrySelection.retry(List.of(
            new RetrySelection.RetryFailure("fc-42-2026-05-26-SUNSET", 42L, LocalDate.of(2026, 5, 26),
                    TargetType.SUNSET, null)), 5);

    private final OrchestratorJournal journal = new OrchestratorJournal();

    private final PipelineRunEntity run = new PipelineRunEntity(CycleType.NIGHTLY, T0);

    private Executor executor = Runnable::run;

    private Instant now = T0;

    private boolean alerts = true;

    private DynamicSchedulerService scheduler;

    @BeforeEach
    void setUp() {
        journal.captureLog();
        run.setId(RUN);
        journal.returns("PipelineRunService.startRun", run);
        journal.returns("PipelineRunService.findById", Optional.of(run));
        journal.on("PipelineRunService.startPhase", call -> {
            run.setCurrentPhase(call.getArgument(1));
            return null;
        });
        journal.returns("BatchRetryService.selectFailures", RetrySelection.none(5));
        journal.returns("ScheduledBatchEvaluationService.currentOpenMeteoCoolOff", Optional.empty());
        journal.returns("DynamicSchedulerService.otherCycleJobDueWithin", Optional.empty());
    }

    @AfterEach
    void releaseLog() {
        journal.releaseLog();
    }

    private PipelineOrchestrator orchestrator() {
        scheduler = journal.mock(DynamicSchedulerService.class);
        return new PipelineOrchestrator(journal.mock(PipelineRunService.class),
                journal.mock(ScheduledBatchEvaluationService.class), journal.mock(BriefingService.class),
                journal.mock(ForecastBatchRepository.class), new SettableClock(), executor,
                Duration.ofMillis(1), Duration.ofHours(1), scheduler, journal.mock(BatchRetryService.class),
                alerts ? journal.mock(AdminAlertService.class) : null, journal.mock(LocationFailureService.class),
                journal.mock(AskReadyPrecompute.class), journal.mock(AlmanacService.class));
    }

    private final class SettableClock extends Clock {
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

    private void submits(ForecastBatchSubmissionOutcome outcome) {
        journal.returns("ScheduledBatchEvaluationService.submitForecastBatchForPipelineRun", outcome);
    }

    private void abortsIntoCoolOff() {
        submits(ForecastBatchSubmissionOutcome.ran(new BatchSubmissionSummary(0, 0, List.of()),
                new WeatherPrefetchReport(List.<PrefetchCall>of(), 42, 0, "none returned",
                        new CoolOffState(CoolOffReason.TIMEOUTS, T0.plus(Duration.ofMinutes(8))))));
    }

    private void resumes(PipelinePhase phase) {
        run.setCurrentPhase(phase);
        journal.returns("PipelineRunService.findRunning", List.of(run));
    }

    private void assertJournal(List<String> expected) {
        assertThat(journal.lines()).containsExactlyElementsOf(expected);
    }

    private static List<String> submitted() {
        return List.of("ScheduledBatchEvaluationService.isForecastSubmissionRunning()",
                "PipelineRunService.startRun(NIGHTLY)",
                "PipelineRunService.startPhase(42, FORECAST_BATCH_SUBMIT)",
                "ScheduledBatchEvaluationService.submitForecastBatchForPipelineRun(42, "
                        + NightlyCandidateCollectionStrategy.INSTANCE + ", "
                        + NightlyEligibilityPolicy.INSTANCE
                        + ", false, task)");
    }

    private static List<String> armed() {
        return List.of("PipelineRunService.findById(42)",
                "DynamicSchedulerService.scheduleRetry(" + ForecastCycleJobs.NIGHTLY_JOB
                        + ", 2026-05-26T01:10:00Z, task)",
                "INFO Pipeline run 42 (NIGHTLY): retry scheduled for 01:10 UTC",
                "WARN Pipeline run 42 (NIGHTLY): " + ABORT,
                "PipelineRunService.failPhase(42, FORECAST_BATCH_SUBMIT, " + ABORT + ")");
    }

    private static List<String> alerted(String reason) {
        return List.of("PipelineRunService.degradeRun(42, " + reason + ")", "PipelineRunService.findById(42)",
                "AdminAlertService.sendPipelineDegradedAlert(42, NIGHTLY, " + T0 + ", " + reason + ")");
    }

    private static List<String> swept() {
        return List.of("LocationFailureService.sweepUnsettledRuns()");
    }

    @Test
    @DisplayName("an aborted pre-fetch arms the retry, fails the phase, degrades, alerts and stops")
    void abortArmsOneRetry() {
        abortsIntoCoolOff();

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(orchestrator()::runNightlyCycle);

        assertJournal(joined(submitted(), armed(), alerted(ABORT)));
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo(ABORT);
    }

    @Test
    @DisplayName("a degrade that fails after the retry is armed is handled as a failed submit phase")
    void degradeThatThrowsAfterArming() {
        abortsIntoCoolOff();
        journal.fails("PipelineRunService.degradeRun", "locked");

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(orchestrator()::runNightlyCycle);

        assertJournal(joined(submitted(), armed(), List.of(
                "PipelineRunService.degradeRun(42, " + ABORT + ")",
                "PipelineRunService.findById(42)",
                "PipelineRunService.failPhase(42, FORECAST_BATCH_SUBMIT, locked)",
                "ERROR Pipeline run 42 (NIGHTLY): submission phase failed — locked "
                        + "!java.lang.IllegalStateException: locked",
                "PipelineRunService.failRun(42, Submit phase failed: locked)")));
        assertThat(report.summary()).isEqualTo("Submit phase failed: locked");
    }

    @Test
    @DisplayName("a refused schedule is logged and the tail runs: no degrade from the submit step")
    void refusedSchedule() {
        abortsIntoCoolOff();
        journal.fails("DynamicSchedulerService.scheduleRetry", "shutting down");
        executor = task -> journal.add("executor");

        orchestrator().runNightlyCycle();

        String text = "Weather pre-fetch aborted — none returned "
                + "(Open-Meteo cooling off until 01:08 UTC (repeated timeouts))";
        assertJournal(joined(submitted(), List.of("PipelineRunService.findById(42)",
                "DynamicSchedulerService.scheduleRetry(" + ForecastCycleJobs.NIGHTLY_JOB
                        + ", 2026-05-26T01:10:00Z, task)",
                "WARN Pipeline run 42 (NIGHTLY): could not schedule the retry, running the tail as usual: "
                        + "shutting down",
                "WARN Pipeline run 42 (NIGHTLY): " + text,
                "PipelineRunService.failPhase(42, FORECAST_BATCH_SUBMIT, " + text + ")", "executor")));
    }

    /** The guards of the armed retry run in this order and stop at the first that trips. */
    @ParameterizedTest(name = "guard {0} trips")
    @CsvSource({"1,a newer pipeline run has started", "2,the job is no longer active",
            "3,Open-Meteo is cooling off again", "4,another forecast cycle (x) is due within an hour"})
    void retryGuardsInOrder(int tripped, String reason) {
        abortsIntoCoolOff();
        Instant started = T0.minusSeconds(300);
        PipelineRunEntity aborted = new PipelineRunEntity(CycleType.NIGHTLY, started);
        aborted.setId(RUN);
        journal.returns("PipelineRunService.findById", Optional.of(aborted));
        journal.returns("PipelineRunService.anyRunStartedAfter", tripped == 1);
        journal.returns("DynamicSchedulerService.isJobActive", tripped != 2);
        journal.returns("ScheduledBatchEvaluationService.currentOpenMeteoCoolOff", tripped == 3
                ? Optional.of(new CoolOffState(CoolOffReason.TIMEOUTS, T0)) : Optional.empty());
        journal.returns("DynamicSchedulerService.otherCycleJobDueWithin",
                tripped == 4 ? Optional.of("x") : Optional.empty());
        orchestrator().runNightlyCycle();
        ArgumentCaptor<Runnable> body = ArgumentCaptor.forClass(Runnable.class);
        verify(scheduler).scheduleRetry(eq(ForecastCycleJobs.NIGHTLY_JOB),
                eq(T0.plus(Duration.ofMinutes(10))), body.capture());
        journal.lines().clear();

        SchedulerFireOutcome.Report report =
                SchedulerFireOutcome.capture(SchedulerFireTrigger.RETRY, body.getValue());

        List<String> guards = List.of("PipelineRunService.anyRunStartedAfter(" + started + ")",
                "DynamicSchedulerService.isJobActive(" + ForecastCycleJobs.NIGHTLY_JOB + ")",
                "ScheduledBatchEvaluationService.currentOpenMeteoCoolOff()",
                "DynamicSchedulerService.otherCycleJobDueWithin(" + ForecastCycleJobs.NIGHTLY_JOB + ", PT1H)");
        assertJournal(joined(guards.subList(0, tripped),
                List.of("INFO Retry of NIGHTLY skipped: " + reason)));
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Retry skipped — " + reason);
    }

    @Test
    @DisplayName("an evening retry that fires past midnight in London is skipped, though the UTC date is the same")
    void eveningRetryPastUkMidnight() {
        now = Instant.parse("2026-06-01T22:50:00Z");
        submits(ForecastBatchSubmissionOutcome.ran(new BatchSubmissionSummary(0, 0, List.of()),
                new WeatherPrefetchReport(List.<PrefetchCall>of(), 42, 0, "none returned",
                        new CoolOffState(CoolOffReason.TIMEOUTS, now.plusSeconds(480)))));
        PipelineRunEntity evening = new PipelineRunEntity(CycleType.EVENING, now);
        evening.setId(RUN);
        journal.returns("PipelineRunService.startRun", evening);
        journal.returns("PipelineRunService.findById", Optional.of(evening));
        journal.returns("DynamicSchedulerService.isJobActive", true);
        orchestrator().runEveningCycle();
        ArgumentCaptor<Runnable> body = ArgumentCaptor.forClass(Runnable.class);
        verify(scheduler).scheduleRetry(eq(ForecastCycleJobs.EVENING_JOB),
                eq(Instant.parse("2026-06-01T23:00:00Z")), body.capture());
        now = Instant.parse("2026-06-01T23:05:00Z");

        SchedulerFireOutcome.Report report =
                SchedulerFireOutcome.capture(SchedulerFireTrigger.RETRY, body.getValue());

        assertThat(report.summary())
                .isEqualTo("Retry skipped — it is past 23:59 UK time and the overnight cycle owns tomorrow");
    }

    @Test
    @DisplayName("with no alert service a degraded run is not read again for an email")
    void noAlertService() {
        alerts = false;
        abortsIntoCoolOff();

        orchestrator().runNightlyCycle();

        assertJournal(joined(submitted(), armed(), List.of("PipelineRunService.degradeRun(42, " + ABORT + ")")));
    }

    @Test
    @DisplayName("after a restart an armed retry is gone: the degraded run is not resumed and nothing is armed")
    void restartForgetsTheArmedRetry() {
        abortsIntoCoolOff();
        orchestrator().runNightlyCycle();
        assertJournal(joined(submitted(), armed(), alerted(ABORT)));
        journal.lines().clear();

        orchestrator().resumeRunningCyclesOnStartup();

        assertJournal(joined(List.of("PipelineRunService.findRunning()"), swept()));
    }

    private static List<String> resumed(PipelinePhase phase) {
        return List.of("PipelineRunService.findRunning()",
                "INFO Found 1 RUNNING pipeline run(s) at startup — attempting resume",
                "INFO Resuming pipeline run 42 from phase " + phase, "PipelineRunService.findById(42)",
                "BatchRetryService.selectFailures(42)");
    }

    private static List<String> briefed() {
        return List.of("PipelineRunService.startPhase(42, BRIEFING)", "LocationFailureService.settleCycle(run 42)",
                "BriefingService.refreshBriefing(42)", "PipelineRunService.completePhase(42, BRIEFING, null)",
                "PipelineRunService.findLatestPhase(42, FORECAST_BATCH_SUBMIT)",
                "PipelineRunService.findLatestPhase(42, RETRY_FAILED)");
    }

    private static List<String> handedOver() {
        return List.of("AlmanacService.refresh()", "AskReadyPrecompute.precompute(42)");
    }

    @Test
    @DisplayName("a retry submission that throws fails its phase, then the run, and nothing follows")
    void retrySubmissionThrows() {
        resumes(PipelinePhase.RETRY_FAILED);
        journal.returns("BatchRetryService.selectFailures", ONE_FAILURE);
        journal.fails("BatchRetryService.submitRetry", "no row");
        journal.returns("ForecastBatchRepository.findByPipelineRunIdAndRetryTrue", List.of());

        orchestrator().resumeRunningCyclesOnStartup();

        assertJournal(joined(resumed(PipelinePhase.RETRY_FAILED), List.of(
                "ForecastBatchRepository.findByPipelineRunId(42)",
                "ForecastBatchRepository.findByPipelineRunIdAndRetryTrue(42)",
                "BatchRetryService.submitRetry(42, " + ONE_FAILURE + ")",
                "PipelineRunService.failPhase(42, RETRY_FAILED, retry could not be completed: no row)",
                "ERROR Pipeline run 42: wait/brief tail failed — no row !java.lang.IllegalStateException: no row",
                "PipelineRunService.failRun(42, Wait/brief tail failed: no row)"), swept()));
    }

    @Test
    @DisplayName("a systematic failure is recorded on its own phase row and the run goes on to brief")
    void systematicFailure() {
        resumes(PipelinePhase.FORECAST_BATCH_WAIT);
        journal.returns("BatchRetryService.selectFailures", RetrySelection.systematic(7, 5));

        orchestrator().resumeRunningCyclesOnStartup();

        String complete = "no batches submitted";
        assertJournal(joined(List.of("PipelineRunService.findRunning()",
                "INFO Found 1 RUNNING pipeline run(s) at startup — attempting resume",
                "INFO Resuming pipeline run 42 from phase FORECAST_BATCH_WAIT", "PipelineRunService.findById(42)",
                "ForecastBatchRepository.findByPipelineRunId(42)",
                "INFO Pipeline run 42: batch set complete — " + complete,
                "PipelineRunService.completePhase(42, FORECAST_BATCH_WAIT, " + complete + ")",
                "BatchRetryService.selectFailures(42)", "PipelineRunService.startPhase(42, RETRY_FAILED)",
                "PipelineRunService.completePhase(42, RETRY_FAILED, 7 failed — exceeds cap 5, NOT retried "
                        + "(systematic failure — investigate))"),
                briefed(), List.of("PipelineRunService.completeRun(42)"), handedOver(), swept()));
    }

    private void failedPhaseRow(PipelinePhase phase, String detail) {
        PipelineRunPhaseEntity row = new PipelineRunPhaseEntity(RUN, phase, 1, T0);
        row.setStatus(PipelinePhaseStatus.FAILED);
        row.setDetail(detail);
        journal.on("PipelineRunService.findLatestPhase",
                call -> call.getArgument(1) == phase ? Optional.of(row) : Optional.empty());
    }

    private void resumesDegradedAtBriefing() {
        resumes(PipelinePhase.BRIEFING);
        failedPhaseRow(PipelinePhase.RETRY_FAILED, "lost");
    }

    private void assertDegradedEnd(List<String> alert) {
        assertJournal(joined(List.of("PipelineRunService.findRunning()",
                "INFO Found 1 RUNNING pipeline run(s) at startup — attempting resume",
                "INFO Resuming pipeline run 42 from phase BRIEFING", "PipelineRunService.findById(42)"),
                briefed().subList(1, briefed().size()), alert, handedOver(), swept()));
    }

    @Test
    @DisplayName("an alert that throws is logged and the run stays DEGRADED")
    void degradedEndSurvivesAFailingAlert() {
        resumesDegradedAtBriefing();
        journal.fails("AdminAlertService.sendPipelineDegradedAlert", "mail down");

        orchestrator().resumeRunningCyclesOnStartup();

        assertDegradedEnd(joined(alerted("lost"), List.of("WARN Pipeline run 42: admin alert dispatch raised an "
                + "exception — logged and ignored (run stays DEGRADED): mail down")));
    }

    @Test
    @DisplayName("a degraded run that cannot be read again is logged and no alert is sent")
    void degradedRunThatCannotBeReadAgain() {
        resumesDegradedAtBriefing();
        journal.on("PipelineRunService.degradeRun", call -> {
            journal.returns("PipelineRunService.findById", Optional.empty());
            return null;
        });

        orchestrator().resumeRunningCyclesOnStartup();

        assertDegradedEnd(List.of("PipelineRunService.degradeRun(42, lost)", "PipelineRunService.findById(42)",
                "WARN Pipeline run 42: degraded but could not be re-read for the admin alert — skipping"));
    }

    @ParameterizedTest(name = "{0} throws")
    @CsvSource({"PipelineRunService.findLatestPhase", "PipelineRunService.completeRun",
            "BriefingService.refreshBriefing"})
    void aTailStepThatThrowsFailsTheRunAndHandsNothingOver(String failing) {
        resumes(PipelinePhase.BRIEFING);
        journal.fails(failing, "down");

        orchestrator().resumeRunningCyclesOnStartup();

        assertThat(journal.lines()).doesNotContainAnyElementsOf(handedOver());
        String last = journal.lines().get(journal.lines().size() - 2);
        assertThat(last).isEqualTo("PipelineRunService.failRun(42, "
                + (failing.startsWith("Briefing") ? "Briefing failed: down)" : "Wait/brief tail failed: down)"));
    }

    @Test
    @DisplayName("a hand-over that throws, and an executor that refuses, are each logged after the run is done")
    void handOversAreBestEffort() {
        resumes(PipelinePhase.BRIEFING);
        journal.fails("AlmanacService.refresh", "feed");
        int[] queued = {0};
        executor = task -> {
            if (++queued[0] == 3) {
                throw new IllegalStateException("full");
            }
            task.run();
        };

        orchestrator().resumeRunningCyclesOnStartup();

        assertThat(journal.lines().subList(journal.lines().size() - 5, journal.lines().size()))
                .containsExactly("PipelineRunService.completeRun(42)", "AlmanacService.refresh()",
                        "WARN Pipeline run 42: the Coming up feed refresh raised an exception — logged and ignored "
                                + "(the run is already finished): java.lang.IllegalStateException: feed",
                        "WARN Pipeline run 42: the Ask Ready precompute could not be dispatched — logged and "
                                + "ignored (the run is already finished): java.lang.IllegalStateException: full",
                        "LocationFailureService.sweepUnsettledRuns()");
    }
}
