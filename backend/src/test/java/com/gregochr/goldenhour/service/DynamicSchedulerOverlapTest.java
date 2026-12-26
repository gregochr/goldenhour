package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SolarEvent;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import java.util.stream.Stream;

import static com.gregochr.goldenhour.service.DynamicSchedulerWorld.JOB;
import static com.gregochr.goldenhour.service.DynamicSchedulerWorld.OTHER;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.when;

/**
 * Changes to a job's schedule that overlap, or fail part way: the stored row and the live schedule must agree at
 * the end, a later change starts from what the earlier one stored, and a paused job does not start.
 */
class DynamicSchedulerOverlapTest {

    /** The operations that change a job's schedule or status. */
    enum Op {
        PAUSE(s -> s.pause(JOB)),
        RESUME(s -> s.resume(JOB)),
        EDIT_CRON(s -> s.updateSchedule(JOB, "0 0 3 * * *", null)),
        EDIT_ZONE(s -> s.updateSchedule(JOB, "0 0 4 * * *", null,
                new DynamicSchedulerService.ZoneChange("Europe/London"))),
        SWITCH_SOLAR(s -> s.switchScheduleType(JOB, ScheduleType.SOLAR_OFFSET, SolarEvent.SUNRISE, 60)),
        START_UP(DynamicSchedulerService::initSchedules);

        private final Consumer<DynamicSchedulerService> action;

        Op(Consumer<DynamicSchedulerService> action) {
            this.action = action;
        }

        /** Runs it, answering the name of what it threw, if anything. */
        String run(DynamicSchedulerService service) {
            try {
                action.accept(service);
                return "ok";
            } catch (RuntimeException e) {
                return e.getClass().getSimpleName();
            }
        }
    }

    /** Where the job stands before the two changes. */
    enum Start {
        RUNNING, PAUSED, SWITCHED_OFF;

        DynamicSchedulerWorld world() {
            DynamicSchedulerWorld world = new DynamicSchedulerWorld();
            SchedulerJobConfigEntity row = world.add(JOB,
                    this == RUNNING ? SchedulerJobStatus.ACTIVE : SchedulerJobStatus.PAUSED);
            if (this == SWITCHED_OFF) {
                row.setConfigSource("aurora.enabled");
                world.aurora.setEnabled(false);
            } else if (this == RUNNING) {
                world.service.scheduleJob(row);
            }
            return world;
        }
    }

    static Stream<Arguments> pairs() {
        List<Arguments> cases = new ArrayList<>();
        for (Start start : Start.values()) {
            for (Op first : Op.values()) {
                for (Op second : Op.values()) {
                    cases.add(Arguments.of(start, first, second));
                }
            }
        }
        return cases.stream();
    }

    @ParameterizedTest(name = "{0}: {1} held, then {2}")
    @MethodSource("pairs")
    @DisplayName("two changes, the first held at each of its calls, end as if one followed the other")
    void overlappingChanges(Start start, Op first, Op second) throws Exception {
        List<String> serial = List.of(oneAfterTheOther(start, first, second),
                oneAfterTheOther(start, second, first));
        DynamicSchedulerWorld counting = start.world();
        int points = counting.count(() -> first.run(counting.service));

        for (int point = 1; point <= points; point++) {
            DynamicSchedulerWorld world = start.world();
            Thread a = new Thread(() -> first.run(world.service));
            Thread b = new Thread(() -> second.run(world.service));
            world.holdAt(a, point);
            a.start();
            DynamicSchedulerWorld.await(world.held);
            b.start();
            waitUntilDoneOrWaiting(b);
            world.release.countDown();
            a.join(10_000);
            b.join(10_000);

            assertThat(a.isAlive() || b.isAlive()).as("deadlock at call %d", point).isFalse();
            assertThat(world.live()).as("row and schedule after holding call %d", point)
                    .isEqualTo(world.expected(JOB));
            assertThat(serial).as("as if serial, held at call %d", point).contains(outcome(world));
        }
    }

