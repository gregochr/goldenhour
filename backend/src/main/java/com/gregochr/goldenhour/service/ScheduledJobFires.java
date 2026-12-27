package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.service.SchedulerDayService.DayFireStatus;
import com.gregochr.goldenhour.service.SchedulerDayService.DayJob;
import com.gregochr.goldenhour.service.SchedulerDayService.Fire;
import com.gregochr.goldenhour.service.SchedulerDayService.Kind;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;

/**
 * Assembles one <em>scheduled</em> job's fire list for the Scheduler "Day's jobs" picture: the logged fires, the
 * expected fires still to come or MISSED, and a paused job's would-be fires (see {@link SchedulerDayService} for the
 * rules). Pure and stateless: everything it needs is passed in.
 */
final class ScheduledJobFires {

    private static final Duration MISSED_GRACE = Duration.ofMinutes(SchedulerDayService.MISSED_GRACE_MINUTES);
    private static final Duration MATCH_TOLERANCE = Duration.ofMinutes(SchedulerDayService.MATCH_TOLERANCE_MINUTES);

    /** One expected fire of a scheduled job. */
    record DaySlot(Instant at, boolean fallback) {
    }

    private ScheduledJobFires() {
    }

    /**
     * Builds a scheduled job: its fires in time order.
     *
     * @param config  the job's config row
     * @param slots   the expected fires on the day
     * @param wouldBe a paused job's would-be fires (empty for any other job)
     * @param rows    the job's fire-log rows on the day, oldest first
     * @param runs    the pipeline runs the rows link to, by id
     * @param now     the real clock's instant
     * @return the job, kind SCHEDULED
     */
    static DayJob scheduledJob(SchedulerJobConfigEntity config, List<DaySlot> slots, List<DaySlot> wouldBe,
            List<SchedulerFireLogEntity> rows, Map<Long, PipelineRunEntity> runs, Instant now) {
        Instant changedAt = config.getScheduleChangedAt();
        List<Fire> fires = new ArrayList<>(loggedFires(rows, slots, runs));
        fires.addAll(expectedFires(slots, rows, changedAt, now));
        fires.addAll(pausedFires(wouldBe, rows, changedAt));
        fires.sort(Comparator.comparing(Fire::at));
        return new DayJob(config.getJobKey(), config.getDisplayName(), Kind.SCHEDULED, fires, null, null, null, null,
                null, null);
    }

    /** One fire per log row, in row order, taking its status and end time from the linked run when there is one. */
    static List<Fire> loggedFires(List<SchedulerFireLogEntity> rows, List<DaySlot> slots,
            Map<Long, PipelineRunEntity> runs) {
        List<Fire> fires = new ArrayList<>();
        for (SchedulerFireLogEntity row : rows) {
            PipelineRunEntity run = row.getPipelineRunId() == null ? null : runs.get(row.getPipelineRunId());
            fires.add(loggedFire(row, run, fallbackOf(slots, row)));
        }
        return fires;
    }

    /**
     * The expected fires that are still to come (SCHEDULED) or past the grace with no log row to stand for them
     * (MISSED, only after the schedule last changed). A slot inside the grace that is not in the future is neither.
     */
    static List<Fire> expectedFires(List<DaySlot> slots, List<SchedulerFireLogEntity> rows, Instant changedAt,
            Instant now) {
        List<Fire> fires = new ArrayList<>();
        Instant missedBefore = now.minus(MISSED_GRACE);
        for (DaySlot slot : slots) {
            if (slot.at().isAfter(now)) {
                fires.add(slotFire(slot, DayFireStatus.SCHEDULED));
            } else if (slot.at().isBefore(missedBefore) && !satisfied(slot, rows) && afterChange(slot, changedAt)) {
                fires.add(slotFire(slot, DayFireStatus.MISSED));
            }
        }
        return fires;
    }

    /**
     * A paused job: the slots it would have had that no log row stands for, never MISSED, past or future, but
     * only from when its schedule last changed (a pause is one): a slot before the pause was not paused.
     */
    static List<Fire> pausedFires(List<DaySlot> wouldBe, List<SchedulerFireLogEntity> rows, Instant changedAt) {
        List<Fire> fires = new ArrayList<>();
        for (DaySlot slot : wouldBe) {
            if (!satisfied(slot, rows) && afterChange(slot, changedAt)) {
                fires.add(slotFire(slot, DayFireStatus.PAUSED));
            }
        }
        return fires;
    }

    private static boolean afterChange(DaySlot slot, Instant changedAt) {
        return changedAt == null || slot.at().isAfter(changedAt);
    }

    private static Fire slotFire(DaySlot slot, DayFireStatus status) {
        return new Fire(slot.at(), status, null, null, null, null, slot.fallback(), false);
    }

    /** Whether a log row stands for an expected fire: not an admin "Run now", and close enough in time. */
    private static boolean satisfies(SchedulerFireLogEntity row, DaySlot slot) {
        return row.getTriggerKind() != SchedulerFireTrigger.MANUAL
                && Duration.between(slot.at(), row.getFiredAt()).abs().compareTo(MATCH_TOLERANCE) <= 0;
    }

    private static boolean satisfied(DaySlot slot, List<SchedulerFireLogEntity> rows) {
        return rows.stream().anyMatch(row -> satisfies(row, slot));
    }

    private static boolean fallbackOf(List<DaySlot> slots, SchedulerFireLogEntity row) {
        return slots.stream().anyMatch(slot -> slot.fallback() && satisfies(row, slot));
    }

    /** A logged fire: the row's own status, or the linked run's status, end time and (when bad) failure reason. */
    static Fire loggedFire(SchedulerFireLogEntity row, PipelineRunEntity run, boolean fallback) {
        DayFireStatus status = DayFireStatus.valueOf(row.getStatus().name());
        Instant completedAt = row.getCompletedAt();
        String summary = row.getSummary();
        if (run != null) {
            status = fromPipeline(run.getStatus());
            completedAt = run.getCompletedAt();
            String reason = run.getFailureReason();
            if ((status == DayFireStatus.FAILED || status == DayFireStatus.PARTIAL) && reason != null
                    && !reason.isBlank()) {
                summary = reason.length() <= DynamicSchedulerService.MAX_SUMMARY_LENGTH ? reason
                        : reason.substring(0, DynamicSchedulerService.MAX_SUMMARY_LENGTH);
            }
        }
        return new Fire(row.getFiredAt(), status, summary, row.getFiredAt(), completedAt,
                row.getTriggerKind().name(), fallback, run != null);
    }

    private static DayFireStatus fromPipeline(PipelineRunStatus status) {
        return switch (status) {
            case RUNNING -> DayFireStatus.RUNNING;
            case COMPLETED -> DayFireStatus.SUCCEEDED;
            case DEGRADED -> DayFireStatus.PARTIAL;
            case FAILED -> DayFireStatus.FAILED;
        };
    }
}
