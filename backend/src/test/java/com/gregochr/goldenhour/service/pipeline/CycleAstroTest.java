package com.gregochr.goldenhour.service.pipeline;

import java.util.function.Consumer;
import org.mockito.ArgumentCaptor;
import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.service.AfternoonNightAnswer;
import com.gregochr.goldenhour.service.AstroConditionsRefreshJob;
import com.gregochr.goldenhour.service.AstroCycleCoverage;
import com.gregochr.goldenhour.service.OpenMeteoSource;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** The astro step before the afternoon and evening cycles' Ask precompute. */
@ExtendWith(MockitoExtension.class)
@Timeout(20)
class CycleAstroTest {

    @Mock
    private AstroConditionsRefreshJob job;

    @Mock
    private AfternoonNightAnswer answer;

    private final List<String> steps = new ArrayList<>();

    private CycleAstro step() {
        return new CycleAstro(job, answer, Runnable::run, Duration.ofSeconds(5));
    }

    @Test
    @DisplayName("the precompute runs through the night answer, which is told the step is pending")
    void runsThePrecomputeThroughTheHolder() throws Exception {
        Runnable ask = () -> steps.add("ask");
        doAnswer(call -> {
            call.<Runnable>getArgument(0).run();
            return null;
        }).when(answer).answerWith(ask);
        CycleAstro step = step();

        step.begin();
        step.run(7L, CycleType.INTRADAY, ask);

        assertThat(steps).containsExactly("ask");
        verify(answer).followUpPending();
    }

    @Test
    @DisplayName("an owed answer is asked when the follow-up ends, and only then")
    void endPaysWhatIsOwed() {
        when(answer.followUpEnded()).thenReturn(false, true);
        CycleAstro step = step();

        step.end();
        verify(job, never()).refreshNightAnswer();
        step.end();
        verify(job).refreshNightAnswer();
    }

    @Test
    @DisplayName("an afternoon run that ends early pays an owed answer; another cycle's does not")
    void endedEarlyPays() {
        when(answer.claim()).thenReturn(true, false);
        CycleAstro step = step();

        step.cycleEndedEarly(CycleType.NIGHTLY);
        verify(job, never()).refreshNightAnswer();
        step.cycleEndedEarly(CycleType.INTRADAY);
        step.cycleEndedEarly(CycleType.INTRADAY);

        verify(job, times(1)).refreshNightAnswer();
    }

    @Test
    @DisplayName("the scoring finishes before the follow-up, under the afternoon source, and nothing is re-asked")
    void scoresThenFollows() throws Exception {
        when(job.runForCycle(7L, CycleType.INTRADAY)).thenAnswer(call -> {
            steps.add("astro " + OpenMeteoSource.current());
            return 4;
        });

        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            new CycleAstro(job, answer, executor, Duration.ofSeconds(5)).scoreThen(7L,
                    CycleType.INTRADAY, () -> steps.add("ask"));
        }

