package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.config.CiSpendProperties;
import com.gregochr.goldenhour.config.WarningsProperties;
import org.springframework.beans.factory.annotation.Autowired;
import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SolarEvent;
import com.gregochr.goldenhour.repository.SchedulerFireLogRepository;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import com.gregochr.goldenhour.util.ActingUser;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledFuture;
import java.util.function.BooleanSupplier;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Consumer;

/**
 * Orchestrates dynamic scheduling of jobs based on persisted {@link SchedulerJobConfigEntity} rows.
 *
 * <p>Each owning service registers its job target via {@link #registerJobTarget(String, Runnable)}
 * during {@code @PostConstruct}. {@link DynamicSchedulerBootstrap} (active outside the
 * {@code integration-test} profile) calls {@link #initSchedules()} on
 * {@code ApplicationReadyEvent} to load all configs from the database and schedule ACTIVE jobs.
 *
 * <p><b>Changes to one job happen one at a time.</b> {@link #pause}, {@link #resume}, both
 * {@code updateSchedule} forms, {@link #switchScheduleType} and each row of {@link #initSchedules} read, check,
 * write and arm or cancel as one unit under that job's turn ({@code JobTurns}), so whatever order they arrive in,
 * the stored row and the live schedule agree afterwards and the later one starts from what the earlier stored.
 * A fire takes no turn: a change never waits for a running job, and a job may change itself. A thread holds at
 * most one job's turn, and takes {@code scheduleLock} only inside it; no database transaction is open while it
 * waits, and nothing the task scheduler calls back on its own threads takes a turn.
 */
@Service
public class DynamicSchedulerService {

    private static final Logger LOG = LoggerFactory.getLogger(DynamicSchedulerService.class);

    /** The most fires {@link #firesBetween} lists for one job, a bound for a cron that fires every second. */
    static final int MAX_FIRES_LISTED = 100;

    /** A schedule that fires more than this many times in a UK day is "repeating" rather than "scheduled". */
    public static final int REPEATING_FIRES_PER_DAY = 6;

    /** The one named zone a cron may be evaluated in besides UTC. */
    public static final String UK_ZONE_ID = "Europe/London";

    /** Longest fire-log summary stored; the column is {@code VARCHAR(200)}. */
    static final int MAX_SUMMARY_LENGTH = 200;

    /** Summary stamped on a fire the previous process never finished. */
    static final String ORPHAN_SUMMARY = "Interrupted by a restart";

    /** Summary stamped on a fire that was armed before a pause and reached its work after it. */
    static final String PAUSED_SUMMARY = "Paused before it started";

    /** Config source value that indicates dependency on photocast.warnings.enabled. */
    static final String WARNINGS_CONFIG_SOURCE = "photocast.warnings.enabled";

    /** Config source value that indicates dependency on photocast.ci-spend.enabled (and a GitHub token). */
    static final String CI_SPEND_CONFIG_SOURCE = "photocast.ci-spend.enabled";

    private final SchedulerJobConfigRepository repository;
    private final TaskScheduler taskScheduler;
    private final JobFireRecorder fireRecorder;
    private final ConfigGatedJobs configGates;
    private final ScheduleChanges changes;
    private final CycleJobQuestions questions;
    private final ScheduleFires fires;
    private final ScheduleInstallers installers;
    private final SolarCatchUpPolicy solarCatchUp;
    private final Clock clock;

    private final ConcurrentHashMap<String, Consumer<Boolean>> jobTargets = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, ScheduledFuture<?>> scheduledFutures =
            new ConcurrentHashMap<>();
    private final ReentrantLock scheduleLock = new ReentrantLock();
    private final JobTurns turns = new JobTurns();

    /**
     * Constructs the dynamic scheduler service.
     *
     * @param repository       the job config repository
     * @param fireLogRepository the scheduler fire-log repository
     * @param taskScheduler    the dedicated task scheduler bean
     * @param auroraProperties aurora configuration for checking enabled state
     * @param solarTriggers    builds the trigger for a {@code SOLAR_OFFSET} job
     * @param solarCatchUp     decides whether a solar job that missed today's fire runs at startup
     * @param clock            the application clock, used for the displayed next fire of a solar job
     */
    public DynamicSchedulerService(SchedulerJobConfigRepository repository,
            SchedulerFireLogRepository fireLogRepository,
            TaskScheduler taskScheduler,
            AuroraProperties auroraProperties,
            SolarTriggerFactory solarTriggers,
            SolarCatchUpPolicy solarCatchUp,
            Clock clock) {
        this(repository, fireLogRepository, taskScheduler, auroraProperties, new WarningsProperties(),
                solarTriggers, solarCatchUp, clock);
    }

    /**
     * Constructs the dynamic scheduler service with the weather-warnings flag it gates
     * {@code weather_warning_poll} on, and a default (switched-off) CI-spend configuration.
     *
     * @param repository         the job config repository
     * @param fireLogRepository  the scheduler fire-log repository
     * @param taskScheduler      the dedicated task scheduler bean
     * @param auroraProperties   aurora configuration for checking enabled state
     * @param warningsProperties weather-warnings configuration for checking enabled state
     * @param solarTriggers      builds the trigger for a {@code SOLAR_OFFSET} job
     * @param solarCatchUp       decides whether a solar job that missed today's fire runs at startup
     * @param clock              the application clock, used for the displayed next fire of a solar job
     */
    public DynamicSchedulerService(SchedulerJobConfigRepository repository,
            SchedulerFireLogRepository fireLogRepository,
            TaskScheduler taskScheduler,
            AuroraProperties auroraProperties,
            WarningsProperties warningsProperties,
            SolarTriggerFactory solarTriggers,
            SolarCatchUpPolicy solarCatchUp,
            Clock clock) {
        this(repository, fireLogRepository, taskScheduler, auroraProperties, warningsProperties,
                new CiSpendProperties(), solarTriggers, solarCatchUp, clock);
    }

