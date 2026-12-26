package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.concurrent.atomic.AtomicInteger;

import static com.gregochr.goldenhour.service.DynamicSchedulerWorld.JOB;
import static org.assertj.core.api.Assertions.assertThat;

/** What must not change when presses of paid runs are refused: timetabled fires and unpaid jobs. */
class PaidRunPinTest {

    private static final String UNPAID = "tide_refresh";

    @Test
    @DisplayName("a timetabled fire still runs while a manual run of the same job is unfinished")
    void timetabledFire_runsWhileManualUnfinished() {
        DynamicSchedulerWorld world = new DynamicSchedulerWorld();
        world.add(JOB, SchedulerJobStatus.ACTIVE);
        AtomicInteger runs = new AtomicInteger();
        world.service.registerJobTarget(JOB, runs::incrementAndGet);
        world.service.scheduleJob(world.rows.get(JOB));
        Runnable timetabled = world.armed.getLast().task();
        world.service.triggerNow(JOB);

        timetabled.run();

        assertThat(runs).hasValue(1);
    }

    @Test
    @DisplayName("Run now on a job that costs nothing is accepted every time")
    void unpaidRunNow_isAccepted() {
        DynamicSchedulerWorld world = new DynamicSchedulerWorld();
        world.add(UNPAID, SchedulerJobStatus.ACTIVE);
        world.service.registerJobTarget(UNPAID, () -> { });

        world.service.triggerNow(UNPAID);
        world.service.triggerNow(UNPAID);

        assertThat(world.armed).hasSize(2);
    }
}
