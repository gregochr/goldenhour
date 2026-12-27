package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.InversionRegime;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;

/**
 * Finds the warm layer in a valley-floor profile for {@link InversionScoreCalculatorV2}: walks each hour from
 * the valley floor upward, keeps the strongest rising run, and picks the best hour of the window. The walk's
 * rules (the summit trap, the minimum strength, surface-based against elevated) are described on
 * {@link InversionScoreCalculatorV2}.
 */
final class InversionLayerFinder {

    private static final double TENTH = 10.0;

    private InversionLayerFinder() {
    }

    /**
     * One point on the walk.
     *
     * @param height      the height in metres
     * @param temperature the temperature in degC
     */
    record Point(double height, double temperature) {
    }

    /**
     * The warm layer found at one hour.
     *
     * @param hour            the hour the layer was found at
     * @param regime          surface-based, elevated, or none
     * @param base            the layer's base point
     * @param top             the layer's top point
     * @param strength        top minus base temperature, rounded to 0.1 degC
     * @param nextLevelHeight the height of the level above the base, or null when there is none
     */
    record Layer(InversionProfile.Hour hour, InversionRegime regime, Point base, Point top,
            double strength, Double nextLevelHeight) {
    }

    /**
     * What a scan of the window found.
     *
     * @param usable whether any hour had a usable walk
     * @param best   the strongest layer, or null when none rose
     */
    record Scan(boolean usable, Layer best) {
    }

    /**
     * Walks every hour of the window and keeps the best layer.
     *
     * @param profile the profile slice
     * @param h0      the valley floor in metres
     * @return whether any hour was usable, and the best layer (null when none rose)
     */
    static Scan scan(InversionProfile profile, int h0) {
        boolean usable = false;
        Layer best = null;
        for (InversionProfile.Hour hour : profile.hours()) {
            Layer layer = walk(hour, h0);
            if (layer == null) {
                continue;
            }
            usable = true;
            if (layer.regime() != InversionRegime.NONE && isBetter(layer, best, profile)) {
                best = layer;
            }
        }
        return new Scan(usable, best);
    }

    /**
     * Walks one hour from the valley floor upward.
     *
     * @param hour the hour to walk
     * @param h0   the valley floor in metres
     * @return the layer (regime {@link InversionRegime#NONE} when the profile never rises), or null when the
     *         hour has no 2 m temperature or no valid level
     */
    static Layer walk(InversionProfile.Hour hour, int h0) {
        if (hour.temperatureCelsius() == null) {
            return null;
        }
        List<Point> points = points(hour, h0);
        if (points.size() < 2) {
            return null;
        }
        Layer best = strongestRun(hour, points);
        return best != null ? best : new Layer(hour, InversionRegime.NONE, null, null, 0.0, null);
    }

    /**
     * The valley floor then every valid level, lowest first.
     *
     * @param hour the hour whose levels are read
     * @param h0   the valley floor in metres
     * @return the points of the walk
     */
    static List<Point> points(InversionProfile.Hour hour, int h0) {
        List<Point> points = new ArrayList<>();
        points.add(new Point(h0, hour.temperatureCelsius()));
        hour.levels().stream()
                .filter(l -> l.temperatureCelsius() != null && l.heightMetres() != null
                        && l.heightMetres() >= h0 + InversionScoreCalculatorV2.MIN_LEVEL_ABOVE_FLOOR_M)
                .sorted(Comparator.comparingDouble(InversionProfile.Level::heightMetres))
                .forEach(l -> points.add(new Point(l.heightMetres(), l.temperatureCelsius())));
        return points;
    }

    /**
     * The strongest rising run along the points that reaches the minimum strength.
     *
     * @param hour   the hour the points came from
     * @param points the points of the walk
     * @return the strongest run as a layer, or null when none reaches the minimum
     */
    static Layer strongestRun(InversionProfile.Hour hour, List<Point> points) {
        Layer best = null;
        int i = 0;
        while (i < points.size() - 1) {
            if (points.get(i + 1).temperature() <= points.get(i).temperature()) {
                i++;
                continue;
            }
            int top = topOfRun(points, i + 1);
            Layer segment = segment(hour, points, i, top);
            // Strictly stronger only, so a tie between segments keeps the lower one.
            if (segment.strength() >= InversionScoreCalculatorV2.MIN_LAYER_STRENGTH_C
                    && (best == null || segment.strength() > best.strength())) {
                best = segment;
            }
            i = top;
        }
        return best;
    }

    /**
     * The index where the strictly increasing run that has reached {@code from} ends.
     *
     * @param points the points of the walk
     * @param from   an index already known to be part of a rise
     * @return the index of the run's top
     */
    static int topOfRun(List<Point> points, int from) {
        int top = from;
        while (top + 1 < points.size()
                && points.get(top + 1).temperature() > points.get(top).temperature()) {
            top++;
        }
        return top;
    }

    /**
     * Builds the layer for one rising run from {@code start} to {@code top}. A run that starts at the valley
     * floor and tops out at the first valid level is surface-based (base h0). A run that starts at the floor and
     * goes on past the first level is elevated with base = the first valid level. Any other run is elevated with
     * base at its start.
     *
     * @param hour   the hour the points came from
     * @param points the points of the walk
     * @param start  the index where the run starts
     * @param top    the index where the run ends
     * @return the layer
     */
    static Layer segment(InversionProfile.Hour hour, List<Point> points, int start, int top) {
        InversionRegime regime;
        int baseIndex;
        if (start == 0 && top == 1) {
            regime = InversionRegime.SURFACE_BASED;
            baseIndex = 0;
        } else {
            regime = InversionRegime.ELEVATED;
            baseIndex = start == 0 ? 1 : start;
        }
        Point base = points.get(baseIndex);
        Point topPoint = points.get(top);
        double strength = Math.round((topPoint.temperature() - base.temperature()) * TENTH) / TENTH;
        Double next = baseIndex + 1 < points.size() ? points.get(baseIndex + 1).height() : null;
        return new Layer(hour, regime, base, topPoint, strength, next);
    }

    /**
     * Strongest layer wins; a tie goes to the hour nearest the event slot.
     *
     * @param candidate the layer being considered
     * @param current   the best layer so far, or null
     * @param profile   the profile slice, for the slot time
     * @return true when the candidate replaces the current layer
     */
    static boolean isBetter(Layer candidate, Layer current, InversionProfile profile) {
        if (current == null) {
            return true;
        }
        int byStrength = Double.compare(candidate.strength(), current.strength());
        if (byStrength != 0) {
            return byStrength > 0;
        }
        return distanceToSlot(candidate, profile).compareTo(distanceToSlot(current, profile)) < 0;
    }

    private static Duration distanceToSlot(Layer layer, InversionProfile profile) {
        return Duration.between(layer.hour().time(), profile.slotTime()).abs();
    }
}
