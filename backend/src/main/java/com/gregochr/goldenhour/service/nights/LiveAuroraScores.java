package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.model.AuroraForecastScore;

/**
 * Reads what a live (cached, not stored) aurora score carries. A live score has no triaged flag; the scorer's
 * overcast template is recognised by its summary, pinned against {@code AuroraNotifyScorer} by a test.
 */
final class LiveAuroraScores {

    /** The start of the summary {@code AuroraNotifyScorer} gives an overcast-rejected place. */
    private static final String OVERCAST_SUMMARY = "Completely overcast";

    private LiveAuroraScores() {
    }

    /**
     * Whether a live score is the overcast template rather than a rating.
     *
     * @param score the score
     * @return true for a triaged place
     */
    static boolean isOvercast(AuroraForecastScore score) {
        return score.summary() != null && score.summary().startsWith(OVERCAST_SUMMARY);
    }
}