    @Test
    @DisplayName("pause pressed while a resume has saved but not yet scheduled leaves the job paused and unscheduled")
    void pauseDuringResume() throws Exception {
        DynamicSchedulerWorld world = Start.PAUSED.world();
        Thread resume = new Thread(() -> world.service.resume(JOB));
        world.holdAt(resume, 3);
        resume.start();
        DynamicSchedulerWorld.await(world.held);
        Thread pause = new Thread(() -> world.service.pause(JOB));
        pause.start();
        waitUntilDoneOrWaiting(pause);
        world.release.countDown();
        resume.join(10_000);
        pause.join(10_000);

        assertThat(world.rows.get(JOB).getStatus()).isEqualTo(SchedulerJobStatus.PAUSED);
        assertThat(world.live()).isEmpty();
    }

    @Test
    @DisplayName("a change to one job does not wait for a change to another")
    void anotherJobIsNotBlocked() throws Exception {
        DynamicSchedulerWorld world = Start.RUNNING.world();
        world.add(OTHER, SchedulerJobStatus.ACTIVE);
        Thread held = new Thread(() -> world.service.pause(JOB));
        world.holdAt(held, 2);
        held.start();
        DynamicSchedulerWorld.await(world.held);
        Thread other = new Thread(() -> world.service.pause(OTHER));

        other.start();
        other.join(5_000);

        assertThat(other.isAlive()).isFalse();
        assertThat(world.rows.get(OTHER).getStatus()).isEqualTo(SchedulerJobStatus.PAUSED);
        world.release.countDown();
        held.join(10_000);
    }

    // ---------------------------------------------------------------------------------------
    // What an admin can rely on after a pause
    // ---------------------------------------------------------------------------------------

    /** How a fire came to be waiting. */
    enum Waiting {
        TIMETABLE, RETRY, CATCH_UP
    }

    @ParameterizedTest
    @MethodSource("waiting")
    @DisplayName("a fire that has not started when pause returns does not start, even if resumed again")
    void queuedFire_doesNotStartAfterPause(Waiting how, boolean resumedAgain) {
        DynamicSchedulerWorld world = new DynamicSchedulerWorld();
        SchedulerJobConfigEntity row = world.add(JOB, SchedulerJobStatus.ACTIVE);
        AtomicInteger runs = new AtomicInteger();
        world.service.registerJobTarget(JOB, runs::incrementAndGet);
        Runnable fire = queued(world, row, how, runs);
        world.service.pause(JOB);
        if (resumedAgain) {
            world.service.resume(JOB);
        }
        world.fireLog.clear();

        fire.run();

        assertThat(runs).hasValue(0);
        assertThat(world.fireLog).containsExactly("start " + JOB + " " + triggerOf(how),
                "end SKIPPED Paused after it was queued");
    }

    static Stream<Arguments> waiting() {
        return Stream.of(Waiting.values()).flatMap(how -> Stream.of(Arguments.of(how, false),
                Arguments.of(how, true)));
    }

    @Test
    @DisplayName("a timetable fire armed by the resume runs")
    void fireAfterResume_runs() {
        DynamicSchedulerWorld world = new DynamicSchedulerWorld();
        world.add(JOB, SchedulerJobStatus.ACTIVE);
        AtomicInteger runs = new AtomicInteger();
        world.service.registerJobTarget(JOB, runs::incrementAndGet);
        world.service.pause(JOB);
        world.service.resume(JOB);

        world.armed.getLast().task().run();

        assertThat(runs).hasValue(1);
    }

    @Test
    @DisplayName("Run now is an admin's own request: queued or pressed while paused, it runs")
    void manualFire_runsWhilePaused() {
        DynamicSchedulerWorld world = new DynamicSchedulerWorld();
        world.add(JOB, SchedulerJobStatus.ACTIVE);
        AtomicInteger runs = new AtomicInteger();
        world.service.registerJobTarget(JOB, runs::incrementAndGet);
        world.service.triggerNow(JOB);
        Runnable queuedBefore = world.armed.getLast().task();
        world.service.pause(JOB);
        world.service.triggerNow(JOB);

        queuedBefore.run();
        world.armed.getLast().task().run();

        assertThat(runs).hasValue(2);
    }

