package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.PaidWork;
import com.gregochr.goldenhour.service.ForecastCycleJobs;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.Optional;
import java.util.function.Consumer;

/**
 * Lets a timetabled forecast cycle that finds the submission guard held wait for it, on behalf of
 * {@link CycleRetry}. The cycle is re-fired by one-shot every {@link #TRY_EVERY}, at most {@link #TRIES} times:
 * no thread is held and no pipeline run exists until it goes ahead or is dropped. A press of "Run now" and a
 * cool-off retry never wait.
 *
 * <p>The wait is only for a different holder: a run of the same cycle is never paid for twice. If one is
 * unfinished when the guard is found held, this fire is dropped at once. Before each try the wait also stops if
 * one is unfinished or has submitted since this fire, if the job is paused or switched off, or (evening) if the
 * UK day has ended. An unfinished run older than {@link PaidWork#STALE_AFTER} is taken to be stuck and ignored.
 *
 * <p>A try whose reads fail is made again. A wait the guard outlasts is dropped and the admins are told. Pausing
 * also drops the queued try itself, as it drops any queued retry. The wait is in memory: a restart loses it, and
 * the watchdog then reports the cycle as not started. Log lines go to the orchestrator's logger.
 */
final class CycleGuardWait {

    private static final Logger LOG =
            LoggerFactory.getLogger(PipelineOrchestrator.class);

    /** How long between tries. */
    static final Duration TRY_EVERY = Duration.ofMinutes(1);

    /** The most tries a wait makes before it gives up. */
    static final int TRIES = 10;

    private static final String HELD = "another forecast submission was still running";

    private static final ZoneId UK_ZONE = ZoneId.of("Europe/London");

