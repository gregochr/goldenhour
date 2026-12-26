package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.ask.MutableClock;
import com.gregochr.goldenhour.service.evaluation.BatchRequestFactory;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.SunsetEvaluationParser;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * An eval batch that has ended at Anthropic but whose results cannot be collected: retried until its runs are twice
 * the poll timeout old and collection has been failing for an hour, then failed so nothing stays RUNNING for ever.
 */
class SkyRatingEvalBatchUncollectableTest {

    private static final Duration TIMEOUT = Duration.ofHours(24);
    private static final Instant NOW = Instant.parse("2031-06-12T10:00:00Z");
    private static final Duration HOUR = Duration.ofHours(1);
    private static final String REASON = "Results could not be collected: results gone";
    private static final TokenUsage USAGE = new TokenUsage(100, 10, 0, 0);
    private static final int FIXTURES = SkyRatingEvalFixtures.ALL.size();

    private final MutableClock clock = new MutableClock(NOW);
    private final SkyRatingEvalService evalService = mock(SkyRatingEvalService.class);
    private final SkyRatingEvalBatchClient batchClient = mock(SkyRatingEvalBatchClient.class);
    private final SunsetEvaluationParser parser = mock(SunsetEvaluationParser.class);
    private final ObjectMapper objectMapper = mock(ObjectMapper.class);
    private final SkyRatingEvalBatchService service = service(TIMEOUT);

    private SkyRatingEvalBatchService service(Duration timeout) {
        return new SkyRatingEvalBatchService(evalService, batchClient, mock(BatchRequestFactory.class),
                mock(DynamicSchedulerService.class), parser, objectMapper, mock(PaidWork.class), true,
                timeout.toSeconds(), clock);
    }

    private static SkyRatingEvalRunEntity run(long id, String batchId, Duration age) {
        return SkyRatingEvalRunEntity.builder().id(id).model(EvaluationModel.HAIKU).runsPerFixture(1)
                .status(SkyRatingEvalStatus.RUNNING).batchId(batchId)
                .startedAt(LocalDateTime.ofInstant(NOW.minus(age), ZoneOffset.UTC)).build();
    }

    private static long startMillis(SkyRatingEvalRunEntity run) {
        return run.getStartedAt().toInstant(ZoneOffset.UTC).toEpochMilli();
    }

    private void uncollectable(String batchId) {
        when(batchClient.isEnded(batchId)).thenReturn(true);
        when(batchClient.collectResults(batchId)).thenThrow(new IllegalStateException("results gone"));
    }

    private static List<ClaudeBatchOutcome> goodReplies(long... runIds) {
        List<ClaudeBatchOutcome> outcomes = new ArrayList<>();
        for (long id : runIds) {
            for (int f = 0; f < FIXTURES; f++) {
                outcomes.add(ClaudeBatchOutcome.success("e_" + id + "_" + f + "_1", "{}", USAGE, null));
            }
        }
        return outcomes;
    }

    private void repliesParse() {
        when(parser.parseEvaluation("{}", objectMapper)).thenReturn(new SunsetEvaluation(3, 55, 60, "s"));
    }

    private void verifyCompleted(SkyRatingEvalRunEntity run, int times) {
        verify(evalService, times(times)).finalise(eq(run), argThat(a -> a.failedCount() == 0),
                eq(SkyRatingEvalStatus.COMPLETED), isNull(), eq(startMillis(run)));
    }

    private SchedulerFireOutcome.Report tick() {
        return SchedulerFireOutcome.capture(service::reconcilePendingBatches);
    }

    private SchedulerFireOutcome.Report tickAfter(Duration wait) {
        clock.advance(wait);
        return tick();
    }

    @Test
    @DisplayName("old and failing for an hour: the runs are failed, their rows deleted, the tick counts a failure")
    void givenUpAfterAnHourOfFailing() {
        SkyRatingEvalRunEntity first = run(1L, "b", Duration.ofHours(49));
        SkyRatingEvalRunEntity second = run(2L, "b", Duration.ofHours(49));
        when(evalService.findRunning()).thenReturn(List.of(first, second));
        uncollectable("b");

        tick();
        verify(evalService, never()).abandon(any(), any());
        SchedulerFireOutcome.Report report = tickAfter(HOUR);

        verify(evalService).abandon(first, REASON);
        verify(evalService).abandon(second, REASON);
        // once before each collection, once when giving up
        verify(evalService, times(3)).deleteResultsForRun(1L);
        verify(evalService, times(3)).deleteResultsForRun(2L);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("1 batch checked · 1 failed");
    }

