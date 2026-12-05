package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.service.SchedulerDayService.DayFireStatus;
import com.gregochr.goldenhour.service.SchedulerDayService.DayJob;
import com.gregochr.goldenhour.service.SchedulerDayService.Problem;
import com.gregochr.goldenhour.service.SchedulerDayService.RepeatingSchedule;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins {@link RepeatingJobView}, the step methods behind a repeating job, with exact values. The clock-change days
 * are 28 March 2027 (23 hours) and 31 October 2027 (25 hours): a five-minute cron counts 276 and 300 fires on them.
 */
class RepeatingJobViewTest {

    private static final Instant DAY_START = Instant.parse("2027-03-05T00:00:00Z");
    private static final Instant DAY_END = Instant.parse("2027-03-06T00:00:00Z");
    private static final Instant NOON = Instant.parse("2027-03-05T12:00:00Z");

    private final DynamicSchedulerService scheduler = mock(DynamicSchedulerService.class);
    private final RepeatingJobView view = new RepeatingJobView(scheduler);

    private static SchedulerJobConfigEntity.SchedulerJobConfigEntityBuilder job(ScheduleType type) {
        return SchedulerJobConfigEntity.builder().id(1L).jobKey("poller").displayName("Poller").scheduleType(type)
                .status(SchedulerJobStatus.ACTIVE).updatedAt(NOON);
    }

    private static SchedulerJobConfigEntity cron(String expression) {
        return job(ScheduleType.CRON).cronExpression(expression).build();
    }

    private static SchedulerJobConfigEntity delay(Long delayMs) {
        return job(ScheduleType.FIXED_DELAY).fixedDelayMs(delayMs).build();
    }

    private static SchedulerFireLogEntity problemRow(int minute, SchedulerFireStatus status) {
        SchedulerFireLogEntity row = new SchedulerFireLogEntity();
        row.setJobKey("poller");
        row.setFiredAt(DAY_START.plusSeconds(60L * minute));
        row.setStatus(status);
        row.setTriggerKind(SchedulerFireTrigger.SCHEDULED);
        row.setSummary("problem " + minute);
        return row;
    }