    /**
     * Constructs the dynamic scheduler service, with the weather-warnings and CI-spend flags it gates
     * {@code weather_warning_poll} and {@code ci_spend_poll} on. This is the constructor Spring uses.
     *
     * @param repository         the job config repository
     * @param fireLogRepository  the scheduler fire-log repository
     * @param taskScheduler      the dedicated task scheduler bean
     * @param auroraProperties   aurora configuration for checking enabled state
     * @param warningsProperties weather-warnings configuration for checking enabled state
     * @param ciSpendProperties  CI-spend configuration for checking enabled state
     * @param solarTriggers      builds the trigger for a {@code SOLAR_OFFSET} job
     * @param solarCatchUp       decides whether a solar job that missed today's fire runs at startup
     * @param clock              the application clock, used for the displayed next fire of a solar job
     */
    @Autowired
    public DynamicSchedulerService(SchedulerJobConfigRepository repository,
            SchedulerFireLogRepository fireLogRepository,
            TaskScheduler taskScheduler,
            AuroraProperties auroraProperties,
            WarningsProperties warningsProperties,
            CiSpendProperties ciSpendProperties,
            SolarTriggerFactory solarTriggers,
            SolarCatchUpPolicy solarCatchUp,
            Clock clock) {
        this.repository = repository;
        this.taskScheduler = taskScheduler;
        this.fireRecorder = new JobFireRecorder(fireLogRepository, clock);
        this.configGates = new ConfigGatedJobs(auroraProperties, warningsProperties, ciSpendProperties);
        this.fires = new ScheduleFires(solarTriggers, clock);
        this.installers = new ScheduleInstallers(taskScheduler, solarTriggers);
        this.changes = new ScheduleChanges(installers);
        this.questions = new CycleJobQuestions(repository, clock, this::calculateNextFireTime);
        this.solarCatchUp = solarCatchUp;
        this.clock = clock;
    }

    /**
     * Registers a job target runnable for a given job key.
     *
     * <p>Called by owning services during {@code @PostConstruct}. The target never learns whether
     * it was fired by the schedule or by {@link #triggerNow} — use
     * {@link #registerManualAwareJobTarget(String, Consumer)} for a job that needs to tell the two
     * apart.
     *
     * <p>Deliberately not overloaded on {@link Consumer} in this same argument position: two
     * functional interfaces sharing a slot forces every caller passing a bare Mockito {@code any()}
     * matcher, or a method reference to an overloaded method, into an explicit type witness to
     * disambiguate — friction on call sites that have nothing to do with the manual/scheduled
     * distinction. A distinct method name avoids that entirely.
     *
     * @param jobKey the unique job key matching a row in scheduler_job_config
     * @param target the runnable to execute when the job fires
     */
    public void registerJobTarget(String jobKey, Runnable target) {
        putTarget(jobKey, manual -> target.run());
    }

    /**
     * Registers a job target that never runs twice at once: {@link #triggerNow} refuses a second manual run, and
     * a timetabled fire that meets one is recorded as skipped. For a job whose second run would be billed again.
     *
     * @param jobKey the unique job key matching a row in scheduler_job_config
     * @param target the runnable to invoke when the job fires
     */
    public void registerOneAtATimeJobTarget(String jobKey, Runnable target) {
        putTarget(jobKey, new OneAtATimeTarget(jobKey, target));
    }

    /**
     * Registers a job target that is told whether it was fired manually.
     *
     * <p>The one hook a job needs to behave differently on the two routes without either route
     * changing for anyone else: {@link #triggerNow} (the admin "Run now" button) invokes it with
     * {@code true}, and an ordinary schedule firing invokes it with {@code false}. A job that
     * ignores the flag behaves exactly as {@link #registerJobTarget(String, Runnable)} always has.
     *
     * @param jobKey the unique job key matching a row in scheduler_job_config
     * @param target the target; receives {@code true} for a manual trigger, {@code false} for a
     *               scheduled fire
     */
    public void registerManualAwareJobTarget(String jobKey, Consumer<Boolean> target) {
        putTarget(jobKey, target);
    }

    private void putTarget(String jobKey, Consumer<Boolean> target) {
        jobTargets.put(jobKey, target);
        LOG.debug("Registered job target for key: {}", jobKey);
    }

    /**
     * Initialises all schedules from persisted config rows.
     *
     * <p>Checks aurora config and adjusts status for aurora-dependent jobs accordingly.
     *
     * <p>Each row is isolated: a row that is misconfigured, carries a schedule type this build
     * does not know, or whose scheduling throws is logged at ERROR and left unscheduled, and the
     * remaining rows are still scheduled. Nothing a single row does escapes this method.
     *
     * <p>A row changed by an admin while this runs is read again, so start-up never acts on a stale copy.
     *
     * <p>Invoked at startup by {@link DynamicSchedulerBootstrap} (which is profile-gated
     * with {@code @Profile("!integration-test")}). Made a plain public method so that
     * unit tests can call it directly and integration tests using the
     * {@code integration-test} profile can choose when (or whether) to bootstrap.
     */
    public void initSchedules() {
        sweepOrphanedFires();
        long read = turns.mark();
        List<SchedulerJobConfigEntity> configs = repository.findAllByOrderByIdAsc();
        int failed = 0;
        for (SchedulerJobConfigEntity config : configs) {
            // One job's bad configuration (or a failing status write) must never stop the jobs
            // after it from being scheduled: each row stands or falls alone.
            try {
                turns.change(config.getJobKey(), () -> startUp(config, read));
            } catch (RuntimeException e) {
                failed++;
                LOG.error("Could not schedule job '{}' — it stays unscheduled; other jobs are "
                        + "unaffected", LogSanitizer.sanitize(config.getJobKey()), e);
            }
        }
        LOG.info("Dynamic scheduler initialised — {} job(s) configured, {} failed to schedule",
                configs.size(), failed);
    }

