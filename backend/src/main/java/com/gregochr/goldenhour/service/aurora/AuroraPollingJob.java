package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.OpenMeteoSource;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Scheduled job that polls NOAA SWPC and drives the aurora alert lifecycle.
 *
 * <p>Runs on the {@code aurora_polling} scheduler row's fixed delay (5 minutes). Each poll is one of
 * two kinds, chosen by whether tonight's dark window (nautical dusk to nautical dawn at Durham) has
 * opened yet, and each evaluates the state machine at most once:
 * <ol>
 *   <li><b>Daylight</b>: the forecast for tonight, a heads-up
 *       ({@link AuroraOrchestrator#runForecastLookahead}) — except that the first daylight poll after
 *       a night that ended while an alert was held for its reading makes the CLEAR that night
 *       deferred instead.</li>
 *   <li><b>Dark</b>: the higher of the forecast for the rest of tonight and the conditions now, over
 *       one NOAA snapshot ({@link AuroraOrchestrator#runNightPoll}). It raises, escalates or clears
 *       the alert, and never drops below the forecast, so a heads-up survives the evening.</li>
 * </ol>
 *
 * <p>The job reads its clock once per poll. That one instant decides which night "tonight" is,
 * whether it has started, and how much of it is left, so those can never be answered at different
 * moments.
 */
@Component
public class AuroraPollingJob {

    private static final Logger LOG = LoggerFactory.getLogger(AuroraPollingJob.class);

    private static final ZoneId UTC = ZoneId.of("UTC");

    private final AuroraOrchestrator orchestrator;
    private final AuroraProperties properties;
    private final AuroraNightWindows nightWindows;
    private final DynamicSchedulerService dynamicSchedulerService;
    private final Clock clock;

    /**
     * True while a cycle is running, whichever route started it: the {@code aurora_polling} schedule
     * and the Scheduler screen's Run Now (both {@link #poll()}), or the admin
     * {@code POST /api/aurora/admin/run} ({@link #runCycleIfIdle()}).
     *
     * <p>{@link AuroraStateCache#evaluate} is a read-check-write that assumes one writer. Two
     * overlapping cycles both find it IDLE and both pay for a Claude call. Cycles could overlap: the
     * admin route reached the state machine from a request thread whenever it was called, and the
     * scheduler itself can start a poll while one is running — Run Now starts one at once, and
     * saving a new schedule for an active job (the Scheduler screen's Save) or resuming it re-arms
     * the job with an immediate first run, while re-arming cancels the old schedule without
     * interrupting the cycle it is running. A refusal is a skip for the schedule (the next poll is
     * five minutes away) and a 409 for the admin route.
     *
     * <p>An {@link AtomicBoolean} rather than a lock because nothing about a cycle belongs to a
     * thread: unlike a {@code ReentrantLock}, a second attempt from the thread already running a
     * cycle is refused like any other.
     */
    private final AtomicBoolean cycleRunning = new AtomicBoolean(false);

    /**
     * Constructs the polling job.
     *
     * @param orchestrator            aurora orchestrator (NOAA → AlertLevel → score)
     * @param properties              aurora configuration
     * @param nightWindows            the dark window of the current or next night
     * @param dynamicSchedulerService the dynamic scheduler for job registration
     * @param clock                   the clock each poll reads its one instant from
     */
    public AuroraPollingJob(AuroraOrchestrator orchestrator,
            AuroraProperties properties,
            AuroraNightWindows nightWindows,
            DynamicSchedulerService dynamicSchedulerService,
            Clock clock) {
        this.orchestrator = orchestrator;
        this.properties = properties;
        this.nightWindows = nightWindows;
        this.dynamicSchedulerService = dynamicSchedulerService;
        this.clock = clock;
    }

    /**
     * Registers the aurora polling job with the dynamic scheduler.
     */
    @PostConstruct
    void registerJob() {
        dynamicSchedulerService.registerJobTarget("aurora_polling", this::poll);
    }

    /**
     * The scheduler's target: one polling cycle, unless {@code aurora.enabled} is off or a cycle is
     * already running (see {@link #cycleRunning}). A skipped poll is only logged — the next is five
     * minutes away.
     *
     * <p>The fixed delay keeps one scheduled run from starting before the previous one finishes.
     * The first run is immediate: {@code DynamicSchedulerService} schedules fixed-delay jobs with no
     * initial delay, so the {@code initial_delay_ms} the V68 seed carries is not applied.
     */
    public void poll() {
        if (!properties.isEnabled()) {
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Aurora is switched off");
            return;
        }
        Optional<AuroraPollOutcome> outcome = runCycleIfIdle();
        if (outcome.isEmpty()) {
            LOG.warn("Aurora poll skipped — a cycle is already running");
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Already running — skipped");
            return;
        }
        reportOutcome(outcome.get());
    }

    /** Reports a finished poll: a NOAA read that failed is FAILED, anything else SUCCEEDED with the level. */
    private static void reportOutcome(AuroraPollOutcome outcome) {
        if (outcome.level() == null) {
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED, "NOAA space-weather read failed");
            return;
        }
        String phase = outcome.dark() ? "night poll" : "daytime lookahead";
        String what = outcome.held() ? "reading held for confirmation" : switch (outcome.action()) {
            case NOTIFY -> "alert raised, scoring started";
            case SUPPRESS -> outcome.refreshed() ? "scores refreshed before dark" : "alert unchanged";
            case CLEAR -> "alert cleared";
            case NONE -> "no change";
        };
        SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED,
                "Alert " + outcome.level() + " · " + phase + " · " + what);
    }

    /**
     * Runs one polling cycle now, on the calling thread, unless one is already running. The admin
     * route takes this directly, so a manual run is the scheduled cycle itself and can never read
     * tonight differently from it. Unlike {@link #poll()} it does not consult
     * {@code aurora.enabled}.
     *
     * @return what the cycle did, or empty if a cycle was already running
     */
    public Optional<AuroraPollOutcome> runCycleIfIdle() {
        if (!cycleRunning.compareAndSet(false, true)) {
            return Optional.empty();
        }
        try {
            return Optional.of(OpenMeteoSource.AURORA.call(this::executePoll));
        } finally {
            cycleRunning.set(false);
        }
    }

    /**
     * Core polling logic, extracted for unit-testability without triggering the scheduler.
     *
     * <p>It is daylight until tonight's window opens, so the window that names tonight also decides
     * which kind of poll this is — one computation, from one instant. At nautical dawn itself the
     * night is over (the window has moved on to the evening), which is the answer
     * {@link AuroraForecastRunService#currentNightDate()} gives at that instant too.
     *
     * @return what the poll did
     */
    AuroraPollOutcome executePoll() {
        ZonedDateTime now = ZonedDateTime.now(clock.withZone(UTC));
        TonightWindow tonight = calculateTonightWindow(now);
        orchestrator.restoreOnce(tonight);
        if (now.isBefore(tonight.dusk())) {
            return orchestrator.runForecastLookahead(tonight, now);
        }
        return orchestrator.runNightPoll(tonight, now);
    }

    /**
     * Calculates tonight's dark period, as a {@link TonightWindow}, for the instant {@code now}:
     * the night {@code now} is inside, or the next one if it is daylight
     * ({@link AuroraNightWindows#currentOrNext}).
     *
     * @param now the instant of the poll
     * @return the dark period {@code now} is inside, or the next one if it is daylight
     */
    TonightWindow calculateTonightWindow(ZonedDateTime now) {
        return nightWindows.currentOrNext(now.toInstant());
    }
}
