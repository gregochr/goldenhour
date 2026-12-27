package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.support.CronExpression;

import java.time.Clock;
import java.time.DateTimeException;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * The fire arithmetic behind {@link DynamicSchedulerService}: when a job's schedule next fires and which fires fall
 * in a window, by the same maths the scheduler itself uses. Split out of the service with no change in behaviour;
 * the service keeps the "only an ACTIVE job fires" guard and delegates here.
 */
final class ScheduleFires {

    private static final Logger LOG = LoggerFactory.getLogger(ScheduleFires.class);

    /**
     * The zone a cron is evaluated in when the row names none, pinned so behaviour never depends on
     * the JVM default.
     */
    static final ZoneOffset DEFAULT_SCHEDULE_ZONE = ZoneOffset.UTC;

    private final SolarTriggerFactory solarTriggers;
    private final Clock clock;

    /**
     * Creates the fire arithmetic.
     *
     * @param solarTriggers builds the trigger for a {@code SOLAR_OFFSET} job
     * @param clock         the application clock
     */
    ScheduleFires(SolarTriggerFactory solarTriggers, Clock clock) {
        this.solarTriggers = solarTriggers;
        this.clock = clock;
    }

    /**
     * Resolves the zone a job's cron is evaluated in.
     *
     * @param config the job config
     * @return UTC when the row has no {@code time_zone}, else the named zone
     * @throws IllegalArgumentException if the stored zone id is not recognised
     */
    static ZoneId cronZone(SchedulerJobConfigEntity config) {
        return cronZone(config.getTimeZone());
    }

    /**
     * Resolves a stored zone id.
     *
     * @param timeZone the zone id, {@code null} or blank for UTC
     * @return the zone
     * @throws IllegalArgumentException if the id is not recognised
     */
    static ZoneId cronZone(String timeZone) {
        if (timeZone == null || timeZone.isBlank()) {
            return DEFAULT_SCHEDULE_ZONE;
        }
        try {
            return ZoneId.of(timeZone.trim());
        } catch (DateTimeException e) {
            throw new IllegalArgumentException(
                    "unknown time zone '" + LogSanitizer.sanitize(timeZone) + "'", e);
        }
    }

    /**
     * The next fire of a job's schedule, whatever its status.
     *
     * @param config the job config
     * @return the next fire, or null when the schedule is incomplete, unparseable or of another type
     */
    Instant nextFireTime(SchedulerJobConfigEntity config) {
        ScheduleType type = config.getScheduleType();
        if (type == ScheduleType.CRON && config.getCronExpression() != null) {
            return nextCronFire(config);
        }
        if (type == ScheduleType.FIXED_DELAY && config.getFixedDelayMs() != null) {
            return nextFixedDelayFire(config);
        }
        if (type == ScheduleType.SOLAR_OFFSET && config.getSolarEvent() != null
                && config.getSolarOffsetMinutes() != null) {
            return nextSolarFire(config);
        }
        return null;
    }

    private Instant nextCronFire(SchedulerJobConfigEntity config) {
        try {
            CronExpression cron = CronExpression.parse(config.getCronExpression());
            ZonedDateTime next = cron.next(ZonedDateTime.now(clock.withZone(cronZone(config))));
            return next != null ? next.toInstant() : null;
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    private Instant nextFixedDelayFire(SchedulerJobConfigEntity config) {
        if (config.getLastCompletionTime() != null) {
            return config.getLastCompletionTime()
                    .plusMillis(config.getFixedDelayMs());
        }
        // Not yet run — next fire is approximately now + initial delay
        long initialDelay = config.getInitialDelayMs() != null
                ? config.getInitialDelayMs() : config.getFixedDelayMs();
        return clock.instant().plusMillis(initialDelay);
    }

    private Instant nextSolarFire(SchedulerJobConfigEntity config) {
        try {
            // The trigger's own arithmetic, so the displayed time can never disagree with the
            // time the scheduler will use.
            return solarTriggers.create(config.getJobKey(), config.getSolarEvent(),
                    config.getSolarOffsetMinutes(), config.getCronExpression())
                    .nextAfter(clock.instant(), null).instant();
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    /**
     * The fires a job's schedule describes after one instant and before another, whatever its status.
     *
     * @param config     the job config
     * @param afterExcl  the instant after which fires count
     * @param beforeExcl the instant before which fires count
     * @return the fires in order, at most {@link DynamicSchedulerService#MAX_FIRES_LISTED}; empty for a
     *         fixed-delay, incomplete or unreadable schedule
     */
    List<DynamicSchedulerService.ScheduledFire> fires(SchedulerJobConfigEntity config, Instant afterExcl,
            Instant beforeExcl) {
        try {
            ScheduleType type = config.getScheduleType();
            if (type == ScheduleType.CRON && config.getCronExpression() != null) {
                return cronFires(config, afterExcl, beforeExcl);
            }
            if (type == ScheduleType.SOLAR_OFFSET && config.getSolarEvent() != null
                    && config.getSolarOffsetMinutes() != null) {
                return solarFires(config, afterExcl, beforeExcl);
            }
            return new ArrayList<>();
        } catch (IllegalArgumentException e) {
            LOG.debug("Could not list the fires of job '{}': {}", LogSanitizer.sanitize(config.getJobKey()),
                    LogSanitizer.sanitize(String.valueOf(e.getMessage())));
            return List.of();
        }
    }

    private List<DynamicSchedulerService.ScheduledFire> cronFires(SchedulerJobConfigEntity config,
            Instant afterExcl, Instant beforeExcl) {
        List<DynamicSchedulerService.ScheduledFire> fires = new ArrayList<>();
        CronExpression cron = CronExpression.parse(config.getCronExpression());
        ZoneId zone = cronZone(config);
        ZonedDateTime cursor = afterExcl.atZone(zone);
        while (fires.size() < DynamicSchedulerService.MAX_FIRES_LISTED) {
            cursor = cron.next(cursor);
            if (cursor == null || !cursor.toInstant().isBefore(beforeExcl)) {
                break;
            }
            fires.add(new DynamicSchedulerService.ScheduledFire(cursor.toInstant(), false));
        }
        return fires;
    }

    private List<DynamicSchedulerService.ScheduledFire> solarFires(SchedulerJobConfigEntity config,
            Instant afterExcl, Instant beforeExcl) {
        List<DynamicSchedulerService.ScheduledFire> fires = new ArrayList<>();
        SolarOffsetTrigger trigger = solarTriggers.create(config.getJobKey(), config.getSolarEvent(),
                config.getSolarOffsetMinutes(), config.getCronExpression());
        Instant cursor = afterExcl;
        while (fires.size() < DynamicSchedulerService.MAX_FIRES_LISTED) {
            SolarOffsetTrigger.Next next = trigger.nextAfter(cursor, null);
            if (!next.instant().isAfter(cursor) || !next.instant().isBefore(beforeExcl)) {
                break;
            }
            fires.add(new DynamicSchedulerService.ScheduledFire(next.instant(), next.fallback()));
            cursor = next.instant();
        }
        return fires;
    }
}
