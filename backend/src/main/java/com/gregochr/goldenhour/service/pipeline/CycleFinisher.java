package com.gregochr.goldenhour.service.pipeline;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.PipelinePhase;
import com.gregochr.goldenhour.entity.PipelinePhaseStatus;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.service.AlmanacService;
import com.gregochr.goldenhour.service.ask.AskReadyPrecompute;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.concurrent.Executor;

/**
 * How a forecast cycle's run ends, on behalf of {@link PipelineOrchestrator}: it is recorded COMPLETED or
 * DEGRADED, the admins are told of a degraded one, and after a finished run the work that follows it is
 * handed to the background executor. A FAILED run never comes here. Log lines go to the orchestrator's
 * logger.
 */
final class CycleFinisher {

    private static final Logger LOG =
            LoggerFactory.getLogger(PipelineOrchestrator.class);

    private final PipelineRunService pipelineRunService;
    private final AdminAlertService adminAlertService;
    private final AlmanacService almanacService;
    private final AskReadyPrecompute askReadyPrecompute;
    private final Executor backgroundExecutor;
    private CycleStep cycleStep;

    /**
     * @param pipelineRunService run status writes and lookups
     * @param adminAlertService  emails a degraded run; {@code null} skips it
     * @param almanacService     the "Coming up" feed to rebuild; {@code null} skips it
     * @param askReadyPrecompute Ask's Ready answers to precompute; {@code null} skips it
     * @param backgroundExecutor where the after-run work is queued
     */
    CycleFinisher(PipelineRunService pipelineRunService, AdminAlertService adminAlertService,
            AlmanacService almanacService, AskReadyPrecompute askReadyPrecompute, Executor backgroundExecutor) {
        this.pipelineRunService = pipelineRunService;
        this.adminAlertService = adminAlertService;
        this.almanacService = almanacService;
        this.askReadyPrecompute = askReadyPrecompute;
        this.backgroundExecutor = backgroundExecutor;
    }

    /**
     * @param step what a cycle that {@link CycleType#scoresAstro scores astro} runs ahead of its Ready
     *             precompute, which it is handed
     */
    void setCycleStep(CycleStep step) {
        this.cycleStep = step;
    }

    /**
     * Records the end of a run whose briefing was built, then hands over the Coming up refresh and the Ready
     * precompute, in that order. The afternoon and evening cycles score the astro conditions before the
     * precompute, in the same background task. The step is told before the run is marked finished, and told again
     * when its follow-up is over, however that ends.
     *
     * @param runId     pipeline run id
     * @param cycleType the run's cycle
     */
    void finish(Long runId, CycleType cycleType) {
        if (CycleType.scoresAstro(cycleType) && cycleStep != null) {
            finishWithStep(runId, cycleType);
        } else {
            finishRun(runId);
            dispatchAlmanacRefresh(runId);
            dispatchAskReady(runId);
        }
    }

    private void finishWithStep(Long runId, CycleType cycleType) {
        CycleStep step = cycleStep;
        step.begin();
        boolean handedOver = false;
        try {
            finishRun(runId);
            dispatchAlmanacRefresh(runId);
            handedOver = dispatchAfterRun(runId, "the astro conditions and Ask Ready precompute", () -> {
                try {
                    step.run(runId, cycleType, () -> precomputeAsk(runId));
                } finally {
                    step.end();
                }
            });
        } finally {
            if (!handedOver) {
                step.end();
            }
        }
    }

    private void precomputeAsk(Long runId) {
        if (askReadyPrecompute != null) {
            askReadyPrecompute.precompute(runId);
        }
    }

    /**
     * Marks a run DEGRADED and tells the admins.
     *
     * @param runId  pipeline run id
     * @param reason the run's {@code failureReason}
     */
    void degrade(Long runId, String reason) {
        pipelineRunService.degradeRun(runId, reason);
        alertAdminsOfDegradedRun(runId, reason);
    }

