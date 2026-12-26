package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;
import java.util.Optional;

/**
 * The wait of one forecast cycle for its batches, on behalf of {@link PipelineOrchestrator}: polls
 * {@code forecast_batch}, applies the cycle's single time budget and says how far the set got.
 *
 * <p>Holds no per-cycle state, so overlapping cycles share one instance. It writes only the run's
 * {@code waiting_on} text: what a wait means for the run is its caller's business, the orchestrator's or
 * {@link CycleRetry}'s. Log lines go to the orchestrator's logger.
 */
final class CycleBatchWaiter {

    private static final Logger LOG =
            LoggerFactory.getLogger(PipelineOrchestrator.class);

    private final PipelineRunService pipelineRunService;
    private final ForecastBatchRepository forecastBatchRepository;
    private final Clock clock;
    private final Duration pollInterval;

    /**
     * @param pipelineRunService      receives the {@code waiting_on} text
     * @param forecastBatchRepository queried for cycle completion
     * @param clock                   the orchestrator's clock
     * @param pollInterval            DB poll interval
     */
    CycleBatchWaiter(PipelineRunService pipelineRunService, ForecastBatchRepository forecastBatchRepository,
            Clock clock, Duration pollInterval) {
        this.pipelineRunService = pipelineRunService;
        this.forecastBatchRepository = forecastBatchRepository;
        this.clock = clock;
        this.pollInterval = pollInterval;
    }

    /**
     * Polls {@code forecast_batch} until every row tagged with this cycle id
     * reaches a terminal status, or the cycle's safety budget is spent.
     *
     * <p>A read or a {@code waiting_on} write that fails does not end the wait: the batches are already paid
     * for. The first failure is logged and the poll is tried again, to the same deadline (the last one read, or
     * the fallback when no read has succeeded).
     *
     * <p>The budget is one per cycle: {@code min(submitted_at)} of the run's batches plus the
     * safety timeout, re-read from the database on every poll (see the orchestrator's class javadoc).
     * When no batch carries a submission instant the deadline is fixed at "now + timeout" on entry,
     * which is the pre-D3 behaviour; with no batches at all the loop returns on its first read anyway.
     *
     * @param runId  pipeline run id
     * @param budget the cycle type's wait budget
     * @return summary of the final state
     * @throws PipelineOrchestrator.BatchSafetyTimeoutException if the safety budget is spent
     * @throws IllegalStateException                            if the thread is interrupted while waiting
     */
    PipelineOrchestrator.BatchCompletionResult awaitBatchSet(Long runId, Duration budget) {
        Instant fallbackDeadline = clock.instant().plus(budget);
        Instant deadline = fallbackDeadline;
        String lastSeen = "batch status never read";
        boolean failureLogged = false;

        while (true) {
            try {
                List<ForecastBatchEntity> batches = forecastBatchRepository.findByPipelineRunId(runId);
                PipelineOrchestrator.BatchCompletionResult state = completionStateOf(batches);
                if (state.allTerminal()) {
                    LOG.info("Pipeline run {}: batch set complete — {}", runId, state.summary());
                    return state;
                }
                deadline = budgetDeadline(batches, budget).orElse(fallbackDeadline);
                lastSeen = state.summary();
                failIfPast(deadline, budget, lastSeen);
                pipelineRunService.updateWaitingOn(runId, state.waitingOnText());
            } catch (PipelineOrchestrator.BatchSafetyTimeoutException e) {
                throw e;
            } catch (RuntimeException e) {
                if (!failureLogged) {
                    LOG.warn("Pipeline run {}: a poll of the batch set failed, trying again until the deadline",
                            runId, e);
                    failureLogged = true;
                }
                failIfPast(deadline, budget, lastSeen);
            }
            sleepUninterruptibly(pollInterval);
        }
    }

    private void failIfPast(Instant deadline, Duration budget, String lastSeen) {
        if (clock.instant().isAfter(deadline)) {
            throw new PipelineOrchestrator.BatchSafetyTimeoutException(
                    "Batch set did not reach terminal status within " + budget
                            + " of the cycle's first submission — " + lastSeen);
        }
    }

    /**
     * How much of the cycle's safety budget is left.
     *
     * @param runId  pipeline run id
     * @param budget the cycle type's wait budget
     * @return the remaining budget (negative once spent); the full timeout when no batch carries
     *         a submission instant
     */
    Duration remainingBudget(Long runId, Duration budget) {
        Instant now = clock.instant();
        return budgetDeadline(forecastBatchRepository.findByPipelineRunId(runId), budget)
                .map(deadline -> Duration.between(now, deadline))
                .orElse(budget);
    }

    /**
     * Computes the current "is the cycle's batch set complete?" state from the DB.
     * Zero-batch case (no batches were submitted — e.g. empty briefing, fully
     * cached) counts as terminal so the orchestrator advances straight to
     * briefing rather than waiting forever for a set that doesn't exist.
     *
     * @param runId pipeline run id
     * @return the state of the run's batches
     */
    PipelineOrchestrator.BatchCompletionResult currentCompletionState(Long runId) {
        return completionStateOf(forecastBatchRepository.findByPipelineRunId(runId));
    }

    /**
     * The cycle's single deadline: its earliest batch submission plus the safety timeout.
     *
     * @param batches the run's batches
     * @param budget  the cycle type's wait budget
     * @return the deadline, empty when no batch carries a submission instant
     */
    private static Optional<Instant> budgetDeadline(List<ForecastBatchEntity> batches, Duration budget) {
        return batches.stream()
                .map(ForecastBatchEntity::getSubmittedAt)
                .filter(Objects::nonNull)
                .min(Comparator.naturalOrder())
                .map(first -> first.plus(budget));
    }

    private static PipelineOrchestrator.BatchCompletionResult completionStateOf(List<ForecastBatchEntity> batches) {
        int total = batches.size();
        int terminal = (int) batches.stream()
                .filter(b -> b.getStatus() != BatchStatus.SUBMITTED)
                .count();
        return new PipelineOrchestrator.BatchCompletionResult(total, terminal);
    }

    private static void sleepUninterruptibly(Duration d) {
        try {
            Thread.sleep(d.toMillis());
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted during batch wait", ie);
        }
    }
}
