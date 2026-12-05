package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.repository.TideExtremeRepository;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

/**
 * Computes {@link TideStats} for one location from its stored {@code tide_extreme} history.
 *
 * <p>A plain class that {@link TideService} constructs around its own repository: the aggregate
 * and percentile arithmetic that used to be one long method, split into named steps. It holds no
 * state and does no caching; {@link TideService#getTideStats} owns the per-day memo and the
 * documented rationale for the past-only sample and the spring–neap floor.
 */
final class TideStatsCalculator {

    /** Decimal precision for stored tide heights. */
    static final int HEIGHT_SCALE = 3;

    /** A HIGH tide exceeding 125% of average high is classified as a spring tide. */
    private static final BigDecimal SPRING_TIDE_FACTOR = new BigDecimal("1.25");

    /**
     * Fewest past high waters from which a spring or king threshold may be derived.
     *
     * <p>One spring–neap cycle is 14.77 days and a semidiurnal coast has about 1.93 high waters a
     * day, so a full cycle is ~28. Below that the sample has not seen both a spring and a neap and
     * cannot say what is unusual for the port: the mean sits wherever the fortnight happened to
     * fall. This is a floor on the <em>threshold</em> only — the mean, max and min are reported
     * from whatever history exists, because those describe the sample honestly at any size.
     */
    static final long MIN_HIGHS_FOR_THRESHOLDS = 28;

    /** Row index of the average in a height-statistics aggregate. */
    private static final int AVG_INDEX = 0;

    /** Row index of the maximum in a height-statistics aggregate. */
    private static final int MAX_INDEX = 1;

    /** Row index of the minimum in a height-statistics aggregate. */
    private static final int MIN_INDEX = 2;

    /** Row index of the row count in a height-statistics aggregate. */
    private static final int COUNT_INDEX = 3;

    private final TideExtremeRepository tideExtremeRepository;

    /**
     * The spring and king figures derived from the sorted high-water heights; all-empty (zero
     * counts, {@code null} values) when too few past high waters exist to describe a cycle.
     *
     * @param p75             75th percentile of high-water heights, or {@code null}
     * @param p90             90th percentile, or {@code null}
     * @param p95             95th percentile (the king threshold), or {@code null}
     * @param springCount     high waters above the spring threshold
     * @param springFreq      {@code springCount} over the high-water count, or {@code null}
     * @param springThreshold 125% of the average high, or {@code null}
     * @param kingCount       high waters above P95
     */
    record Thresholds(BigDecimal p75, BigDecimal p90, BigDecimal p95, long springCount,
            BigDecimal springFreq, BigDecimal springThreshold, long kingCount) {

        /** No cycle observed: every threshold withheld. */
        static final Thresholds NONE = new Thresholds(null, null, null, 0, null, null, 0);
    }

    /**
     * Constructs a calculator reading from the given repository.
     *
     * @param tideExtremeRepository repository for persisted tide extremes
     */
    TideStatsCalculator(TideExtremeRepository tideExtremeRepository) {
        this.tideExtremeRepository = tideExtremeRepository;
    }

    /**
     * Computes the statistics over every extreme before the start of {@code cutoffDate}.
     *
     * @param locationId the location primary key
     * @param cutoffDate the day whose start bounds the sample (exclusive)
     * @return the statistics, or empty when no past HIGH or LOW extreme is stored
     */
    Optional<TideStats> compute(Long locationId, LocalDate cutoffDate) {
        LocalDateTime statsCutoff = cutoffDate.atStartOfDay();

        Object[] highStats = heightStats(locationId, TideExtremeType.HIGH, statsCutoff);
        Object[] lowStats = heightStats(locationId, TideExtremeType.LOW, statsCutoff);

        highStats = unwrapNested(highStats);
        lowStats = unwrapNested(lowStats);

        long highCount = countOf(highStats);
        long lowCount = countOf(lowStats);

        if (highCount == 0 && lowCount == 0) {
            return Optional.empty();
        }

        BigDecimal avgHigh = valueWhenPresent(highCount, highStats, AVG_INDEX);
        BigDecimal maxHigh = valueWhenPresent(highCount, highStats, MAX_INDEX);
        BigDecimal avgLow = valueWhenPresent(lowCount, lowStats, AVG_INDEX);
        BigDecimal minLow = valueWhenPresent(lowCount, lowStats, MIN_INDEX);

        BigDecimal avgRange = averageRange(avgHigh, avgLow);
        Thresholds thresholds = thresholds(locationId, statsCutoff, avgHigh, highCount);

        return Optional.of(new TideStats(
                avgHigh, maxHigh, avgLow, minLow,
                highCount + lowCount,
                avgRange, thresholds.p75(), thresholds.p90(), thresholds.p95(),
                thresholds.springCount(), thresholds.springFreq(),
                thresholds.springThreshold(), thresholds.p95(), thresholds.kingCount()));
    }

    private Object[] heightStats(Long locationId, TideExtremeType type, LocalDateTime statsCutoff) {
        return tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(locationId, type, statsCutoff);
    }