    private Void startUp(SchedulerJobConfigEntity listed, long read) {
        SchedulerJobConfigEntity config = turns.changedSince(listed.getJobKey(), read)
                ? repository.findByJobKey(listed.getJobKey()).orElse(listed) : listed;
        configGates.align(config, repository::save);
        if (config.getStatus() == SchedulerJobStatus.ACTIVE) {
            scheduleJob(config);
            catchUpIfMissed(config);
        } else {
            stop(config.getJobKey());
            LOG.info("Skipping job '{}' — status: {}",
                    LogSanitizer.sanitize(config.getJobKey()), config.getStatus());
        }
        return null;
    }

    /**
     * Marks every fire the previous process left {@code RUNNING} as {@code FAILED} ("Interrupted by a
     * restart"). Runs before anything is scheduled, so no fire of this process exists yet and the cutoff
     * "now" catches exactly the leftovers. A failure is logged and never blocks startup.
     */
    void sweepOrphanedFires() {
        fireRecorder.sweepOrphans();
    }

    /**
     * Returns all job configs with computed next fire times.
     *
     * @return all job configs
     */
    public List<SchedulerJobConfigEntity> getAll() {
        return repository.findAllByOrderByIdAsc();
    }

    /**
     * Updates the schedule for a job and reschedules it if ACTIVE.
     *
     * <p>The replacement schedule is built and validated <em>before</em> anything is changed, and
     * the new future is installed before the old one is cancelled, so a bad request leaves the
     * previous schedule running exactly as it was and no failure leaves the job unscheduled. A failure after the
     * row was written puts the previous cron, delay and zone back, and the call fails.
     *
     * @param jobKey         the job key
     * @param cronExpression new cron expression (for CRON jobs), or null to keep current
     * @param fixedDelayMs   new fixed delay in ms (for FIXED_DELAY jobs), or null to keep current
     * @return the updated config entity
     * @throws IllegalArgumentException if the cron expression is invalid, the delay is too short,
     *         the resulting schedule would be incomplete, or the job's stored schedule type is not
     *         one this build recognises (the call changes nothing)
     * @throws java.util.NoSuchElementException if the job key is not found
     */
    public SchedulerJobConfigEntity updateSchedule(String jobKey, String cronExpression,
            Long fixedDelayMs) {
        return updateSchedule(jobKey, cronExpression, fixedDelayMs, null);
    }

    /**
     * A requested change of the zone a cron is evaluated in.
     *
     * @param timeZone {@code Europe/London}, or {@code null} / blank / {@code UTC} for UTC (stored as null)
     */
    public record ZoneChange(String timeZone) {
    }

    /**
     * Updates the schedule for a job, optionally moving the zone its cron is evaluated in, and reschedules it if
     * ACTIVE.
     *
     * <p>The replacement schedule is built and validated <em>before</em> anything is changed, and
     * the new future is installed before the old one is cancelled, so a bad request leaves the
     * previous schedule running exactly as it was and no failure leaves the job unscheduled.
     *
     * <p>{@code time_zone} is {@code updatable = false} on the entity, so a zone change is written by one scoped
     * statement together with the cron and delay ({@link SchedulerJobConfigRepository#updateScheduleAndTimeZone}):
     * the cron and the zone it is read in can never be stored out of step. A request with no
     * {@link ZoneChange} leaves the stored zone exactly as it was.
     *
     * @param jobKey         the job key
     * @param cronExpression new cron expression (for CRON jobs), or null to keep current
     * @param fixedDelayMs   new fixed delay in ms (for FIXED_DELAY jobs), or null to keep current
     * @param zoneChange     the new cron zone, or null to keep the current one
     * @return the updated config entity
     * @throws IllegalArgumentException if the cron expression is invalid, the delay is too short,
     *         the resulting schedule would be incomplete, the zone is not {@code Europe/London} or UTC or is
     *         given for a job that is not a CRON job, or the job's stored schedule type is not
     *         one this build recognises (the call changes nothing)
     * @throws java.util.NoSuchElementException if the job key is not found
     */
    public SchedulerJobConfigEntity updateSchedule(String jobKey, String cronExpression,
            Long fixedDelayMs, ZoneChange zoneChange) {
        return turns.change(jobKey, () -> edit(jobKey, cronExpression, fixedDelayMs, zoneChange));
    }

    private SchedulerJobConfigEntity edit(String jobKey, String cronExpression, Long fixedDelayMs,
            ZoneChange zoneChange) {
        SchedulerJobConfigEntity config = repository.findByJobKey(jobKey).orElseThrow();
        ScheduleType type = config.getScheduleType();
        ScheduleInstallers.ScheduleSpec spec = changes.edit(config, cronExpression, fixedDelayMs, zoneChange);
        // Build the replacement now, before touching the entity or the live schedule.
        ScheduleInstallers.Installer replacement = installers.prepare(spec);

        SchedulerJobConfigEntity stored = storeAndArm(config, spec, zoneChange != null, replacement);

        // jobKey is an admin request path variable and the cron arrives in the request body —
        // both reach the log verbatim, so neither may carry line breaks into the audit trail.
        LOG.info("Updated schedule for '{}': type={}, cron={}, delay={}ms, zone={}",
                LogSanitizer.sanitize(jobKey), type,
                LogSanitizer.sanitize(stored.getCronExpression()), stored.getFixedDelayMs(),
                LogSanitizer.sanitize(stored.getTimeZone()));
        return stored;
    }

