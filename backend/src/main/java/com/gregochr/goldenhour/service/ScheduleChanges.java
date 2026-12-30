package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SolarEvent;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.springframework.scheduling.support.CronExpression;

/**
 * Checks a requested schedule and resolves it against the stored row, for {@link DynamicSchedulerService}. Nothing
 * here writes or schedules anything.
 */
final class ScheduleChanges {

    /** Minimum allowed fixed delay to prevent accidental tight loops. */
    private static final long MIN_FIXED_DELAY_MS = 10_000;

    /** The longest fixed delay that may be set (7 days). A longer one already stored is still honoured. */
    private static final long MAX_FIXED_DELAY_MS = 7L * 24 * 60 * 60 * 1000;

    private final ScheduleInstallers installers;

    /**
     * Creates the checker.
     *
     * @param installers builds (but never installs) a schedule, which is also its validation
     */
    ScheduleChanges(ScheduleInstallers installers) {
        this.installers = installers;
    }

    /**
     * Applies a requested edit to the stored schedule and validates it.
     *
     * @return the schedule the job would have after the change
     * @throws IllegalArgumentException if the edit is refused
     */
    ScheduleInstallers.ScheduleSpec edit(SchedulerJobConfigEntity config, String cronExpression, Long fixedDelayMs,
            DynamicSchedulerService.ZoneChange zoneChange) {
        ScheduleType type = config.getScheduleType();
        if (type == null) {
            throw new IllegalArgumentException("Job '" + config.getJobKey() + "' has a schedule type this "
                    + "version does not recognise ('" + config.getScheduleTypeRaw()
                    + "'); its schedule cannot be changed here");
        }

        String newCron = config.getCronExpression();
        Long newDelay = config.getFixedDelayMs();
        String newZone = config.getTimeZone();
        if (zoneChange != null) {
            if (type != ScheduleType.CRON) {
                throw new IllegalArgumentException("A time zone can only be set on a CRON job");
            }
            newZone = normaliseZone(zoneChange.timeZone());
        }
        if ((type == ScheduleType.CRON || type == ScheduleType.SOLAR_OFFSET) && cronExpression != null) {
            // A solar job's cron is its fallback and revert target; it may be corrected here.
            validateCron(cronExpression);
            newCron = cronExpression;
        } else if (type == ScheduleType.FIXED_DELAY && fixedDelayMs != null) {
            validateFixedDelay(fixedDelayMs);
            newDelay = fixedDelayMs;
        }
        return ScheduleInstallers.ScheduleSpec.of(config).withSchedule(newCron, newDelay, newZone);
    }

    /**
     * Resolves a requested switch of schedule type. The solar fields are kept only for {@code SOLAR_OFFSET};
     * whether they are complete is checked when the result is built.
     *
     * @return the schedule the job would have after the switch
     * @throws IllegalArgumentException if the target type is unsupported or the job may not be solar
     */
    ScheduleInstallers.ScheduleSpec typeSwitch(SchedulerJobConfigEntity config, String jobKey,
            ScheduleType newType, SolarEvent event, Integer offsetMinutes) {
        if (newType != ScheduleType.CRON && newType != ScheduleType.SOLAR_OFFSET) {
            throw new IllegalArgumentException("A job can only be switched to CRON or SOLAR_OFFSET, "
                    + "not " + newType);
        }
        SolarEvent newEvent = null;
        Integer newOffset = null;
        if (newType == ScheduleType.SOLAR_OFFSET) {
            requireSolarAllowed(jobKey);
            newEvent = event;
            newOffset = offsetMinutes;
        }
        return new ScheduleInstallers.ScheduleSpec(jobKey, newType, config.getCronExpression(),
                config.getFixedDelayMs(), newEvent, newOffset, config.getTimeZone());
    }

    /**
     * Applies the edit rules to a proposed schedule, then builds it.
     *
     * @throws IllegalArgumentException if the schedule would be refused
     */
    void validate(String jobKey, ScheduleType type, String cron, Long delay, SolarEvent event, Integer offset,
            String timeZone) {
        if (type == ScheduleType.CRON && cron != null) {
            validateCron(cron);
        } else if (type == ScheduleType.FIXED_DELAY && delay != null) {
            validateFixedDelay(delay);
        }
        installers.prepare(new ScheduleInstallers.ScheduleSpec(jobKey, type, cron, delay, event, offset, timeZone));
    }

    /**
     * Validates a proposed zone for a cron and normalises it for storage.
     *
     * @return {@code Europe/London}, or null for UTC
     * @throws IllegalArgumentException for any other zone
     */
    static String normaliseZone(String timeZone) {
        if (timeZone == null || timeZone.isBlank() || "UTC".equals(timeZone.trim())) {
            return null;
        }
        if (DynamicSchedulerService.UK_ZONE_ID.equals(timeZone.trim())) {
            return DynamicSchedulerService.UK_ZONE_ID;
        }
        throw new IllegalArgumentException("timeZone must be " + DynamicSchedulerService.UK_ZONE_ID
                + " or UTC, got '" + LogSanitizer.sanitize(timeZone) + "'");
    }

    /**
     * Refuses {@code SOLAR_OFFSET} for a job other than the two forecast cycles and the astro conditions
     * fallback, which must fire after the sun-relative afternoon cycle all year.
     *
     * @throws IllegalArgumentException if the job may not be solar
     */
    static void requireSolarAllowed(String jobKey) {
        if (!ForecastCycleJobs.allowed(jobKey) && !AstroConditionsRefreshJob.JOB_KEY.equals(jobKey)) {
            throw new IllegalArgumentException("Job '" + jobKey + "' may not be switched to "
                    + "SOLAR_OFFSET; only the two forecast cycle jobs and the astro conditions job may");
        }
    }

    private static void validateCron(String cronExpression) {
        try {
            CronExpression.parse(cronExpression);
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("Invalid cron expression: " + cronExpression, e);
        }
    }

    private static void validateFixedDelay(long fixedDelayMs) {
        if (fixedDelayMs < MIN_FIXED_DELAY_MS) {
            throw new IllegalArgumentException(
                    "Fixed delay must be at least " + MIN_FIXED_DELAY_MS + "ms, got: "
                            + fixedDelayMs);
        }
        if (fixedDelayMs > MAX_FIXED_DELAY_MS) {
            throw new IllegalArgumentException(
                    "Fixed delay must be at most " + MAX_FIXED_DELAY_MS + "ms, got: " + fixedDelayMs);
        }
    }
}