    @Test
    @DisplayName("a fire already under way when pause is pressed finishes, and pause does not wait for it")
    void fireUnderWay_finishes() throws Exception {
        DynamicSchedulerWorld world = new DynamicSchedulerWorld();
        SchedulerJobConfigEntity row = world.add(JOB, SchedulerJobStatus.ACTIVE);
        CountDownLatch inside = new CountDownLatch(1);
        CountDownLatch finish = new CountDownLatch(1);
        AtomicInteger finished = new AtomicInteger();
        world.service.registerJobTarget(JOB, () -> {
            inside.countDown();
            DynamicSchedulerWorld.await(finish);
            finished.incrementAndGet();
        });
        world.service.scheduleJob(row);
        Thread fire = new Thread(world.armed.getLast().task());
        fire.start();
        DynamicSchedulerWorld.await(inside);

        world.service.pause(JOB);
        assertThat(finished).hasValue(0);
        finish.countDown();
        fire.join(10_000);

        assertThat(finished).hasValue(1);
        assertThat(world.live()).isEmpty();
        assertThat(world.fireLog).last().isEqualTo("end SUCCEEDED null");
    }

    @Test
    @DisplayName("a job can pause itself")
    void jobPausesItself() {
        DynamicSchedulerWorld world = new DynamicSchedulerWorld();
        SchedulerJobConfigEntity row = world.add(JOB, SchedulerJobStatus.ACTIVE);
        world.service.registerJobTarget(JOB, () -> world.service.pause(JOB));
        world.service.scheduleJob(row);

        world.armed.getLast().task().run();

        assertThat(world.rows.get(JOB).getStatus()).isEqualTo(SchedulerJobStatus.PAUSED);
        assertThat(world.live()).isEmpty();
        assertThat(world.fireLog).last().isEqualTo("end SUCCEEDED null");
    }

    // ---------------------------------------------------------------------------------------
    // A call that fails leaves row and schedule as they were, or the whole change made
    // ---------------------------------------------------------------------------------------

    static Stream<Arguments> changes() {
        return Stream.of(Start.values()).flatMap(start -> Stream.of(Op.values())
                .map(op -> Arguments.of(start, op)));
    }

    @ParameterizedTest(name = "{0}: {1}")
    @MethodSource("changes")
    @DisplayName("a failure at any one call leaves row and schedule as before, or the change complete")
    void failureAtEachCall(Start start, Op op) {
        DynamicSchedulerWorld fresh = start.world();
        String before = outcome(fresh);
        int points = fresh.count(() -> op.run(fresh.service));
        fresh.calm();
        String after = outcome(fresh);

        for (int point = 1; point <= points; point++) {
            DynamicSchedulerWorld world = start.world();
            world.failAt(point);

            op.run(world.service);
            world.calm();

            assertThat(outcome(world)).as("failing call %d", point).isIn(before, after);
        }
    }

    @Test
    @DisplayName("a resume that fails to arm and to put the status back reports both failures")
    void resume_restoreFails() {
        DynamicSchedulerWorld world = Start.PAUSED.world();
        world.failOn("schedule", "save");

        assertThatThrownBy(() -> world.service.resume(JOB)).hasMessage("schedule failed")
                .satisfies(e -> assertThat(e.getSuppressed()).extracting(Throwable::getMessage)
                        .containsExactly("save failed"));
    }

    @Test
    @DisplayName("a zone edit that cannot be armed puts cron and zone back and fails")
    void zoneEdit_armFails() {
        DynamicSchedulerWorld world = new DynamicSchedulerWorld();
        SchedulerJobConfigEntity row = world.add(JOB, SchedulerJobStatus.ACTIVE);
        row.setTimeZone("Europe/London");
        world.service.scheduleJob(row);
        String before = outcome(world);
        world.failOn("schedule");

        assertThatThrownBy(() -> world.service.updateSchedule(JOB, "0 0 5 * * *", null,
                new DynamicSchedulerService.ZoneChange("UTC"))).hasMessage("schedule failed");

        world.calm();
        assertThat(outcome(world)).isEqualTo(before);
    }

    /** Changes that do not stop the job, so a retry queued before them still runs. */
    static Stream<Arguments> notStops() {
        return Stream.of(Arguments.of(Op.EDIT_CRON), Arguments.of(Op.RESUME), Arguments.of(Op.SWITCH_SOLAR));
    }