    private static List<DynamicSchedulerService.ScheduledFire> fires(int count) {
        List<DynamicSchedulerService.ScheduledFire> fires = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            fires.add(new DynamicSchedulerService.ScheduledFire(DAY_START.plusSeconds(60L * i), false));
        }
        return fires;
    }

    // ---- countsByStatus ----

    @Test
    @DisplayName("countsByStatus: with nothing counted every status is named with zero, in the enum's order")
    void countsByStatusEmptyNamesEveryStatusWithZero() {
        Map<String, Long> counts = RepeatingJobView.countsByStatus(Map.of());

        assertThat(counts.keySet()).containsExactly("RUNNING", "SUCCEEDED", "PARTIAL", "FAILED", "SKIPPED");
        assertThat(counts.values()).containsOnly(0L);
    }

    @Test
    @DisplayName("countsByStatus: counted statuses carry their totals and the rest stay zero")
    void countsByStatusCarriesTotals() {
        Map<SchedulerFireStatus, Long> byStatus = new EnumMap<>(SchedulerFireStatus.class);
        byStatus.put(SchedulerFireStatus.FAILED, 3L);
        byStatus.put(SchedulerFireStatus.SUCCEEDED, 41L);

        Map<String, Long> counts = RepeatingJobView.countsByStatus(byStatus);

        assertThat(counts).containsEntry("FAILED", 3L).containsEntry("SUCCEEDED", 41L)
                .containsEntry("RUNNING", 0L).containsEntry("SKIPPED", 0L).containsEntry("PARTIAL", 0L);
    }

    // ---- newestProblems ----

    @Test
    @DisplayName("newestProblems: with nothing omitted every row is served, oldest first, with its own status")
    void newestProblemsServesEveryRowWhenNoneOmitted() {
        List<Problem> problems = RepeatingJobView.newestProblems(
                List.of(problemRow(1, SchedulerFireStatus.FAILED), problemRow(2, SchedulerFireStatus.PARTIAL)), 0);

        assertThat(problems).containsExactly(
                new Problem(DayFireStatus.FAILED, DAY_START.plusSeconds(60), "problem 1"),
                new Problem(DayFireStatus.PARTIAL, DAY_START.plusSeconds(120), "problem 2"));
    }

    @Test
    @DisplayName("newestProblems: the oldest rows are dropped by the omitted count")
    void newestProblemsDropsTheOldest() {
        List<Problem> problems = RepeatingJobView.newestProblems(
                List.of(problemRow(1, SchedulerFireStatus.FAILED), problemRow(2, SchedulerFireStatus.FAILED),
                        problemRow(3, SchedulerFireStatus.PARTIAL)), 2);

        assertThat(problems).containsExactly(
                new Problem(DayFireStatus.PARTIAL, DAY_START.plusSeconds(180), "problem 3"));
    }

    @Test
    @DisplayName("newestProblems: no rows give no problems")
    void newestProblemsEmpty() {
        assertThat(RepeatingJobView.newestProblems(List.of(), 0)).isEmpty();
    }

    // ---- scheduleOf ----

    @Test
    @DisplayName("scheduleOf: a null or blank zone is served as UTC")
    void scheduleOfDefaultsTheZoneToUtc() {
        assertThat(RepeatingJobView.scheduleOf(cron("0 */5 * * * *"))).isEqualTo(
                new RepeatingSchedule("CRON", "0 */5 * * * *", null, "UTC"));
        assertThat(RepeatingJobView.scheduleOf(job(ScheduleType.CRON).cronExpression("0 0 * * * *")
                .timeZone("   ").build())).isEqualTo(new RepeatingSchedule("CRON", "0 0 * * * *", null, "UTC"));
    }

    @Test
    @DisplayName("scheduleOf: a stored zone and a fixed delay are served as stored")
    void scheduleOfServesStoredZoneAndDelay() {
        assertThat(RepeatingJobView.scheduleOf(job(ScheduleType.CRON).cronExpression("0 0 * * * *")
                .timeZone("Europe/London").build())).isEqualTo(
                        new RepeatingSchedule("CRON", "0 0 * * * *", null, "Europe/London"));
        assertThat(RepeatingJobView.scheduleOf(delay(60_000L))).isEqualTo(
                new RepeatingSchedule("FIXED_DELAY", null, 60_000L, "UTC"));
    }

    // ---- fixedDelayCount ----

    @Test
    @DisplayName("fixedDelayCount: a null, zero or negative delay counts zero")
    void fixedDelayCountWithoutAPositiveDelayIsZero() {
        assertThat(RepeatingJobView.fixedDelayCount(null, DAY_START, NOON)).isZero();
        assertThat(RepeatingJobView.fixedDelayCount(0L, DAY_START, NOON)).isZero();
        assertThat(RepeatingJobView.fixedDelayCount(-5L, DAY_START, NOON)).isZero();
    }

    @Test
    @DisplayName("fixedDelayCount: elapsed time over the delay, rounded down")
    void fixedDelayCountDividesAndRoundsDown() {
        assertThat(RepeatingJobView.fixedDelayCount(600_000L, DAY_START, NOON)).isEqualTo(72L);
        assertThat(RepeatingJobView.fixedDelayCount(7_000_000L, DAY_START, NOON)).isEqualTo(6L);
        assertThat(RepeatingJobView.fixedDelayCount(1L, DAY_START, DAY_START.plusMillis(1))).isEqualTo(1L);
    }

    // ---- cronCount ----

    @Test
    @DisplayName("cronCount: counts a five-minute cron from midnight to noon inclusive of both ends")
    void cronCountIncludesTheEndInstant() {
        assertThat(RepeatingJobView.cronCount(cron("0 */5 * * * *"), DAY_START, NOON, DAY_END)).isEqualTo(145L);
    }

    @Test
    @DisplayName("cronCount: never counts the day's exclusive end even when to reaches it")
    void cronCountExcludesTheDayEnd() {
        assertThat(RepeatingJobView.cronCount(cron("0 */5 * * * *"), DAY_START, DAY_END, DAY_END)).isEqualTo(288L);
        assertThat(RepeatingJobView.cronCount(cron("0 */5 * * * *"), DAY_START,
                DAY_END.plusSeconds(3600), DAY_END)).isEqualTo(288L);
    }

    @Test
    @DisplayName("cronCount: a cron with no fire in the window counts zero")
    void cronCountZeroWhenNoSlotFallsInTheWindow() {
        assertThat(RepeatingJobView.cronCount(cron("0 0 18 * * *"), DAY_START, NOON, DAY_END)).isZero();
    }

    // ---- expectedCount ----

    @Test
    @DisplayName("expectedCount: a job that is not ACTIVE expects nothing")
    void expectedCountZeroWhenNotActive() {
        SchedulerJobConfigEntity paused = job(ScheduleType.FIXED_DELAY).fixedDelayMs(600_000L)
                .status(SchedulerJobStatus.PAUSED).build();

        assertThat(view.expectedCount(paused, NOON, DAY_START, DAY_END)).isZero();
    }

    @Test
    @DisplayName("expectedCount: nothing is expected when now is the day's start or before it")
    void expectedCountZeroWhenNoTimeHasPassed() {
        assertThat(view.expectedCount(delay(600_000L), DAY_START, DAY_START, DAY_END)).isZero();
        assertThat(view.expectedCount(delay(600_000L), DAY_START.minusSeconds(60), DAY_START, DAY_END)).isZero();
    }

    @Test
    @DisplayName("expectedCount: a fixed delay counts elapsed time over the delay up to now")
    void expectedCountFixedDelayUpToNow() {
        assertThat(view.expectedCount(delay(600_000L), NOON, DAY_START, DAY_END)).isEqualTo(72L);
        assertThat(view.expectedCount(delay(null), NOON, DAY_START, DAY_END)).isZero();
    }

    @Test
    @DisplayName("expectedCount: a day already over is counted only up to its end")
    void expectedCountCapsAtTheDayEnd() {
        Instant later = DAY_END.plusSeconds(86_400);

        assertThat(view.expectedCount(delay(600_000L), later, DAY_START, DAY_END)).isEqualTo(144L);
        assertThat(view.expectedCount(cron("0 */5 * * * *"), later, DAY_START, DAY_END)).isEqualTo(288L);
    }

    @Test
    @DisplayName("expectedCount: counting starts from a schedule change later than the day's start, not earlier")
    void expectedCountStartsFromTheScheduleChange() {
        Instant changedAt = Instant.parse("2027-03-05T06:00:00Z");
        SchedulerJobConfigEntity late = job(ScheduleType.FIXED_DELAY).fixedDelayMs(600_000L)
                .scheduleChangedAt(changedAt).build();
        SchedulerJobConfigEntity early = job(ScheduleType.FIXED_DELAY).fixedDelayMs(600_000L)
                .scheduleChangedAt(DAY_START.minusSeconds(3600)).build();

        assertThat(view.expectedCount(late, NOON, DAY_START, DAY_END)).isEqualTo(36L);
        assertThat(view.expectedCount(early, NOON, DAY_START, DAY_END)).isEqualTo(72L);
    }

    @Test
    @DisplayName("expectedCount: a schedule change in the future leaves nothing to count")
    void expectedCountZeroWhenTheChangeIsAfterNow() {
        SchedulerJobConfigEntity changed = job(ScheduleType.FIXED_DELAY).fixedDelayMs(600_000L)
                .scheduleChangedAt(NOON.plusSeconds(60)).build();

        assertThat(view.expectedCount(changed, NOON, DAY_START, DAY_END)).isZero();
    }

    @Test
    @DisplayName("expectedCount: a cron job in London time counts 276 fires on the 23 hour day and 300 on the 25")
    void expectedCountOnTheClockChangeDays() {
        SchedulerJobConfigEntity london = job(ScheduleType.CRON).cronExpression("0 */5 * * * *")
                .timeZone("Europe/London").build();
        Instant springStart = Instant.parse("2027-03-28T00:00:00Z");
        Instant springEnd = Instant.parse("2027-03-28T23:00:00Z");
        Instant fallStart = Instant.parse("2027-10-30T23:00:00Z");
        Instant fallEnd = Instant.parse("2027-11-01T00:00:00Z");

        assertThat(view.expectedCount(london, springEnd, springStart, springEnd)).isEqualTo(276L);
        assertThat(view.expectedCount(london, fallEnd, fallStart, fallEnd)).isEqualTo(300L);
    }

    // ---- ticks ----

    @Test
    @DisplayName("ticks: a fixed-delay job has none and never asks the scheduler")
    void ticksNullForFixedDelay() {
        assertThat(view.ticks(delay(60_000L), DAY_START, DAY_END)).isNull();
        verifyNoInteractions(scheduler);
    }

    @Test
    @DisplayName("ticks: a cron's slots are listed in order when fewer than the cap")
    void ticksListsSlotsBelowTheCap() {
        SchedulerJobConfigEntity config = cron("0 * * * * *");
        when(scheduler.firesIgnoringStatus(config, DAY_START.minusSeconds(1), DAY_END)).thenReturn(fires(99));

        List<Instant> ticks = view.ticks(config, DAY_START, DAY_END);

        assertThat(ticks).hasSize(99);
        assertThat(ticks.get(0)).isEqualTo(DAY_START);
        assertThat(ticks.get(98)).isEqualTo(DAY_START.plusSeconds(98 * 60L));
    }

    @Test
    @DisplayName("ticks: a cron whose list reached the cap of 100 is too busy to list")
    void ticksNullAtTheCap() {
        SchedulerJobConfigEntity config = cron("0 * * * * *");
        when(scheduler.firesIgnoringStatus(config, DAY_START.minusSeconds(1), DAY_END)).thenReturn(fires(100));

        assertThat(view.ticks(config, DAY_START, DAY_END)).isNull();
    }

    @Test
    @DisplayName("ticks: a cron with no slots on the day lists an empty set")
    void ticksEmptyWhenNoSlots() {
        SchedulerJobConfigEntity config = cron("0 0 18 * * *");
        when(scheduler.firesIgnoringStatus(config, DAY_START.minusSeconds(1), DAY_END)).thenReturn(List.of());

        assertThat(view.ticks(config, DAY_START, DAY_END)).isEmpty();
    }

    // ---- repeatingJob ----

    @Test
    @DisplayName("repeatingJob: serves the schedule, expected count, counts, newest 50 problems and how many were "
            + "omitted")
    void repeatingJobAssemblesEveryPart() {
        SchedulerJobConfigEntity config = delay(600_000L);
        Map<SchedulerFireStatus, Long> byStatus = new EnumMap<>(SchedulerFireStatus.class);
        byStatus.put(SchedulerFireStatus.FAILED, 52L);
        List<SchedulerFireLogEntity> rows = new ArrayList<>();
        for (int i = 1; i <= 52; i++) {
            rows.add(problemRow(i, SchedulerFireStatus.FAILED));
        }

        DayJob job = view.repeatingJob(config, byStatus, rows, NOON, DAY_START, DAY_END);

        assertThat(job.jobKey()).isEqualTo("poller");
        assertThat(job.displayName()).isEqualTo("Poller");
        assertThat(job.kind()).isEqualTo(SchedulerDayService.Kind.REPEATING);
        assertThat(job.fires()).isNull();
        assertThat(job.schedule()).isEqualTo(new RepeatingSchedule("FIXED_DELAY", null, 600_000L, "UTC"));
        assertThat(job.expectedCount()).isEqualTo(72L);
        assertThat(job.counts()).containsEntry("FAILED", 52L).containsEntry("SUCCEEDED", 0L);
        assertThat(job.problemsOmitted()).isEqualTo(2);
        assertThat(job.problems()).hasSize(50);
        assertThat(job.problems().get(0).summary()).isEqualTo("problem 3");
        assertThat(job.problems().get(49).summary()).isEqualTo("problem 52");
        assertThat(job.ticks()).isNull();
    }

    @Test
    @DisplayName("repeatingJob: exactly 50 problems omit none, and none at all omit none")
    void repeatingJobOmitsNothingAtOrBelowTheLimit() {
        List<SchedulerFireLogEntity> fifty = new ArrayList<>();
        for (int i = 1; i <= 50; i++) {
            fifty.add(problemRow(i, SchedulerFireStatus.PARTIAL));
        }

        DayJob full = view.repeatingJob(delay(600_000L), Map.of(), fifty, NOON, DAY_START, DAY_END);
        DayJob empty = view.repeatingJob(delay(600_000L), Map.of(), List.of(), NOON, DAY_START, DAY_END);

        assertThat(full.problemsOmitted()).isZero();
        assertThat(full.problems()).hasSize(50);
        assertThat(empty.problemsOmitted()).isZero();
        assertThat(empty.problems()).isEmpty();
    }
}
