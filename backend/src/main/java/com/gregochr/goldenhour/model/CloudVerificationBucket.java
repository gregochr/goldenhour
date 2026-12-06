package com.gregochr.goldenhour.model;

import java.util.List;

/**
 * Forecast-vs-observed cloud accuracy for one group of {@link CloudVerificationPair}s.
 *
 * <p>Reports the gap and the canvas separately, because they fail differently and a single blended
 * error would hide both.
 *
 * <p><strong>Deliberately no absolute thresholds.</strong> An earlier version counted observations
 * either side of the prompt's own 20% / 60% cuts. That was invalid: the reanalysis baseline reads
 * systematically lower than the forecast model — measured at ~15pp at the observer and ~25pp at the
 * horizon, and <em>flat across forecast horizons</em>, which is the signature of a model offset
 * rather than forecast error. Against a baseline shifted by that much, a fixed cut mislabels: a
 * horizon genuinely at 60% reads nearer 40% and counts as "open". The counts were biased toward
 * finding the forecast at fault.
 *
 * <p>What survives that offset is <em>comparison between buckets</em>. The offset applies equally
 * to all of them, so it cancels in a difference. Hence {@code meanObservedGapLow}: on its own it is
 * not interpretable in absolute terms, but the gap between two buckets is.
 *
 * @param key                 the group this bucket describes
 * @param sampleCount         number of verified forecasts in the group
 * @param meanGapError        signed mean of (forecast − observed) horizon low cloud
 * @param meanAbsGapError     mean absolute horizon low cloud error, in percentage points
 * @param meanCanvasError     signed mean of (forecast − observed) canvas strength
 * @param meanForecastGapLow  mean forecast solar-horizon low cloud (%)
 * @param meanObservedGapLow  mean reanalysis solar-horizon low cloud (%) — compare between
 *                            buckets, never against an absolute threshold
 * @param meanConeSpread      mean analysed cone spread (max − min low cloud, pp) — reanalysis-
 *                            internal, so offset-immune
 * @param meanFarDrop         mean analysed near-minus-far low cloud (pp) — reanalysis-internal,
 *                            so offset-immune
 * @param meanFarError        signed mean of (forecast − observed) far-solar low cloud
 * @param ratedCount          members with a non-null, in-range (1..5) {@code rating}. A null
 *                            rating no longer means only "triaged" (prompted-row persistence
 *                            plan): a triaged slot is stood down before any prompt is built and
 *                            so is never rated, but since the {@code fc-} sky lane also persists
 *                            a row at batch submit time, a null rating here now also covers a
 *                            row still {@code PENDING} or closed out {@code ABANDONED} without a
 *                            score. By the time a slot is old enough for the ERA5 archive lag,
 *                            every one of its rows is {@code SCORED} or {@code ABANDONED} — never
 *                            {@code PENDING} — so this stays close to a clean triaged-vs-rated
 *                            split in practice. Not perfectly clean: a {@code SCORED} row can
 *                            still carry a null {@code rating} when {@code RatingValidator}
 *                            rejected an out-of-range Claude value (R5 persists the same
 *                            validated — possibly null — rating the batch path writes to
 *                            {@code cached_evaluation}), which this bucket already treats as
 *                            excluded below, same as an out-of-range one. A heavy-cloud bucket
 *                            is mostly triaged, so this is the denominator for every rating
 *                            statistic below, never {@code sampleCount}. An out-of-range value is
 *                            excluded exactly as
 *                            {@link com.gregochr.goldenhour.service.evaluation.RatingValidator}
 *                            treats one elsewhere — as though it were {@code null} — because the
 *                            synchronous engine writes this column without passing through that
 *                            validator, and 14 months of history predate it entirely
 * @param meanRating          mean of {@code rating} over rated members only, or {@code null} when
 *                            {@code ratedCount == 0} — never {@code 0.0}, which would read as a
 *                            rating rather than as "nothing to average"
 * @param ratingCounts        counts of ratings 1..5 over rated members, index 0 = rating 1,
 *                            always exactly 5 entries summing to {@code ratedCount}
 */
