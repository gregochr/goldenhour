package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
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
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;

/**
 * Lets a timetabled forecast cycle that finds the submission guard held wait for it, on behalf of
 * {@link CycleRetry}. The cycle is re-fired by one-shot every {@link #TRY_EVERY}, at most {@link #TRIES} times:
 * no thread is held and no pipeline run exists until it goes ahead. A press of "Run now" and a cool-off retry
 * never wait. Before each try the wait stops if the job is paused or switched off, if another fire of the same
 * cycle has started or begun waiting, or (evening) if the UK day has ended. Pausing also drops the queued
 * try itself, as it drops any queued retry. The wait is in memory: a restart loses it, and the watchdog then
 * reports the cycle as not started. Log lines go to the orchestrator's logger.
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

    private final ScheduledBatchEvaluationService scheduledBatchEvaluationService;
    private final DynamicSchedulerService dynamicSchedulerService;
    private final AdminAlertService adminAlertService;
    private final Clock clock;
    private final Consumer<CycleType> rerun;

    /** Per cycle type, counts the fires that have gone ahead or begun waiting: a newer one ends a wait. */
    private final Map<CycleType, AtomicLong> fires = new EnumMap<>(CycleType.class);

    /**
     * @param scheduledBatchEvaluationService owns the submission guard
     * @param dynamicSchedulerService         arms the tries; {@code null} waits for nothing
     * @param adminAlertService               told when the tries run out; {@code null} tells nobody
     * @param clock                           the orchestrator's clock
     * @param rerun                           runs a cycle of a type on the orchestrator itself
     */
    CycleGuardWait(ScheduledBatchEvaluationService scheduledBatchEvaluationService,
            DynamicSchedulerService dynamicSchedulerService, AdminAlertService adminAlertService, Clock clock,
            Consumer<CycleType> rerun) {
        this.scheduledBatchEvaluationService = scheduledBatchEvaluationService;
        this.dynamicSchedulerService = dynamicSchedulerService;
        this.adminAlertService = adminAlertService;
        this.clock = clock;
        this.rerun = rerun;
        for (CycleType type : CycleType.values()) {
            fires.put(type, new AtomicLong());
        }
    }

    /**
     * Asked before a cycle creates its run.
     *
     * @param cycleType the cycle about to run
     * @return {@code true} when the cycle has been put off and the caller must do nothing more
     */
    boolean defers(CycleType cycleType) {
        if (isReFire()) {
            return false;
        }
        if (!scheduledBatchEvaluationService.isForecastSubmissionRunning()) {
            fires.get(cycleType).incrementAndGet();
            return false;
        }
        if (dynamicSchedulerService == null || !timetabled()) {
            return false;
        }
        String jobKey = ForecastCycleJobs.jobKeyOf(cycleType);
        if (!dynamicSchedulerService.isJobActive(jobKey)) {
            return false;
        }
        Wait wait = new Wait(cycleType, jobKey, fires.get(cycleType).incrementAndGet(), ukToday());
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
        if (!held) {
            fires.get(wait.cycleType()).incrementAndGet();
        }
        // The guard can be taken between this check and the cycle's own claim: the submission is then
        // dropped, as any dropped submission is.
        ScopedValue.where(RE_FIRE, new ReFire(held)).run(() -> rerun.accept(wait.cycleType()));
    }

    private String stopReason(Wait wait) {
        if (!dynamicSchedulerService.isJobActive(wait.jobKey())) {
            return "the job is paused or switched off";
        }
        if (fires.get(wait.cycleType()).get() != wait.fire()) {
            return "another " + wait.cycleType() + " cycle has started";
        }
        if (wait.cycleType() == CycleType.EVENING && !ukToday().equals(wait.ukDay())) {
            return "it is past 23:59 UK time and the overnight cycle owns tomorrow";
        }
        return null;
    }

    private LocalDate ukToday() {
        return clock.instant().atZone(UK_ZONE).toLocalDate();
    }

    /** One wait: its cycle, the job its fires are logged against, its place in the count and its UK day. */
    private record Wait(CycleType cycleType, String jobKey, long fire, LocalDate ukDay) {
    }

    /** The kind of re-fire a waiting cycle goes ahead as. */
    private record ReFire(boolean guardStillHeld) {
    }
}
