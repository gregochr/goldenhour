package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SolarEvent;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.scheduling.support.CronExpression;
import org.springframework.scheduling.support.CronTrigger;

import java.time.Duration;
import java.time.ZoneId;
import java.util.concurrent.ScheduledFuture;

/**
 * Validates a schedule and builds (but never installs) the installer for it, for {@link DynamicSchedulerService}.
 * Split out of the service with no change in behaviour; every refusal message is the one the service always gave.
 */
final class ScheduleInstallers {

    /** Longest offset a solar job may use, in minutes before the event. */
    static final int MAX_SOLAR_OFFSET_MINUTES = 720;

    private final TaskScheduler taskScheduler;
    private final SolarTriggerFactory solarTriggers;

    /**
     * Creates the installer factory.
     *
     * @param taskScheduler the dedicated task scheduler bean
     * @param solarTriggers builds the trigger for a {@code SOLAR_OFFSET} job
     */
    ScheduleInstallers(TaskScheduler taskScheduler, SolarTriggerFactory solarTriggers) {
        this.taskScheduler = taskScheduler;
        this.solarTriggers = solarTriggers;
    }

    /** Installs a prepared schedule for a job. */
    @FunctionalInterface
    interface Installer {

        /**
         * Hands the wrapped job to the task scheduler.
         *
         * @param wrapped the job body
         * @return the future that controls it
         */
        ScheduledFuture<?> install(Runnable wrapped);
    }

    /**
     * A schedule to validate and build.
     *
     * @param jobKey   the job key, for the solar trigger's logs
     * @param type     the schedule type, {@code null} when unrecognised
     * @param cron     the cron expression (CRON; the fallback for SOLAR_OFFSET)
     * @param delay    the fixed delay in ms (FIXED_DELAY)
     * @param event    the solar event (SOLAR_OFFSET)
     * @param offset   the minutes before the event (SOLAR_OFFSET)
     * @param timeZone the zone id the CRON expression is evaluated in, {@code null} for UTC
     */
    record ScheduleSpec(String jobKey, ScheduleType type, String cron, Long delay, SolarEvent event,
            Integer offset, String timeZone) {

        /**
         * The schedule a stored row describes.
         *
         * @param config the job config
         * @return its spec
         */
        static ScheduleSpec of(SchedulerJobConfigEntity config) {
            return new ScheduleSpec(config.getJobKey(), config.getScheduleType(), config.getCronExpression(),
                    config.getFixedDelayMs(), config.getSolarEvent(), config.getSolarOffsetMinutes(),
                    config.getTimeZone());
        }

        /**
         * This spec with a different cron, delay and zone.
         *
         * @param newCron  the cron expression
         * @param newDelay the fixed delay in ms
         * @param newZone  the zone id, null for UTC
         * @return the replacement spec
         */
        ScheduleSpec withSchedule(String newCron, Long newDelay, String newZone) {
            return new ScheduleSpec(jobKey, type, newCron, newDelay, event, offset, newZone);
        }
    }

    /**
     * Builds and validates a schedule without scheduling anything.
     *
     * @param spec the schedule
     * @return the installer for the schedule
     * @throws IllegalArgumentException if the schedule cannot be built
     */
    Installer prepare(ScheduleSpec spec) {
        if (spec.type() == null) {
            throw new IllegalArgumentException("unrecognised schedule type");
        }
        return switch (spec.type()) {
            case CRON -> cronInstaller(spec);
            case FIXED_DELAY -> fixedDelayInstaller(spec);
            case SOLAR_OFFSET -> solarInstaller(spec);
        };
    }

    private Installer cronInstaller(ScheduleSpec spec) {
        String cron = spec.cron();
        if (cron == null || cron.isBlank()) {
            throw new IllegalArgumentException("CRON job has no cron expression");
        }
        ZoneId zone = ScheduleFires.cronZone(spec.timeZone());
        CronTrigger trigger;
        try {
            trigger = new CronTrigger(cron, zone);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("unparseable cron expression", e);
        }
        return wrapped -> taskScheduler.schedule(wrapped, trigger);
    }

    private Installer fixedDelayInstaller(ScheduleSpec spec) {
        Long delay = spec.delay();
        if (delay == null || delay <= 0) {
            throw new IllegalArgumentException("FIXED_DELAY job has no positive delay");
        }
        Duration fixedDelay = Duration.ofMillis(delay);
        return wrapped -> taskScheduler.scheduleWithFixedDelay(wrapped, fixedDelay);
    }

    private Installer solarInstaller(ScheduleSpec spec) {
        requireSolarSpec(spec);
        SolarOffsetTrigger trigger = solarTriggers.create(spec.jobKey(), spec.event(), spec.offset(), spec.cron());
        return wrapped -> taskScheduler.schedule(wrapped, trigger);
    }

    private static void requireSolarSpec(ScheduleSpec spec) {
        if (spec.event() == null || spec.offset() == null) {
            throw new IllegalArgumentException(
                    "SOLAR_OFFSET job needs a solar event and an offset");
        }
        if (spec.offset() < 0 || spec.offset() > MAX_SOLAR_OFFSET_MINUTES) {
            throw new IllegalArgumentException("solar offset must be 0.."
                    + MAX_SOLAR_OFFSET_MINUTES + " minutes, got " + spec.offset());
        }
        // The stored cron is the trigger's fallback and the revert target: a solar job
        // without a valid one could, in the worst case, be left with no fire time at all.
        if (spec.cron() == null || spec.cron().isBlank()) {
            throw new IllegalArgumentException(
                    "SOLAR_OFFSET job needs a stored cron expression as its fallback");
        }
        try {
            CronExpression.parse(spec.cron());
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException(
                    "SOLAR_OFFSET job's fallback cron expression is unparseable", e);
        }
    }
}
