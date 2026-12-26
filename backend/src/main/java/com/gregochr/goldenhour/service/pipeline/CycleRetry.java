package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelinePhase;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.ForecastCycleJobs;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import com.gregochr.goldenhour.service.batch.BatchRetryService;
import com.gregochr.goldenhour.service.batch.RetrySelection;
import com.gregochr.goldenhour.service.batch.RetrySubmitResult;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import com.gregochr.goldenhour.service.batch.WeatherPrefetchReport;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Optional;
import java.util.function.Consumer;

/**
 * Decides, for {@link PipelineOrchestrator}, whether an aborted or failed forecast cycle is tried again,
 * and runs that try. There are two: a whole cycle whose weather pre-fetch aborted into a short Open-Meteo
 * cool-off is armed to run once more, and a cycle's failed requests are re-submitted once in the
 * {@code RETRY_FAILED} phase, whose rows this class writes. The other phases, and starting and failing a
 * run, are the orchestrator's; COMPLETED and DEGRADED are {@link CycleFinisher}'s. A cycle put off because
 * another submission holds the guard is {@link CycleGuardWait}'s, which this class owns. Log lines go to the
 * orchestrator's logger.
 *
 * <p><b>Nothing is paid for twice.</b> A cycle retry is armed only by an abort, never by a fire that is
 * itself a retry, and when it fires it checks its guards before it runs. The request retry submits through
 * {@link BatchRetryService#submitRetry}, which does nothing when the run already has a retry batch.
 */
final class CycleRetry {

    private static final Logger LOG =
            LoggerFactory.getLogger(PipelineOrchestrator.class);

    /**
     * The least budget a retry batch is worth submitting with. A retry of a nightly cycle
     * typically lands within minutes; with less than this left it could not be awaited, and a
     * batch submitted only to be abandoned would fail an otherwise good run on the timeout.
     */
    static final Duration MIN_RETRY_BUDGET = Duration.ofMinutes(10);

    /**
     * The longest cool-off still worth waiting out: a cycle cut short by an Open-Meteo pause with no more than
     * this left is re-run once after the pause. A longer pause (the daily limit, say) would outlive the cycle's
     * usefulness and clash with the next cycle.
     */
    static final Duration RETRY_MAX_COOL_OFF = Duration.ofMinutes(15);

    /** How long after the cool-off ends the retry fires, so the first request is not made into the last second. */
    static final Duration RETRY_AFTER_COOL_OFF = Duration.ofMinutes(2);

    /** A retry is skipped when another forecast cycle is due to fire within this long of it. */
    static final Duration RETRY_CYCLE_CLASH_WINDOW = Duration.ofMinutes(60);

    /** The latest UK wall-clock time an evening retry may still start. */
    private static final LocalTime RETRY_LATEST_UK = LocalTime.of(23, 59);

    private static final ZoneId UK_ZONE = ZoneId.of("Europe/London");

