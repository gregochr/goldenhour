package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.exception.RunInProgressException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** A batched sky-rating eval is not paid for twice, and the owner's manual check is left alone. */
class SkyEvalPaidRunTest {

    private static final String WEEKLY = SkyRatingEvalService.JOB_KEY;
    private static final int ROUNDS = 100;

    private final SkyEvalWorld world = new SkyEvalWorld();

    private void finishAll() {
        world.runs.values().forEach(run -> run.setStatus(SkyRatingEvalStatus.COMPLETED));
    }

    @Test
    @DisplayName("a press is refused while the batch is out, and accepted once it is over")
    void pressWhileBatchOut() {
        world.press(WEEKLY).run();
        int queued = world.scheduling.armed.size();

        assertThatThrownBy(() -> world.press(WEEKLY)).isExactlyInstanceOf(RunInProgressException.class)
                .hasMessageStartingWith("A weekly sky-rating check started at ")
                .hasMessageEndingWith(" is still going. Its results will arrive by themselves.");
        assertThat(world.scheduling.armed).hasSize(queued);
        finishAll();
        world.press(WEEKLY).run();

        assertThat(world.sent).hasValue(2);
    }

    @Test
    @DisplayName("the weekly timetabled fire is skipped, with why, while the batch is out")
    void timetabledSkippedWhileBatchOut() {
        Runnable timetabled = world.timetabled();
        world.press(WEEKLY).run();

        timetabled.run();

        assertThat(world.sent).hasValue(1);
        assertThat(world.scheduling.fireLog).last().asString()
                .startsWith("end SKIPPED A weekly sky-rating check started at ");
        finishAll();
        timetabled.run();
        assertThat(world.sent).hasValue(2);
    }

    @Test
    @DisplayName("a manual Sky check and the weekly run never block each other")
    void manualCheckIsSeparate() {
        world.press(WEEKLY).run();
        assertThat(world.eval.startChecks(List.of(EvaluationModel.SONNET), 1, null)).hasSize(1);
        finishAll();

        SkyRatingEvalRunEntity check = world.eval.startManualRun(EvaluationModel.SONNET, 3);
        world.press(WEEKLY).run();

        assertThat(world.sent).hasValue(2);
        assertThat(world.runs.get(check.getId()).getStatus()).isEqualTo(SkyRatingEvalStatus.RUNNING);
    }

    @Test
    @DisplayName("of two presses at the same moment one is accepted and one batch is sent")
    void twoPressesAtOnce() throws Exception {
        for (int round = 0; round < ROUNDS; round++) {
            SkyEvalWorld fresh = new SkyEvalWorld();
            Runnable press = () -> {
                try {
                    fresh.scheduling.service.triggerNow(WEEKLY);
                } catch (RunInProgressException refused) {
                    assertThat(refused).hasMessageContaining("Wait for it to finish");
                }
            };

            together(press, press);
            fresh.scheduling.armed.forEach(armed -> armed.task().run());

            assertThat(fresh.scheduling.armed).as("round %d", round).hasSize(1);
            assertThat(fresh.sent.get()).as("round %d", round).isEqualTo(1);
        }
    }

    @Test
    @DisplayName("a press and the weekly fire at the same moment send one batch between them")
    void pressAndTimetabledAtOnce() throws Exception {
        for (int round = 0; round < ROUNDS; round++) {
            SkyEvalWorld fresh = new SkyEvalWorld();
            Runnable timetabled = fresh.timetabled();

            together(timetabled, () -> {
                try {
                    fresh.press(WEEKLY).run();
                } catch (RunInProgressException refused) {
                    assertThat(refused).isNotNull();
                }
            });

            assertThat(fresh.sent.get()).as("round %d", round).isEqualTo(1);
        }
    }

    private static void together(Runnable first, Runnable second) throws InterruptedException {
        CyclicBarrier start = new CyclicBarrier(2);
        Thread one = new Thread(() -> afterBoth(start, first));
        Thread two = new Thread(() -> afterBoth(start, second));
        one.start();
        two.start();
        one.join(10_000);
        two.join(10_000);
        assertThat(one.isAlive() || two.isAlive()).isFalse();
    }

    private static void afterBoth(CyclicBarrier start, Runnable action) {
        try {
            start.await(10, TimeUnit.SECONDS);
        } catch (Exception e) {
            throw new AssertionError(e);
        }
        action.run();
    }
}
