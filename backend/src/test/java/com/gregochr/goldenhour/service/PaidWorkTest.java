package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.exception.RunInProgressException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.EnumSource;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** What {@link PaidWork} counts as unfinished paid work, and what it says when it refuses. */
class PaidWorkTest {

    /** 15:05 on a British Summer Time day. */
    private static final Instant NOW = Instant.parse("2031-06-12T14:05:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);
    private static final String STILL = " is still going. Its results will arrive by themselves.";

    private final PaidWorkRows rows = new PaidWorkRows();

    private void refused(PaidWork work, PaidWork.Kind kind, String sentence) {
        assertThatThrownBy(() -> work.begin(kind)).isExactlyInstanceOf(RunInProgressException.class)
                .hasMessage(sentence);
    }

    private void accepted(PaidWork work, PaidWork.Kind kind) {
        assertThatCode(() -> work.begin(kind).close()).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("a running pipeline run refuses a forecast, in UK time, and not an aurora run")
    void runningPipelineRun() {
        rows.run(Instant.parse("2031-06-12T13:05:00Z"), PipelineRunStatus.RUNNING);
        PaidWork work = rows.gate(CLOCK);

        refused(work, PaidWork.Kind.FORECAST, "A forecast run started at 14:05" + STILL);
        accepted(work, PaidWork.Kind.AURORA);
    }

    @Test
    @DisplayName("a submitted forecast batch refuses a forecast and not an aurora run")
    void submittedForecastBatch() {
        rows.batch(BatchType.FORECAST, Instant.parse("2031-06-12T09:30:00Z"), BatchStatus.SUBMITTED);
        PaidWork work = rows.gate(CLOCK);

        refused(work, PaidWork.Kind.FORECAST, "A forecast run started at 10:30" + STILL);
        accepted(work, PaidWork.Kind.AURORA);
    }

    @Test
    @DisplayName("a submitted aurora batch refuses an aurora run and not a forecast")
    void submittedAuroraBatch() {
        rows.batch(BatchType.AURORA, Instant.parse("2031-06-12T09:30:00Z"), BatchStatus.SUBMITTED);
        PaidWork work = rows.gate(CLOCK);

        refused(work, PaidWork.Kind.AURORA, "An aurora run started at 10:30" + STILL);
        accepted(work, PaidWork.Kind.FORECAST);
    }

    @Test
    @DisplayName("the oldest unfinished work gives the time, and a start before today says yesterday")
    void oldestWork_andYesterday() {
        rows.batch(BatchType.FORECAST, Instant.parse("2031-06-12T09:30:00Z"), BatchStatus.SUBMITTED);
        rows.run(Instant.parse("2031-06-11T21:00:00Z"), PipelineRunStatus.RUNNING);

        refused(rows.gate(CLOCK), PaidWork.Kind.FORECAST, "A forecast run started at 22:00 yesterday" + STILL);
    }

    @ParameterizedTest
    @EnumSource(value = BatchStatus.class, mode = EnumSource.Mode.EXCLUDE, names = "SUBMITTED")
    @DisplayName("a batch that has ended, failed, expired or been cancelled does not refuse")
    void finishedBatch(BatchStatus status) {
        rows.batch(BatchType.FORECAST, NOW.minusSeconds(600), status);
        rows.batch(BatchType.AURORA, NOW.minusSeconds(600), status);
        PaidWork work = rows.gate(CLOCK);

        accepted(work, PaidWork.Kind.FORECAST);
        accepted(work, PaidWork.Kind.AURORA);
    }

    @ParameterizedTest
    @EnumSource(value = PipelineRunStatus.class, mode = EnumSource.Mode.EXCLUDE, names = "RUNNING")
    @DisplayName("a pipeline run that is over does not refuse")
    void finishedRun(PipelineRunStatus status) {
        rows.run(NOW.minusSeconds(600), status);

        accepted(rows.gate(CLOCK), PaidWork.Kind.FORECAST);
    }

    @ParameterizedTest
    @CsvSource({"23, true", "24, true", "25, false"})
    @DisplayName("a row started more than 24 hours ago no longer refuses")
    void staleRows(int hours, boolean blocks) {
        Instant started = NOW.minus(Duration.ofHours(hours));
        rows.batch(BatchType.AURORA, started, BatchStatus.SUBMITTED);
        rows.run(started, PipelineRunStatus.RUNNING);
        rows.skyEval(started, "msgbatch_1", SkyRatingEvalStatus.RUNNING);
        PaidWork work = rows.gate(CLOCK);

        for (PaidWork.Kind kind : EnumSet.of(PaidWork.Kind.FORECAST, PaidWork.Kind.AURORA)) {
            if (blocks) {
                assertThatThrownBy(() -> work.begin(kind)).isExactlyInstanceOf(RunInProgressException.class);
            } else {
                accepted(work, kind);
            }
        }
    }

    @Test
    @DisplayName("a sent sky-rating batch refuses another, and no other kind")
    void sentSkyEval() {
        rows.skyEval(Instant.parse("2031-06-12T09:30:00Z"), "msgbatch_1", SkyRatingEvalStatus.RUNNING);
        PaidWork work = rows.gate(CLOCK);
        String sentence = "A weekly sky-rating check started at 10:30" + STILL;

        refused(work, PaidWork.Kind.SKY_EVAL, sentence);
        assertThat(work.unfinished(PaidWork.Kind.SKY_EVAL)).contains(sentence);
        accepted(work, PaidWork.Kind.FORECAST);
        accepted(work, PaidWork.Kind.AURORA);
    }

    @ParameterizedTest
    @CsvSource(value = {"NULL, RUNNING", "' ', RUNNING", "msgbatch_1, COMPLETED", "msgbatch_1, FAILED"},
            nullValues = "NULL")
    @DisplayName("a sky-rating run that was never sent, or is over, does not refuse")
    void skyEvalThatIsNotOut(String batchId, SkyRatingEvalStatus status) {
        rows.skyEval(NOW.minusSeconds(600), batchId, status);
        PaidWork work = rows.gate(CLOCK);

        assertThat(work.unfinished(PaidWork.Kind.SKY_EVAL)).isEmpty();
        accepted(work, PaidWork.Kind.SKY_EVAL);
    }

    @Test
    @DisplayName("just after UK midnight a run started before it is yesterday's")
    void justAfterUkMidnight() {
        rows.run(Instant.parse("2031-06-11T22:50:00Z"), PipelineRunStatus.RUNNING);

        refused(rows.gate(Clock.fixed(Instant.parse("2031-06-11T23:05:00Z"), ZoneOffset.UTC)),
                PaidWork.Kind.FORECAST, "A forecast run started at 23:50 yesterday" + STILL);
    }

    @Test
    @DisplayName("a claim refuses a second press before anything is stored, and closing it frees it once")
    void claim() {
        PaidWork work = rows.gate(CLOCK);
        PaidWork.Claim first = work.begin(PaidWork.Kind.FORECAST);

        refused(work, PaidWork.Kind.FORECAST, "A forecast run started at 15:05" + STILL);
        first.close();
        PaidWork.Claim second = work.begin(PaidWork.Kind.FORECAST);
        first.close();

        refused(work, PaidWork.Kind.FORECAST, "A forecast run started at 15:05" + STILL);
        second.close();
        accepted(work, PaidWork.Kind.FORECAST);
    }

    @Test
    @DisplayName("a press refused by a stored row leaves no claim behind")
    void refusalByRow_leavesNoClaim() {
        rows.run(NOW.minusSeconds(3_600), PipelineRunStatus.RUNNING);
        PaidWork work = rows.gate(CLOCK);
        refused(work, PaidWork.Kind.FORECAST, "A forecast run started at 14:05" + STILL);

        rows.runs.clear();

        accepted(work, PaidWork.Kind.FORECAST);
    }

    @ParameterizedTest
    @CsvSource({
        "TIDE_BACKFILL, A tide history backfill started at 15:05",
        "LIGHT_POLLUTION, A light pollution run started at 15:05"})
    @DisplayName("a claim-only kind refuses until its work has ended, whatever the database holds")
    void claimOnlyKind(PaidWork.Kind kind, String sentence) {
        rows.run(NOW, PipelineRunStatus.RUNNING);
        rows.batch(BatchType.FORECAST, NOW, BatchStatus.SUBMITTED);
        PaidWork work = rows.gate(CLOCK);
        List<Runnable> held = new ArrayList<>();
        work.start(kind, held::add, () -> { });

        refused(work, kind, sentence + STILL);
        held.getFirst().run();
        accepted(work, kind);
    }

    @Test
    @DisplayName("work that throws still frees its claim")
    void thrownWork_frees() {
        PaidWork work = rows.gate(CLOCK);
        Runnable broken = () -> {
            throw new IllegalStateException("boom");
        };

        List<Runnable> held = new ArrayList<>();
        // Run later, as a thread would, so that only the handed-over task can free the claim.
        work.start(PaidWork.Kind.TIDE_BACKFILL, held::add, broken);

        assertThatThrownBy(held.getFirst()::run).hasMessage("boom");

        accepted(work, PaidWork.Kind.TIDE_BACKFILL);
    }

    @Test
    @DisplayName("work the executor will not take frees its claim")
    void rejectedWork_frees() {
        PaidWork work = rows.gate(CLOCK);
        Executor full = task -> {
            throw new RejectedExecutionException("full");
        };

        assertThatThrownBy(() -> work.start(PaidWork.Kind.TIDE_BACKFILL, full, () -> { }))
                .isInstanceOf(RejectedExecutionException.class);

        accepted(work, PaidWork.Kind.TIDE_BACKFILL);
    }

    @Test
    @DisplayName("a step that fails before the work is handed over frees the claim")
    void failedStep_frees() {
        PaidWork work = rows.gate(CLOCK);
        Supplier<String> broken = () -> {
            throw new IllegalStateException("no job run");
        };

        assertThatThrownBy(() -> work.startPrepared(PaidWork.Kind.LIGHT_POLLUTION, Runnable::run, broken, made -> { }))
                .hasMessage("no job run");

        accepted(work, PaidWork.Kind.LIGHT_POLLUTION);
    }

    @Test
    @DisplayName("the admin reset forgets submission claims and keeps the claim on work still spending")
    void reset_keepsClaimOnlyKinds() {
        PaidWork work = rows.gate(CLOCK);
        for (PaidWork.Kind kind : PaidWork.Kind.values()) {
            work.begin(kind);
        }

        work.reset();

        accepted(work, PaidWork.Kind.FORECAST);
        accepted(work, PaidWork.Kind.AURORA);
        accepted(work, PaidWork.Kind.SKY_EVAL);
        refused(work, PaidWork.Kind.TIDE_BACKFILL, "A tide history backfill started at 15:05" + STILL);
        refused(work, PaidWork.Kind.LIGHT_POLLUTION, "A light pollution run started at 15:05" + STILL);
    }

    @Test
    @DisplayName("of two presses at the same moment exactly one wins, over and over")
    void twoPressesAtOnce() throws Exception {
        for (int round = 0; round < 500; round++) {
            PaidWork work = rows.gate(CLOCK);
            CyclicBarrier together = new CyclicBarrier(2);
            AtomicInteger won = new AtomicInteger();
            AtomicInteger refused = new AtomicInteger();
            Runnable press = () -> {
                try {
                    together.await(10, TimeUnit.SECONDS);
                    work.begin(PaidWork.Kind.FORECAST);
                    won.incrementAndGet();
                } catch (RunInProgressException e) {
                    refused.incrementAndGet();
                } catch (Exception e) {
                    throw new AssertionError(e);
                }
            };
            Thread one = new Thread(press);
            Thread two = new Thread(press);
            one.start();
            two.start();
            one.join(10_000);
            two.join(10_000);

            assertThat(won.get()).as("round %d", round).isEqualTo(1);
            assertThat(refused.get()).as("round %d", round).isEqualTo(1);
        }
    }
}
