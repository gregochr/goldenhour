package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.service.batch.EveningEligibilityPolicy;
import com.gregochr.goldenhour.service.batch.IntradayEligibilityPolicy;
import com.gregochr.goldenhour.service.batch.NightlyEligibilityPolicy;
import com.gregochr.goldenhour.service.batch.EveningCandidateCollectionStrategy;
import com.gregochr.goldenhour.service.batch.IntradayCandidateCollectionStrategy;
import com.gregochr.goldenhour.service.batch.NightlyCandidateCollectionStrategy;
import com.gregochr.goldenhour.service.batch.EligibilityPolicy;
import com.gregochr.goldenhour.service.batch.CandidateCollectionStrategy;
import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.LocationFailureService;
import com.gregochr.goldenhour.service.OpenMeteoSource;
import com.gregochr.goldenhour.service.batch.BatchRetryService;
import com.gregochr.goldenhour.service.batch.BatchSubmissionSummary;
import com.gregochr.goldenhour.service.batch.ForecastBatchSubmissionOutcome;
import com.gregochr.goldenhour.service.batch.RetrySelection;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.mockito.ArgumentMatchers.isA;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Both halves of a cycle count to the cycle, although the second runs on another thread.
 */
class PipelineOrchestratorUsageSourceTest {

    private static final Instant NOW = Instant.parse("2025-12-29T01:00:00Z");
    private static final long RUN_ID = 7L;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final PipelineRunService runs = mock(PipelineRunService.class);
    private final ScheduledBatchEvaluationService batches = mock(ScheduledBatchEvaluationService.class);
    private final BriefingService briefing = mock(BriefingService.class);
    private final BatchRetryService retries = mock(BatchRetryService.class);
    private final List<String> seen = new CopyOnWriteArrayList<>();

    private final PipelineOrchestrator orchestrator = new PipelineOrchestrator(runs, batches, briefing,
            mock(ForecastBatchRepository.class), Clock.fixed(NOW, ZoneOffset.UTC), executor,
            Duration.ofMillis(1), Duration.ofHours(1), null, retries, mock(AdminAlertService.class),
            mock(LocationFailureService.class));

    @AfterEach
    void shutDown() {
        executor.shutdownNow();
    }

    private static Class<? extends CandidateCollectionStrategy> strategyOf(CycleType type) {
        return switch (type) {
            case NIGHTLY -> NightlyCandidateCollectionStrategy.class;
            case INTRADAY -> IntradayCandidateCollectionStrategy.class;
            case EVENING -> EveningCandidateCollectionStrategy.class;
        };
    }

    private static EligibilityPolicy policyOf(CycleType type) {
        return switch (type) {
            case NIGHTLY -> NightlyEligibilityPolicy.INSTANCE;
            case INTRADAY -> IntradayEligibilityPolicy.INSTANCE;
            case EVENING -> EveningEligibilityPolicy.INSTANCE;
        };
    }

    @ParameterizedTest
    @CsvSource({"NIGHTLY,OVERNIGHT", "INTRADAY,AFTERNOON", "EVENING,EVENING"})
    @DisplayName("submit and the tail are both counted to the cycle's source")
    void bothHalves(CycleType type, OpenMeteoSource expected) throws Exception {
        PipelineRunEntity run = new PipelineRunEntity(type, NOW);
        run.setId(RUN_ID);
        when(runs.startRun(type)).thenReturn(run);
        when(runs.findById(RUN_ID)).thenReturn(Optional.of(run));
        when(retries.selectFailures(RUN_ID)).thenReturn(RetrySelection.none(5));
        // The last argument is the orchestrator's own between-steps hook, which a test cannot name.
        when(batches.submitForecastBatchForPipelineRun(eq(RUN_ID), isA(strategyOf(type)), eq(policyOf(type)),
                eq(type != CycleType.NIGHTLY), any()))
                .thenAnswer(call -> {
                    seen.add("submit " + OpenMeteoSource.current());
                    return ForecastBatchSubmissionOutcome.ran(new BatchSubmissionSummary(0, 0, List.of()));
                });
        doAnswer(call -> {
            seen.add("brief " + OpenMeteoSource.current());
            return null;
        }).when(briefing).refreshBriefing(RUN_ID);

        switch (type) {
            case NIGHTLY -> orchestrator.runNightlyCycle();
            case INTRADAY -> orchestrator.runIntradayCycle();
            case EVENING -> orchestrator.runEveningCycle();
        }
        executor.shutdown();
        assertThat(executor.awaitTermination(10, TimeUnit.SECONDS)).isTrue();

        assertThat(seen).containsExactly("submit " + expected, "brief " + expected);
    }

    @Test
    @DisplayName("a tail resumed after a restart is counted to its cycle's source")
    void resumedTail() throws Exception {
        PipelineRunEntity run = new PipelineRunEntity(CycleType.EVENING, NOW);
        run.setId(RUN_ID);
        run.setCurrentPhase(com.gregochr.goldenhour.entity.PipelinePhase.BRIEFING);
        when(runs.findRunning()).thenReturn(List.of(run));
        when(runs.findById(RUN_ID)).thenReturn(Optional.of(run));
        doAnswer(call -> {
            seen.add("brief " + OpenMeteoSource.current());
            return null;
        }).when(briefing).refreshBriefing(RUN_ID);

        orchestrator.resumeRunningCyclesOnStartup();
        executor.shutdown();
        assertThat(executor.awaitTermination(10, TimeUnit.SECONDS)).isTrue();

        assertThat(seen).containsExactly("brief EVENING");
    }
}
