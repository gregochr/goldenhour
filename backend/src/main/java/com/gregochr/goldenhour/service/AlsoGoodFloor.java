package com.gregochr.goldenhour.service;

/**
 * The quality floor a forecast-wide pick must clear: its absolute half ({@link #MIN_ABSOLUTE}) governs both the
 * Best Bet and "Also good" (owner, 2026-12-21: a 2.1 window must not wear "best this week"), and the gap half
 * governs "Also good" alone. With no window clearing it, the forecast has no pick at all.
 *
 * <p><b>This rule is authored here, not lifted from anywhere.</b> The plan for the window-first
 * Plan tab described it as an existing floor to be shared with the (since retired) Claude best-bet
 * advisor, whose own constant never gated anything: its only use was a diagnostic log line. The
 * rule lives here alone.
 *
 * <p><b>Why a floor at all.</b> A gloss carries no quality signal: glossing is gated on Claude
 * eligibility rather than verdict, so weather-STANDDOWN regions are glossed too, and the system
 * prompt asks for cautionary wording when they are. Without a floor, "Also good" would regularly
 * offer a second region whose own paragraph says not to go — a label contradicted by its body.
 * An honest silence is better than a padded recommendation.
 *
 * <p><b>Both terms are needed for "Also good".</b> The absolute floor stops a poor night promoting its
 * least-poor region; the gap stops a genuinely good night promoting a region far behind the first.
 * Either alone admits the case the other exists to refuse.
 */
public final class AlsoGoodFloor {

    /**
     * The lowest average rating a region may have and still be offered as a pick, Best Bet or Also good.
     */
    public static final double MIN_ABSOLUTE = 3.0;

    /** How far below the top region's average a second region may fall and still be offered. */
    public static final double MAX_GAP_FROM_TOP = 0.5;

    private AlsoGoodFloor() {
    }

    /**
     * Whether a region's average rating is high enough to be offered as a pick at all. Inclusive.
     *
     * @param average the region's average rating
     * @return {@code true} when it is at least {@link #MIN_ABSOLUTE}
     */
    public static boolean clearsMinimum(double average) {
        return average >= MIN_ABSOLUTE;
    }

    /**
     * Whether a second region qualifies as "Also good" beside the window's top region.
     *
     * <p>Both averages must come from the same derivation — the window projection computes one
     * {@code BriefingRatingStats.Stats} per region and passes both from that single pass, so the
     * two comparands cannot drift within a window.
     *
     * <p>Both bounds are inclusive: a candidate at exactly {@link #MIN_ABSOLUTE}, or exactly
     * {@link #MAX_GAP_FROM_TOP} behind the top, qualifies.
     *
     * @param topAverage       the top region's average rating
     * @param candidateAverage the second region's average rating
     * @return {@code true} when the candidate clears both the absolute floor and the gap
     */
    public static boolean qualifies(double topAverage, double candidateAverage) {
        return clearsMinimum(candidateAverage)
                && topAverage - candidateAverage <= MAX_GAP_FROM_TOP;
    }
}
