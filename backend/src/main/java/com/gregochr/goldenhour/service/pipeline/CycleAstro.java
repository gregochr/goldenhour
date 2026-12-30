package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.service.AfternoonNightAnswer;
import com.gregochr.goldenhour.service.AstroConditionsRefreshJob;
import com.gregochr.goldenhour.service.OpenMeteoSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import jakarta.annotation.PostConstruct;

import java.time.Duration;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;

/**
 * The astro conditions step at the end of the afternoon and evening cycles ({@link CycleType#scoresAstro}): score
 * the night from the cycle's forecasts, then hand over to the Ask precompute (open-meteo-savings-plan S2). The
 * precompute always runs, however the scoring ends, and waits for it no longer than the limit. Scoring that
 * outlasts the limit is left to finish, and the night answer is then asked again, because the precompute read the
 * older scores.
 */
@Component
final class CycleAstro implements CycleStep {

    private static final Logger LOG = LoggerFactory.getLogger(PipelineOrchestrator.class);

    /** How long the Ask precompute waits for the astro scores. */
    static final Duration LIMIT = Duration.ofMinutes(5);

    private final AstroConditionsRefreshJob job;
    private final Executor executor;
    private final Duration limit;

    private final AfternoonNightAnswer nightAnswer;

    private PipelineOrchestrator orchestrator;
    private PipelineRunService runs;

    /**
     * The step Spring wires into the orchestrator.
     *
     * @param job          the astro conditions job
     * @param orchestrator runs the step at the end of a cycle
     * @param runs         says when a run ends FAILED or DEGRADED
     * @param nightAnswer  whether the night answer is owed
     */
    @Autowired
    CycleAstro(AstroConditionsRefreshJob job, PipelineOrchestrator orchestrator, PipelineRunService runs,
            AfternoonNightAnswer nightAnswer) {
        this(job, nightAnswer, Executors.newVirtualThreadPerTaskExecutor(), LIMIT);
        this.orchestrator = orchestrator;
        this.runs = runs;
    }

    /** Registers this step with the orchestrator, as jobs register with the scheduler. */
    @PostConstruct
    void register() {
        orchestrator.finisher().setCycleStep(this);
        runs.setEndedEarlyListener(this::cycleEndedEarly);
    }

    @Override
    public void begin() {
        nightAnswer.followUpPending();
    }

    @Override
    public void run(Long runId, CycleType cycleType, Runnable precompute) {
        scoreThen(runId, cycleType, () -> nightAnswer.answerWith(precompute));
    }

    @Override
    public void end() {
        if (nightAnswer.followUpEnded()) {
            job.refreshNightAnswer();
        }
    }

    /**
     * Pays an owed night answer when an afternoon or evening run ends without reaching its precompute. A run the
     * finisher marks DEGRADED still has its follow-up pending, so claims nothing here.
     *
     * @param cycleType the ended run's cycle
     */
    void cycleEndedEarly(CycleType cycleType) {
        if (CycleType.scoresAstro(cycleType) && nightAnswer.claim()) {
            job.refreshNightAnswer();
        }
    }

    /**
     * @param job         the astro conditions job
     * @param nightAnswer whether the night answer is owed
     * @param executor where the scoring runs, so that it can be waited for with a limit
     * @param limit    how long to wait
     */
    CycleAstro(AstroConditionsRefreshJob job, AfternoonNightAnswer nightAnswer, Executor executor, Duration limit) {
        this.nightAnswer = nightAnswer;
        this.job = job;
        this.executor = executor;
        this.limit = limit;
    }

    /**
     * Scores, then runs what follows. Never throws because of the scoring.
     *
     * @param runId     the finished cycle
     * @param cycleType which cycle it is
     * @param followUp  the Ask precompute
     */
    void scoreThen(Long runId, CycleType cycleType, Runnable followUp) {
        CompletableFuture<Integer> scoring = start(runId, cycleType);
        boolean late = false;
        try {
            scoring.get(limit.toMillis(), TimeUnit.MILLISECONDS);
        } catch (TimeoutException e) {
            late = true;
            LOG.warn("Pipeline run {}: astro conditions still running after {}, carrying on without it", runId,
                    limit);
        } catch (ExecutionException e) {
            LOG.warn("Pipeline run {}: astro conditions failed, the fallback job will score the night: {}", runId,
                    e.getCause().toString());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
        try {
            followUp.run();
        } finally {
            if (late) {
                scoring.thenAccept(scored -> {
                    if (scored > 0) {
                        job.refreshNightAnswer();
                    }
                });
            }
        }
    }

    private CompletableFuture<Integer> start(Long runId, CycleType cycleType) {
        CompletableFuture<Integer> scoring = new CompletableFuture<>();
        try {
            executor.execute(() -> OpenMeteoSource.ofCycle(cycleType).run(() -> {
                try {
                    scoring.complete(job.runForCycle(runId, cycleType));
                } catch (InterruptedException e) {
                    Thread.currentThread().interrupt();
                    scoring.completeExceptionally(e);
                } catch (RuntimeException e) {
                    scoring.completeExceptionally(e);
                }
            }));
        } catch (RuntimeException e) {
            scoring.completeExceptionally(e);
        }
        return scoring;
    }
}
