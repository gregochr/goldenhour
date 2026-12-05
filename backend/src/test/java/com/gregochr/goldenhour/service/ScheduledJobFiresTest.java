package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.service.ScheduledJobFires.DaySlot;
import com.gregochr.goldenhour.service.SchedulerDayService.DayFireStatus;
import com.gregochr.goldenhour.service.SchedulerDayService.DayJob;
import com.gregochr.goldenhour.service.SchedulerDayService.Fire;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins {@link ScheduledJobFires}, the step methods behind a scheduled job's fire list, with exact values.
 */
class ScheduledJobFiresTest {

    private static final Instant NOW = Instant.parse("2027-03-05T12:00:00Z");
    private static final long RUN_ID = 9L;

    private static SchedulerFireLogEntity row(Instant firedAt, SchedulerFireStatus status,
            SchedulerFireTrigger trigger) {
        SchedulerFireLogEntity row = new SchedulerFireLogEntity();
        row.setJobKey("job");
        row.setFiredAt(firedAt);
        row.setCompletedAt(firedAt.plusSeconds(4));
        row.setStatus(status);
        row.setTriggerKind(trigger);
        row.setSummary("row summary");
        return row;
    }

    private static PipelineRunEntity run(PipelineRunStatus status, String reason) {
        PipelineRunEntity run = new PipelineRunEntity(CycleType.NIGHTLY, Instant.parse("2027-03-05T01:00:00Z"));
        run.setId(RUN_ID);
        run.setStatus(status);
        run.setCompletedAt(Instant.parse("2027-03-05T01:30:00Z"));
        run.setFailureReason(reason);
        return run;
    }

    private static SchedulerFireLogEntity scheduledRow(Instant firedAt) {
        return row(firedAt, SchedulerFireStatus.SUCCEEDED, SchedulerFireTrigger.SCHEDULED);
    }

    // ---- loggedFire ----

    @Test
    @DisplayName("a row with no run is shown as stored: its status, summary and end time, not run-linked")
    void loggedFireWithoutRunIsShownAsStored() {
        Instant firedAt = Instant.parse("2027-03-05T06:00:01Z");
        Fire fire = ScheduledJobFires.loggedFire(row(firedAt, SchedulerFireStatus.SKIPPED,
                SchedulerFireTrigger.CATCH_UP), null, true);

        assertThat(fire).isEqualTo(new Fire(firedAt, DayFireStatus.SKIPPED, "row summary", firedAt,
                firedAt.plusSeconds(4), "CATCH_UP", true, false));
    }

    @Test
    @DisplayName("a linked COMPLETED run replaces the status and end time and keeps the row's summary")
    void loggedFireCompletedRunKeepsRowSummary() {
        Instant firedAt = Instant.parse("2027-03-05T01:00:02Z");
        Fire fire = ScheduledJobFires.loggedFire(row(firedAt, SchedulerFireStatus.SUCCEEDED,
                SchedulerFireTrigger.SCHEDULED), run(PipelineRunStatus.COMPLETED, "ignored reason"), false);

        assertThat(fire).isEqualTo(new Fire(firedAt, DayFireStatus.SUCCEEDED, "row summary", firedAt,
                Instant.parse("2027-03-05T01:30:00Z"), "SCHEDULED", false, true));
    }

    @Test
    @DisplayName("a linked RUNNING run is RUNNING and its failure reason is not used")
    void loggedFireRunningRunKeepsRowSummary() {
        Instant firedAt = Instant.parse("2027-03-05T01:00:02Z");
        Fire fire = ScheduledJobFires.loggedFire(row(firedAt, SchedulerFireStatus.SUCCEEDED,
                SchedulerFireTrigger.SCHEDULED), run(PipelineRunStatus.RUNNING, "reason"), false);

        assertThat(fire.status()).isEqualTo(DayFireStatus.RUNNING);
        assertThat(fire.summary()).isEqualTo("row summary");
    }

    @Test
    @DisplayName("a linked FAILED run's failure reason replaces the summary")
    void loggedFireFailedRunTakesReason() {
        Fire fire = ScheduledJobFires.loggedFire(scheduledRow(NOW), run(PipelineRunStatus.FAILED, "boom"), false);

        assertThat(fire.status()).isEqualTo(DayFireStatus.FAILED);
        assertThat(fire.summary()).isEqualTo("boom");
    }