public record CloudVerificationBucket(
        String key,
        int sampleCount,
        Double meanGapError,
        Double meanAbsGapError,
        Double meanCanvasError,
        Double meanForecastGapLow,
        Double meanObservedGapLow,
        Double meanConeSpread,
        Double meanFarDrop,
        Double meanFarError,
        int ratedCount,
        Double meanRating,
        List<Integer> ratingCounts) {

    /** Decimal places retained on reported errors. */
    private static final double ROUNDING_SCALE = 100.0;

    /** Number of star-rating bands, 1..5. */
    private static final int RATING_BANDS = 5;

    /**
     * Aggregates a group of verified pairs into a bucket.
     *
     * @param key   the group name
     * @param pairs the pairs in this group
     * @return the aggregated metrics, with null means when nothing in the group was comparable
     */
    public static CloudVerificationBucket of(String key, List<CloudVerificationPair> pairs) {
        if (pairs == null || pairs.isEmpty()) {
            return emptyBucket(key);
        }

        Tally gap = new Tally();
        Tally gapAbs = new Tally();
        Tally canvas = new Tally();
        Tally forecast = new Tally();
        Tally observed = new Tally();
        Tally spread = new Tally();
        Tally farDrop = new Tally();
        Tally farError = new Tally();
        Tally rating = new Tally();
        int[] ratingCounts = new int[RATING_BANDS];

        for (CloudVerificationPair pair : pairs) {
            Integer gapError = pair.gapError();
            gap.add(gapError);
            gapAbs.add(gapError == null ? null : Math.abs(gapError));
            canvas.add(pair.canvasError());
            forecast.add(pair.forecastGapLow());
            observed.add(pair.observedGapLow());
            spread.add(pair.coneSpread());
            farDrop.add(pair.farDrop());
            farError.add(pair.farError());
            addRating(pair.rating(), rating, ratingCounts);
        }

        return new CloudVerificationBucket(
                key,
                pairs.size(),
                gap.roundedMean(),
                gapAbs.roundedMean(),
                canvas.roundedMean(),
                forecast.roundedMean(),
                observed.roundedMean(),
                spread.roundedMean(),
                farDrop.roundedMean(),
                farError.roundedMean(),
                rating.count,
                rating.roundedMean(),
                toRatingCountsList(ratingCounts));
    }

    /**
     * The bucket for a null or empty group: zero samples, null means, five zero rating counts.
     *
     * @param key the group name
     * @return the empty bucket
     */
    private static CloudVerificationBucket emptyBucket(String key) {
        return new CloudVerificationBucket(key, 0, null, null, null, null, null,
                null, null, null, 0, null, zeroRatingCounts());
    }

    /**
     * Folds one pair's rating into the rating tally and the per-band counts, skipping a null or
     * out-of-range (outside 1..5) rating exactly as though it were null.
     *
     * @param rating       the pair's rating, possibly null or out of range
     * @param tally        the running sum and count of in-range ratings
     * @param ratingCounts the five band counts, index 0 = rating 1
     */
    private static void addRating(Integer rating, Tally tally, int[] ratingCounts) {
        if (rating != null && rating >= 1 && rating <= RATING_BANDS) {
            tally.add(rating);
            ratingCounts[rating - 1]++;
        }
    }

    /** Running integer sum and count of the non-null values seen, for one mean. */
    private static final class Tally {

        /** Sum of the non-null values added so far. */
        private int sum;

        /** Number of non-null values added so far. */
        private int count;

        /**
         * Adds a value to the tally; a null is ignored.
         *
         * @param value the value, or null when the pair does not carry it
         */
        void add(Integer value) {
            if (value != null) {
                sum += value;
                count++;
            }
        }

        /**
         * The mean of the values added, rounded to two places.
         *
         * @return the rounded mean, or null when nothing was added
         */
        Double roundedMean() {
            return count == 0 ? null : round((double) sum / count);
        }
    }

    /**
     * Rounds to two decimal places so before/after reports diff cleanly.
     *
     * @param value the raw value
     * @return the rounded value
     */
    private static double round(double value) {
        return Math.round(value * ROUNDING_SCALE) / ROUNDING_SCALE;
    }

    /**
     * Returns five zero counts, for buckets with no members to rate.
     *
     * @return an immutable list of five zeros
     */
    private static List<Integer> zeroRatingCounts() {
        return toRatingCountsList(new int[RATING_BANDS]);
    }

    /**
     * Boxes a fixed-size rating-count array into the record's {@code List<Integer>} shape.
     *
     * <p>A {@code List}, not an {@code int[]}, because this repo has already been bitten by an
     * array record component breaking identity-based {@code equals}.
     *
     * @param counts the five band counts, index 0 = rating 1
     * @return an immutable list of the same five counts
     */
    private static List<Integer> toRatingCountsList(int[] counts) {
        return List.of(counts[0], counts[1], counts[2], counts[3], counts[4]);
    }
}
