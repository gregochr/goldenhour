package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SolarEvent;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.repository.SchedulerFireLogRepository;
import com.gregochr.goldenhour.service.ScheduledJobFires.DaySlot;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * The data behind the Scheduler "Day's jobs" picture: what every job did, or is expected to do, on one UK civil day
 * (scheduler-redesign-plan.md D6).
 *
 * <p><b>Two shapes of job.</b> A <em>scheduled</em> job (a solar job, or a cron that fires at most
 * {@value DynamicSchedulerService#REPEATING_FIRES_PER_DAY} times in the day) lists each of its fires. A
 * <em>repeating</em> job (fixed-delay, or a busier cron) lists none: it serves the schedule, how many fires were
 * expected so far, the count of its fires by status, and only its FAILED and PARTIAL fires individually.
 *
 * <p><b>Fire status.</b> Past fires come from {@code scheduler_fire_log}, read once for every scheduled job. A fire
 * linked to a pipeline run (the three forecast cycles, whose scheduler thread returns after the submit phase) takes
 * its end time and status from the run, mapped as: {@code RUNNING} to RUNNING, {@code COMPLETED} to SUCCEEDED,
 * {@code DEGRADED} (briefed, but some submissions were lost) to PARTIAL, {@code FAILED} to FAILED; a FAILED or
 * PARTIAL run's {@code failure_reason} replaces the fire's summary. Fires still to come are
 * {@link DynamicSchedulerService#firesWithFallback} fires after now, status SCHEDULED, none for a paused or
 * off-in-config job.
 *
 * <p><b>Paused jobs and ticks.</b> A paused scheduled job lists its would-be fires (status PAUSED, never MISSED) from
 * {@link DynamicSchedulerService#firesIgnoringStatus}, the same arithmetic with the status guard dropped; a job off
 * in config lists none (a repeating job off in config is not served at all). A repeating cron job also lists its
 * slot instants as {@code ticks} (null for a fixed-delay job or a cron too busy to list, which the client draws as a
 * band).
 *
 * <p><b>MISSED.</b> An expected fire is MISSED when it is more than {@value #MISSED_GRACE_MINUTES} minutes in the
 * past, no log row that was not an admin "Run now" lies within {@value #MATCH_TOLERANCE_MINUTES} minutes of it, and
 * the job's {@code schedule_changed_at} (when set) is before it. A catch-up row counts like a scheduled one. ⚠️
 * Caveat: there is no schedule history, so expected fires are computed from the schedule <em>as it is now</em>;
 * the {@code schedule_changed_at} cut-off hides the days a schedule edit, type switch, pause or resume could have
 * made wrong, but a fire log trimmed by retention (14 days) simply shows no row.
 *
 * <p>Read-only; the clock is the injected real one ({@code /api/admin} is never rewound).
 */
@Service
public class SchedulerDayService {

    /** How many days either side of today the endpoint serves. */
    static final int RANGE_DAYS = 7;

    /** A slot this recently past is still within its start-up leeway, not yet MISSED. */
    static final int MISSED_GRACE_MINUTES = 2;

    /** How close a log row's start must be to an expected fire to count as that fire. */
    static final int MATCH_TOLERANCE_MINUTES = 2;

    /** The most individual FAILED/PARTIAL fires listed for one repeating job. */
    static final int MAX_PROBLEMS = 50;

    private static final ZoneId LONDON = ZoneId.of(DynamicSchedulerService.UK_ZONE_ID);
    private static final List<SchedulerFireStatus> PROBLEM_STATUSES =
            List.of(SchedulerFireStatus.FAILED, SchedulerFireStatus.PARTIAL);

    /** How a fire is shown: the stored statuses, plus the two that are never stored. */
    public enum DayFireStatus {
        /** Expected, in the future. */
        SCHEDULED,
        /** Started, not finished. */
        RUNNING,
        /** Did its work. */
        SUCCEEDED,
        /** Ran, but some work failed or was left undone. */
        PARTIAL,
        /** Threw or reported failure. */
        FAILED,
        /** Deliberately did nothing. */
        SKIPPED,
        /** Expected in the past and left no log row (served only, never stored). */
        MISSED,
        /** A paused job's would-be fire (served only, never stored); never counted as missed. */
        PAUSED
    }

    /** Whether a job lists its fires or is summarised. */
    public enum Kind {
        /** Lists each fire. */
        SCHEDULED,
        /** Lists none: serves counts and problems. */
        REPEATING
    }

    /**
     * One fire of a scheduled job.
     *
     * @param at          when it fired, or was expected to
     * @param status      how it is shown
     * @param summary     the one-line outcome, or null
     * @param startedAt   when it started, or null for a SCHEDULED or MISSED fire
     * @param completedAt when it ended, or null while running, for a SCHEDULED or MISSED fire
     * @param trigger     {@code SCHEDULED}, {@code MANUAL} or {@code CATCH_UP}; null for a SCHEDULED or MISSED fire
     * @param fallback    whether a solar job's fire for that day came from its stored fallback cron
     * @param runLinked   whether the fire is linked to a pipeline run (a forecast cycle that really ran), so a screen
     *                    can tell a FAILED cycle with a run from a FAILED one without
     */
    public record Fire(Instant at, DayFireStatus status, String summary, Instant startedAt, Instant completedAt,
            String trigger, boolean fallback, boolean runLinked) {
    }

    /**
     * A repeating job's schedule.
     *
     * @param scheduleType   {@code CRON} or {@code FIXED_DELAY}
     * @param cronExpression the cron, or null
     * @param delayMs        the fixed delay in ms, or null
     * @param timeZone       the zone a cron is read in ({@code UTC} when none is stored)
     */
    public record RepeatingSchedule(String scheduleType, String cronExpression, Long delayMs, String timeZone) {
    }

    /**
     * One FAILED or PARTIAL fire of a repeating job.
     *
     * @param status  FAILED or PARTIAL
     * @param at      when it fired
     * @param summary the one-line outcome, or null
     */
    public record Problem(DayFireStatus status, Instant at, String summary) {
    }

    /**
     * One job on the day.
     *
     * @param jobKey          the job key
     * @param displayName     the job's display name
     * @param kind            SCHEDULED (lists {@code fires}) or REPEATING (serves the rest)
     * @param fires           a scheduled job's fires in time order; null for a repeating job
     * @param schedule        a repeating job's schedule; null for a scheduled job
     * @param expectedCount   how many fires a repeating job should have had so far today; null for a scheduled job
     * @param counts          a repeating job's fires by stored status (every status present); null for a scheduled job
     * @param problems        a repeating job's FAILED and PARTIAL fires, oldest first, at most
     *                        {@value #MAX_PROBLEMS} (the newest); null for a scheduled job
     * @param problemsOmitted how many older problems were left out of {@code problems}; null for a scheduled job
     * @param ticks           a repeating cron job's slot instants that day, in order, when there are fewer than
     *                        {@value DynamicSchedulerService#MAX_FIRES_LISTED}; null for a fixed-delay job, a cron
     *                        too busy to list (the client draws a band) and a scheduled job
     */
    public record DayJob(String jobKey, String displayName, Kind kind, List<Fire> fires, RepeatingSchedule schedule,
            Long expectedCount, Map<String, Long> counts, List<Problem> problems, Integer problemsOmitted,
            List<Instant> ticks) {
    }

    /**
     * The day's tally of failing repeating jobs.
     *
     * @param failedRuns       FAILED fires across every repeating job
     * @param jobsWithFailures repeating jobs with at least one FAILED fire
     */
    public record RepeatingTally(long failedRuns, int jobsWithFailures) {
    }

    /**
     * An active job with no fire on the day that does fire on other days.
     *
     * @param jobKey      the job key
     * @param displayName the display name
     * @param nextFireAt  its next fire from now
     */
    public record NotOnThisDay(String jobKey, String displayName, Instant nextFireAt) {
    }

    /**
     * The whole day.
     *
     * @param date              the UK civil date
     * @param isToday           whether it is today
     * @param now               the real clock's instant
     * @param dayStart          the start of the UK civil day (23 or 25 hours long on a clock-change day)
     * @param dayEnd            the end of the UK civil day
     * @param zoneLabelAtStart  {@code GMT} or {@code BST} at the start
     * @param zoneLabelAtEnd    {@code GMT} or {@code BST} at the end
     * @param sunrise           sunrise at the solar schedules' reference point, or null if it does not occur
     * @param sunset            sunset there, or null
     * @param jobs              every job
     * @param repeatingTally    the failed-run tally of the repeating jobs
     * @param watchdog          the forecast-cycle watchdog's windows for the day (the evening entry carries
     *                          {@code deadlineAt}, its real deadline from the day's run, or null)
     * @param notOnThisDay      active jobs with no fire on the day
     */
    public record Day(LocalDate date, boolean isToday, Instant now, Instant dayStart, Instant dayEnd,
            String zoneLabelAtStart, String zoneLabelAtEnd, Instant sunrise, Instant sunset, List<DayJob> jobs,
            RepeatingTally repeatingTally, List<ForecastCycleWatchdog.Deadlines> watchdog,
            List<NotOnThisDay> notOnThisDay) {
    }

    private final DynamicSchedulerService scheduler;
    private final SchedulerFireLogRepository fireLog;
    private final PipelineRunRepository pipelineRuns;
    private final ForecastCycleWatchdog watchdog;
    private final SolarTriggerFactory solar;
    private final Clock clock;
    private final RepeatingJobView repeatingView;

    /**
     * Constructs the service.
     *
     * @param scheduler    the scheduler, for its fire arithmetic and job rows
     * @param fireLog      the scheduler fire log
     * @param pipelineRuns the pipeline runs a cycle fire is linked to
     * @param watchdog     the source of the watchdog windows
     * @param solar        the sunrise and sunset calculator at the solar schedules' reference point
     * @param clock        the application clock
     */
    public SchedulerDayService(DynamicSchedulerService scheduler, SchedulerFireLogRepository fireLog,
            PipelineRunRepository pipelineRuns, ForecastCycleWatchdog watchdog, SolarTriggerFactory solar,
            Clock clock) {
        this.scheduler = scheduler;
        this.fireLog = fireLog;
        this.pipelineRuns = pipelineRuns;
        this.watchdog = watchdog;
        this.solar = solar;
        this.clock = clock;
        this.repeatingView = new RepeatingJobView(scheduler);
    }

    /** The jobs of one day, split by shape: those that list their fires and those that are summarised. */
    private record JobSplit(List<SchedulerJobConfigEntity> scheduled, List<SchedulerJobConfigEntity> repeating) {
    }

    /** The instants a day is read between: the real now, the day's start and its exclusive end. */
    private record DayWindow(Instant now, Instant dayStart, Instant dayEnd) {

        /** One second before the day starts, the lower bound the scheduler's fire arithmetic takes. */
        Instant dayAfter() {
            return dayStart.minusSeconds(1);
        }
    }

    /**
     * Builds one UK civil day.
     *
     * @param requested the UK civil date, or null for today
     * @return the day
     * @throws IllegalArgumentException if the date is more than {@value #RANGE_DAYS} days from today
     */
    public Day day(LocalDate requested) {
        Instant now = clock.instant();
        LocalDate today = ForecastHorizon.today(clock);
        LocalDate date = resolveDate(requested, today);
        DayWindow window = new DayWindow(now, date.atStartOfDay(LONDON).toInstant(),
                date.plusDays(1).atStartOfDay(LONDON).toInstant());

        JobSplit split = splitJobs(window);
        Map<String, List<SchedulerFireLogEntity>> rowsByJob = rowsByJob(split.scheduled(), window.dayStart(),
                window.dayEnd());
        Map<Long, PipelineRunEntity> runs = linkedRuns(rowsByJob);
        Map<String, Map<SchedulerFireStatus, Long>> counts = counts(window.dayStart(), window.dayEnd());
        Map<String, List<SchedulerFireLogEntity>> problemsByJob = problemsByJob(split.repeating(),
                window.dayStart(), window.dayEnd());

        List<DayJob> jobs = new ArrayList<>();
        List<NotOnThisDay> notOnThisDay = new ArrayList<>();
        addScheduledJobs(jobs, notOnThisDay, split.scheduled(), rowsByJob, runs, window);
        RepeatingTally tally = addRepeatingJobs(jobs, split.repeating(), counts, problemsByJob, window);

        List<ForecastCycleWatchdog.Deadlines> windows = watchdogWindows(date, rowsByJob, runs);
        return new Day(date, date.equals(today), now, window.dayStart(), window.dayEnd(), zoneLabel(window.dayStart()),
                zoneLabel(window.dayEnd().minusSeconds(1)), solar.eventInstant(SolarEvent.SUNRISE, date),
                solar.eventInstant(SolarEvent.SUNSET, date), jobs, tally, windows, notOnThisDay);
    }

    /** The requested date, or today for null; throws when it is more than {@code RANGE_DAYS} from today. */
    private static LocalDate resolveDate(LocalDate requested, LocalDate today) {
        LocalDate date = requested == null ? today : requested;
        if (Math.abs(ChronoUnit.DAYS.between(today, date)) > RANGE_DAYS) {
            throw new IllegalArgumentException("date must be within " + RANGE_DAYS + " days of today (" + today + ")");
        }
        return date;
    }

    private JobSplit splitJobs(DayWindow window) {
        List<SchedulerJobConfigEntity> scheduled = new ArrayList<>();
        List<SchedulerJobConfigEntity> repeating = new ArrayList<>();
        for (SchedulerJobConfigEntity config : scheduler.getAll()) {
            (scheduler.isRepeating(config, window.dayAfter(), window.dayEnd()) ? repeating : scheduled).add(config);
        }
        return new JobSplit(scheduled, repeating);
    }

    /** Adds each scheduled job, and notes an active one with no fire on the day that does fire on other days. */
    private void addScheduledJobs(List<DayJob> jobs, List<NotOnThisDay> notOnThisDay,
            List<SchedulerJobConfigEntity> scheduled, Map<String, List<SchedulerFireLogEntity>> rowsByJob,
            Map<Long, PipelineRunEntity> runs, DayWindow window) {
        for (SchedulerJobConfigEntity config : scheduled) {
            List<DaySlot> slots = toSlots(scheduler.firesWithFallback(config, window.dayAfter(), window.dayEnd()));
            List<DaySlot> wouldBe = config.getStatus() == SchedulerJobStatus.PAUSED
                    ? toSlots(scheduler.firesIgnoringStatus(config, window.dayAfter(), window.dayEnd()))
                    : List.of();
            jobs.add(ScheduledJobFires.scheduledJob(config, slots, wouldBe,
                    rowsByJob.getOrDefault(config.getJobKey(), List.of()), runs, window.now()));
            if (slots.isEmpty() && config.getStatus() == SchedulerJobStatus.ACTIVE) {
                Instant next = scheduler.calculateNextFireTime(config);
                if (next != null) {
                    notOnThisDay.add(new NotOnThisDay(config.getJobKey(), config.getDisplayName(), next));
                }
            }
        }
    }

    private static List<DaySlot> toSlots(List<DynamicSchedulerService.ScheduledFire> fires) {
        return fires.stream().map(f -> new DaySlot(f.at(), f.fallback())).toList();
    }

    /** Adds each repeating job that is not off in config, and tallies the FAILED fires across them. */
    private RepeatingTally addRepeatingJobs(List<DayJob> jobs, List<SchedulerJobConfigEntity> repeating,
            Map<String, Map<SchedulerFireStatus, Long>> counts,
            Map<String, List<SchedulerFireLogEntity>> problemsByJob, DayWindow window) {
        long failedRuns = 0;
        int jobsWithFailures = 0;
        for (SchedulerJobConfigEntity config : repeating) {
            if (config.getStatus() == SchedulerJobStatus.DISABLED_BY_CONFIG) {
                continue;
            }
            Map<SchedulerFireStatus, Long> byStatus = counts.getOrDefault(config.getJobKey(), Map.of());
            jobs.add(repeatingView.repeatingJob(config, byStatus,
                    problemsByJob.getOrDefault(config.getJobKey(), List.of()), window.now(), window.dayStart(),
                    window.dayEnd()));
            long failed = byStatus.getOrDefault(SchedulerFireStatus.FAILED, 0L);
            failedRuns += failed;
            jobsWithFailures += failed > 0 ? 1 : 0;
        }
        return new RepeatingTally(failedRuns, jobsWithFailures);
    }

    /** The watchdog's windows for the day; a budgeted (evening) window carries its real deadline from the run. */
    private List<ForecastCycleWatchdog.Deadlines> watchdogWindows(LocalDate date,
            Map<String, List<SchedulerFireLogEntity>> rowsByJob, Map<Long, PipelineRunEntity> runs) {
        return ForecastCycleJobs.allCycleJobs().stream()
                .flatMap(job -> watchdog.deadlines(job.key(), date).stream())
                .map(window -> window.budgetMinutes() == null ? window
                        : window.withDeadlineAt(eveningDeadline(window.jobKey(), rowsByJob, runs)))
                .toList();
    }

    /**
     * The evening run's real deadline for the day, by the watchdog's own rule, from the run linked to the job's
     * newest fire that has one (a SKIPPED fire's run is not the cycle). Null with no such run.
     */
    private Instant eveningDeadline(String jobKey, Map<String, List<SchedulerFireLogEntity>> rowsByJob,
            Map<Long, PipelineRunEntity> runs) {
        List<SchedulerFireLogEntity> rows = rowsByJob.getOrDefault(jobKey, List.of());
        for (int i = rows.size() - 1; i >= 0; i--) {
            SchedulerFireLogEntity row = rows.get(i);
            PipelineRunEntity run = row.getPipelineRunId() == null ? null : runs.get(row.getPipelineRunId());
            if (run != null && row.getStatus() != SchedulerFireStatus.SKIPPED) {
                return watchdog.eveningDeadline(run);
            }
        }
        return null;
    }

    private static String zoneLabel(Instant instant) {
        return LONDON.getRules().isDaylightSavings(instant) ? "BST" : "GMT";
    }

    private Map<String, List<SchedulerFireLogEntity>> rowsByJob(List<SchedulerJobConfigEntity> scheduled,
            Instant dayStart, Instant dayEnd) {
        if (scheduled.isEmpty()) {
            return Map.of();
        }
        return fireLog.findByJobKeyInAndFiredAtGreaterThanEqualAndFiredAtLessThanOrderByFiredAtAsc(
                scheduled.stream().map(SchedulerJobConfigEntity::getJobKey).toList(), dayStart, dayEnd).stream()
                .collect(Collectors.groupingBy(SchedulerFireLogEntity::getJobKey));
    }

    private Map<Long, PipelineRunEntity> linkedRuns(Map<String, List<SchedulerFireLogEntity>> rowsByJob) {
        List<Long> ids = rowsByJob.values().stream().flatMap(List::stream)
                .map(SchedulerFireLogEntity::getPipelineRunId).filter(Objects::nonNull).distinct().toList();
        if (ids.isEmpty()) {
            return Map.of();
        }
        return pipelineRuns.findAllById(ids).stream()
                .collect(Collectors.toMap(PipelineRunEntity::getId, Function.identity()));
    }

    private Map<String, Map<SchedulerFireStatus, Long>> counts(Instant dayStart, Instant dayEnd) {
        Map<String, Map<SchedulerFireStatus, Long>> result = new LinkedHashMap<>();
        for (SchedulerFireLogRepository.FireCount count : fireLog.countByJobAndStatus(dayStart, dayEnd)) {
            result.computeIfAbsent(count.getJobKey(), k -> new EnumMap<>(SchedulerFireStatus.class))
                    .put(count.getStatus(), count.getTotal());
        }
        return result;
    }

    private Map<String, List<SchedulerFireLogEntity>> problemsByJob(List<SchedulerJobConfigEntity> repeating,
            Instant dayStart, Instant dayEnd) {
        if (repeating.isEmpty()) {
            return Map.of();
        }
        return fireLog.findByJobKeyInAndStatusInAndFiredAtGreaterThanEqualAndFiredAtLessThanOrderByFiredAtAsc(
                repeating.stream().map(SchedulerJobConfigEntity::getJobKey).toList(), PROBLEM_STATUSES, dayStart,
                dayEnd).stream().collect(Collectors.groupingBy(SchedulerFireLogEntity::getJobKey));
    }
}
