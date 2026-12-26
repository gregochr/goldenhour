package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeEntity;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.OptionalDouble;

/**
 * The arithmetic of "how much water is there at this instant, and how does that rank": the height
 * between stored extremes and its place in a sample of such heights. Pure, no I/O.
 *
 * <p><b>A size-at-this-moment fact only.</b> Neither figure ever feeds the lunar king or spring
 * labels or the hot topics ({@code architecture-decisions.md}, "Two tide axes").
 */
final class TideWaterLevel {

    /** The furthest apart two extremes may be and still be joined by a curve. */
    static final long MAX_EXTREME_GAP_SECONDS = 9 * 60 * 60;

    private static final double PERCENT = 100.0;

    private TideWaterLevel() {
    }

    /**
     * The water height at an instant, cosine-interpolated between the stored extremes either side of
     * it. Only real rows are used; nothing is synthesised. An extreme exactly at the instant answers
     * with its own height.
     *
     * @param extremes stored extremes, ascending by event time, naive UTC
     * @param instant  the instant, naive UTC; compared to whole seconds
     * @return the height in metres, or empty when either side is missing or has no height, both are
     *     the same kind, or they are more than nine hours apart
     */
    static OptionalDouble heightAt(List<TideExtremeEntity> extremes, LocalDateTime instant) {
        LocalDateTime at = instant.truncatedTo(ChronoUnit.SECONDS);
        int after = firstNotBefore(extremes, at);
        if (after == extremes.size()) {
            return OptionalDouble.empty();
        }
        TideExtremeEntity next = extremes.get(after);
        if (seconds(next).equals(at)) {
            return next.getHeightMetres() == null
                    ? OptionalDouble.empty() : OptionalDouble.of(next.getHeightMetres().doubleValue());
        }
        if (after == 0) {
            return OptionalDouble.empty();
        }
        TideExtremeEntity previous = extremes.get(after - 1);
        BigDecimal from = previous.getHeightMetres();
        BigDecimal to = next.getHeightMetres();
        long gap = ChronoUnit.SECONDS.between(seconds(previous), seconds(next));
        if (from == null || to == null || previous.getType() == next.getType()
                || gap > MAX_EXTREME_GAP_SECONDS) {
            return OptionalDouble.empty();
        }
        double fraction = (double) ChronoUnit.SECONDS.between(seconds(previous), at) / gap;
        return OptionalDouble.of(
                TideCurveCalculator.cosineBetween(from.doubleValue(), to.doubleValue(), fraction));
    }

    /**
     * The percentage of a sample at or above a level, or at or below it.
     *
     * @param sortedAscending the sample, ascending and non-empty
     * @param level           the level to place in it
     * @param atOrAbove       true to count samples at or above the level (a high-water want), false
     *                        to count those at or below it (a low-water want)
     * @return the percentage, 0 to 100
     */
    static double rank(double[] sortedAscending, double level, boolean atOrAbove) {
        int count = atOrAbove
                ? sortedAscending.length - countBelow(sortedAscending, level, false)
                : countBelow(sortedAscending, level, true);
        return PERCENT * count / sortedAscending.length;
    }

    /** How many values are below {@code level}, or at or below it when {@code inclusive}. */
    private static int countBelow(double[] sorted, double level, boolean inclusive) {
        int low = 0;
        int high = sorted.length;
        while (low < high) {
            int mid = (low + high) >>> 1;
            if (sorted[mid] < level || (inclusive && sorted[mid] == level)) {
                low = mid + 1;
            } else {
                high = mid;
            }
        }
        return low;
    }

    /** Index of the first extreme at or after {@code at}, or the list size. */
    private static int firstNotBefore(List<TideExtremeEntity> extremes, LocalDateTime at) {
        int low = 0;
        int high = extremes.size();
        while (low < high) {
            int mid = (low + high) >>> 1;
            if (seconds(extremes.get(mid)).isBefore(at)) {
                low = mid + 1;
            } else {
                high = mid;
            }
        }
        return low;
    }

    private static LocalDateTime seconds(TideExtremeEntity extreme) {
        return extreme.getEventTime().truncatedTo(ChronoUnit.SECONDS);
    }
}