    @Test
    @DisplayName("a linked DEGRADED run is PARTIAL and its failure reason replaces the summary")
    void loggedFireDegradedRunIsPartialWithReason() {
        Fire fire = ScheduledJobFires.loggedFire(scheduledRow(NOW), run(PipelineRunStatus.DEGRADED, "lost 3"),
                false);

        assertThat(fire.status()).isEqualTo(DayFireStatus.PARTIAL);
        assertThat(fire.summary()).isEqualTo("lost 3");
    }

    @Test
    @DisplayName("a FAILED run with a blank or null reason keeps the row's summary")
    void loggedFireFailedRunWithoutReasonKeepsRowSummary() {
        Fire blank = ScheduledJobFires.loggedFire(scheduledRow(NOW), run(PipelineRunStatus.FAILED, "  "), false);
        Fire none = ScheduledJobFires.loggedFire(scheduledRow(NOW), run(PipelineRunStatus.FAILED, null), false);

        assertThat(blank.summary()).isEqualTo("row summary");
        assertThat(none.summary()).isEqualTo("row summary");
    }

    @Test
    @DisplayName("a reason of exactly 200 characters is kept whole and a longer one is cut to 200")
    void loggedFireTruncatesReasonAtTheLimit() {
        String exact = "a".repeat(200);
        String longer = "b".repeat(201);

        assertThat(ScheduledJobFires.loggedFire(scheduledRow(NOW), run(PipelineRunStatus.FAILED, exact), false)
                .summary()).isEqualTo(exact);
        assertThat(ScheduledJobFires.loggedFire(scheduledRow(NOW), run(PipelineRunStatus.FAILED, longer), false)
                .summary()).isEqualTo("b".repeat(200));
    }

    // ---- loggedFires ----

    @Test
    @DisplayName("loggedFires: no rows give no fires")
    void loggedFiresEmpty() {
        assertThat(ScheduledJobFires.loggedFires(List.of(), List.of(new DaySlot(NOW, true)), Map.of())).isEmpty();
    }

    @Test
    @DisplayName("loggedFires: a row within two minutes of a fallback slot is flagged fallback, a row at three "
            + "minutes is not")
    void loggedFiresFallbackWithinTolerance() {
        DaySlot slot = new DaySlot(NOW, true);
        SchedulerFireLogEntity near = scheduledRow(NOW.plusSeconds(120));
        SchedulerFireLogEntity far = scheduledRow(NOW.plusSeconds(180));

        List<Fire> fires = ScheduledJobFires.loggedFires(List.of(near, far), List.of(slot), Map.of());

        assertThat(fires).extracting(Fire::fallback).containsExactly(true, false);
    }

    @Test
    @DisplayName("loggedFires: a MANUAL row never stands for a fallback slot, and a non-fallback slot never flags")
    void loggedFiresManualAndNonFallbackSlots() {
        SchedulerFireLogEntity manual = row(NOW, SchedulerFireStatus.SUCCEEDED, SchedulerFireTrigger.MANUAL);
        SchedulerFireLogEntity scheduled = scheduledRow(NOW);

        assertThat(ScheduledJobFires.loggedFires(List.of(manual), List.of(new DaySlot(NOW, true)), Map.of())
                .get(0).fallback()).isFalse();
        assertThat(ScheduledJobFires.loggedFires(List.of(scheduled), List.of(new DaySlot(NOW, false)), Map.of())
                .get(0).fallback()).isFalse();
    }

    @Test
    @DisplayName("loggedFires: a row's run is looked up by id; a missing run or a null id leaves it unlinked")
    void loggedFiresLinksRunsById() {
        SchedulerFireLogEntity linked = scheduledRow(NOW);
        linked.setPipelineRunId(RUN_ID);
        SchedulerFireLogEntity dangling = scheduledRow(NOW.plusSeconds(1));
        dangling.setPipelineRunId(RUN_ID + 1);
        SchedulerFireLogEntity unlinked = scheduledRow(NOW.plusSeconds(2));

        List<Fire> fires = ScheduledJobFires.loggedFires(List.of(linked, dangling, unlinked), List.of(),
                Map.of(RUN_ID, run(PipelineRunStatus.FAILED, "x")));

        assertThat(fires).extracting(Fire::runLinked).containsExactly(true, false, false);
        assertThat(fires).extracting(Fire::status)
                .containsExactly(DayFireStatus.FAILED, DayFireStatus.SUCCEEDED, DayFireStatus.SUCCEEDED);
    }

