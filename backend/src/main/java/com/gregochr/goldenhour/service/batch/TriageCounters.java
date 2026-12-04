package com.gregochr.goldenhour.service.batch;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The scheduled loop's running tallies: what was skipped and why, and what was included in
 * which lane.
 */
final class TriageCounters {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastTaskCollector.class);

    int skippedTriage;
    int skippedStability;
    int skippedError;
    int includedNear;
    int includedFar;
    int includedForced;
    int includedBluebell;
    int includedWoodland;

    /**
     * @return the tasks that entered a bucket (forced evaluations are already inside near/far)
     */
    int totalIncluded() {
        return includedNear + includedFar + includedBluebell + includedWoodland;
    }

    /**
     * Logs the triage summary and the eligibility summary.
     *
     * @param agg the eligibility aggregator whose summary follows the triage line
     */
    void logSummary(EligibilityAggregator agg) {
        // Every skip is named, so included + skipped reconciles against the candidate count. A
        // category missing from this line makes the cycle summary silently stop adding up.
        LOG.warn("[BATCH DIAG] Triage complete — {} included (near={}, far={}, bluebell={}, "
                        + "woodland={}, forced={}), {} skipped (triage={}, stability={}, "
                        + "error={})",
                totalIncluded(), includedNear, includedFar, includedBluebell, includedWoodland,
                includedForced, skippedTriage + skippedStability + skippedError,
                skippedTriage, skippedStability, skippedError);
        LOG.info("[BATCH ELIG] {}", agg.formatSummary());
    }
}