    /**
     * Writes a resolved schedule (the zone by its scoped statement when it changed), marks the schedule changed and
     * arms it for an ACTIVE job. A failure after the write puts the previous cron, delay and zone back.
     *
     * @return the stored config
     */
    private SchedulerJobConfigEntity storeAndArm(SchedulerJobConfigEntity config,
            ScheduleInstallers.ScheduleSpec spec, boolean zoneChanged, ScheduleInstallers.Installer replacement) {
        String jobKey = config.getJobKey();
        String previousCron = config.getCronExpression();
        Long previousDelay = config.getFixedDelayMs();
        String previousZone = config.getTimeZone();
        if (zoneChanged) {
            int updated = repository.updateScheduleAndTimeZone(config.getId(), spec.cron(), spec.delay(),
                    spec.timeZone(), Instant.now());
            if (updated != 1) {
                throw new IllegalStateException("Job '" + jobKey + "' schedule was not updated");
            }
        } else {
            config.setCronExpression(spec.cron());
            config.setFixedDelayMs(spec.delay());
            config.setUpdatedAt(Instant.now());
            repository.save(config);
        }
        try {
            SchedulerJobConfigEntity stored = zoneChanged
                    ? repository.findByJobKey(jobKey).orElseThrow() : config;
            markScheduleChanged(jobKey);
            if (stored.getStatus() == SchedulerJobStatus.ACTIVE) {
                install(stored, replacement);
            }
            return stored;
        } catch (RuntimeException e) {
            LOG.error("Arming the new schedule for '{}' failed after it was stored; restoring the previous "
                    + "schedule", LogSanitizer.sanitize(jobKey), e);
            restore(jobKey, e, () -> repository.updateScheduleAndTimeZone(config.getId(), previousCron,
                    previousDelay, previousZone, Instant.now()));
            throw e;
        }
    }

    /** Puts a row back after a change failed part way; a failure to do so is logged and kept on {@code cause}. */
    private void restore(String jobKey, RuntimeException cause, Runnable write) {
        try {
            write.run();
        } catch (RuntimeException restoreFailure) {
            LOG.error("Restoring the stored row for '{}' ALSO failed; it may disagree with the live schedule",
                    LogSanitizer.sanitize(jobKey), restoreFailure);
            cause.addSuppressed(restoreFailure);
        }
    }

    /**
     * Validates a proposed zone for a cron and normalises it for storage.
     *
     * @param timeZone {@code Europe/London}, or {@code null} / blank / {@code UTC}
     * @return {@code Europe/London}, or null for UTC
     * @throws IllegalArgumentException for any other zone
     */
    public static String normaliseScheduleZone(String timeZone) {
        return ScheduleChanges.normaliseZone(timeZone);
    }

    /**
     * Validates a proposed schedule by exactly the rules {@link #updateSchedule} and {@link #switchScheduleType}
     * apply, and builds (but never installs) its trigger. Nothing is written or scheduled.
     *
     * @param jobKey   the job key, for the solar trigger's logs
     * @param type     the proposed schedule type
     * @param cron     the cron (CRON; the stored fallback for SOLAR_OFFSET)
     * @param delay    the fixed delay in ms (FIXED_DELAY)
     * @param event    the solar event (SOLAR_OFFSET)
     * @param offset   minutes before the event (SOLAR_OFFSET)
     * @param timeZone the zone id the cron is evaluated in, null for UTC
     * @throws IllegalArgumentException if the schedule would be refused
     */
    public void validateSchedule(String jobKey, ScheduleType type, String cron, Long delay, SolarEvent event,
            Integer offset, String timeZone) {
        changes.validate(jobKey, type, cron, delay, event, offset, timeZone);
    }

    /**
     * Refuses {@code SOLAR_OFFSET} for a job other than the two forecast cycles.
     *
     * @param jobKey the job key
     * @throws IllegalArgumentException if the job may not be solar
     */
    public static void requireSolarAllowed(String jobKey) {
        ScheduleChanges.requireSolarAllowed(jobKey);
    }

    /**
     * Switches a job between {@code CRON} and {@code SOLAR_OFFSET}
     * (solar-relative-refresh-plan A3). This is also how a solar phase is rolled back.
     *
     * <p>The order is the safety property: the request is validated and the new trigger is built
     * <em>first</em>, with nothing written or cancelled; then one column-scoped database update
     * writes the type and its solar fields together; then, for an ACTIVE job, the new future is
     * installed before the old one is cancelled. A request that fails validation, or a database
     * update that fails, leaves both the stored row and the live schedule exactly as they were. If
     * installing fails after the update (not expected: it has been built already) the stored row is
     * put back so a restart cannot disagree with the live schedule, and the call fails.
     *
     * <p>The stored cron is never changed by a switch: it is the solar trigger's fallback and the
     * revert target. Only the two forecast cycle jobs may become {@code SOLAR_OFFSET}.
     * {@code FIXED_DELAY} is not a supported target.
     *
     * @param jobKey        the job key
     * @param newType       {@code CRON} or {@code SOLAR_OFFSET}
     * @param event         the solar event (required for {@code SOLAR_OFFSET}, ignored otherwise)
     * @param offsetMinutes minutes before the event, 0..720 (required for {@code SOLAR_OFFSET},
     *                      ignored otherwise)
     * @return the updated config entity
     * @throws IllegalArgumentException if the target type is unsupported, the job is not allowed to
     *         be solar, the solar fields are missing or out of range, or the stored cron is not
     *         valid (nothing changes)
     * @throws java.util.NoSuchElementException if the job key is not found
     */
    public SchedulerJobConfigEntity switchScheduleType(String jobKey, ScheduleType newType,
            SolarEvent event, Integer offsetMinutes) {
        return turns.change(jobKey, () -> retype(jobKey, newType, event, offsetMinutes));
    }

