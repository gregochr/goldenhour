package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelinePhase;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.ForecastCycleJobs;
import com.gregochr.goldenhour.service.LocationFailureService;
import com.gregochr.goldenhour.service.OpenMeteoClient.CoolOffReason;
import com.gregochr.goldenhour.service.OpenMeteoClient.CoolOffState;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import com.gregochr.goldenhour.service.batch.BatchRetryService;
import com.gregochr.goldenhour.service.batch.BatchSubmissionSummary;
import com.gregochr.goldenhour.service.batch.EveningCandidateCollectionStrategy;
import com.gregochr.goldenhour.service.batch.EveningEligibilityPolicy;
import com.gregochr.goldenhour.service.batch.ForecastBatchSubmissionOutcome;
import com.gregochr.goldenhour.service.batch.IntradayCandidateCollectionStrategy;
import com.gregochr.goldenhour.service.batch.IntradayEligibilityPolicy;
import com.gregochr.goldenhour.service.batch.NightlyCandidateCollectionStrategy;
import com.gregochr.goldenhour.service.batch.NightlyEligibilityPolicy;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import com.gregochr.goldenhour.service.batch.WeatherPrefetchReport;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.notNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * A forecast cycle whose weather pre-fetch aborts: the run ends DEGRADED with an honest reason, and when the
 * cause is a short Open-Meteo cool-off the cycle is re-run once, after the cool-off, behind five guards.
 */
@ExtendWith(MockitoExtension.class)
class PipelineOrchestratorCoolOffRetryTest {

    private static final Instant T0 = Instant.parse("2026-05-26T01:00:00Z");
    private static final Long RUN_ID = 42L;
    private static final String ABORT_REASON = "0/42 locations returned";
    private static final String KEY = ForecastCycleJobs.NIGHTLY_JOB;

    @Mock
    private PipelineRunService pipelineRunService;
    @Mock
    private ScheduledBatchEvaluationService scheduledBatchEvaluationService;
    @Mock
    private BriefingService briefingService;
    @Mock
    private ForecastBatchRepository forecastBatchRepository;
    @Mock
    private BatchRetryService batchRetryService;
    @Mock
    private AdminAlertService adminAlertService;
    @Mock
    private LocationFailureService locationFailureService;
    @Mock
    private DynamicSchedulerService dynamicSchedulerService;

    private final List<Runnable> queuedTail = new ArrayList<>();
    private final MutableClock clock = new MutableClock(T0);
    private PipelineOrchestrator orchestrator;

    @BeforeEach
    void setUp() {
        orchestrator = orchestratorWith(dynamicSchedulerService);
    }

    private PipelineOrchestrator orchestratorWith(DynamicSchedulerService scheduler) {
        return new PipelineOrchestrator(pipelineRunService, scheduledBatchEvaluationService, briefingService,
                forecastBatchRepository, clock, queuedTail::add, Duration.ofMillis(1), Duration.ofHours(1),
                scheduler, batchRetryService, adminAlertService, locationFailureService);
    }

    private PipelineRunEntity run(CycleType cycleType) {
        PipelineRunEntity run = new PipelineRunEntity(cycleType, clock.instant());
        run.setId(RUN_ID);
        return run;
    }

    private static WeatherPrefetchReport abort(CoolOffState coolOff) {
        return new WeatherPrefetchReport(List.<PrefetchCall>of(), 42, 0, ABORT_REASON, coolOff);
    }

    private static CoolOffState coolOff(CoolOffReason reason, Duration fromNow) {
        return new CoolOffState(reason, T0.plus(fromNow));
    }

    private static ForecastBatchSubmissionOutcome abortedOutcome(CoolOffState coolOff) {
        return ForecastBatchSubmissionOutcome.ran(new BatchSubmissionSummary(0, 0, List.of()), abort(coolOff));
    }

    private static ForecastBatchSubmissionOutcome cleanOutcome() {
        return ForecastBatchSubmissionOutcome.ran(new BatchSubmissionSummary(2, 2, List.of()));
    }

