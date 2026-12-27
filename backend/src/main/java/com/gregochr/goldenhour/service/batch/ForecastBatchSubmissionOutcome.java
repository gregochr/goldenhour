package com.gregochr.goldenhour.service.batch;

/**
 * Result of {@code ScheduledBatchEvaluationService#submitForecastBatchForPipelineRun(Long,
 * CandidateCollectionStrategy, EligibilityPolicy, boolean, java.util.function.Consumer)} — whether
 * this call's own submission ran at all, and if it did, how many of its buckets actually reached
 * Anthropic.
 *
 * <p>Replaces that method's previous plain {@code boolean} return. {@link #submitted()} keeps the
 * exact meaning the boolean had — the caller (the orchestrator) still must not dispatch the
 * wait/brief tail when it reads {@code false}, since that means another run already held the
 * submission guard and this cycle submitted nothing of its own. {@link #summary()} is new: it lets
 * a caller that DID submit tell "every bucket reached Anthropic" apart from "one or more did not",
 * which {@code com.gregochr.goldenhour.service.pipeline.PipelineOrchestrator}'s
 * FORECAST_BATCH_SUBMIT phase result and, ultimately, the run's {@code PipelineRunStatus} depend
 * on.
 *
 * @param submitted {@code true} if this call acquired the submission guard and ran collection +
 *                  submission (whether or not every bucket succeeded); {@code false} if another
 *                  submission already held the guard and this call was dropped entirely
 * @param summary   this call's own per-bucket submission accounting, or {@code null} when
 *                  {@code submitted} is {@code false} (nothing was attempted)
 * @param prefetchAbort the weather pre-fetch report when the pre-fetch aborted the cycle (so nothing
 *                  was submitted because Open-Meteo gave too little data), or {@code null}
 */
public record ForecastBatchSubmissionOutcome(boolean submitted, BatchSubmissionSummary summary,
        WeatherPrefetchReport prefetchAbort) {

    /**
     * An outcome with no pre-fetch abort.
     *
     * @param submitted whether this call ran the submission
     * @param summary   this call's per-bucket accounting, or {@code null}
     */
    public ForecastBatchSubmissionOutcome(boolean submitted, BatchSubmissionSummary summary) {
        this(submitted, summary, null);
    }

    /** @return the outcome for a dropped submission (guard already held elsewhere). */
    public static ForecastBatchSubmissionOutcome dropped() {
        return new ForecastBatchSubmissionOutcome(false, null);
    }

    /**
     * @param summary this call's own per-bucket accounting
     * @return the outcome for a submission that ran (whether or not every bucket succeeded)
     */
    public static ForecastBatchSubmissionOutcome ran(BatchSubmissionSummary summary) {
        return new ForecastBatchSubmissionOutcome(true, summary, null);
    }

    /**
     * @param summary       this call's own per-bucket accounting
     * @param prefetchAbort the aborted pre-fetch report, or {@code null} when the pre-fetch did not abort
     * @return the outcome for a submission that ran, carrying the pre-fetch abort if there was one
     */
    public static ForecastBatchSubmissionOutcome ran(BatchSubmissionSummary summary,
            WeatherPrefetchReport prefetchAbort) {
        return new ForecastBatchSubmissionOutcome(true, summary, prefetchAbort);
    }
}
