package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SolarEvent;
import com.gregochr.goldenhour.exception.RunInProgressException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.when;

/** "Run now" on the paid jobs, through the real scheduler, gate and registration. */
class PaidRunNowTest {

    private static final String NIGHTLY = ForecastCycleJobs.NIGHTLY_JOB;
    private static final String AFTERNOON = ForecastCycleJobs.INTRADAY_JOB;
    private static final String EVENING = ForecastCycleJobs.EVENING_JOB;
    private static final String AURORA = "aurora_batch_evaluation";

    private final DynamicSchedulerWorld world = new DynamicSchedulerWorld();
    private final PaidWorkRows rows = new PaidWorkRows();
    private final AtomicInteger runs = new AtomicInteger();
    private final PaidWork work = rows.gate(Clock.fixed(DynamicSchedulerWorld.NOW, ZoneOffset.UTC));

    PaidRunNowTest() {
        for (String key : new String[] {NIGHTLY, AFTERNOON, EVENING, AURORA}) {
            world.add(key, SchedulerJobStatus.ACTIVE);
            world.service.registerJobTarget(key, runs::incrementAndGet);
        }
        new PaidJobs(world.service, work).register();
    }

    private Runnable press(String key) {
        world.service.triggerNow(key);
        return world.armed.getLast().task();
    }

    private void refused(String key) {
        int queued = world.armed.size();
        assertThatThrownBy(() -> world.service.triggerNow(key)).isExactlyInstanceOf(RunInProgressException.class);
        assertThat(world.armed).hasSize(queued);
    }

    @Test
    @DisplayName("nightly pressed, then afternoon and evening, are refused until the nightly run ends")
    void cyclesShareOneClaim() {
        Runnable nightly = press(NIGHTLY);

        refused(NIGHTLY);
        refused(AFTERNOON);
        refused(EVENING);
        press(AURORA);
        nightly.run();

        press(AFTERNOON);
    }

    @Test
    @DisplayName("a cycle still collecting its results refuses a press after the fire has ended")
    void unfinishedRow_refusesAfterTheFire() {
        press(NIGHTLY).run();
        rows.run(DynamicSchedulerWorld.NOW, PipelineRunStatus.RUNNING);

        refused(NIGHTLY);
    }

    @Test
    @DisplayName("a submitted aurora batch refuses the aurora job only")
    void auroraBatch() {
        rows.batch(BatchType.AURORA, DynamicSchedulerWorld.NOW, BatchStatus.SUBMITTED);

        refused(AURORA);
        press(NIGHTLY);
    }

    @Test
    @DisplayName("a refused press records no fire and leaves the job's row alone")
    void refusalLeavesNothing() {
        rows.run(DynamicSchedulerWorld.NOW, PipelineRunStatus.RUNNING);
        String before = world.stored(NIGHTLY);

        refused(NIGHTLY);

        assertThat(world.fireLog).isEmpty();
        assertThat(world.stored(NIGHTLY)).isEqualTo(before);
    }

    @Test
    @DisplayName("a timetabled fire of a paid job runs while a press is unfinished")
    void timetabledFire_isNeverRefused() {
        world.service.scheduleJob(world.rows.get(NIGHTLY));
        Runnable timetabled = world.armed.getLast().task();
        press(NIGHTLY);

        timetabled.run();

        assertThat(runs).hasValue(1);
    }

    @Test
    @DisplayName("the claim is still held while the fire is running")
    void claimHeldWhileTheFireRuns() {
        AtomicReference<Throwable> inside = new AtomicReference<>();
        world.service.registerJobTarget(NIGHTLY,
                () -> inside.set(catchThrowable(() -> world.service.triggerNow(AFTERNOON))));

        press(NIGHTLY).run();

        assertThat(inside.get()).isExactlyInstanceOf(RunInProgressException.class);
    }

    @Test
    @DisplayName("a cool-off retry still goes while a press is unfinished")
    void retry_isNeverRefused() {
        press(NIGHTLY);
        world.service.scheduleRetry(NIGHTLY, DynamicSchedulerWorld.NOW, runs::incrementAndGet);

        world.armed.getLast().task().run();

        assertThat(runs).hasValue(1);
    }

    @Test
    @DisplayName("a catch-up fire still goes while a press is unfinished")
    void catchUp_isNeverRefused() {
        SchedulerJobConfigEntity solar = world.rows.get(AURORA);
        solar.setScheduleType(ScheduleType.SOLAR_OFFSET);
        solar.setSolarEvent(SolarEvent.SUNRISE);
        solar.setSolarOffsetMinutes(255);
        when(world.solarCatchUp.reasonToRun(argThat(row -> row != null && AURORA.equals(row.getJobKey()))))
                .thenReturn(Optional.of("fire passed"));
        press(AURORA);
        world.service.initSchedules();

        world.armed.getLast().task().run();

        assertThat(runs).hasValue(1);
        assertThat(world.fireLog).contains("start " + AURORA + " CATCH_UP");
    }

    @Test
    @DisplayName("after a reset the old run ending does not free the newer claim")
    void reset_thenTheOldRunEnds() {
        Runnable old = press(NIGHTLY);
        work.reset();
        press(AFTERNOON);

        old.run();

        refused(EVENING);
    }

    @Test
    @DisplayName("Run now on a job that costs nothing is accepted every time")
    void unpaidRunNow_isAccepted() {
        world.add("tide_refresh", SchedulerJobStatus.ACTIVE);
        world.service.registerJobTarget("tide_refresh", runs::incrementAndGet);

        press("tide_refresh");
        press("tide_refresh");

        assertThat(world.armed).hasSize(2);
    }

    @Test
    @DisplayName("a run that throws frees the claim")
    void runThrows_freesTheClaim() {
        world.service.registerJobTarget(NIGHTLY, () -> {
            throw new AssertionError("boom");
        });
        Runnable fire = press(NIGHTLY);

        assertThatThrownBy(fire::run).isExactlyInstanceOf(AssertionError.class);

        press(AFTERNOON);
    }

    @Test
    @DisplayName("a press the queue does not take frees the claim")
    void queueFails_freesTheClaim() {
        world.failOn("schedule");
        assertThatThrownBy(() -> world.service.triggerNow(NIGHTLY)).hasMessage("schedule failed");
        world.calm();

        press(NIGHTLY);
    }
}