    /** H2 may return Object[1]{Object[4]{avg,max,min,count}} — unwrap if nested. */
    static Object[] unwrapNested(Object[] stats) {
        if (stats.length == 1 && stats[0] instanceof Object[]) {
            return (Object[]) stats[0];
        }
        return stats;
    }

    static long countOf(Object[] stats) {
        return stats.length > COUNT_INDEX && stats[COUNT_INDEX] != null ? (Long) stats[COUNT_INDEX] : 0;
    }

    static BigDecimal valueWhenPresent(long count, Object[] stats, int index) {
        return count > 0 ? toBigDecimal(stats[index]) : null;
    }

    static BigDecimal averageRange(BigDecimal avgHigh, BigDecimal avgLow) {
        return (avgHigh != null && avgLow != null)
                ? avgHigh.subtract(avgLow).setScale(HEIGHT_SCALE, RoundingMode.HALF_UP) : null;
    }

    /**
     * Percentile and spring tide calculations require the full sorted height list; they are
     * withheld, as {@link Thresholds#NONE}, until a whole spring–neap cycle has been observed.
     */
    Thresholds thresholds(Long locationId, LocalDateTime statsCutoff, BigDecimal avgHigh, long highCount) {
        // A sample too short to contain a spring–neap cycle cannot describe one. Bounding the
        // sample to past extremes removed an accidental floor: the forward fetch window used to
        // guarantee roughly a fortnight of high waters even for a location with no history, and
        // taking that away left nothing in its place. Two neap samples put the spring threshold
        // under almost every subsequent high water — a standing king-tide flag on ordinary days,
        // not an occasional false positive — and two spring samples put it above the port's own
        // maximum so nothing fires at all. Both reach a persisted column and the Claude prompt.
        boolean cycleObserved = highCount >= MIN_HIGHS_FOR_THRESHOLDS;
        if (!cycleObserved) {
            return Thresholds.NONE;
        }

        List<BigDecimal> highHeights = tideExtremeRepository
                .findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                        locationId, TideExtremeType.HIGH, statsCutoff);

        BigDecimal p75 = percentile(highHeights, 75);
        BigDecimal p90 = percentile(highHeights, 90);
        BigDecimal p95 = percentile(highHeights, 95);

        // Spring tide: HIGH tide exceeding 125% of average high
        BigDecimal springThreshold = avgHigh.multiply(SPRING_TIDE_FACTOR)
                .setScale(HEIGHT_SCALE, RoundingMode.HALF_UP);
        long springCount = countAbove(highHeights, springThreshold);
        BigDecimal springFreq = BigDecimal.valueOf(springCount)
                .divide(BigDecimal.valueOf(highCount), HEIGHT_SCALE, RoundingMode.HALF_UP);

        // King tide: HIGH tide exceeding P95
        long kingCount = countAbove(highHeights, p95);

        return new Thresholds(p75, p90, p95, springCount, springFreq, springThreshold, kingCount);
    }

    static long countAbove(List<BigDecimal> heights, BigDecimal threshold) {
        return heights.stream()
                .filter(h -> h.compareTo(threshold) > 0)
                .count();
    }

    /**
     * Computes the p-th percentile from a sorted (ascending) list of values using
     * linear interpolation between nearest ranks.
     *
     * @param sorted ascending-sorted list of values (must not be empty)
     * @param p      percentile (0–100)
     * @return the interpolated percentile value
     */
    static BigDecimal percentile(List<BigDecimal> sorted, double p) {
        if (sorted.size() == 1) {
            return sorted.getFirst();
        }
        double rank = (p / 100.0) * (sorted.size() - 1);
        int lower = (int) Math.floor(rank);
        int upper = Math.min(lower + 1, sorted.size() - 1);
        BigDecimal fraction = BigDecimal.valueOf(rank - lower);
        BigDecimal diff = sorted.get(upper).subtract(sorted.get(lower));
        return sorted.get(lower).add(diff.multiply(fraction))
                .setScale(HEIGHT_SCALE, RoundingMode.HALF_UP);
    }

    /**
     * Safely converts an aggregate query result value to {@link BigDecimal}.
     *
     * <p>H2 may return {@code Double} for {@code AVG()} and {@code BigDecimal} for
     * {@code MAX()}/{@code MIN()}, so a direct cast is unsafe.
     *
     * @param value the query result value
     * @return the value as a BigDecimal, or null if the input is null
     */
    static BigDecimal toBigDecimal(Object value) {
        if (value == null) {
            return null;
        }
        if (value instanceof BigDecimal bd) {
            return bd;
        }
        if (value instanceof Number num) {
            return BigDecimal.valueOf(num.doubleValue())
                    .setScale(HEIGHT_SCALE, RoundingMode.HALF_UP);
        }
        return new BigDecimal(value.toString())
                .setScale(HEIGHT_SCALE, RoundingMode.HALF_UP);
    }
}