    @Test
    @DisplayName("a second short of an hour of failing the collection is still retried")
    void retriedWithinTheHour() {
        when(evalService.findRunning()).thenReturn(List.of(run(1L, "b", Duration.ofHours(49))));
        uncollectable("b");

        tick();
        SchedulerFireOutcome.Report report = tickAfter(HOUR.minusSeconds(1));

        verify(evalService, never()).abandon(any(), any());
        assertThat(report.summary()).isEqualTo("1 batch checked · 1 failed");
    }

    @Test
    @DisplayName("at exactly twice the timeout the collection is still retried, a second later it is given up")
    void retriedUpToTwiceTheTimeout() {
        SkyRatingEvalRunEntity run = run(1L, "b", Duration.ofHours(47));
        when(evalService.findRunning()).thenReturn(List.of(run));
        uncollectable("b");

        tick();
        tickAfter(HOUR);
        verify(evalService, never()).abandon(any(), any());
        tickAfter(Duration.ofSeconds(1));

        verify(evalService).abandon(run, REASON);
    }

    @Test
    @DisplayName("one young run keeps the whole batch being retried")
    void aYoungRunKeepsTheBatch() {
        when(evalService.findRunning()).thenReturn(List.of(
                run(1L, "b", Duration.ofHours(100)), run(2L, "b", Duration.ofHours(2))));
        uncollectable("b");

        tick();
        tickAfter(HOUR);

        verify(evalService, never()).abandon(any(), any());
    }

    @Test
    @DisplayName("one save fault at 49 hours is made good on the next tick")
    void aSaveFaultAfterALongStopIsRetried() {
        SkyRatingEvalRunEntity first = run(1L, "b", Duration.ofHours(49));
        SkyRatingEvalRunEntity second = run(2L, "b", Duration.ofHours(49));
        SkyRatingEvalRunEntity third = run(3L, "b", Duration.ofHours(49));
        when(evalService.findRunning()).thenReturn(List.of(first, second, third))
                .thenReturn(List.of(second, third));
        when(batchClient.isEnded("b")).thenReturn(true);
        when(batchClient.collectResults("b")).thenReturn(goodReplies(1, 2, 3));
        repliesParse();
        doThrow(new IllegalStateException("db")).doNothing().when(evalService).finalise(eq(second), any(),
                eq(SkyRatingEvalStatus.COMPLETED), isNull(), eq(startMillis(second)));

        tick();
        SchedulerFireOutcome.Report report = tickAfter(Duration.ofMinutes(1));

        verify(evalService, never()).abandon(any(), any());
        verifyCompleted(first, 1);
        verifyCompleted(second, 2);
        verifyCompleted(third, 1);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
    }

    @Test
    @DisplayName("one failed download at 49 hours is made good on the next tick")
    void aFailedDownloadAfterALongStopIsRetried() {
        SkyRatingEvalRunEntity run = run(1L, "b", Duration.ofHours(49));
        when(evalService.findRunning()).thenReturn(List.of(run));
        when(batchClient.isEnded("b")).thenReturn(true);
        when(batchClient.collectResults("b")).thenThrow(new IllegalStateException("results gone"))
                .thenReturn(goodReplies(1));
        repliesParse();

        tick();
        tickAfter(Duration.ofMinutes(1));

        verify(evalService, never()).abandon(any(), any());
        verifyCompleted(run, 1);
    }

    @ParameterizedTest(name = "batch gone from the running list: {0}")
    @ValueSource(booleans = {false, true})
    @DisplayName("a collection, or the batch leaving the running list, forgets when it started failing")
    void theFirstFailureIsForgotten(boolean leavesTheList) {
        List<SkyRatingEvalRunEntity> runs = List.of(run(1L, "b", Duration.ofHours(49)));
        when(evalService.findRunning()).thenReturn(runs)
                .thenReturn(leavesTheList ? List.of() : runs)
                .thenReturn(runs);
        when(batchClient.isEnded("b")).thenReturn(true);
        var download = when(batchClient.collectResults("b")).thenThrow(new IllegalStateException("results gone"));
        if (!leavesTheList) {
            download = download.thenReturn(List.of());
        }
        download.thenThrow(new IllegalStateException("results gone"));

        tick();
        tickAfter(Duration.ofMinutes(1));
        tickAfter(HOUR);

        verify(evalService, never()).abandon(any(), any());
    }