    // ---- expectedFires ----

    @Test
    @DisplayName("expectedFires: a slot after now is SCHEDULED and carries its fallback flag")
    void expectedFiresFutureSlotIsScheduled() {
        Instant at = NOW.plusSeconds(1);

        assertThat(ScheduledJobFires.expectedFires(List.of(new DaySlot(at, true)), List.of(), null, NOW))
                .containsExactly(new Fire(at, DayFireStatus.SCHEDULED, null, null, null, null, true, false));
    }

    @Test
    @DisplayName("expectedFires: a slot at exactly now, or exactly two minutes past, is neither SCHEDULED nor MISSED")
    void expectedFiresBoundariesProduceNothing() {
        List<DaySlot> slots = List.of(new DaySlot(NOW, false), new DaySlot(NOW.minusSeconds(120), false));

        assertThat(ScheduledJobFires.expectedFires(slots, List.of(), null, NOW)).isEmpty();
    }

    @Test
    @DisplayName("expectedFires: a slot just over two minutes past with no row is MISSED")
    void expectedFiresPastGraceWithNoRowIsMissed() {
        Instant at = NOW.minusSeconds(121);

        assertThat(ScheduledJobFires.expectedFires(List.of(new DaySlot(at, true)), List.of(), null, NOW))
                .containsExactly(new Fire(at, DayFireStatus.MISSED, null, null, null, null, true, false));
    }

    @Test
    @DisplayName("expectedFires: a slot a row stands for is not MISSED, but a MANUAL row or a row three minutes "
            + "away does not stand for it")
    void expectedFiresSatisfiedBySchedulerRowsOnly() {
        Instant at = NOW.minusSeconds(3600);
        List<DaySlot> slots = List.of(new DaySlot(at, false));

        assertThat(ScheduledJobFires.expectedFires(slots, List.of(scheduledRow(at.plusSeconds(120))), null, NOW))
                .isEmpty();
        assertThat(ScheduledJobFires.expectedFires(slots, List.of(row(at, SchedulerFireStatus.SUCCEEDED,
                SchedulerFireTrigger.MANUAL)), null, NOW)).hasSize(1);
        assertThat(ScheduledJobFires.expectedFires(slots, List.of(scheduledRow(at.plusSeconds(180))), null, NOW))
                .hasSize(1);
    }

    @Test
    @DisplayName("expectedFires: a slot is MISSED only when the schedule changed before it, never at or after")
    void expectedFiresMissedOnlyAfterScheduleChange() {
        Instant at = NOW.minusSeconds(3600);
        List<DaySlot> slots = List.of(new DaySlot(at, false));

        assertThat(ScheduledJobFires.expectedFires(slots, List.of(), at.minusSeconds(1), NOW)).hasSize(1);
        assertThat(ScheduledJobFires.expectedFires(slots, List.of(), at, NOW)).isEmpty();
        assertThat(ScheduledJobFires.expectedFires(slots, List.of(), at.plusSeconds(1), NOW)).isEmpty();
    }

    @Test
    @DisplayName("expectedFires: a future slot is SCHEDULED even when the schedule changed after it")
    void expectedFiresFutureSlotIgnoresScheduleChange() {
        Instant at = NOW.plusSeconds(3600);

        assertThat(ScheduledJobFires.expectedFires(List.of(new DaySlot(at, false)), List.of(), NOW, NOW))
                .extracting(Fire::status).containsExactly(DayFireStatus.SCHEDULED);
    }

    @Test
    @DisplayName("expectedFires: no slots give no fires")
    void expectedFiresEmpty() {
        assertThat(ScheduledJobFires.expectedFires(List.of(), List.of(), null, NOW)).isEmpty();
    }

    // ---- pausedFires ----

    @Test
    @DisplayName("pausedFires: an unmatched would-be slot is PAUSED, past or future, with its fallback flag")
    void pausedFiresUnmatchedSlotsArePaused() {
        Instant past = NOW.minusSeconds(3600);
        Instant future = NOW.plusSeconds(3600);

        assertThat(ScheduledJobFires.pausedFires(List.of(new DaySlot(past, true), new DaySlot(future, false)),
                List.of(), null)).containsExactly(
                        new Fire(past, DayFireStatus.PAUSED, null, null, null, null, true, false),
                        new Fire(future, DayFireStatus.PAUSED, null, null, null, null, false, false));
    }

