package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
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
import java.util.EnumMap;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;

/**
 * Lets a timetabled forecast cycle that finds the submission guard held wait for it, on behalf of
 * {@link CycleRetry}. The cycle is re-fired by one-shot every {@link #TRY_EVERY}, at most {@link #TRIES} times:
 * no thread is held and no pipeline run exists until it goes ahead. A press of "Run now" and a cool-off retry
 * never wait. The wait is only for a different holder: a run of the same cycle is never paid for twice. If one is
 * unfinished when the guard is found held, this fire is dropped at once; before each try the wait also stops if
 * one is unfinished or has submitted since this fire, if the job is paused or switched off, if a newer wait for
 * the cycle has begun, or (evening) if the UK day has ended. Pausing also drops the queued try itself, as it
 * drops any queued retry. The wait is in memory: a restart loses it, and the watchdog then reports the cycle as
 * not started. Log lines go to the orchestrator's logger.
 */
final class CycleGuardWait {

    private static final Logger LOG =
            LoggerFactory.getLogger(PipelineOrchestrator.class);

    /** How long between tries. */
    static final Duration TRY_EVERY = Duration.ofMinutes(1);

    /** The last try runs the cycle whether or not the guard is free. */
    static final int TRIES = 10;

    private static final ZoneId UK_ZONE = ZoneId.of("Europe/London");

    private static final DateTimeFormatter UTC_HH_MM = DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneOffset.UTC);

    /** Bound while a waiting cycle goes ahead; says whether it does so with the guard still held. */
    private static final ScopedValue<ReFire> RE_FIRE = ScopedValue.newInstance();

    private final PipelineRunService pipelineRunService;
    private final ForecastBatchRepository forecastBatchRepository;
    private final ScheduledBatchEvaluationService scheduledBatchEvaluationService;
    private final DynamicSchedulerService dynamicSchedulerService;
    private final AdminAlertService adminAlertService;
    private final Clock clock;
    private final Consumer<CycleType> rerun;

    /** Per cycle type, counts the waits begun: a newer one ends an older one. */
    private final Map<CycleType, AtomicLong> waits = new EnumMap<>(CycleType.class);

    /**
     * @param pipelineRunService              finds the cycle's unfinished runs and records a dropped one
     * @param forecastBatchRepository         says what has been submitted since the fire
     * @param scheduledBatchEvaluationService owns the submission guard
     * @param dynamicSchedulerService         arms the tries; {@code null} waits for nothing
     * @param adminAlertService               told when the tries run out; {@code null} tells nobody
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
        for (CycleType type : CycleType.values()) {
            waits.put(type, new AtomicLong());
        }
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
        if (!dynamicSchedulerService.isJobActive(jobKey)) {
            return false;
        }
        Optional<Long> unfinished = unfinishedRun(cycleType);
        if (unfinished.isPresent()) {
            dropFor(cycleType, unfinished.get());
            return true;
        }
        Wait wait = new Wait(cycleType, jobKey, waits.get(cycleType).incrementAndGet(), clock.instant(),
                ukToday());
        return arm(wait, 1);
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

    /**
     * Asked when a cycle's submission was dropped: tells the admins when it was a wait that ran out.
     *
     * @param cycleType the dropped cycle
     */
    void alertIfGivenUp(CycleType cycleType) {
        if (adminAlertService != null && RE_FIRE.isBound() && RE_FIRE.get().guardStillHeld()) {
            String jobKey = ForecastCycleJobs.jobKeyOf(cycleType);
            adminAlertService.sendCycleNotSubmittedAlert(jobKey, "The " + cycleType + " forecast cycle ("
                    + jobKey + ") did not submit: another forecast submission was still running after "
                    + TRIES + " tries, one every " + TRY_EVERY.toMinutes() + " minute. Its pipeline run is "
                    + "FAILED and nothing else will try it again.");
        }
    }

    private Optional<Long> unfinishedRun(CycleType cycleType) {
        return pipelineRunService.findRunning().stream()
                .filter(run -> run.getCycleType() == cycleType)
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

    /**
     * Drops a fire whose cycle already has a run doing the work, without asking to submit, so that a guard freed
     * meanwhile cannot make it pay again. The FAILED run records it, as for any dropped fire, and keeps the
     * watchdog quiet.
     */
    private void dropFor(CycleType cycleType, Long workingRun) {
        PipelineRunEntity run = pipelineRunService.startRun(cycleType);
        SchedulerFireOutcome.linkPipelineRun(run.getId());
        String reason = "pipeline run " + workingRun + " of this cycle is doing the work";
        pipelineRunService.failRun(run.getId(), "Forecast batch submission dropped — " + reason);
        SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Dropped — " + reason);
    }

    private static boolean timetabled() {
        SchedulerFireTrigger trigger = SchedulerFireOutcome.currentTrigger();
        return trigger == SchedulerFireTrigger.SCHEDULED || trigger == SchedulerFireTrigger.CATCH_UP;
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
        String stop = stopReason(wait);
        if (stop != null) {
            LOG.info("{}: stopped waiting for the submission guard: {}", wait.cycleType(), stop);
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Stopped waiting — " + stop);
            return;
        }
        boolean held = scheduledBatchEvaluationService.isForecastSubmissionRunning();
        if (held && attempt < TRIES && arm(wait, attempt + 1)) {
            return;
        }
        // The guard can be taken between this check and the cycle's own claim: the submission is then
        // dropped, as any dropped submission is.
        ScopedValue.where(RE_FIRE, new ReFire(held)).run(() -> rerun.accept(wait.cycleType()));
    }

    private String stopReason(Wait wait) {
        if (!dynamicSchedulerService.isJobActive(wait.jobKey())) {
            return "the job is paused or switched off";
        }
        if (waits.get(wait.cycleType()).get() != wait.number()) {
            return "a newer wait for this cycle has begun";
        }
        if (wait.cycleType() == CycleType.EVENING && !ukToday().equals(wait.ukDay())) {
            return "it is past 23:59 UK time and the overnight cycle owns tomorrow";
        }
        return unfinishedRun(wait.cycleType())
                .or(() -> submittedSince(wait.cycleType(), wait.since()))
                .map(id -> "pipeline run " + id + " of this cycle is doing the work")
                .orElse(null);
    }

    private LocalDate ukToday() {
        return clock.instant().atZone(UK_ZONE).toLocalDate();
    }

    /** One wait: its cycle, job, place in the count, the time of the fire that began it and its UK day. */
    private record Wait(CycleType cycleType, String jobKey, long number, Instant since, LocalDate ukDay) {
    }

    /** The kind of re-fire a waiting cycle goes ahead as. */
    private record ReFire(boolean guardStillHeld) {
    }
}
