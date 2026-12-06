package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.TargetType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for each step behind {@link CloudVerificationBucket#of(String, List)}: the
 * empty bucket, the per-metric tallies (null skipped, mean rounded, null when nothing counted)
 * and the rating tally with its band counts.
 */
class CloudVerificationBucketStepsTest {

    private static final LocalDate DATE = LocalDate.of(2026, 5, 10);

    @Test
    @DisplayName("a null group yields zero samples, null means and five zero rating counts")
    void of_nullPairs_emptyBucketWithKeyKept() {
        CloudVerificationBucket bucket = CloudVerificationBucket.of("K", null);

        assertThat(bucket).isEqualTo(new CloudVerificationBucket("K", 0, null, null, null, null,
                null, null, null, null, 0, null, List.of(0, 0, 0, 0, 0)));
    }

    @Test
    @DisplayName("an empty group yields the same empty bucket as a null group")
    void of_emptyPairs_emptyBucketWithKeyKept() {
        assertThat(CloudVerificationBucket.of("K", List.of()))
                .isEqualTo(CloudVerificationBucket.of("K", null));
    }

    @Test
    @DisplayName("a pair carrying no comparable field leaves every mean null but counts the sample")
    void of_pairWithEveryFieldNull_sampleCountedMeansNull() {
        CloudVerificationBucket bucket = CloudVerificationBucket.of("K",
                List.of(pair(null, null, null)));

        assertThat(bucket).isEqualTo(new CloudVerificationBucket("K", 1, null, null, null, null,
                null, null, null, null, 0, null, List.of(0, 0, 0, 0, 0)));
    }

    @Test
    @DisplayName("the signed gap mean and the absolute gap mean share one denominator")
    void of_gapErrors_signedAndAbsoluteMeansOverSameCount() {
        // gap errors: 10-4 = 6, 2-9 = -7, and a third pair with no gap that is not counted.
        CloudVerificationBucket bucket = CloudVerificationBucket.of("K", List.of(
                pair(null, 10, 4), pair(null, 2, 9), pair(null, null, 9)));

        assertThat(bucket.sampleCount()).isEqualTo(3);
        assertThat(bucket.meanGapError()).isEqualTo(-0.5);
        assertThat(bucket.meanAbsGapError()).isEqualTo(6.5);
    }

    @Test
    @DisplayName("each mean is rounded half-up to two places")
    void of_nonTerminatingMean_roundedToTwoPlaces() {
        // forecast gap low: (1 + 0 + 0) / 3 = 0.3333... -> 0.33; observed: (2 + 1 + 1) / 3 -> 1.33
        CloudVerificationBucket bucket = CloudVerificationBucket.of("K", List.of(
                pair(null, 1, 2), pair(null, 0, 1), pair(null, 0, 1)));

        assertThat(bucket.meanForecastGapLow()).isEqualTo(0.33);
        assertThat(bucket.meanObservedGapLow()).isEqualTo(1.33);
    }

    @Test
    @DisplayName("an exact .5 tie at the third decimal rounds half-up, towards positive infinity")
    void of_exactTieMean_roundsHalfUp() {
        // Sum 1 over 8 = 0.125 exactly in binary; 0.125 * 100 = 12.5, and Math.round(12.5) = 13.
        List<CloudVerificationPair> positive = List.of(pair(null, 1, null), pair(null, 0, null),
                pair(null, 0, null), pair(null, 0, null), pair(null, 0, null),
                pair(null, 0, null), pair(null, 0, null), pair(null, 0, null));
        // Sum -1 over 8 = -0.125; -12.5 rounds up to -12 (Math.round), giving -0.12, not -0.13.
        List<CloudVerificationPair> negative = List.of(pair(null, -1, null), pair(null, 0, null),
                pair(null, 0, null), pair(null, 0, null), pair(null, 0, null),
                pair(null, 0, null), pair(null, 0, null), pair(null, 0, null));

        assertThat(CloudVerificationBucket.of("K", positive).meanForecastGapLow()).isEqualTo(0.13);
        assertThat(CloudVerificationBucket.of("K", negative).meanForecastGapLow()).isEqualTo(-0.12);
    }

    @Test
    @DisplayName("forecast and observed gap means skip a pair missing only that side")
    void of_missingOneSide_eachMeanOverItsOwnCount() {
        CloudVerificationBucket bucket = CloudVerificationBucket.of("K", List.of(
                pair(null, 50, null), pair(null, null, 20), pair(null, 30, null)));

        assertThat(bucket.meanForecastGapLow()).isEqualTo(40.0);
        assertThat(bucket.meanObservedGapLow()).isEqualTo(20.0);
        assertThat(bucket.meanGapError()).isNull();
        assertThat(bucket.meanAbsGapError()).isNull();
    }

    @Test
    @DisplayName("canvas, cone spread and far drop means each use their own pairs")
    void of_derivedMetrics_eachMeanFromItsOwnPairs() {
        // canvas error: max(60,20)-max(10,30) = 30; spread: 70-40 = 30 then 50-50 = 0;
        // far drop: observedGapLow - observedFarLow = 20-5 = 15; the second pair has none.
        CloudVerificationBucket bucket = CloudVerificationBucket.of("K", List.of(
                new CloudVerificationPair("L", DATE, TargetType.SUNSET, 0, null, null, 20,
                        60, 20, 10, 30, null, null, null, null, null, 8, 40, 70, 5, null, null),
                new CloudVerificationPair("L", DATE, TargetType.SUNSET, 0, null, null, null,
                        null, null, null, null, null, null, null, null, null, null, 50, 50,
                        null, null, null)));

        assertThat(bucket.meanCanvasError()).isEqualTo(30.0);
        assertThat(bucket.meanConeSpread()).isEqualTo(15.0);
        assertThat(bucket.meanFarDrop()).isEqualTo(15.0);
    }

    @Test
    @DisplayName("far error is the mean of forecast far low minus observed far low")
    void of_farError_meanOfSignedDifference() {
        CloudVerificationBucket bucket = CloudVerificationBucket.of("K", List.of(
                new CloudVerificationPair("L", DATE, TargetType.SUNRISE, 0, null, null, null,
                        null, null, null, null, null, null, null, null, null, 8, null, null,
                        3, null, null)));

        assertThat(bucket.meanFarError()).isEqualTo(5.0);
    }

    @Test
    @DisplayName("ratings of 0, 6 and a negative are skipped; 1 and 5 land in the end bands")
    void of_ratingBoundaries_onlyOneToFiveCounted() {
        CloudVerificationBucket bucket = CloudVerificationBucket.of("K", List.of(
                pair(0, null, null), pair(-3, null, null), pair(6, null, null),
                pair(1, null, null), pair(5, null, null), pair(5, null, null)));

        assertThat(bucket.sampleCount()).isEqualTo(6);
        assertThat(bucket.ratedCount()).isEqualTo(3);
        assertThat(bucket.meanRating()).isEqualTo(3.67);
        assertThat(bucket.ratingCounts()).containsExactly(1, 0, 0, 0, 2);
    }

    @Test
    @DisplayName("a bucket with no in-range rating reports a null mean rating, never 0.0")
    void of_onlyOutOfRangeRatings_meanRatingNull() {
        CloudVerificationBucket bucket = CloudVerificationBucket.of("K",
                List.of(pair(9, null, null)));

        assertThat(bucket.ratedCount()).isZero();
        assertThat(bucket.meanRating()).isNull();
        assertThat(bucket.ratingCounts()).containsExactly(0, 0, 0, 0, 0);
    }

    private static CloudVerificationPair pair(Integer rating, Integer forecastGapLow,
            Integer observedGapLow) {
        return new CloudVerificationPair("L", DATE, TargetType.SUNSET, 0, rating, forecastGapLow,
                observedGapLow, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null);
    }
}