    private void stubNightlySubmit(ForecastBatchSubmissionOutcome outcome) {
        when(pipelineRunService.startRun(CycleType.NIGHTLY)).thenReturn(run(CycleType.NIGHTLY));
        when(scheduledBatchEvaluationService.submitForecastBatchForPipelineRun(
                eq(RUN_ID), eq(NightlyCandidateCollectionStrategy.INSTANCE),
                eq(NightlyEligibilityPolicy.INSTANCE), eq(false), notNull()))
                .thenReturn(outcome);
    }

    private SchedulerFireOutcome.Report fire(SchedulerFireTrigger trigger, Runnable body) {
        return SchedulerFireOutcome.capture(trigger, body);
    }

    private Runnable capturedRetryBody(String jobKey, Instant at) {
        ArgumentCaptor<Runnable> body = ArgumentCaptor.forClass(Runnable.class);
        verify(dynamicSchedulerService).scheduleRetry(eq(jobKey), eq(at), body.capture());
        return body.getValue();
    }

    // ── What the aborted run itself does ─────────────────────────────────────────────────────

    @Test
    @DisplayName("a short cool-off abort fails the submit phase with the reason and retry time, ends the run "
            + "DEGRADED, alerts, schedules the retry two minutes after the cool-off and skips the tail")
    void shortCoolOff_degradesSchedulesRetryAndSkipsTail() {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.TIMEOUTS, Duration.ofMinutes(8))));
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run(CycleType.NIGHTLY)));
        String text = "Weather pre-fetch aborted, retry at 01:10 UTC — 0/42 locations returned "
                + "(Open-Meteo cooling off until 01:08 UTC (repeated timeouts))";

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.SCHEDULED, orchestrator::runNightlyCycle);

        verify(pipelineRunService).startPhase(RUN_ID, PipelinePhase.FORECAST_BATCH_SUBMIT);
        verify(pipelineRunService).failPhase(RUN_ID, PipelinePhase.FORECAST_BATCH_SUBMIT, text);
        verify(pipelineRunService).degradeRun(RUN_ID, text);
        verify(adminAlertService).sendPipelineDegradedAlert(RUN_ID, CycleType.NIGHTLY, T0, text);
        verify(dynamicSchedulerService).scheduleRetry(eq(KEY), eq(Instant.parse("2026-05-26T01:10:00Z")),
                notNull());
        verify(pipelineRunService, never()).completePhase(RUN_ID, PipelinePhase.FORECAST_BATCH_SUBMIT, null);
        verify(pipelineRunService, never()).failRun(RUN_ID, text);
        assertThat(queuedTail).isEmpty();
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo(text);
        assertThat(report.pipelineRunId()).isEqualTo(RUN_ID);
    }

    @ParameterizedTest(name = "cool-off with {0} s left retries: {1}")
    @CsvSource({"900,true", "901,false", "1,true"})
    @DisplayName("the retry is scheduled when 15 minutes or less of the cool-off is left, and not for longer")
    void coolOffLength_decidesWhetherToRetry(long secondsLeft, boolean retries) {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.HOURLY_LIMIT, Duration.ofSeconds(secondsLeft))));
        if (retries) {
            when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run(CycleType.NIGHTLY)));
        }
        Instant retryAt = T0.plusSeconds(secondsLeft).plus(Duration.ofMinutes(2));

        fire(SchedulerFireTrigger.SCHEDULED, orchestrator::runNightlyCycle);

        if (retries) {
            verify(dynamicSchedulerService).scheduleRetry(eq(KEY), eq(retryAt), notNull());
            assertThat(queuedTail).isEmpty();
        } else {
            verify(dynamicSchedulerService, never()).scheduleRetry(any(), any(), any());
            verify(pipelineRunService, never()).findById(RUN_ID);
            assertThat(queuedTail).hasSize(1);
        }
    }

    @Test
    @DisplayName("a long cool-off abort fails the phase honestly, schedules nothing and dispatches the tail, "
            + "whose finishRun then ends the run DEGRADED")
    void longCoolOff_failsPhaseNoRetryTailDispatched() {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.HOURLY_LIMIT, Duration.ofMinutes(60))));
        String text = "Weather pre-fetch aborted — 0/42 locations returned "
                + "(Open-Meteo cooling off until 02:00 UTC (hourly limit))";

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.SCHEDULED, orchestrator::runNightlyCycle);

        verify(pipelineRunService).failPhase(RUN_ID, PipelinePhase.FORECAST_BATCH_SUBMIT, text);
        verify(pipelineRunService, never()).degradeRun(RUN_ID, text);
        verify(dynamicSchedulerService, never()).scheduleRetry(any(), any(), any());
        assertThat(queuedTail).hasSize(1);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo(text);
    }

    @Test
    @DisplayName("a daily-limit cool-off is never retried, however little of it is left")
    void dailyLimit_neverRetried() {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.DAILY_LIMIT, Duration.ofMinutes(5))));

        fire(SchedulerFireTrigger.SCHEDULED, orchestrator::runNightlyCycle);

        verify(dynamicSchedulerService, never()).scheduleRetry(any(), any(), any());
        assertThat(queuedTail).hasSize(1);
    }

    @Test
    @DisplayName("an abort with no cool-off in force fails the phase, schedules nothing and dispatches the tail")
    void noCoolOff_failsPhaseNoRetryTailDispatched() {
        stubNightlySubmit(abortedOutcome(null));
        String text = "Weather pre-fetch aborted — 0/42 locations returned";

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.SCHEDULED, orchestrator::runNightlyCycle);

        verify(pipelineRunService).failPhase(RUN_ID, PipelinePhase.FORECAST_BATCH_SUBMIT, text);
        verify(dynamicSchedulerService, never()).scheduleRetry(any(), any(), any());
        assertThat(queuedTail).hasSize(1);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo(text);
    }

    @Test
    @DisplayName("a RETRY fire that aborts again never schedules another retry; its tail is dispatched")
    void retryFireThatAbortsAgain_neverRetriesAgain() {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.CONCURRENT, Duration.ofMinutes(8))));
        String text = "Weather pre-fetch aborted — 0/42 locations returned "
                + "(Open-Meteo cooling off until 01:08 UTC (too many concurrent requests))";

        fire(SchedulerFireTrigger.RETRY, orchestrator::runNightlyCycle);

        verify(pipelineRunService).failPhase(RUN_ID, PipelinePhase.FORECAST_BATCH_SUBMIT, text);
        verify(dynamicSchedulerService, never()).scheduleRetry(any(), any(), any());
        assertThat(queuedTail).hasSize(1);
    }

    @ParameterizedTest(name = "a {0} fire may schedule the retry")
    @CsvSource({"MANUAL", "CATCH_UP", "SCHEDULED"})
    @DisplayName("scheduled, manual and catch-up fires may each schedule a retry")
    void otherTriggers_mayRetry(SchedulerFireTrigger trigger) {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.CONCURRENT, Duration.ofMinutes(8))));
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run(CycleType.NIGHTLY)));

        fire(trigger, orchestrator::runNightlyCycle);

        verify(dynamicSchedulerService).scheduleRetry(eq(KEY), eq(Instant.parse("2026-05-26T01:10:00Z")), notNull());
    }

    @Test
    @DisplayName("an abort run directly, with no fire bound, counts as a scheduled fire and may retry")
    void noFireBound_countsAsScheduled() {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.TIMEOUTS, Duration.ofMinutes(8))));
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run(CycleType.NIGHTLY)));

        orchestrator.runNightlyCycle();

        verify(dynamicSchedulerService).scheduleRetry(eq(KEY), eq(Instant.parse("2026-05-26T01:10:00Z")), notNull());
    }

    @Test
    @DisplayName("when scheduling the retry throws, the tail is dispatched as today and the text claims no retry")
    void scheduleRetryThrows_tailDispatchedNoRetryClaimed() {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.TIMEOUTS, Duration.ofMinutes(8))));
        org.mockito.Mockito.doThrow(new IllegalStateException("scheduler shut down"))
                .when(dynamicSchedulerService)
                .scheduleRetry(eq(KEY), eq(Instant.parse("2026-05-26T01:10:00Z")), notNull());
        String text = "Weather pre-fetch aborted — 0/42 locations returned "
                + "(Open-Meteo cooling off until 01:08 UTC (repeated timeouts))";

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.SCHEDULED, orchestrator::runNightlyCycle);

        verify(pipelineRunService).failPhase(RUN_ID, PipelinePhase.FORECAST_BATCH_SUBMIT, text);
        verify(pipelineRunService, never()).degradeRun(RUN_ID, text);
        assertThat(queuedTail).hasSize(1);
        assertThat(report.summary()).isEqualTo(text);
    }

    @Test
    @DisplayName("with no scheduler at all, a short cool-off abort still fails the phase and dispatches the tail")
    void noScheduler_noRetry() {
        PipelineOrchestrator bare = orchestratorWith(null);
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.TIMEOUTS, Duration.ofMinutes(8))));

        bare.runNightlyCycle();

        verify(pipelineRunService).failPhase(RUN_ID, PipelinePhase.FORECAST_BATCH_SUBMIT,
                "Weather pre-fetch aborted — 0/42 locations returned "
                        + "(Open-Meteo cooling off until 01:08 UTC (repeated timeouts))");
        assertThat(queuedTail).hasSize(1);
    }

    @Test
    @DisplayName("a degraded run whose alert throws stays DEGRADED and the retry stays scheduled")
    void alertThrows_runStaysDegraded() {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.TIMEOUTS, Duration.ofMinutes(8))));
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run(CycleType.NIGHTLY)));
        String text = "Weather pre-fetch aborted, retry at 01:10 UTC — 0/42 locations returned "
                + "(Open-Meteo cooling off until 01:08 UTC (repeated timeouts))";
        org.mockito.Mockito.doThrow(new IllegalStateException("mail down"))
                .when(adminAlertService).sendPipelineDegradedAlert(RUN_ID, CycleType.NIGHTLY, T0, text);

        orchestrator.runNightlyCycle();

        verify(pipelineRunService).degradeRun(RUN_ID, text);
        assertThat(queuedTail).isEmpty();
    }

    private static ForecastBatchEntity batchAt(BatchType type, Instant submittedAt) {
        ForecastBatchEntity batch = new ForecastBatchEntity("msgbatch_button", type, 1, T0.plusSeconds(86400));
        batch.setSubmittedAt(submittedAt);
        return batch;
    }

    @ParameterizedTest(name = "armed by {0}, {1} batch {2} s after the abort: retry runs {3}")
    @CsvSource({"MANUAL,FORECAST,1,false", "MANUAL,FORECAST,0,true", "MANUAL,AURORA,1,true",
            "SCHEDULED,FORECAST,1,true"})
    @DisplayName("only a retry armed by Run now is skipped when a batch button has submitted since the abort")
    void batchButtonAfterTheAbort(SchedulerFireTrigger armedBy, BatchType type, long after, boolean runs) {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.TIMEOUTS, Duration.ofMinutes(8))));
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run(CycleType.NIGHTLY)));
        fire(armedBy, orchestrator::runNightlyCycle);
        Runnable retry = capturedRetryBody(KEY, Instant.parse("2026-05-26T01:10:00Z"));
        if (armedBy == SchedulerFireTrigger.MANUAL) {
            when(forecastBatchRepository.findTop20ByOrderBySubmittedAtDesc())
                    .thenReturn(List.of(batchAt(type, T0.plusSeconds(after))));
        }
        if (runs) {
            when(dynamicSchedulerService.isJobActive(KEY)).thenReturn(true);
        }

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.RETRY, retry);

        verify(pipelineRunService, times(runs ? 2 : 1)).startRun(CycleType.NIGHTLY);
        if (armedBy != SchedulerFireTrigger.MANUAL) {
            verify(forecastBatchRepository, never()).findTop20ByOrderBySubmittedAtDesc();
        }
        if (!runs) {
            assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
            assertThat(report.summary())
                    .isEqualTo("Retry skipped — a forecast batch has been submitted since the abort");
        }
    }

    @Test
    @DisplayName("a clean cycle is unchanged: submit phase completed, no retry, tail dispatched")
    void cleanCycle_unchanged() {
        stubNightlySubmit(cleanOutcome());

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.SCHEDULED, orchestrator::runNightlyCycle);

        verify(pipelineRunService).completePhase(RUN_ID, PipelinePhase.FORECAST_BATCH_SUBMIT, null);
        verify(pipelineRunService, never()).degradeRun(anyLong(), notNull());
        verify(dynamicSchedulerService, never()).scheduleRetry(any(), any(), any());
        assertThat(queuedTail).hasSize(1);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("2 of 2 batches submitted");
    }

    @Test
    @DisplayName("the evening cycle schedules its own job for the retry")
    void eveningCycle_retriesItsOwnJob() {
        when(pipelineRunService.startRun(CycleType.EVENING)).thenReturn(run(CycleType.EVENING));
        when(scheduledBatchEvaluationService.submitForecastBatchForPipelineRun(
                eq(RUN_ID), argThat(s -> s instanceof EveningCandidateCollectionStrategy),
                eq(EveningEligibilityPolicy.INSTANCE), eq(true), notNull()))
                .thenReturn(abortedOutcome(coolOff(CoolOffReason.TIMEOUTS, Duration.ofMinutes(8))));
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run(CycleType.EVENING)));

        orchestrator.runEveningCycle();

        verify(dynamicSchedulerService).scheduleRetry(eq(ForecastCycleJobs.EVENING_JOB),
                eq(Instant.parse("2026-05-26T01:10:00Z")), notNull());
        assertThat(queuedTail).isEmpty();
    }

    // ── The retry fire's guards ──────────────────────────────────────────────────────────────

    private Runnable scheduledNightlyRetry() {
        stubNightlySubmit(abortedOutcome(coolOff(CoolOffReason.TIMEOUTS, Duration.ofMinutes(8))));
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run(CycleType.NIGHTLY)));
        orchestrator.runNightlyCycle();
        return capturedRetryBody(KEY, Instant.parse("2026-05-26T01:10:00Z"));
    }

    @Test
    @DisplayName("guard 1: a newer pipeline run started after the aborted one, so the retry is skipped")
    void guardNewerRun_skips() {
        Runnable body = scheduledNightlyRetry();
        when(pipelineRunService.anyRunStartedAfter(T0)).thenReturn(true);

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.RETRY, body);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Retry skipped — a newer pipeline run has started");
        verify(pipelineRunService, times(1)).startRun(CycleType.NIGHTLY);
    }

    @Test
    @DisplayName("guard 2: the job is no longer active, so the retry is skipped")
    void guardJobPaused_skips() {
        Runnable body = scheduledNightlyRetry();
        when(dynamicSchedulerService.isJobActive(KEY)).thenReturn(false);

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.RETRY, body);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Retry skipped — the job is no longer active");
        verify(pipelineRunService, times(1)).startRun(CycleType.NIGHTLY);
    }

    @Test
    @DisplayName("guard 3: Open-Meteo is cooling off again, so the retry is skipped and never chains")
    void guardCoolingOffAgain_skips() {
        Runnable body = scheduledNightlyRetry();
        when(dynamicSchedulerService.isJobActive(KEY)).thenReturn(true);
        when(scheduledBatchEvaluationService.currentOpenMeteoCoolOff())
                .thenReturn(Optional.of(coolOff(CoolOffReason.CONCURRENT, Duration.ofMinutes(20))));

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.RETRY, body);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Retry skipped — Open-Meteo is cooling off again");
        verify(pipelineRunService, times(1)).startRun(CycleType.NIGHTLY);
        verify(dynamicSchedulerService, times(1)).scheduleRetry(eq(KEY), eq(Instant.parse("2026-05-26T01:10:00Z")),
                notNull());
    }

    @Test
    @DisplayName("guard 4: another forecast cycle is due within the hour, so the retry is skipped")
    void guardOtherCycleDue_skips() {
        Runnable body = scheduledNightlyRetry();
        when(dynamicSchedulerService.isJobActive(KEY)).thenReturn(true);
        when(dynamicSchedulerService.otherCycleJobDueWithin(KEY, Duration.ofMinutes(60)))
                .thenReturn(Optional.of(ForecastCycleJobs.INTRADAY_JOB));

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.RETRY, body);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo(
                "Retry skipped — another forecast cycle (intraday_forecast_refresh) is due within an hour");
        verify(pipelineRunService, times(1)).startRun(CycleType.NIGHTLY);
    }

    @Test
    @DisplayName("no guard tripped: the retry fire runs the cycle again, as a fresh pipeline run whose own "
            + "abort could not retry")
    void noGuardTripped_runsTheCycle() {
        Runnable body = scheduledNightlyRetry();
        when(dynamicSchedulerService.isJobActive(KEY)).thenReturn(true);
        when(dynamicSchedulerService.otherCycleJobDueWithin(KEY, Duration.ofMinutes(60)))
                .thenReturn(Optional.empty());
        when(scheduledBatchEvaluationService.currentOpenMeteoCoolOff()).thenReturn(Optional.empty());
        when(scheduledBatchEvaluationService.submitForecastBatchForPipelineRun(
                eq(RUN_ID), eq(NightlyCandidateCollectionStrategy.INSTANCE),
                eq(NightlyEligibilityPolicy.INSTANCE), eq(false), notNull()))
                .thenReturn(cleanOutcome());
        queuedTail.clear();

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.RETRY, body);

        verify(pipelineRunService, times(2)).startRun(CycleType.NIGHTLY);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(queuedTail).hasSize(1);
    }

    @Test
    @DisplayName("the retry fire that runs and aborts again does not schedule a second retry")
    void retryRunAbortsAgain_noSecondRetry() {
        Runnable body = scheduledNightlyRetry();
        when(dynamicSchedulerService.isJobActive(KEY)).thenReturn(true);
        when(dynamicSchedulerService.otherCycleJobDueWithin(KEY, Duration.ofMinutes(60)))
                .thenReturn(Optional.empty());
        when(scheduledBatchEvaluationService.currentOpenMeteoCoolOff()).thenReturn(Optional.empty());

        fire(SchedulerFireTrigger.RETRY, body);

        verify(dynamicSchedulerService, times(1)).scheduleRetry(eq(KEY), eq(Instant.parse("2026-05-26T01:10:00Z")),
                notNull());
        assertThat(queuedTail).hasSize(1);
    }

    private Runnable scheduledEveningRetry(Instant abortAt, Duration coolOffLeft) {
        clock.set(abortAt);
        CoolOffState state = new CoolOffState(CoolOffReason.TIMEOUTS, abortAt.plus(coolOffLeft));
        PipelineRunEntity run = new PipelineRunEntity(CycleType.EVENING, abortAt);
        run.setId(RUN_ID);
        when(pipelineRunService.startRun(CycleType.EVENING)).thenReturn(run);
        when(scheduledBatchEvaluationService.submitForecastBatchForPipelineRun(
                eq(RUN_ID), argThat(s -> s instanceof EveningCandidateCollectionStrategy),
                eq(EveningEligibilityPolicy.INSTANCE), eq(true), notNull()))
                .thenReturn(abortedOutcome(state));
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run));
        orchestrator.runEveningCycle();
        ArgumentCaptor<Runnable> body = ArgumentCaptor.forClass(Runnable.class);
        verify(dynamicSchedulerService).scheduleRetry(eq(ForecastCycleJobs.EVENING_JOB),
                eq(abortAt.plus(coolOffLeft).plus(Duration.ofMinutes(2))), body.capture());
        when(dynamicSchedulerService.isJobActive(ForecastCycleJobs.EVENING_JOB)).thenReturn(true);
        return body.getValue();
    }

    @Test
    @DisplayName("guard 5: an evening retry that would fire after midnight UK is skipped")
    void guardEveningPastMidnight_skips() {
        Runnable body = scheduledEveningRetry(Instant.parse("2026-11-30T23:50:00Z"), Duration.ofMinutes(8));
        clock.set(Instant.parse("2026-12-01T00:00:30Z"));

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.RETRY, body);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo(
                "Retry skipped — it is past 23:59 UK time and the overnight cycle owns tomorrow");
        verify(pipelineRunService, times(1)).startRun(CycleType.EVENING);
    }

    @Test
    @DisplayName("guard 5: an evening retry that would fire after 23:59 the same night is skipped")
    void guardEveningAfterBedtime_skips() {
        Runnable body = scheduledEveningRetry(Instant.parse("2026-11-30T23:50:00Z"), Duration.ofMinutes(8));
        clock.set(Instant.parse("2026-11-30T23:59:30Z"));

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.RETRY, body);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        verify(pipelineRunService, times(1)).startRun(CycleType.EVENING);
    }

    @Test
    @DisplayName("guard 5 is read in UK time: 22:30 UTC in summer is 23:30 in London, so the evening retry runs")
    void guardEveningInUkTime_runsBeforeBedtime() {
        Runnable body = scheduledEveningRetry(Instant.parse("2026-07-01T22:20:00Z"), Duration.ofMinutes(8));
        clock.set(Instant.parse("2026-07-01T22:30:00Z"));
        when(scheduledBatchEvaluationService.submitForecastBatchForPipelineRun(
                eq(RUN_ID), argThat(s -> s instanceof EveningCandidateCollectionStrategy),
                eq(EveningEligibilityPolicy.INSTANCE), eq(true), notNull()))
                .thenReturn(cleanOutcome());
        queuedTail.clear();

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.RETRY, body);

        verify(pipelineRunService, times(2)).startRun(CycleType.EVENING);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
    }

    @Test
    @DisplayName("an intraday retry runs the intraday cycle again; guard 5 applies to the evening only")
    void intradayRetry_runsIntradayAgainAtAnyHour() {
        PipelineRunEntity run = new PipelineRunEntity(CycleType.INTRADAY, T0);
        run.setId(RUN_ID);
        when(pipelineRunService.startRun(CycleType.INTRADAY)).thenReturn(run);
        when(scheduledBatchEvaluationService.submitForecastBatchForPipelineRun(
                eq(RUN_ID), argThat(s -> s instanceof IntradayCandidateCollectionStrategy),
                eq(IntradayEligibilityPolicy.INSTANCE), eq(true), notNull()))
                .thenReturn(abortedOutcome(coolOff(CoolOffReason.TIMEOUTS, Duration.ofMinutes(8))));
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run));
        orchestrator.runIntradayCycle();
        Runnable body = capturedRetryBody(ForecastCycleJobs.INTRADAY_JOB, Instant.parse("2026-05-26T01:10:00Z"));
        when(dynamicSchedulerService.isJobActive(ForecastCycleJobs.INTRADAY_JOB)).thenReturn(true);
        clock.set(Instant.parse("2026-05-26T23:58:00Z"));
        when(scheduledBatchEvaluationService.submitForecastBatchForPipelineRun(
                eq(RUN_ID), argThat(s -> s instanceof IntradayCandidateCollectionStrategy),
                eq(IntradayEligibilityPolicy.INSTANCE), eq(true), notNull()))
                .thenReturn(cleanOutcome());
        queuedTail.clear();

        SchedulerFireOutcome.Report report = fire(SchedulerFireTrigger.RETRY, body);

        verify(pipelineRunService, times(2)).startRun(CycleType.INTRADAY);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
    }

    @Test
    @DisplayName("the retry body can be built and run only as a RETRY fire's work: it reads the trigger it is given")
    void retryBody_seesRetryTrigger() {
        Runnable body = scheduledNightlyRetry();
        when(dynamicSchedulerService.isJobActive(KEY)).thenReturn(true);
        AtomicReference<SchedulerFireTrigger> seen = new AtomicReference<>();
        when(scheduledBatchEvaluationService.submitForecastBatchForPipelineRun(
                eq(RUN_ID), eq(NightlyCandidateCollectionStrategy.INSTANCE),
                eq(NightlyEligibilityPolicy.INSTANCE), eq(false), notNull()))
                .thenAnswer(inv -> {
                    seen.set(SchedulerFireOutcome.currentTrigger());
                    return cleanOutcome();
                });

        fire(SchedulerFireTrigger.RETRY, body);

        assertThat(seen.get()).isEqualTo(SchedulerFireTrigger.RETRY);
    }

    /** A clock whose instant a test can move, to read the retry's guards at the moment it fires. */
    private static final class MutableClock extends Clock {

        private Instant now;

        MutableClock(Instant now) {
            this.now = now;
        }

        void set(Instant instant) {
            this.now = instant;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return Clock.fixed(now, zone);
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
