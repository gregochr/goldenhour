package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.service.evaluation.BatchRequestFactory;
import com.gregochr.goldenhour.service.evaluation.SunsetEvaluationParser;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * An eval batch that has ended at Anthropic but whose results can never be collected: retried until its runs are
 * twice the poll timeout old, then failed so that nothing stays RUNNING for ever.
 */
class SkyRatingEvalBatchUncollectableTest {

    private static final long TIMEOUT_SECONDS = 60;
    private static final Instant NOW = Instant.parse("2031-06-12T10:00:00Z");
    private static final Clock CLOCK = Clock.fixed(NOW, ZoneOffset.UTC);
    private static final String REASON = "Results could not be collected: results gone";

    private final SkyRatingEvalService evalService = mock(SkyRatingEvalService.class);
    private final SkyRatingEvalBatchClient batchClient = mock(SkyRatingEvalBatchClient.class);
    private final SkyRatingEvalBatchService service = new SkyRatingEvalBatchService(evalService, batchClient,
            mock(BatchRequestFactory.class), mock(DynamicSchedulerService.class), mock(SunsetEvaluationParser.class),
            mock(ObjectMapper.class), mock(PaidWork.class), true, TIMEOUT_SECONDS, CLOCK);

    private static SkyRatingEvalRunEntity run(long id, String batchId, long ageSeconds) {
        return SkyRatingEvalRunEntity.builder().id(id).model(EvaluationModel.HAIKU).runsPerFixture(1)
                .status(SkyRatingEvalStatus.RUNNING).batchId(batchId)
                .startedAt(LocalDateTime.ofInstant(NOW.minusSeconds(ageSeconds), ZoneOffset.UTC)).build();
    }

    private void uncollectable(String batchId) {
        when(batchClient.isEnded(batchId)).thenReturn(true);
        when(batchClient.collectResults(batchId)).thenThrow(new IllegalStateException("results gone"));
    }

    private SchedulerFireOutcome.Report tick() {
        return SchedulerFireOutcome.capture(service::reconcilePendingBatches);
    }

    @Test
    @DisplayName("past twice the timeout the runs are failed, their rows deleted and the tick counts a failure")
    void givenUpPastTwiceTheTimeout() {
        SkyRatingEvalRunEntity first = run(1L, "b", 121);
        SkyRatingEvalRunEntity second = run(2L, "b", 121);
        when(evalService.findRunning()).thenReturn(List.of(first, second));
        uncollectable("b");

        SchedulerFireOutcome.Report report = tick();

        verify(evalService).abandon(first, REASON);
        verify(evalService).abandon(second, REASON);
        // once before the collection, once when giving up
        verify(evalService, times(2)).deleteResultsForRun(1L);
        verify(evalService, times(2)).deleteResultsForRun(2L);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("1 batch checked · 1 failed");
    }

    @Test
    @DisplayName("at exactly twice the timeout the collection is still retried")
    void retriedUpToTwiceTheTimeout() {
        when(evalService.findRunning()).thenReturn(List.of(run(1L, "b", 120)));
        uncollectable("b");

        SchedulerFireOutcome.Report report = tick();

        verify(evalService, never()).abandon(any(), any());
        verify(evalService, times(1)).deleteResultsForRun(1L);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("1 batch checked · 1 failed");
    }

    @Test
    @DisplayName("one young run keeps the whole batch being retried")
    void aYoungRunKeepsTheBatch() {
        when(evalService.findRunning()).thenReturn(List.of(run(1L, "b", 500), run(2L, "b", 10)));
        uncollectable("b");

        tick();

        verify(evalService, never()).abandon(any(), any());
    }

    @Test
    @DisplayName("a run the part-way collection already finalised is left as it is")
    void finalisedRunsAreNotFailed() {
        SkyRatingEvalRunEntity done = run(1L, "b", 121);
        SkyRatingEvalRunEntity left = run(2L, "b", 121);
        when(evalService.findRunning()).thenReturn(List.of(done, left)).thenReturn(List.of(left));
        uncollectable("b");

        tick();

        verify(evalService).abandon(left, REASON);
        verify(evalService, never()).abandon(eq(done), any());
        verify(evalService, times(1)).deleteResultsForRun(1L);
    }

    @Test
    @DisplayName("a failing delete still fails the run, and the other batch is still collected")
    void aFailingDeleteStopsNothing() {
        SkyRatingEvalRunEntity stuck = run(1L, "bad", 121);
        SkyRatingEvalRunEntity fine = run(2L, "good", 121);
        when(evalService.findRunning()).thenReturn(List.of(stuck, fine));
        uncollectable("bad");
        doNothing().doThrow(new IllegalStateException("db")).when(evalService).deleteResultsForRun(1L);
        when(batchClient.isEnded("good")).thenReturn(true);
        when(batchClient.collectResults("good")).thenReturn(List.of());

        SchedulerFireOutcome.Report report = tick();

        verify(evalService).abandon(stuck, REASON);
        // the good batch is collected as usual, however old, and is not given up
        verify(evalService).finalise(eq(fine), any(), eq(SkyRatingEvalStatus.FAILED), any(String.class), anyLong());
        verify(evalService, never()).abandon(eq(fine), any());
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.PARTIAL);
        assertThat(report.summary()).isEqualTo("2 batches checked · 1 failed");
    }

    @Test
    @DisplayName("once given up, the runs no longer refuse the next eval")
    void theNextEvalIsAllowed() {
        SkyRatingEvalRunEntity stuck = run(1L, "b", 121);
        PaidWorkRows rows = new PaidWorkRows();
        rows.skyRuns.add(stuck);
        PaidWork gate = rows.gate(CLOCK);
        when(evalService.findRunning()).thenReturn(List.of(stuck));
        doAnswer(call -> {
            stuck.setStatus(SkyRatingEvalStatus.FAILED);
            return null;
        }).when(evalService).abandon(stuck, REASON);
        uncollectable("b");
        assertThat(gate.unfinished(PaidWork.Kind.SKY_EVAL)).isPresent();

        tick();

        assertThat(gate.unfinished(PaidWork.Kind.SKY_EVAL)).isEmpty();
    }
}