    private static final DateTimeFormatter UTC_HH_MM = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneOffset.UTC);

    /** Bound while a cycle that waited goes ahead. */
    private static final ScopedValue<Boolean> RE_FIRE = ScopedValue.newInstance();

    private final PipelineRunService pipelineRunService;
    private final ForecastBatchRepository forecastBatchRepository;
    private final ScheduledBatchEvaluationService scheduledBatchEvaluationService;
    private final DynamicSchedulerService dynamicSchedulerService;
    private final AdminAlertService adminAlertService;
    private final Clock clock;
    private final Consumer<CycleType> rerun;

    /**
     * @param pipelineRunService              finds the cycle's unfinished runs and records a dropped one
     * @param forecastBatchRepository         says what has been submitted since the fire
     * @param scheduledBatchEvaluationService owns the submission guard
     * @param dynamicSchedulerService         arms the tries; {@code null} waits for nothing
     * @param adminAlertService               told when a wait gives up; {@code null} tells nobody
     * @param clock                           the orchestrator's clock
     * @param rerun                           runs a cycle of a type on the orchestrator itself
     */
    CycleGuardWait(PipelineRunService pipelineRunService, ForecastBatchRepository forecastBatchRepository,
            ScheduledBatchEvaluationService scheduledBatchEvaluationService,
            DynamicSchedulerService dynamicSchedulerService, AdminAlertService adminAlertService, Clock clock,
            Consumer<CycleType> rerun) {
        this.pipelineRunService = pipelineRunService;
        this.forecastBatchRepository = forecastBatchRepository;
        this.scheduledBatchEvaluationService = scheduledBatchEvaluationService;
        this.dynamicSchedulerService = dynamicSchedulerService;
        this.adminAlertService = adminAlertService;
        this.clock = clock;
        this.rerun = rerun;
    }

    /**
     * Asked before a cycle creates its run.
     *
     * @param cycleType the cycle about to run
     * @return {@code true} when the cycle has been put off, or dropped here, and the caller must do nothing more
     */
    boolean defers(CycleType cycleType) {
        if (!scheduledBatchEvaluationService.isForecastSubmissionRunning() || dynamicSchedulerService == null
                || !timetabled()) {
            return false;
        }
        String jobKey = ForecastCycleJobs.jobKeyOf(cycleType);
        if (!activeOrUnreadable(jobKey)) {
            return false;
        }
        Optional<Long> unfinished = unfinishedRun(cycleType);
        if (unfinished.isPresent()) {
            drop(cycleType, doneBy(unfinished.get()));
            return true;
        }
        Wait wait = new Wait(cycleType, jobKey, clock.instant(), ukToday());
        if (!arm(wait, 1)) {
            giveUp(wait, 0, HELD);
        }
        return true;
    }

    /**
     * Whether this thread is running a cycle that waited: such a fire is still the timetabled one, so it may
     * arm a cool-off retry like any other.
     *
     * @return {@code true} while a waiting cycle goes ahead
     */
    boolean isReFire() {
        return RE_FIRE.isBound();
    }

    private static boolean timetabled() {
        SchedulerFireTrigger trigger = SchedulerFireOutcome.currentTrigger();
        return trigger == SchedulerFireTrigger.SCHEDULED || trigger == SchedulerFireTrigger.CATCH_UP;
    }

    /** An unreadable job counts as active: waiting ends in an email, going on would be dropped without one. */
    private boolean activeOrUnreadable(String jobKey) {
        try {
            return dynamicSchedulerService.readJobActive(jobKey);
        } catch (RuntimeException e) {
            LOG.warn("Could not read the status of job '{}', waiting as if it were active", jobKey, e);
            return true;
        }
    }

    private Optional<Long> unfinishedRun(CycleType cycleType) {
        Instant stale = clock.instant().minus(PaidWork.STALE_AFTER);
        return pipelineRunService.findRunning().stream()
                .filter(run -> run.getCycleType() == cycleType && run.getTriggerTime().isAfter(stale))
                .map(PipelineRunEntity::getId)
                .findFirst();
    }

    /** A run of the cycle that submitted since the fire: it has ended or not, and the work is paid for. */
    private Optional<Long> submittedSince(CycleType cycleType, Instant since) {
        return forecastBatchRepository.findTop20ByOrderBySubmittedAtDesc().stream()
                .filter(batch -> batch.getBatchType() == BatchType.FORECAST && batch.getPipelineRunId() != null
                        && !batch.getSubmittedAt().isBefore(since))
                .map(batch -> batch.getPipelineRunId())
                .filter(id -> pipelineRunService.findById(id)
                        .filter(run -> run.getCycleType() == cycleType).isPresent())
                .findFirst();
    }

    private static String doneBy(Long runId) {
        return "pipeline run " + runId + " of this cycle has done or is doing the work";
    }

    /**
     * Records a fire that will not submit, without asking to, so that a guard freed meanwhile cannot make it pay.
     * The FAILED run keeps the watchdog quiet, as for any dropped fire.
     */
    private void drop(CycleType cycleType, String reason) {
        SchedulerFireOutcome.linkPipelineRun(pipelineRunService
                .recordFailedRun(cycleType, "Forecast batch submission dropped — " + reason).getId());
        SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Dropped — " + reason);
    }

    /** Drops a wait that cannot be carried on, and tells the admins what stopped it. */
    private void giveUp(Wait wait, int tries, String why) {
        String reason = why + " after " + tries + " tries over "
                + Duration.between(wait.since(), clock.instant()).toMinutes() + " minutes"
                + (tries < TRIES ? ", and no further try could be scheduled" : "");
        String record = "Its pipeline run is FAILED";
        try {
            drop(wait.cycleType(), reason);
        } catch (RuntimeException e) {
            LOG.warn("{}: could not record the dropped fire: {}", wait.cycleType(), e.getMessage());
            record = "No pipeline run could be recorded for it";
        }
        if (adminAlertService != null) {
            adminAlertService.sendCycleNotSubmittedAlert(wait.jobKey(), "The " + wait.cycleType()
                    + " forecast cycle (" + wait.jobKey() + ") did not submit: " + reason
                    + ". " + record + " and this fire will not be tried again.");
        }
    }

    private boolean arm(Wait wait, int attempt) {
        Instant at = clock.instant().plus(TRY_EVERY);
        try {
            dynamicSchedulerService.scheduleRetry(wait.jobKey(), at, () -> tryAgain(wait, attempt));
        } catch (RuntimeException e) {
            LOG.warn("{}: could not schedule another try for the submission guard: {}", wait.cycleType(),
                    e.getMessage());
            return false;
        }
        String when = "try " + attempt + " of " + TRIES + " at " + UTC_HH_MM.format(at) + " UTC";
        LOG.info("{}: the submission guard is held, waiting — {}", wait.cycleType(), when);
        SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Waiting for the submission guard — " + when);
        return true;
    }

    private void tryAgain(Wait wait, int attempt) {
        String stop;
        boolean held;
        try {
            stop = stopReason(wait);
            held = scheduledBatchEvaluationService.isForecastSubmissionRunning();
        } catch (RuntimeException e) {
            LOG.warn("{}: try {} could not check whether to submit", wait.cycleType(), attempt, e);
            carryOn(wait, attempt, "it could not be checked whether it was safe to submit");
            return;
        }
        if (stop != null) {
            LOG.info("{}: stopped waiting for the submission guard: {}", wait.cycleType(), stop);
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Stopped waiting — " + stop);
        } else if (held) {
            carryOn(wait, attempt, HELD);
        } else {
            // The guard can be taken before the cycle claims it: that is a dropped submission like any other.
            ScopedValue.where(RE_FIRE, Boolean.TRUE).run(() -> rerun.accept(wait.cycleType()));
        }
    }

    private void carryOn(Wait wait, int attempt, String why) {
        if (attempt >= TRIES || !arm(wait, attempt + 1)) {
            giveUp(wait, attempt, why);
        }
    }

    private String stopReason(Wait wait) {
        if (!dynamicSchedulerService.readJobActive(wait.jobKey())) {
            return "the job is paused or switched off";
        }
        if (wait.cycleType() == CycleType.EVENING && !ukToday().equals(wait.ukDay())) {
            return "it is past 23:59 UK time and the overnight cycle owns tomorrow";
        }
        return unfinishedRun(wait.cycleType())
                .or(() -> submittedSince(wait.cycleType(), wait.since()))
                .map(CycleGuardWait::doneBy)
                .orElse(null);
    }

    private LocalDate ukToday() {
        return clock.instant().atZone(UK_ZONE).toLocalDate();
    }

    /** One wait: its cycle, job, the time of the fire that began it and that time's UK day. */
    private record Wait(CycleType cycleType, String jobKey, Instant since, LocalDate ukDay) {
    }
}