    @Test
    @DisplayName("pausedFires: a slot a row stands for is left out, a MANUAL row does not stand for it")
    void pausedFiresSkipsSatisfiedSlots() {
        DaySlot slot = new DaySlot(NOW, false);

        assertThat(ScheduledJobFires.pausedFires(List.of(slot), List.of(scheduledRow(NOW)), null)).isEmpty();
        assertThat(ScheduledJobFires.pausedFires(List.of(slot), List.of(row(NOW, SchedulerFireStatus.SUCCEEDED,
                SchedulerFireTrigger.MANUAL)), null)).hasSize(1);
    }

    @Test
    @DisplayName("pausedFires: only slots after the schedule last changed are listed")
    void pausedFiresOnlyAfterTheScheduleChange() {
        assertThat(ScheduledJobFires.pausedFires(List.of(new DaySlot(NOW, false)), List.of(), NOW)).isEmpty();
        assertThat(ScheduledJobFires.pausedFires(List.of(new DaySlot(NOW, false)), List.of(), NOW.minusSeconds(1)))
                .hasSize(1);
    }

    @Test
    @DisplayName("pausedFires: no would-be slots give no fires")
    void pausedFiresEmpty() {
        assertThat(ScheduledJobFires.pausedFires(List.of(), List.of(), null)).isEmpty();
    }

    // ---- scheduledJob ----

    @Test
    @DisplayName("scheduledJob: logged, expected and paused fires are merged in time order into a SCHEDULED job")
    void scheduledJobMergesAndSortsEveryKindOfFire() {
        SchedulerJobConfigEntity config = SchedulerJobConfigEntity.builder().id(1L).jobKey("job")
                .displayName("A job").scheduleType(ScheduleType.CRON).status(SchedulerJobStatus.PAUSED)
                .updatedAt(NOW).build();
        Instant missed = Instant.parse("2027-03-05T03:00:00Z");
        Instant logged = Instant.parse("2027-03-05T06:00:00Z");
        Instant paused = Instant.parse("2027-03-05T08:00:00Z");
        Instant upcoming = Instant.parse("2027-03-05T18:00:00Z");

        DayJob job = ScheduledJobFires.scheduledJob(config,
                List.of(new DaySlot(upcoming, false), new DaySlot(missed, false)),
                List.of(new DaySlot(paused, false)), List.of(scheduledRow(logged)), Map.of(), NOW);

        assertThat(job.jobKey()).isEqualTo("job");
        assertThat(job.displayName()).isEqualTo("A job");
        assertThat(job.kind()).isEqualTo(SchedulerDayService.Kind.SCHEDULED);
        assertThat(job.fires()).extracting(Fire::at).containsExactly(missed, logged, paused, upcoming);
        assertThat(job.fires()).extracting(Fire::status).containsExactly(DayFireStatus.MISSED,
                DayFireStatus.SUCCEEDED, DayFireStatus.PAUSED, DayFireStatus.SCHEDULED);
        assertThat(job.schedule()).isNull();
        assertThat(job.expectedCount()).isNull();
        assertThat(job.counts()).isNull();
        assertThat(job.problems()).isNull();
        assertThat(job.problemsOmitted()).isNull();
        assertThat(job.ticks()).isNull();
    }

    @Test
    @DisplayName("scheduledJob: a schedule change cuts off MISSED and PAUSED fires before it")
    void scheduledJobUsesTheScheduleChangeCutOff() {
        SchedulerJobConfigEntity config = SchedulerJobConfigEntity.builder().id(1L).jobKey("job")
                .displayName("A job").scheduleType(ScheduleType.CRON).status(SchedulerJobStatus.PAUSED)
                .scheduleChangedAt(Instant.parse("2027-03-05T07:00:00Z")).updatedAt(NOW).build();
        DaySlot early = new DaySlot(Instant.parse("2027-03-05T03:00:00Z"), false);
        DaySlot late = new DaySlot(Instant.parse("2027-03-05T09:00:00Z"), false);

        DayJob job = ScheduledJobFires.scheduledJob(config, List.of(early, late), List.of(early, late), List.of(),
                Map.of(), NOW);

        assertThat(job.fires()).extracting(Fire::at, Fire::status).containsExactly(
                org.assertj.core.groups.Tuple.tuple(late.at(), DayFireStatus.MISSED),
                org.assertj.core.groups.Tuple.tuple(late.at(), DayFireStatus.PAUSED));
    }
}
