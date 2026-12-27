package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.service.SchedulerDayService.DayFireStatus;
import com.gregochr.goldenhour.service.SchedulerDayService.DayJob;
import com.gregochr.goldenhour.service.SchedulerDayService.Kind;
import com.gregochr.goldenhour.service.SchedulerDayService.Problem;
import com.gregochr.goldenhour.service.SchedulerDayService.RepeatingSchedule;
import org.springframework.scheduling.support.CronExpression;

import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Assembles one <em>repeating</em> job for the Scheduler "Day's jobs" picture: its schedule, how many fires were
 * expected so far, its fires counted by status, its FAILED and PARTIAL fires, and its cron ticks (see
 * {@link SchedulerDayService} for the rules). Holds only the scheduler it asks for fire arithmetic.
 */
final class RepeatingJobView {

    private final DynamicSchedulerService scheduler;

    /**
     * Constructs the view.
     *
     * @param scheduler the scheduler, for its fire arithmetic
     */
    RepeatingJobView(DynamicSchedulerService scheduler) {
        this.scheduler = scheduler;
    }

    /**
     * Builds a repeating job.
     *
     * @param config      the job's config row
     * @param byStatus    the job's fires on the day by stored status (missing statuses count zero)
     * @param problemRows the job's FAILED and PARTIAL log rows on the day, oldest first
     * @param now         the real clock's instant
     * @param dayStart    the start of the UK civil day
     * @param dayEnd      the end of the UK civil day
     * @return the job, kind REPEATING
     */
    DayJob repeatingJob(SchedulerJobConfigEntity config, Map<SchedulerFireStatus, Long> byStatus,
            List<SchedulerFireLogEntity> problemRows, Instant now, Instant dayStart, Instant dayEnd) {
        int omitted = Math.max(0, problemRows.size() - SchedulerDayService.MAX_PROBLEMS);
        return new DayJob(config.getJobKey(), config.getDisplayName(), Kind.REPEATING, null, scheduleOf(config),
                expectedCount(config, now, dayStart, dayEnd), countsByStatus(byStatus),
                newestProblems(problemRows, omitted), omitted, ticks(config, dayStart, dayEnd));
    }

    /** Every status named (the missing ones zero), in the enum's order. */
    static Map<String, Long> countsByStatus(Map<SchedulerFireStatus, Long> byStatus) {
        Map<String, Long> counts = new LinkedHashMap<>();
        for (SchedulerFireStatus status : SchedulerFireStatus.values()) {
            counts.put(status.name(), byStatus.getOrDefault(status, 0L));
        }
        return counts;
    }

    /** The problem rows after the first {@code omitted} of them, as served problems. */
    static List<Problem> newestProblems(List<SchedulerFireLogEntity> problemRows, int omitted) {
        return problemRows.subList(omitted, problemRows.size()).stream()
                .map(row -> new Problem(DayFireStatus.valueOf(row.getStatus().name()), row.getFiredAt(),
                        row.getSummary()))
                .toList();
    }

    /** The job's schedule as served; a cron with no stored zone is read in UTC. */
    static RepeatingSchedule scheduleOf(SchedulerJobConfigEntity config) {
        return new RepeatingSchedule(config.getScheduleTypeRaw(), config.getCronExpression(),
                config.getFixedDelayMs(),
                config.getTimeZone() == null || config.getTimeZone().isBlank() ? "UTC" : config.getTimeZone());
    }

    /**
     * A repeating cron job's slot instants on the day, from the scheduler's own arithmetic ignoring status (a paused
     * poller still has its ticks; a job that is off in config is not served at all). Null for a fixed-delay job, and
     * for a cron whose list reached the scheduler's cap (it may have been cut short, so the client draws a band).
     */
    List<Instant> ticks(SchedulerJobConfigEntity config, Instant dayStart, Instant dayEnd) {
        if (config.getScheduleType() == ScheduleType.FIXED_DELAY) {
            return null;
        }
        List<DynamicSchedulerService.ScheduledFire> fires =
                scheduler.firesIgnoringStatus(config, dayStart.minusSeconds(1), dayEnd);
        if (fires.size() >= DynamicSchedulerService.MAX_FIRES_LISTED) {
            return null;
        }
        return fires.stream().map(DynamicSchedulerService.ScheduledFire::at).toList();
    }

    /**
     * How many fires a repeating job should have made in the part of the day that has passed, from its schedule: a
     * fixed delay by elapsed time over the delay, a cron by stepping it (uncapped, in the job's zone) so the 23 and
     * 25 hour clock-change days count what the scheduler would fire. Zero for a job that is not ACTIVE, and the
     * count starts from the job's {@code schedule_changed_at} when that is later than the day's start.
     */
    long expectedCount(SchedulerJobConfigEntity config, Instant now, Instant dayStart, Instant dayEnd) {
        if (config.getStatus() != SchedulerJobStatus.ACTIVE) {
            return 0;
        }
        Instant from = config.getScheduleChangedAt() != null && config.getScheduleChangedAt().isAfter(dayStart)
                ? config.getScheduleChangedAt() : dayStart;
        Instant to = now.isBefore(dayEnd) ? now : dayEnd;
        if (!to.isAfter(from)) {
            return 0;
        }
        if (config.getScheduleType() == ScheduleType.FIXED_DELAY) {
            return fixedDelayCount(config.getFixedDelayMs(), from, to);
        }
        return cronCount(config, from, to, dayEnd);
    }

    /** Elapsed time over the delay; zero when there is no positive delay. */
    static long fixedDelayCount(Long delay, Instant from, Instant to) {
        return delay == null || delay <= 0 ? 0 : Duration.between(from, to).toMillis() / delay;
    }

    /** Steps the job's cron from {@code from} up to {@code to} inclusive, never reaching the exclusive day end. */
    static long cronCount(SchedulerJobConfigEntity config, Instant from, Instant to, Instant dayEnd) {
        // Anything else repeating is a cron that parsed when it was classified (isRepeating), so it parses here.
        CronExpression cron = CronExpression.parse(config.getCronExpression());
        ZonedDateTime next = cron.next(from.minusSeconds(1).atZone(DynamicSchedulerService.cronZone(config)));
        long count = 0;
        // Up to now inclusive, but never the next day's first fire: the day's end is exclusive.
        while (next != null && !next.toInstant().isAfter(to) && next.toInstant().isBefore(dayEnd)) {
            count++;
            next = cron.next(next);
        }
        return count;
    }
}