    /**
     * Marks the run terminal on the success path — {@link PipelineRunStatus#COMPLETED} in the
     * ordinary case, or {@link PipelineRunStatus#DEGRADED} when EITHER this cycle's own
     * {@code FORECAST_BATCH_SUBMIT} phase (see {@code PipelineOrchestrator.submitPhase}) OR its {@code RETRY_FAILED}
     * phase (see {@link CycleRetry#retryFailedPhase}) was left {@code FAILED}. The two are independent
     * facts — a cycle can lose a forecast batch, a retry batch, or both — and when both failed the
     * DEGRADED reason names both, not just the first one checked.
     *
     * <p>Reads both phase rows back from {@link PipelineRunService#findLatestPhase} rather than
     * carrying anything through in memory, so the decision is correct even when this call is
     * reached after a process restart resumed the cycle from {@code FORECAST_BATCH_WAIT},
     * {@code RETRY_FAILED} or {@code BRIEFING} — the phase rows, not an in-memory value, are the
     * durable record of whether submission fully succeeded. Called from exactly one place, the
     * success tail of {@code PipelineOrchestrator.waitAndBriefPhase}; every other exit from that method already marks
     * the run FAILED for an unrelated reason and returns before reaching here, so FAILED always
     * outranks DEGRADED by construction.
     *
     * <p>Fires the {@code AdminAlertService} email exactly on the DEGRADED branch, after the
     * status write — never on the COMPLETED branch and never for a FAILED run (those exit through
     * a different path entirely). The alert is best-effort: a null {@code adminAlertService}
     * (tests) or the call throwing synchronously before its {@code @Async} dispatch is caught and
     * logged, never allowed to undo the status write that already happened.
     *
     * @param runId pipeline run id
     */
    private void finishRun(Long runId) {
        String submitFailure = failureDetailIfFailed(runId, PipelinePhase.FORECAST_BATCH_SUBMIT,
                "One or more forecast batch submissions failed");
        String retryFailure = failureDetailIfFailed(runId, PipelinePhase.RETRY_FAILED,
                "Retry batch submission failed");
        if (submitFailure != null || retryFailure != null) {
            String reason = combineDegradeReasons(submitFailure, retryFailure);
            degrade(runId, reason);
        } else {
            pipelineRunService.completeRun(runId);
        }
    }

    /**
     * @return the phase's own detail when its latest row is FAILED, {@code defaultDetail} when it
     *         is FAILED with no detail recorded, or {@code null} when the phase never ran or did
     *         not fail
     */
    private String failureDetailIfFailed(Long runId, PipelinePhase phase, String defaultDetail) {
        return pipelineRunService.findLatestPhase(runId, phase)
                .filter(row -> row.getStatus() == PipelinePhaseStatus.FAILED)
                .map(row -> row.getDetail() != null ? row.getDetail() : defaultDetail)
                .orElse(null);
    }

    /**
     * Builds the DEGRADED {@code failureReason} naming whichever of FORECAST_BATCH_SUBMIT /
     * RETRY_FAILED actually failed — either alone, or both concatenated when both did (a batch
     * submission failure this cycle and a retry submission failure are independent facts, and a
     * reader should see both rather than only the first one checked).
     */
    private static String combineDegradeReasons(String submitFailure, String retryFailure) {
        if (submitFailure != null && retryFailure != null) {
            return submitFailure + "; " + retryFailure;
        }
        return submitFailure != null ? submitFailure : retryFailure;
    }