        assertThat(steps).containsExactly("astro AFTERNOON", "ask");
        verify(job, never()).refreshNightAnswer();
    }

    @Test
    @DisplayName("the evening's scoring runs for the evening cycle and counts to the evening source")
    void eveningScoresUnderItsOwnSource() throws Exception {
        when(job.runForCycle(8L, CycleType.EVENING)).thenAnswer(call -> {
            steps.add("astro " + OpenMeteoSource.current());
            return 4;
        });

        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            new CycleAstro(job, answer, executor, Duration.ofSeconds(5))
                    .scoreThen(8L, CycleType.EVENING, () -> steps.add("ask"));
        }

        assertThat(steps).containsExactly("astro EVENING", "ask");
    }

    @Test
    @DisplayName("evening scoring past the limit does not hold the precompute, and the night is asked again after")
    void slowEveningScoringIsNotWaitedFor() throws Exception {
        CountDownLatch release = new CountDownLatch(1);
        when(job.runForCycle(8L, CycleType.EVENING)).thenAnswer(call -> {
            release.await(10, TimeUnit.SECONDS);
            return 4;
        });

        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            new CycleAstro(job, answer, executor, Duration.ofMillis(20))
                    .scoreThen(8L, CycleType.EVENING, () -> steps.add("ask"));
            assertThat(steps).containsExactly("ask");
            release.countDown();
            verify(job, timeout(5000)).refreshNightAnswer();
        }
    }

    @Test
    @DisplayName("an evening run that ends early pays an owed answer")
    void eveningEndedEarlyPays() {
        when(answer.claim()).thenReturn(true);

        step().cycleEndedEarly(CycleType.EVENING);

        verify(job).refreshNightAnswer();
    }

    @Test
    @DisplayName("an answer left to a running evening cycle is paid once when that run ends without its precompute")
    void owedToAFailedEveningRun(@Mock AstroCycleCoverage coverage) {
        when(coverage.cycleStillRunning()).thenReturn(true, false);
        AfternoonNightAnswer real = new AfternoonNightAnswer(coverage);
        CycleAstro step = new CycleAstro(job, real, Runnable::run, Duration.ofSeconds(5));
        assertThat(real.deferToCycle()).isTrue();

        step.cycleEndedEarly(CycleType.EVENING);
        step.cycleEndedEarly(CycleType.EVENING);

        verify(job, times(1)).refreshNightAnswer();
    }

    @Test
    @DisplayName("an evening run marked DEGRADED on its way to the precompute leaves the answer to it, paid once")
    void degradedEveningRunAnswersOnce(@Mock AstroCycleCoverage coverage) {
        AfternoonNightAnswer real = new AfternoonNightAnswer(coverage);
        CycleAstro step = new CycleAstro(job, real, Runnable::run, Duration.ofSeconds(5));
        step.begin();
        assertThat(real.deferToCycle()).isTrue();

        step.cycleEndedEarly(CycleType.EVENING);
        step.run(8L, CycleType.EVENING, () -> steps.add("ask"));
        step.end();

        assertThat(steps).containsExactly("ask");
        verify(job, never()).refreshNightAnswer();
    }

    @Test
    @DisplayName("a scoring that throws still hands over")
    void failureDoesNotLoseTheFollowUp() throws Exception {
        when(job.runForCycle(7L, CycleType.INTRADAY)).thenThrow(new IllegalStateException("boom"));

        new CycleAstro(job, answer, Runnable::run, Duration.ofSeconds(5)).scoreThen(7L,
                    CycleType.INTRADAY, () -> steps.add("ask"));

        assertThat(steps).containsExactly("ask");
    }

    @Test
    @DisplayName("an interrupted wait still hands over and keeps the interrupt")
    void interruptedWaitStillFollows() {
        Thread.currentThread().interrupt();
        boolean[] interrupted = new boolean[1];

        new CycleAstro(job, answer, task -> { }, Duration.ofSeconds(5)).scoreThen(7L, CycleType.INTRADAY, () -> {
            steps.add("ask");
            interrupted[0] = Thread.interrupted();
        });

        assertThat(steps).containsExactly("ask");
        assertThat(interrupted[0]).isTrue();
    }

    @Test
    @DisplayName("a scoring interrupted while it waits its turn does not lose the follow-up")
    void interruptedScoringStillFollows() throws Exception {
        when(job.runForCycle(7L, CycleType.INTRADAY)).thenThrow(new InterruptedException());

        new CycleAstro(job, answer, Runnable::run, Duration.ofSeconds(5)).scoreThen(7L,
                CycleType.INTRADAY, () -> steps.add("ask " + Thread.interrupted()));

        assertThat(steps).containsExactly("ask true");
    }

    @Test
    @DisplayName("the Spring step registers itself with the orchestrator")
    void registersItself() {
        PipelineOrchestrator orchestrator = mock(PipelineOrchestrator.class);

        PipelineRunService runs = mock(PipelineRunService.class);

        CycleFinisher finisher = mock(CycleFinisher.class);
        when(orchestrator.finisher()).thenReturn(finisher);

        CycleAstro step = new CycleAstro(job, orchestrator, runs, answer);
        step.register();

        verify(finisher).setCycleStep(step);
        ArgumentCaptor<Consumer<CycleType>> listener = ArgumentCaptor.captor();
        verify(runs).setEndedEarlyListener(listener.capture());
        when(answer.claim()).thenReturn(true);
        listener.getValue().accept(CycleType.INTRADAY);
        verify(job).refreshNightAnswer();
    }

    @Test
    @DisplayName("an executor that refuses the scoring still hands over")
    void rejectedScoringStillFollows() {
        new CycleAstro(job, answer, task -> {
            throw new RejectedExecutionException("full");
        }, Duration.ofSeconds(5)).scoreThen(7L,
                    CycleType.INTRADAY, () -> steps.add("ask"));

        assertThat(steps).containsExactly("ask");
    }

    @Test
    @DisplayName("scoring that outlasts the limit does not hold the follow-up, and the night is asked again after")
    void slowScoringIsNotWaitedFor() throws Exception {
        CountDownLatch release = new CountDownLatch(1);
        when(job.runForCycle(7L, CycleType.INTRADAY)).thenAnswer(call -> {
            release.await(10, TimeUnit.SECONDS);
            return 4;
        });

        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            new CycleAstro(job, answer, executor, Duration.ofMillis(20)).scoreThen(7L,
                    CycleType.INTRADAY, () -> steps.add("ask"));
            assertThat(steps).containsExactly("ask");
            verify(job, never()).refreshNightAnswer();
            release.countDown();
            verify(job, timeout(5000)).refreshNightAnswer();
        }
    }

    @Test
    @DisplayName("late scoring that wrote nothing asks nothing again")
    void lateButEmptyAsksNothing() throws Exception {
        CountDownLatch release = new CountDownLatch(1);
        when(job.runForCycle(7L, CycleType.INTRADAY)).thenAnswer(call -> {
            release.await(10, TimeUnit.SECONDS);
            return 0;
        });

        try (ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor()) {
            new CycleAstro(job, answer, executor, Duration.ofMillis(20)).scoreThen(7L,
                    CycleType.INTRADAY, () -> steps.add("ask"));
            release.countDown();
        }

        verify(job, never()).refreshNightAnswer();
    }
}
