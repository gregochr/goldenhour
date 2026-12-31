package com.gregochr.goldenhour.service.nights;

import com.gregochr.goldenhour.model.AuroraForecastScore;

/**
 * Reads what a live (cached, not stored) aurora score carries. A live score has no triaged flag; the scorer's
 * overcast template is recognised by {@link AuroraForecastScore#OVERCAST_SUMMARY}, which
 * {@code AuroraNotifyScorer} writes.
 */
final class LiveAuroraScores {

    private LiveAuroraScores() {
    }

    /**
     * Whether a live score is the overcast template rather than a rating.
     *
     * @param score the score
     * @return true for a triaged place
     */
    static boolean isOvercast(AuroraForecastScore score) {
        return AuroraForecastScore.OVERCAST_SUMMARY.equals(score.summary());
    }
}