    private SchedulerJobConfigEntity retype(String jobKey, ScheduleType newType, SolarEvent event,
            Integer offsetMinutes) {
        SchedulerJobConfigEntity config = repository.findByJobKey(jobKey).orElseThrow();
        ScheduleInstallers.ScheduleSpec spec = changes.typeSwitch(config, jobKey, newType, event, offsetMinutes);
        SolarEvent newEvent = spec.event();
        Integer newOffset = spec.offset();
        // Validates everything (solar fields, the stored cron) and builds the trigger; no side
        // effect on the row or the live schedule has happened yet.
        ScheduleInstallers.Installer replacement = installers.prepare(spec);

        String previousType = config.getScheduleTypeRaw();
        String previousEvent = config.getSolarEventRaw();
        Integer previousOffset = config.getSolarOffsetMinutes();

        int updated = repository.updateScheduleType(config.getId(), newType.name(),
                newEvent == null ? null : newEvent.name(), newOffset, Instant.now());
        if (updated != 1) {
            throw new IllegalStateException("Job '" + jobKey + "' schedule type was not updated");
        }
        markScheduleChanged(jobKey);
        SchedulerJobConfigEntity reloaded;

        try {
            reloaded = repository.findByJobKey(jobKey).orElseThrow();
            if (reloaded.getStatus() == SchedulerJobStatus.ACTIVE) {
                install(reloaded, replacement);
            }
        } catch (RuntimeException e) {
            LOG.error("Installing the new schedule for '{}' failed after the type was stored; "
                    + "restoring the stored type so a restart agrees with the live schedule",
                    LogSanitizer.sanitize(jobKey), e);
            try {
                repository.updateScheduleType(config.getId(), previousType, previousEvent,
                        previousOffset, Instant.now());
            } catch (RuntimeException restoreFailure) {
                LOG.error("Restoring the stored schedule type for '{}' ALSO failed; the stored "
                        + "type is now {} but the live schedule is the previous one",
                        LogSanitizer.sanitize(jobKey), newType, restoreFailure);
                e.addSuppressed(restoreFailure);
            }
            throw e;
        }
        LOG.info("Switched schedule type for '{}' to {} (event={}, offset={}min); cron kept as {}",
                LogSanitizer.sanitize(jobKey), newType, newEvent, newOffset,
                LogSanitizer.sanitize(reloaded.getCronExpression()));
        return reloaded;
    }

    /**
     * Runs a solar job once now if it missed today's fire while the application was down
     * (solar-relative-refresh-plan D1). Called once per ACTIVE job at startup, after the normal
     * schedule has been installed; nothing here can prevent that, because every failure is caught
     * and logged.
     */
    private void catchUpIfMissed(SchedulerJobConfigEntity config) {
        // Only a job whose normal schedule actually installed is considered: a solar row that was
        // refused (incomplete, bad cron) must not get an unscheduled catch-up run either.
        if (config.getScheduleType() != ScheduleType.SOLAR_OFFSET
                || !scheduledFutures.containsKey(config.getJobKey())) {
            return;
        }
        try {
            Optional<String> reason = solarCatchUp.reasonToRun(config);
            Consumer<Boolean> target = jobTargets.get(config.getJobKey());
            if (reason.isPresent() && target != null) {
                taskScheduler.schedule(
                        wrapTarget(config.getJobKey(), target, SchedulerFireTrigger.CATCH_UP), Instant.now());
                LOG.info("Catch-up run scheduled for solar job '{}': {}",
                        LogSanitizer.sanitize(config.getJobKey()), reason.get());
            }
        } catch (RuntimeException e) {
            LOG.error("Catch-up check for solar job '{}' failed; its normal schedule is unaffected",
                    LogSanitizer.sanitize(config.getJobKey()), e);
        }
    }

    /**
     * Pauses a job — sets status to PAUSED and cancels its scheduled future.
     *
     * <p>Once this has returned, no fire armed before it starts its work: not a timetabled one already due, a
     * catch-up or a retry, even if the job is resumed again. Such a fire is logged as skipped. A fire already
     * working finishes. "Run now" is the admin's own request and runs a paused job. A pause that fails to save
     * throws and changes nothing.
     *
     * @param jobKey the job key
     * @return the updated config entity
     * @throws IllegalStateException if the job is DISABLED_BY_CONFIG
     * @throws java.util.NoSuchElementException if the job key is not found
     */
    public SchedulerJobConfigEntity pause(String jobKey) {
        return turns.change(jobKey, () -> pauseInTurn(jobKey));
    }

    private SchedulerJobConfigEntity pauseInTurn(String jobKey) {
        SchedulerJobConfigEntity config = repository.findByJobKey(jobKey).orElseThrow();
        ConfigGatedJobs.rejectIfDisabled(config);

        config.setStatus(SchedulerJobStatus.PAUSED);
        config.setUpdatedAt(Instant.now());
        repository.save(config);
        stop(jobKey);
        markScheduleChanged(jobKey);

        LOG.info("Paused job '{}'", LogSanitizer.sanitize(jobKey));
        return config;
    }