    private static final DateTimeFormatter UTC_HH_MM = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneOffset.UTC);

    private final PipelineRunService pipelineRunService;
    private final ForecastBatchRepository forecastBatchRepository;
    private final BatchRetryService batchRetryService;
    private final ScheduledBatchEvaluationService scheduledBatchEvaluationService;
    private final DynamicSchedulerService dynamicSchedulerService;
    private final Clock clock;
    private final CycleBatchWaiter batchWaiter;
    private final Consumer<CycleType> rerun;
    private final CycleGuardWait guardWait;

    /**
     * @param pipelineRunService              run lookups and the retry's phase rows
     * @param forecastBatchRepository         says whether a retry batch already exists
     * @param batchRetryService               selects and re-submits failed requests
     * @param scheduledBatchEvaluationService reads the Open-Meteo cool-off in force
     * @param dynamicSchedulerService         arms the cycle retry; {@code null} arms none
     * @param adminAlertService               told when a wait for the submission guard runs out
     * @param clock                           the orchestrator's clock
     * @param batchWaiter                     waits for the retry batch
     * @param rerun                           runs a cycle of a type on the orchestrator itself
     */
    CycleRetry(PipelineRunService pipelineRunService, ForecastBatchRepository forecastBatchRepository,
            BatchRetryService batchRetryService, ScheduledBatchEvaluationService scheduledBatchEvaluationService,
            DynamicSchedulerService dynamicSchedulerService, AdminAlertService adminAlertService, Clock clock,
            CycleBatchWaiter batchWaiter, Consumer<CycleType> rerun) {
        this.pipelineRunService = pipelineRunService;
        this.forecastBatchRepository = forecastBatchRepository;
        this.batchRetryService = batchRetryService;
        this.scheduledBatchEvaluationService = scheduledBatchEvaluationService;
        this.dynamicSchedulerService = dynamicSchedulerService;
        this.clock = clock;
        this.batchWaiter = batchWaiter;
        this.rerun = rerun;
        this.guardWait = new CycleGuardWait(pipelineRunService, forecastBatchRepository,
                scheduledBatchEvaluationService, dynamicSchedulerService, adminAlertService, clock, rerun);
    }

    /**
     * See {@link CycleGuardWait#defers}.
     *
     * @param cycleType the cycle about to run
     * @return {@code true} when the cycle has been put off
     */
    boolean defersForGuard(CycleType cycleType) {
        return guardWait.defers(cycleType);
    }

    /**
     * See {@link CycleGuardWait#alertIfGivenUp}.
     *
     * @param cycleType the cycle whose submission was dropped
     */
    void dropped(CycleType cycleType) {
        guardWait.alertIfGivenUp(cycleType);
    }

    /**
     * The text recorded for an aborted pre-fetch. The retry clause comes before any " (" because the admin
     * alert's subject is cut there.
     *
     * @param abort   the aborted pre-fetch's report
     * @param retryAt when the retry fires, or {@code null}
     * @return the detail
     */
    static String abortDetail(WeatherPrefetchReport abort, Instant retryAt) {
        OpenMeteoClient.CoolOffState coolOff = abort.coolOffAtAbort();
        StringBuilder text = new StringBuilder("Weather pre-fetch aborted");
        if (retryAt != null) {
            text.append(", retry at ").append(UTC_HH_MM.format(retryAt)).append(" UTC");
        }
        text.append(" — ").append(abort.abortReason());
        if (coolOff != null) {
            text.append(" (Open-Meteo cooling off until ").append(UTC_HH_MM.format(coolOff.until()))
                    .append(" UTC (").append(coolOff.reason().label()).append("))");
        }
        return text.toString();
    }

    /**
     * Schedules the one-shot re-run of this cycle when the cool-off that aborted it is short, unless this fire
     * is itself a retry.
     *
     * @param runId     the aborted run
     * @param cycleType its cycle type
     * @param coolOff   the cool-off in force at the abort, or {@code null}
     * @return when the retry fires, or {@code null} when none was scheduled (no short cool-off, a retry fire, no
     *         scheduler, or the scheduler refused)
     */
    Instant scheduleCycleRetry(Long runId, CycleType cycleType, OpenMeteoClient.CoolOffState coolOff) {
        if (coolOff == null || dynamicSchedulerService == null
                || SchedulerFireOutcome.currentTrigger() == SchedulerFireTrigger.RETRY && !guardWait.isReFire()
                || coolOff.reason() == OpenMeteoClient.CoolOffReason.DAILY_LIMIT) {
            return null;
        }
        Instant now = clock.instant();
        if (Duration.between(now, coolOff.until()).compareTo(RETRY_MAX_COOL_OFF) > 0) {
            return null;
        }
        String jobKey = ForecastCycleJobs.jobKeyOf(cycleType);
        Instant retryAt = coolOff.until().plus(RETRY_AFTER_COOL_OFF);
        Instant abortedAt = pipelineRunService.findById(runId).map(PipelineRunEntity::getTriggerTime).orElse(now);
        boolean pressed = SchedulerFireOutcome.currentTrigger() == SchedulerFireTrigger.MANUAL;
        try {
            dynamicSchedulerService.scheduleRetry(jobKey, retryAt,
                    () -> runCycleRetry(jobKey, cycleType, abortedAt, pressed));
            LOG.info("Pipeline run {} ({}): retry scheduled for {} UTC", runId, cycleType,
                    UTC_HH_MM.format(retryAt));
            return retryAt;
        } catch (RuntimeException e) {
            LOG.warn("Pipeline run {} ({}): could not schedule the retry, running the tail as usual: {}", runId,
                    cycleType, e.getMessage());
            return null;
        }
    }

    /** The body of the one-shot retry fire: the guards, then the same cycle again, or a reported skip. */
    private void runCycleRetry(String jobKey, CycleType cycleType, Instant abortedAt, boolean pressed) {
        String skip = retrySkipReason(jobKey, cycleType, abortedAt, pressed);
        if (skip != null) {
            LOG.info("Retry of {} skipped: {}", cycleType, skip);
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Retry skipped — " + skip);
            return;
        }
        rerun.accept(cycleType);
    }

    /** The first retry guard that trips, as words for the fire summary, or {@code null} when none does. */
    private String retrySkipReason(String jobKey, CycleType cycleType, Instant abortedAt, boolean pressed) {
        if (pipelineRunService.anyRunStartedAfter(abortedAt)) {
            return "a newer pipeline run has started";
        }
        if (pressed && forecastBatchSubmittedSince(abortedAt)) {
            return "a forecast batch has been submitted since the abort";
        }
        if (!dynamicSchedulerService.isJobActive(jobKey)) {
            return "the job is no longer active";
        }
        if (scheduledBatchEvaluationService.currentOpenMeteoCoolOff().isPresent()) {
            return "Open-Meteo is cooling off again";
        }
        Optional<String> clash = dynamicSchedulerService.otherCycleJobDueWithin(jobKey, RETRY_CYCLE_CLASH_WINDOW);
        if (clash.isPresent()) {
            return "another forecast cycle (" + clash.get() + ") is due within an hour";
        }
        if (cycleType == CycleType.EVENING) {
            Instant now = clock.instant();
            boolean pastMidnight = !now.atZone(UK_ZONE).toLocalDate().equals(abortedAt.atZone(UK_ZONE).toLocalDate());
            boolean pastBedtime = now.atZone(UK_ZONE).toLocalTime().isAfter(RETRY_LATEST_UK);
            if (pastMidnight || pastBedtime) {
                return "it is past 23:59 UK time and the overnight cycle owns tomorrow";
            }
        }
        return null;
    }

    /** A batch button makes no pipeline run, so a retry that "Run now" armed also looks for its batch. */
    private boolean forecastBatchSubmittedSince(Instant since) {
        return forecastBatchRepository.findTop20ByOrderBySubmittedAtDesc().stream()
                .anyMatch(b -> b.getBatchType() == BatchType.FORECAST && b.getSubmittedAt().isAfter(since));
    }

    /**
     * The conditional RETRY_FAILED phase: after the precursor batches are terminal,
     * re-submit the cycle's genuinely-failed forecast requests (parse failures / API
     * errors) once, capped, and wait for the recovered results to land.
     *
     * <ul>
     *   <li><b>NONE</b> (no failures): on a fresh run records no phase at all (keeps
     *       the timeline clean for the common clean cycle); on a resume records the
     *       no-op detail to close the already-started phase row.</li>
     *   <li><b>SYSTEMATIC</b> (over cap): records the phase with a "not retried —
     *       systematic failure" detail. Not retried — re-submitting en masse would be
     *       expensive and useless.</li>
     *   <li><b>RETRY</b> (within cap): submits one retry batch tagged with this cycle
     *       (idempotent — skipped if a retry batch already exists from a pre-restart
     *       attempt), waits for it to reach terminal status (sharing the safety
     *       timeout; recovered results merge into the cache via the normal polling
     *       path before the batch is terminal), then records the recovery summary.</li>
     * </ul>
     *
     * @param runId    pipeline run id
     * @param resuming {@code true} when re-entering an already-started RETRY_FAILED
     *                 phase after a restart (do not re-start the phase row)
     * @param budget   the cycle type's wait budget
     */
    void retryFailedPhase(Long runId, boolean resuming, Duration budget) {
        RetrySelection selection = batchRetryService.selectFailures(runId);

        if (selection.decision() == RetrySelection.Decision.NONE && !resuming) {
            return;
        }
        if (!resuming) {
            pipelineRunService.startPhase(runId, PipelinePhase.RETRY_FAILED);
        }

        switch (selection.decision()) {
            case NONE -> pipelineRunService.completePhase(runId, PipelinePhase.RETRY_FAILED,
                    "0 failed, nothing to retry");
            case SYSTEMATIC -> pipelineRunService.completePhase(runId, PipelinePhase.RETRY_FAILED,
                    selection.failureCount() + " failed — exceeds cap " + selection.cap()
                            + ", NOT retried (systematic failure — investigate)");
            case RETRY -> {
                Duration remaining = batchWaiter.remainingBudget(runId, budget);
                // Only a retry batch that already exists (a restart after submitRetry created it)
                // is exempt from the cutoff: it is paid for, and waiting on it is all that is left.
                // A resume that restarted BEFORE the batch was created submits a new one, so it
                // must observe the cutoff exactly as a first entry does.
                boolean retryAlreadySubmitted = resuming
                        && !forecastBatchRepository.findByPipelineRunIdAndRetryTrue(runId).isEmpty();
                if (!retryAlreadySubmitted && remaining.compareTo(MIN_RETRY_BUDGET) < 0) {
                    // WAIT used (nearly) all of the cycle's one budget. A retry batch submitted now
                    // could not be awaited and would fail the whole run on the timeout, discarding
                    // a cycle whose original batches all landed. Skip it instead, as the
                    // SYSTEMATIC case does: the run proceeds to BRIEFING with the locations that
                    // failed left failed.
                    String detail = selection.failureCount() + " failed — NOT retried: only "
                            + Math.max(0, remaining.toMinutes()) + " min of the "
                            + budget.toMinutes() + " min cycle budget left (minimum "
                            + MIN_RETRY_BUDGET.toMinutes() + ")";
                    LOG.info("Pipeline run {}: RETRY_FAILED — {}", runId, detail);
                    pipelineRunService.completePhase(runId, PipelinePhase.RETRY_FAILED, detail);
                    return;
                }
                RetrySubmitResult retryResult;
                try {
                    retryResult = batchRetryService.submitRetry(runId, selection);
                } catch (RuntimeException e) {
                    // The retry's evidence for this cycle may be incomplete (a retry-triage
                    // disposition could not be written): fail the phase and rethrow so
                    // waitAndBriefPhase fails the run BEFORE its tail settle. The cycle stays
                    // unclaimed and the sweep settles it later, RESETS_ONLY.
                    pipelineRunService.failPhase(runId, PipelinePhase.RETRY_FAILED,
                            "retry could not be completed: " + e.getMessage());
                    throw e;
                }
                batchWaiter.awaitBatchSet(runId, budget);
                if (retryResult.submissionFailed()) {
                    // A real, reconstructed retry batch never reached Anthropic — this is not
                    // "some failures stayed failed" (summariseRecovery's ordinary shape), it is
                    // an infrastructure failure of the retry attempt itself, so the phase is
                    // FAILED rather than completed with a recovery summary. finishRun reads this
                    // back, alongside FORECAST_BATCH_SUBMIT, to decide DEGRADED.
                    String reason = "retry batch submission failed ("
                            + retryResult.taskCount() + " requests)";
                    LOG.error("Pipeline run {}: RETRY_FAILED — {}", runId, reason);
                    pipelineRunService.failPhase(runId, PipelinePhase.RETRY_FAILED, reason);
                } else {
                    String detail = batchRetryService.summariseRecovery(
                            runId, selection.failureCount());
                    pipelineRunService.completePhase(runId, PipelinePhase.RETRY_FAILED, detail);
                    LOG.info("Pipeline run {}: RETRY_FAILED — {}", runId, detail);
                }
            }
            default -> throw new IllegalStateException(
                    "Unhandled retry decision: " + selection.decision());
        }
    }
}