    /**
     * Best-effort dispatch of the pipeline-degraded admin email. Never throws: a null service
     * (tests that pass {@code null} to skip alerting) is a no-op, and any exception the call
     * raises synchronously — before {@code AdminAlertService}'s own {@code @Async} boundary takes
     * over — is caught and logged rather than escaping into the orchestrator's success path.
     *
     * @param runId  the degraded run's id
     * @param reason the same detail recorded as the run's {@code failureReason}
     */
    private void alertAdminsOfDegradedRun(Long runId, String reason) {
        if (adminAlertService == null) {
            return;
        }
        try {
            PipelineRunEntity run = pipelineRunService.findById(runId).orElse(null);
            if (run == null) {
                LOG.warn("Pipeline run {}: degraded but could not be re-read for the admin "
                        + "alert — skipping", runId);
                return;
            }
            adminAlertService.sendPipelineDegradedAlert(
                    runId, run.getCycleType(), run.getTriggerTime(), reason);
        } catch (RuntimeException e) {
            LOG.warn("Pipeline run {}: admin alert dispatch raised an exception — logged and "
                    + "ignored (run stays DEGRADED): {}", runId, e.getMessage());
        }
    }

    /**
     * Hands the "Coming up" feed's cache refresh to the background executor, <b>after</b>
     * {@link #finishRun} for the same reasons {@link #dispatchAskReady} gives: the run is terminal
     * first, the work is never on the run's thread, and nothing it does can reach the run.
     *
     * <p>Why here: the feed's chronology is rebuilt from the data this cycle has just written, and the
     * feed is cached for the whole UK day, so without a refresh it would stay as the day's first
     * request left it. The refresh builds the new feed completely
     * before replacing the old one, so no reader sees an empty cache while it runs. This method must
     * never throw, for the same reason as the Ask dispatch.
     *
     * @param runId the pipeline run that has just finished
     */
    private void dispatchAlmanacRefresh(Long runId) {
        if (almanacService == null) {
            return;
        }
        dispatchAfterRun(runId, "the Coming up feed refresh", almanacService::refresh);
    }

    /**
     * Hands Ask PhotoCast's Ready precompute to the background executor, <b>after</b>
     * {@link #finishRun} has marked the run terminal and never before.
     *
     * <p>Why after: a run held RUNNING makes every later tail settle {@code RESETS_ONLY} (see
     * {@code PipelineOrchestrator.settleLocationFailures}), and a precompute makes up to ~35 model calls under a
     * 5-minute deadline. So the run is COMPLETED (or DEGRADED) first, and nothing the precompute does
     * is on the run's thread, in its phases or in its status: the work is queued on the executor, and
     * a failure to queue it, an exception inside it or an overrun of its deadline is logged and
     * stops there. This method must never throw: it runs inside {@code PipelineOrchestrator.waitAndBriefPhase}'s try,
     * whose catch would otherwise mark an already-finished run FAILED.
     *
     * @param runId the pipeline run that has just finished
     */
    private void dispatchAskReady(Long runId) {
        if (askReadyPrecompute == null) {
            return;
        }
        dispatchAfterRun(runId, "the Ask Ready precompute", () -> precomputeAsk(runId));
    }

    /**
     * Queues one piece of after-the-run work on the background executor. Both catches are the
     * invariant: this must never throw, because it runs inside the try of
     * {@code PipelineOrchestrator.waitAndBriefPhase}, whose catch would otherwise mark an
     * already-finished run FAILED. A failure to queue the work and an exception inside it are each
     * logged and stop there.
     *
     * @param runId the pipeline run that has just finished
     * @param what  what the work is, for the log line
     * @param work  the work to run off the run's thread
     * @return false when it could not be queued
     */
    private boolean dispatchAfterRun(Long runId, String what, Runnable work) {
        try {
            backgroundExecutor.execute(() -> {
                try {
                    work.run();
                } catch (RuntimeException e) {
                    LOG.warn("Pipeline run {}: {} raised an exception — logged and ignored "
                            + "(the run is already finished): {}", runId, what, e.toString());
                }
            });
            return true;
        } catch (RuntimeException e) {
            LOG.warn("Pipeline run {}: {} could not be dispatched — logged and ignored "
                    + "(the run is already finished): {}", runId, what, e.toString());
            return false;
        }
    }
}