    @ParameterizedTest
    @MethodSource("notStops")
    @DisplayName("a retry queued before an edit, a switch or a resume of an active job still runs")
    void retryQueuedBeforeChange_runs(Op change) {
        DynamicSchedulerWorld world = Start.RUNNING.world();
        AtomicInteger runs = new AtomicInteger();
        world.service.scheduleRetry(JOB, DynamicSchedulerWorld.NOW, runs::incrementAndGet);
        Runnable retry = world.armed.getLast().task();
        change.run(world.service);

        retry.run();

        assertThat(runs).hasValue(1);
    }

    @Test
    @DisplayName("pause, resume, pause: the fire queued before the first pause stays stopped, as does the next one")
    void pauseResumePause() {
        DynamicSchedulerWorld world = Start.RUNNING.world();
        AtomicInteger runs = new AtomicInteger();
        world.service.registerJobTarget(JOB, runs::incrementAndGet);
        world.service.scheduleJob(world.rows.get(JOB));
        Runnable first = world.armed.getLast().task();
        world.service.pause(JOB);
        world.service.resume(JOB);
        Runnable second = world.armed.getLast().task();
        world.service.pause(JOB);

        first.run();
        second.run();

        assertThat(runs).hasValue(0);
    }

    @Test
    @DisplayName("a skipped fire still stamps the last fire and completion times")
    void skippedFire_stampsTimes() {
        DynamicSchedulerWorld world = Start.RUNNING.world();
        Runnable fire = world.armed.getLast().task();
        world.service.pause(JOB);

        fire.run();

        assertThat(world.rows.get(JOB).getLastFireTime()).isEqualTo(DynamicSchedulerWorld.NOW);
        assertThat(world.rows.get(JOB).getLastCompletionTime()).isEqualTo(DynamicSchedulerWorld.NOW);
    }

    @Test
    @DisplayName("a fixed-delay edit that cannot be armed puts the delay back and fails")
    void delayEdit_armFails() {
        DynamicSchedulerWorld world = new DynamicSchedulerWorld();
        SchedulerJobConfigEntity row = world.add(JOB, SchedulerJobStatus.ACTIVE);
        row.setScheduleType(ScheduleType.FIXED_DELAY);
        row.setFixedDelayMs(60_000L);
        world.failOn("scheduleWithFixedDelay");

        assertThatThrownBy(() -> world.service.updateSchedule(JOB, null, 120_000L))
                .hasMessage("scheduleWithFixedDelay failed");

        assertThat(world.rows.get(JOB).getFixedDelayMs()).isEqualTo(60_000L);
    }

    // ---------------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------------

    private static String oneAfterTheOther(Start start, Op first, Op second) {
        DynamicSchedulerWorld world = start.world();
        first.run(world.service);
        second.run(world.service);
        return outcome(world);
    }

    private static String outcome(DynamicSchedulerWorld world) {
        return world.stored(JOB) + " | " + world.live();
    }

    private static Runnable queued(DynamicSchedulerWorld world, SchedulerJobConfigEntity row, Waiting how,
            AtomicInteger runs) {
        switch (how) {
            case TIMETABLE -> world.service.scheduleJob(row);
            case RETRY -> world.service.scheduleRetry(JOB, DynamicSchedulerWorld.NOW, runs::incrementAndGet);
            default -> {
                row.setScheduleType(ScheduleType.SOLAR_OFFSET);
                row.setSolarEvent(SolarEvent.SUNRISE);
                row.setSolarOffsetMinutes(60);
                when(world.solarCatchUp.reasonToRun(argThat(config -> JOB.equals(config.getJobKey()))))
                        .thenReturn(Optional.of("missed"));
                world.service.initSchedules();
            }
        }
        return world.armed.getLast().task();
    }

    private static String triggerOf(Waiting how) {
        return switch (how) {
            case TIMETABLE -> "SCHEDULED";
            case RETRY -> "RETRY";
            case CATCH_UP -> "CATCH_UP";
        };
    }

    /** Waits, without sleeping, until the thread has finished or is parked waiting for its turn. */
    private static void waitUntilDoneOrWaiting(Thread thread) {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (thread.isAlive() && thread.getState() != Thread.State.WAITING && System.nanoTime() < deadline) {
            Thread.onSpinWait();
        }
    }
}
