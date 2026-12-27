package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.model.TideData;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Comparator;
import java.util.List;

/**
 * Pure classification of a list of stored tide extremes at one solar event time: the tide state,
 * the mid-point geometry, and the next and nearest high and low.
 *
 * <p>Stateless and static. {@link TideService} keeps the package-private entry points that tests
 * and callers already use and delegates every one of them here, so there is one copy of each rule.
 */
final class TideClassifier {

    /** Half-width, in minutes, of the window {@link #findNearestExtreme} searches either side of the event. */
    private static final long NEAREST_EXTREME_WINDOW_MINUTES = 12 * 60;

    private TideClassifier() {
    }

    /**
     * Builds a tide data snapshot using an elevation-based window.
     *
     * @param extremes      stored tide extremes in chronological order
     * @param eventTime     UTC time of the solar event
     * @param windowMinutes the alignment window half-width in minutes
     * @return tide data snapshot including state, mid-point proximity, and next high/low events
     */
    static TideData buildTideData(List<TideExtremeEntity> extremes, LocalDateTime eventTime,
            long windowMinutes) {
        TideState state = classifyTideState(extremes, eventTime, windowMinutes);
        boolean nearMid = isMidPointAligned(extremes, eventTime, windowMinutes);

        TideExtremeEntity nextHigh = nextAfter(extremes, TideExtremeType.HIGH, eventTime);
        TideExtremeEntity nextLow = nextAfter(extremes, TideExtremeType.LOW, eventTime);

        LocalDateTime nearestHigh = findNearestExtreme(extremes, TideExtremeType.HIGH, eventTime);
        LocalDateTime nearestLow = findNearestExtreme(extremes, TideExtremeType.LOW, eventTime);

        return new TideData(
                state,
                nearMid,
                nextHigh != null ? nextHigh.getEventTime() : null,
                nextHigh != null ? nextHigh.getHeightMetres() : null,
                nextLow != null ? nextLow.getEventTime() : null,
                nextLow != null ? nextLow.getHeightMetres() : null,
                nearestHigh,
                nearestLow);
    }

    /**
     * The first extreme of the given type strictly after {@code eventTime}, in list order.
     *
     * @param extremes  stored tide extremes in chronological order
     * @param type      the type of extreme to search for (HIGH or LOW)
     * @param eventTime UTC time of the solar event
     * @return the first matching extreme after the event, or {@code null} if none
     */
    static TideExtremeEntity nextAfter(List<TideExtremeEntity> extremes, TideExtremeType type,
            LocalDateTime eventTime) {
        return extremes.stream()
                .filter(e -> e.getType() == type
                        && e.getEventTime().isAfter(eventTime))
                .findFirst()
                .orElse(null);
    }

    /**
     * Finds the tide extreme of the given type that is closest in time to {@code eventTime},
     * within a ±12-hour search window.
     *
     * @param extremes  stored tide extremes in chronological order
     * @param type      the type of extreme to search for (HIGH or LOW)
     * @param eventTime UTC time of the solar event
     * @return the UTC time of the nearest matching extreme within ±12 hours, or null if none found
     */
    static LocalDateTime findNearestExtreme(List<TideExtremeEntity> extremes,
            TideExtremeType type, LocalDateTime eventTime) {
        final long windowMinutes = NEAREST_EXTREME_WINDOW_MINUTES;
        return extremes.stream()
                .filter(e -> e.getType() == type)
                .filter(e -> Math.abs(ChronoUnit.MINUTES.between(e.getEventTime(), eventTime))
                        <= windowMinutes)
                .min(Comparator.comparingLong(e ->
                        Math.abs(ChronoUnit.MINUTES.between(e.getEventTime(), eventTime))))
                .map(TideExtremeEntity::getEventTime)
                .orElse(null);
    }

    /**
     * Classifies the tide state using an elevation-based window width.
     *
     * <p><b>This is the single tide-state rule</b>, and the width is the caller's to
     * choose. Two production callers pass the same one: {@code TideFactDeriver} for the per-slot
     * tide facts, and {@code WindowTideRollupBuilder} for the Plan tab's per-window tide row. Both
     * size it with {@code TideFactDeriver.tightAlignmentWindowMinutes}, so a row and the
     * drill-down beneath it cannot call the same water HIGH and MID.
     *
     * @param extremes      stored tide extremes around the event time
     * @param eventTime     UTC time of the solar event
     * @param windowMinutes the alignment window half-width in minutes
     * @return HIGH, LOW, or MID
     */
    static TideState classifyTideState(List<TideExtremeEntity> extremes, LocalDateTime eventTime,
            long windowMinutes) {
        if (anyWithin(extremes, TideExtremeType.HIGH, eventTime, windowMinutes)) {
            return TideState.HIGH;
        }
        if (anyWithin(extremes, TideExtremeType.LOW, eventTime, windowMinutes)) {
            return TideState.LOW;
        }
        return TideState.MID;
    }

    private static boolean anyWithin(List<TideExtremeEntity> extremes, TideExtremeType type,
            LocalDateTime eventTime, long windowMinutes) {
        return extremes.stream()
                .filter(e -> e.getType() == type)
                .anyMatch(e -> Math.abs(ChronoUnit.MINUTES.between(e.getEventTime(), eventTime))
                        <= windowMinutes);
    }

    /**
     * Whether the event is within {@code windowMinutes} of the nearest bracketing midpoint.
     *
     * @param extremes      stored tide extremes in chronological order
     * @param eventTime     UTC time of the solar event
     * @param windowMinutes the alignment window half-width in minutes
     * @return {@code true} when a midpoint exists and is within the window
     */
    static boolean isMidPointAligned(List<TideExtremeEntity> extremes, LocalDateTime eventTime,
            long windowMinutes) {
        Long offset = computeMidpointOffsetMinutes(extremes, eventTime);
        return offset != null && Math.abs(offset) <= windowMinutes;
    }

    /**
     * Signed minutes from {@code eventTime} to the midpoint of whichever consecutive pair of
     * stored extremes brackets it most closely, or {@code null} when fewer than two extremes are
     * given. Positive when the midpoint falls after {@code eventTime}.
     *
     * <p>The same bracketing geometry {@link #isMidPointAligned} tests for a MID-preference
     * location — that method delegates here and compares the magnitude against its window,
     * so the two can never disagree about which pair is "the" bracketing one.
     *
     * @param extremes  stored tide extremes, in chronological order
     * @param eventTime UTC time of the solar event
     * @return the signed minutes to the nearest bracketing midpoint, or {@code null} when fewer
     *     than two extremes are given
     */
    static Long computeMidpointOffsetMinutes(List<TideExtremeEntity> extremes,
            LocalDateTime eventTime) {
        Long best = null;
        for (int i = 0; i < extremes.size() - 1; i++) {
            LocalDateTime t1 = extremes.get(i).getEventTime();
            LocalDateTime t2 = extremes.get(i + 1).getEventTime();
            long halfSeconds = ChronoUnit.SECONDS.between(t1, t2) / 2;
            LocalDateTime midpoint = t1.plusSeconds(halfSeconds);
            long offset = ChronoUnit.MINUTES.between(eventTime, midpoint);
            if (best == null || Math.abs(offset) < Math.abs(best)) {
                best = offset;
            }
        }
        return best;
    }
}
