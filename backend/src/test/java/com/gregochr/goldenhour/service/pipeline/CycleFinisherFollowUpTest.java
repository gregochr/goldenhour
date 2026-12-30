package com.gregochr.goldenhour.service.pipeline;

import org.mockito.ArgumentCaptor;
import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.service.ask.AskReadyPrecompute;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isA;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

/** The astro step is pending from before the run is finished until its follow-up is over. */
@ExtendWith(MockitoExtension.class)
class CycleFinisherFollowUpTest {

    @Mock
    private PipelineRunService runs;
    @Mock
    private AskReadyPrecompute askReadyPrecompute;
    @Mock
    private CycleStep step;

    private CycleFinisher finisher(Executor executor) {
        CycleFinisher finisher = new CycleFinisher(runs, null, null, askReadyPrecompute, executor);
        finisher.setCycleStep(step);
        return finisher;
    }

    @Test
    @DisplayName("begun before the run is completed, ended only after the queued follow-up has run")
    void pendingUntilTheFollowUpEnds() {
        List<Runnable> queued = new ArrayList<>();

        finisher(queued::add).finish(5L, CycleType.INTRADAY);

        InOrder order = inOrder(step, runs);
        order.verify(step).begin();
        order.verify(runs).completeRun(5L);
        verify(step, never()).end();

        queued.getFirst().run();

        ArgumentCaptor<Runnable> precompute = ArgumentCaptor.captor();
        order.verify(step).run(eq(5L), eq(CycleType.INTRADAY), precompute.capture());
        order.verify(step).end();
        precompute.getValue().run();
        verify(askReadyPrecompute).precompute(5L);
    }

    @Test
    @DisplayName("the evening run goes through the step too, and precomputes only through it")
    void eveningGoesThroughTheStep() {
        finisher(Runnable::run).finish(6L, CycleType.EVENING);

        ArgumentCaptor<Runnable> precompute = ArgumentCaptor.captor();
        verify(step).begin();
        verify(step).run(eq(6L), eq(CycleType.EVENING), precompute.capture());
        verify(step).end();
        verifyNoInteractions(askReadyPrecompute);
        precompute.getValue().run();
        verify(askReadyPrecompute).precompute(6L);
    }

    @Test
    @DisplayName("the overnight run precomputes directly, with no step")
    void overnightSkipsTheStep() {
        finisher(Runnable::run).finish(7L, CycleType.NIGHTLY);

        verifyNoInteractions(step);
        verify(askReadyPrecompute).precompute(7L);
    }

    @Test
    @DisplayName("a follow-up that throws still ends")
    void throwingFollowUpEnds() {
        doThrow(new IllegalStateException("boom")).when(step)
                .run(eq(5L), eq(CycleType.INTRADAY), isA(Runnable.class));

        finisher(Runnable::run).finish(5L, CycleType.INTRADAY);

        verify(step).end();
    }

    @Test
    @DisplayName("a follow-up that cannot be queued ends at once")
    void rejectedFollowUpEnds() {
        finisher(task -> {
            throw new RejectedExecutionException("full");
        }).finish(5L, CycleType.INTRADAY);

        verify(step).end();
    }

    @Test
    @DisplayName("a status write that fails ends the step before the failure propagates")
    void failedStatusWriteEnds() {
        doThrow(new IllegalStateException("db down")).when(runs).completeRun(5L);

        assertThatThrownBy(() -> finisher(Runnable::run).finish(5L, CycleType.INTRADAY))
                .isInstanceOf(IllegalStateException.class);

        verify(step).end();
    }
}