    /**
     * Resumes a paused job — sets status to ACTIVE and reschedules.
     *
     * <p>A job whose schedule cannot be built (an unrecognised stored type, or an incomplete
     * cron/delay) is not resumed: ERROR is logged, its status is left as it was, nothing is
     * scheduled and nothing is thrown, so the call cannot crash or half-apply. If arming the schedule throws
     * after the status was saved, the previous status is put back and the call fails.
     *
     * @param jobKey the job key
     * @return the updated config entity
     * @throws IllegalStateException if the job is DISABLED_BY_CONFIG
     * @throws java.util.NoSuchElementException if the job key is not found
     */
    public SchedulerJobConfigEntity resume(String jobKey) {
        return turns.change(jobKey, () -> resumeInTurn(jobKey));
    }

    private SchedulerJobConfigEntity resumeInTurn(String jobKey) {
        SchedulerJobConfigEntity config = repository.findByJobKey(jobKey).orElseThrow();
        ConfigGatedJobs.rejectIfDisabled(config);

        try {
            prepare(config);
        } catch (IllegalArgumentException e) {
            LOG.error("Cannot resume job '{}' — {}; status left as {}",
                    LogSanitizer.sanitize(jobKey), LogSanitizer.sanitize(e.getMessage()),
                    config.getStatus());
            return config;
        }

        SchedulerJobStatus previous = config.getStatus();
        config.setStatus(SchedulerJobStatus.ACTIVE);
        config.setUpdatedAt(Instant.now());
        repository.save(config);
        markScheduleChanged(jobKey);
        try {
            scheduleJob(config);
        } catch (RuntimeException e) {
            LOG.error("Arming job '{}' failed after it was stored as ACTIVE; restoring {}",
                    LogSanitizer.sanitize(jobKey), previous, e);
            config.setStatus(previous);
            restore(jobKey, e, () -> repository.save(config));
            throw e;
        }

        LOG.info("Resumed job '{}'", LogSanitizer.sanitize(jobKey));
        return config;
    }

    /**
     * Triggers a job to run once immediately on the scheduler thread pool.
     *
     * @param jobKey the job key
     * @throws IllegalStateException if the job is DISABLED_BY_CONFIG or has no registered target
     * @throws java.util.NoSuchElementException if the job key is not found
     * @throws com.gregochr.goldenhour.exception.RunInProgressException if the job runs one at a time and is running
     */
    public void triggerNow(String jobKey) {
        SchedulerJobConfigEntity config = repository.findByJobKey(jobKey).orElseThrow();
        ConfigGatedJobs.rejectIfDisabled(config);

        Consumer<Boolean> target = jobTargets.get(jobKey);
        if (target == null) {
            throw new IllegalStateException("No registered target for job: " + jobKey);
        }

        Runnable fire = wrapTarget(jobKey, target, SchedulerFireTrigger.MANUAL);
        Consumer<Runnable> queue = task -> taskScheduler.schedule(task, Instant.now());
        if (target instanceof OneAtATimeTarget once) {
            once.submit(fire, queue);
        } else {
            queue.accept(fire);
        }
        LOG.info("Triggered immediate run for job '{}' by {}", LogSanitizer.sanitize(jobKey),
                LogSanitizer.sanitize(ActingUser.name()));
    }

    /**
     * Schedules a one-shot re-run of a forecast cycle for {@code at}, recorded as a {@code RETRY} fire.
     *
     * <p>Never sleeps: the task goes to the shared scheduler pool and runs {@code body} when due, wrapped like
     * any other fire so it is logged and can link a pipeline run. The task is in memory only, so a restart
     * before it fires loses it. The caller owns the guards (the body runs them before starting a run).
     *
     * @param jobKey the cycle job the fire is logged against
     * @param at     when the fire is due
     * @param body   what the fire runs
     */
    public void scheduleRetry(String jobKey, Instant at, Runnable body) {
        taskScheduler.schedule(wrapTarget(jobKey, manual -> body.run(), SchedulerFireTrigger.RETRY), at);
        LOG.info("Scheduled a one-shot retry of job '{}' for {}", LogSanitizer.sanitize(jobKey), at);
    }

    /**
     * Whether the job's row exists and is {@code ACTIVE}. A read-only check for a retry's guard, since
     * {@code wrapTarget} does not look at status (an admin's "Run now" runs a paused job).
     *
     * @param jobKey the job key
     * @return {@code true} when the row exists and is ACTIVE; {@code false} for any other status, a missing row
     *         or a failure reading it
     */
    public boolean isJobActive(String jobKey) {
        return questions.isJobActive(jobKey);
    }

    /**
     * The key of another forecast cycle job whose next fire is no more than {@code window} away.
     *
     * @param jobKey the job to leave out of the search
     * @param window how far ahead counts as "due"
     * @return a job key whose next fire falls within the window, or empty when none does (a job that is
     *         paused or has no next fire never counts)
     */
    public Optional<String> otherCycleJobDueWithin(String jobKey, Duration window) {
        return questions.otherCycleJobDueWithin(jobKey, window);
    }

    /**
     * Resolves the zone a job's cron is evaluated in.
     *
     * @param config the job config
     * @return UTC when the row has no {@code time_zone}, else the named zone
     * @throws IllegalArgumentException if the stored zone id is not recognised
     */
    static ZoneId cronZone(SchedulerJobConfigEntity config) {
        return ScheduleFires.cronZone(config);
    }

    /**
     * Resolves a stored zone id.
     *
     * @param timeZone the zone id, {@code null} or blank for UTC
     * @return the zone
     * @throws IllegalArgumentException if the id is not recognised
     */
    static ZoneId cronZone(String timeZone) {
        return ScheduleFires.cronZone(timeZone);
    }