    @Test
    @DisplayName("giving up forgets the batch, so a run that could not be saved as failed waits an hour again")
    void givingUpForgetsTheBatch() {
        SkyRatingEvalRunEntity run = run(1L, "b", Duration.ofHours(49));
        when(evalService.findRunning()).thenReturn(List.of(run));
        uncollectable("b");

        tick();
        tickAfter(HOUR);
        tickAfter(Duration.ofMinutes(1));

        verify(evalService, times(1)).abandon(run, REASON);
    }

    @Test
    @DisplayName("an error with no message is named by its type")
    void aSilentErrorIsNamed() {
        SkyRatingEvalRunEntity run = run(1L, "b", Duration.ofHours(49));
        when(evalService.findRunning()).thenReturn(List.of(run));
        when(batchClient.isEnded("b")).thenReturn(true);
        when(batchClient.collectResults("b")).thenThrow(new IllegalStateException());

        tick();
        tickAfter(HOUR);

        verify(evalService).abandon(run, "Results could not be collected: IllegalStateException");
    }

    @Test
    @DisplayName("a run the part-way collection already finalised is left as it is")
    void finalisedRunsAreNotFailed() {
        SkyRatingEvalRunEntity done = run(1L, "b", Duration.ofHours(49));
        SkyRatingEvalRunEntity left = run(2L, "b", Duration.ofHours(49));
        when(evalService.findRunning()).thenReturn(List.of(done, left))
                .thenReturn(List.of(done, left))
                .thenReturn(List.of(left));
        uncollectable("b");

        tick();
        tickAfter(HOUR);

        verify(evalService).abandon(left, REASON);
        verify(evalService, never()).abandon(eq(done), any());
        verify(evalService, times(2)).deleteResultsForRun(1L);
    }

    @Test
    @DisplayName("a failing delete still fails the run, and the other batch is still collected")
    void aFailingDeleteStopsNothing() {
        SkyRatingEvalRunEntity stuck = run(1L, "bad", Duration.ofHours(49));
        SkyRatingEvalRunEntity fine = run(2L, "good", Duration.ofHours(49));
        when(evalService.findRunning()).thenReturn(List.of(stuck, fine))
                .thenReturn(List.of(stuck))
                .thenReturn(List.of(stuck));
        uncollectable("bad");
        doNothing().doNothing().doThrow(new IllegalStateException("db"))
                .when(evalService).deleteResultsForRun(1L);
        when(batchClient.isEnded("good")).thenReturn(true);
        when(batchClient.collectResults("good")).thenReturn(List.of());

        SchedulerFireOutcome.Report both = tick();
        tickAfter(HOUR);

        verify(evalService).abandon(stuck, REASON);
        // the good batch is collected as usual, however old, and is not given up
        verify(evalService).finalise(eq(fine), argThat(a -> a.failedCount() == FIXTURES),
                eq(SkyRatingEvalStatus.FAILED),
                eq("Every evaluation failed: " + FIXTURES + " of " + FIXTURES + " (MISSING=" + FIXTURES + ")"),
                eq(startMillis(fine)));
        verify(evalService, never()).abandon(eq(fine), any());
        assertThat(both.status()).isEqualTo(SchedulerFireStatus.PARTIAL);
        assertThat(both.summary()).isEqualTo("2 batches checked · 1 failed");
    }

    @Test
    @DisplayName("once given up, the runs no longer refuse the next eval")
    void theNextEvalIsAllowed() {
        SkyRatingEvalBatchService quick = service(Duration.ofSeconds(60));
        SkyRatingEvalRunEntity stuck = run(1L, "b", Duration.ofSeconds(121));
        PaidWorkRows rows = new PaidWorkRows();
        rows.skyRuns.add(stuck);
        PaidWork gate = rows.gate(clock);
        when(evalService.findRunning()).thenReturn(List.of(stuck));
        doAnswer(call -> {
            stuck.setStatus(SkyRatingEvalStatus.FAILED);
            return null;
        }).when(evalService).abandon(stuck, REASON);
        uncollectable("b");

        quick.reconcilePendingBatches();
        clock.advance(HOUR);
        assertThat(gate.unfinished(PaidWork.Kind.SKY_EVAL)).isPresent();
        quick.reconcilePendingBatches();

        assertThat(gate.unfinished(PaidWork.Kind.SKY_EVAL)).isEmpty();
    }
}