    /**
     * Computes the next fire time for a job config.
     *
     * <p>For CRON jobs, uses
     * {@link org.springframework.scheduling.support.CronExpression#next(java.time.temporal.Temporal)} in the job's
     * own zone, read from the injected clock.
     * For FIXED_DELAY jobs, adds the delay to the last completion time.
     * Returns {@code null} if the job is paused or disabled.
     *
     * @param config the job config
     * @return the computed next fire time, or null
     */
    public Instant calculateNextFireTime(SchedulerJobConfigEntity config) {
        return config.getStatus() != SchedulerJobStatus.ACTIVE ? null : fires.nextFireTime(config);
    }

    /**
     * The fires of a CRON or SOLAR_OFFSET job after one instant and before another, by the same arithmetic the
     * scheduler itself uses: a cron in the job's own zone (UTC when it names none), a solar job by
     * {@link SolarOffsetTrigger#nextAfter}, which applies the stored-cron fallback when a day's solar fire is
     * unusable. A paused or disabled job, a fixed-delay job, an incomplete or unparseable schedule, and any
     * failure to compute one answer an empty list.
     *
     * @param config        the job config
     * @param afterExcl     the instant after which fires count
     * @param beforeExcl    the instant before which fires count
     * @return the fires in order, at most {@value #MAX_FIRES_LISTED}
     */
    public List<Instant> firesBetween(SchedulerJobConfigEntity config, Instant afterExcl, Instant beforeExcl) {
        return firesWithFallback(config, afterExcl, beforeExcl).stream().map(ScheduledFire::at).toList();
    }

    /**
     * One expected fire of a CRON or SOLAR_OFFSET job.
     *
     * @param at       when it fires
     * @param fallback whether a solar job's fire for that day comes from its stored fallback cron
     *                 ({@link SolarOffsetTrigger.Next#fallback()}); always false for a cron job
     */
    public record ScheduledFire(Instant at, boolean fallback) {
    }

    /**
     * {@link #firesBetween} with the solar trigger's own fallback flag on each fire, so a caller can say which
     * fires came from the fallback cron without redoing the trigger's arithmetic.
     *
     * @param config     the job config
     * @param afterExcl  the instant after which fires count
     * @param beforeExcl the instant before which fires count
     * @return the fires in order, at most {@value #MAX_FIRES_LISTED}; empty exactly when {@link #firesBetween} is
     */
    public List<ScheduledFire> firesWithFallback(SchedulerJobConfigEntity config, Instant afterExcl,
            Instant beforeExcl) {
        if (config.getStatus() != SchedulerJobStatus.ACTIVE) {
            return List.of();
        }
        return fires.fires(config, afterExcl, beforeExcl);
    }

    /**
     * The fires a job's schedule describes, whatever its status: {@link #firesWithFallback}'s arithmetic (it is the
     * same {@code ScheduleFires.fires}) without the "only an ACTIVE job fires" guard. For the Day picture's paused
     * would-be fires and a repeating job's ticks. Callers decide which statuses they ask about; a job that is off in
     * config is theirs to leave out.
     *
     * @param config     the job config
     * @param afterExcl  the instant after which fires count
     * @param beforeExcl the instant before which fires count
     * @return the fires in order, at most {@value #MAX_FIRES_LISTED}; empty for a fixed-delay or unreadable schedule
     */
    public List<ScheduledFire> firesIgnoringStatus(SchedulerJobConfigEntity config, Instant afterExcl,
            Instant beforeExcl) {
        return fires.fires(config, afterExcl, beforeExcl);
    }

    /**
     * Whether a job is "repeating" over a window: a fixed-delay job, or a cron that fires more than
     * {@value #REPEATING_FIRES_PER_DAY} times in it. Independent of the job's status, so a paused poller is still
     * a poller.
     *
     * @param config     the job config
     * @param afterExcl  the window start
     * @param beforeExcl the window end
     * @return true when the job repeats
     */
    public boolean isRepeating(SchedulerJobConfigEntity config, Instant afterExcl, Instant beforeExcl) {
        if (config.getScheduleType() == ScheduleType.FIXED_DELAY) {
            return true;
        }
        return exceedsRepeatingThreshold(fires.fires(config, afterExcl, beforeExcl).size());
    }

    /**
     * The one rule that separates a repeating job from a scheduled one.
     *
     * @param firesInADay how many times the schedule fires in a day
     * @return true when that is more than {@value #REPEATING_FIRES_PER_DAY}
     */
    public static boolean exceedsRepeatingThreshold(int firesInADay) {
        return firesInADay > REPEATING_FIRES_PER_DAY;
    }

    /**
     * Whether the named job is certain enough to fire later today, UK time, that a caller may rely on it
     * as a later look at some slot.
     *
     * <p>True only when the job's row exists, is {@code ACTIVE}, and {@link #calculateNextFireTime} is
     * after now and no later than 23:59 in {@code Europe/London} on today's UK civil date. A paused or
     * config-disabled job, a missing row, a re-cron or sun-relative switch that moves the fire past
     * bedtime or off today, and any exception reading the row all answer {@code false}. The reason is
     * logged once per call at INFO, so the caller needs no logging of its own.
     *
     * @param jobKey the job to ask about
     * @return {@code true} when the job will fire between now and 23:59 UK time today
     */
    public boolean firesLaterTodayUk(String jobKey) {
        return questions.firesLaterTodayUk(jobKey);
    }

    /**
     * Schedules a job based on its config.
     *
     * <p>An unrecognised schedule type, or an incomplete or unparseable cron/delay, is logged at
     * ERROR and leaves this one job unscheduled; nothing is thrown for it. Whatever schedule the
     * job already had is left in place.
     *
     * @param config the job config with schedule details
     */
    void scheduleJob(SchedulerJobConfigEntity config) {
        Consumer<Boolean> target = jobTargets.get(config.getJobKey());
        if (target == null) {
            LOG.warn("No registered target for job '{}' — skipping schedule",
                    LogSanitizer.sanitize(config.getJobKey()));
            return;
        }

        ScheduleInstallers.Installer installer;
        try {
            installer = prepare(config);
        } catch (IllegalArgumentException e) {
            LOG.error("Job '{}' left unscheduled — {} (stored schedule_type='{}', cron='{}', "
                    + "delay={})", LogSanitizer.sanitize(config.getJobKey()),
                    LogSanitizer.sanitize(e.getMessage()),
                    LogSanitizer.sanitize(config.getScheduleTypeRaw()),
                    LogSanitizer.sanitize(config.getCronExpression()), config.getFixedDelayMs());
            return;
        }
        install(config, installer);
    }

    private ScheduleInstallers.Installer prepare(SchedulerJobConfigEntity config) {
        return installers.prepare(ScheduleInstallers.ScheduleSpec.of(config));
    }

    /**
     * Installs the new future and only then cancels the one it replaces, so a failure to install
     * leaves the previous schedule running.
     */
    private void install(SchedulerJobConfigEntity config, ScheduleInstallers.Installer installer) {
        Consumer<Boolean> target = jobTargets.get(config.getJobKey());
        if (target == null) {
            LOG.warn("No registered target for job '{}' — skipping schedule",
                    LogSanitizer.sanitize(config.getJobKey()));
            return;
        }
        Runnable wrapped = wrapTarget(config.getJobKey(), target, SchedulerFireTrigger.SCHEDULED);
        scheduleLock.lock();
        try {
            ScheduledFuture<?> future = installer.install(wrapped);
            ScheduledFuture<?> previous = scheduledFutures.put(config.getJobKey(), future);
            if (previous != null) {
                previous.cancel(false);
            }
            LOG.info("Scheduled job '{}': type={}, cron={}, delay={}ms",
                    LogSanitizer.sanitize(config.getJobKey()), config.getScheduleType(),
                    LogSanitizer.sanitize(config.getCronExpression()), config.getFixedDelayMs());
        } finally {
            scheduleLock.unlock();
        }
    }

    /** Cancels the job's schedule and stops every fire already armed for it from starting. */
    private void stop(String jobKey) {
        turns.stop(jobKey);
        ScheduledFuture<?> existing = scheduledFutures.remove(jobKey);
        if (existing != null) {
            existing.cancel(false);
        }
    }

    /**
     * Wraps a job target so each fire is recorded (scheduler-redesign-plan.md D1, D2).
     *
     * <p>Per fire: an insert into {@code scheduler_fire_log} (RUNNING), the job body run with a
     * {@link SchedulerFireOutcome} carrier bound, and one scoped update completing the row. The job's
     * {@code last_fire_time} and {@code last_completion_time} are scoped updates too, not a read and a
     * whole-entity save, so a Pause or schedule edit committed while the job runs cannot be reverted by the
     * fire's own write. Nothing the log does can stop or fail a job; a job that throws is recorded FAILED
     * and the exception is rethrown unchanged.
     *
     * <p>A fire that is not a manual one asks, just before its work, whether the job has been paused or switched
     * off since it was armed; if so it is recorded SKIPPED and the work does not run.
     */
    private Runnable wrapTarget(String jobKey, Consumer<Boolean> target, SchedulerFireTrigger trigger) {
        boolean manual = trigger == SchedulerFireTrigger.MANUAL;
        BooleanSupplier notStopped = manual ? () -> true : turns.arm(jobKey);
        return () -> {
            Instant fireTime = clock.instant();
            Long logId = fireRecorder.start(jobKey, fireTime, trigger);
            SchedulerFireOutcome.Carrier carrier = new SchedulerFireOutcome.Carrier(trigger);
            SchedulerFireStatus status = SchedulerFireStatus.SUCCEEDED;
            String summary = null;
            try {
                repository.updateLastFireTime(jobKey, fireTime);
                if (notStopped.getAsBoolean()) {
                    SchedulerFireOutcome.runBound(carrier, () -> target.accept(manual));
                    if (carrier.status() != null) {
                        status = carrier.status();
                    }
                    summary = carrier.summary();
                } else {
                    status = SchedulerFireStatus.SKIPPED;
                    summary = PAUSED_SUMMARY;
                    LOG.info("Job '{}' was paused before this fire started; skipped",
                            LogSanitizer.sanitize(jobKey));
                }
            } catch (RuntimeException | Error e) {
                status = SchedulerFireStatus.FAILED;
                summary = e.getClass().getSimpleName() + ": " + e.getMessage();
                throw e;
            } finally {
                try {
                    repository.updateLastCompletionTime(jobKey, clock.instant());
                } finally {
                    fireRecorder.complete(jobKey, logId, status, summary, carrier.pipelineRunId());
                }
            }
        };
    }

    /** Stamps {@code schedule_changed_at}; a failure is logged, never thrown (the change itself succeeded). */
    private void markScheduleChanged(String jobKey) {
        try {
            repository.updateScheduleChangedAt(jobKey, clock.instant());
        } catch (RuntimeException e) {
            LOG.warn("Could not stamp schedule_changed_at for job '{}': {}", LogSanitizer.sanitize(jobKey),
                    LogSanitizer.sanitize(e.toString()));
        }
    }
}
