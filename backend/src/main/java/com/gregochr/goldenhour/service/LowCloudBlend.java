package com.gregochr.goldenhour.service;

import java.time.Duration;
import java.time.LocalDateTime;

/**
 * The frozen numbers of the low-cloud blend (low-cloud-blend-rescue-plan.md §2,
 * low-cloud-blend-all-days-plan.md §2), the rule for which forecasts it can be read from, and the
 * mask of places with no blend. The one-day tables are copied from
 * {@code scripts/low-cloud-blend/cone_common.py} and {@code data-cone/choice.json}; the two- and
 * three-day ones from {@code data-twoday/choice.json} (cone) and {@code data-twoday/far-choice.json}
 * (far). Pure.
 */
final class LowCloudBlend {

    /** Percent values run 0 to 100, so each table has one entry for each. */
    private static final int[] TABLE_CONE = {
        0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 3, 5, 7, 9, 11, 13, 15, 17, 18,
        20, 21, 23, 25, 26, 28, 29, 31, 32, 33, 35, 37, 38, 40, 42, 43, 45, 47, 48, 50,
        51, 52, 53, 55, 56, 57, 58, 59, 60, 61, 63, 64, 65, 66, 67, 67, 68, 69, 70, 71,
        72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82, 83, 84, 85, 86, 87, 87, 88, 89, 90,
        91, 92, 92, 93, 94, 95, 95, 96, 96, 97, 97, 98, 98, 99, 99, 99, 100, 100, 100, 100,
        100};

    private static final int[] TABLE_FAR = {
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, 3, 4,
        6, 8, 9, 11, 13, 16, 19, 21, 24, 27, 30, 33, 36, 39, 41, 44, 46, 48, 50, 52,
        54, 56, 58, 59, 61, 63, 64, 66, 67, 68, 70, 71, 72, 74, 75, 76, 77, 78, 79, 80,
        81, 83, 84, 85, 86, 87, 87, 88, 89, 90, 91, 91, 92, 93, 94, 94, 95, 96, 96, 97,
        97, 98, 98, 98, 99, 99, 99, 99, 99, 99, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100};

    private static final int[] TABLE_TWO_DAY_CONE = {
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 3, 5, 7, 10, 11, 12,
        14, 16, 18, 20, 21, 22, 24, 25, 26, 27, 29, 30, 31, 33, 34, 35, 36, 38, 39, 41,
        42, 43, 44, 46, 47, 48, 50, 51, 52, 54, 55, 56, 57, 58, 60, 61, 63, 64, 66, 67,
        68, 69, 70, 71, 73, 74, 75, 76, 77, 79, 80, 81, 82, 83, 85, 86, 87, 88, 89, 90,
        91, 92, 92, 93, 94, 94, 95, 96, 96, 97, 97, 98, 99, 99, 99, 100, 100, 100, 100, 100,
        100};

    private static final int[] TABLE_TWO_DAY_FAR = {
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1,
        1, 2, 2, 4, 5, 7, 10, 12, 14, 16, 19, 20, 23, 26, 29, 33, 36, 38, 39, 42,
        44, 46, 47, 49, 51, 53, 55, 57, 59, 60, 63, 64, 66, 68, 69, 71, 72, 73, 74, 76,
        77, 79, 80, 81, 83, 84, 85, 85, 87, 88, 89, 90, 91, 92, 94, 95, 95, 96, 97, 97,
        98, 98, 99, 99, 99, 99, 99, 99, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100};

    private static final int[] TABLE_THREE_DAY_CONE = {
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 4, 6, 9, 11,
        13, 15, 16, 18, 19, 21, 22, 24, 25, 27, 28, 29, 31, 32, 33, 34, 35, 36, 38, 39,
        41, 42, 44, 45, 46, 48, 50, 51, 53, 54, 56, 58, 59, 61, 62, 64, 65, 66, 67, 69,
        70, 71, 72, 73, 74, 75, 77, 78, 79, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 91,
        91, 92, 93, 93, 94, 95, 95, 96, 96, 97, 97, 98, 98, 99, 99, 100, 100, 100, 100, 100,
        100};

    private static final int[] TABLE_THREE_DAY_FAR = {
        0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1,
        1, 1, 1, 2, 3, 4, 5, 7, 9, 11, 14, 16, 18, 20, 22, 26, 29, 32, 35, 38,
        41, 44, 45, 47, 49, 51, 54, 56, 58, 60, 62, 64, 65, 67, 69, 70, 71, 73, 74, 76,
        78, 80, 81, 83, 84, 85, 86, 88, 89, 90, 91, 92, 93, 94, 95, 96, 96, 97, 98, 98,
        99, 99, 99, 99, 99, 99, 99, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100,
        100};

    /**
     * The least time from the look to the event's hour for a blend two or three days ahead. The
     * blend's Met Office member is {@code best_match}, and the tables for those days were fitted with
     * it being the 10 km model. The 2 km model reaches 54 hours from its run and a run is at least
     * about 3 hours old when used, so only from 51 hours on is the hour sure to be the 10 km model's.
     */
    static final Duration FURTHER_AHEAD_MIN_LEAD = Duration.ofHours(51);

    /** South of this latitude there is no blend. */
    private static final double MASK_SOUTH_LAT = 50.0;

    /** East of this longitude there is no blend. */
    private static final double MASK_EAST_LON = 1.6;

    /** South of this latitude the sloping corner of the mask applies. */
    private static final double MASK_CORNER_LAT = 51.0;

    private static final double MASK_CORNER_SLOPE = 2.0;
    private static final double MASK_CORNER_OFFSET = 0.3;

    /** From this latitude north the edge of the Met Office area lies further west than 1.6&deg;E. */
    private static final double NORTH_EDGE_LAT = 54.9;

    /** The longitude of that edge at {@link #NORTH_EDGE_LAT}. */
    private static final double NORTH_EDGE_LON = 0.95;

    /** Degrees of longitude the edge moves west for each degree of latitude north. */
    private static final double NORTH_EDGE_SLOPE = 0.42;

    private LowCloudBlend() {
    }

    /** The two tables of one day ahead: the cone's (and trend's) and the far and upwind points'. */
    enum Tables {
        /** Today and tomorrow. */
        ONE_DAY(TABLE_CONE, TABLE_FAR),
        /** Two days ahead. */
        TWO_DAYS(TABLE_TWO_DAY_CONE, TABLE_TWO_DAY_FAR),
        /** Three days ahead. */
        THREE_DAYS(TABLE_THREE_DAY_CONE, TABLE_THREE_DAY_FAR);

        private final int[] cone;
        private final int[] far;

        Tables(int[] cone, int[] far) {
            this.cone = cone;
            this.far = far;
        }

        /**
         * The tables for a slot's day.
         *
         * @param daysAhead UK-civil days from today to the event
         * @return the tables, or {@code null} beyond three days, which has none
         */
        static Tables forDaysAhead(int daysAhead) {
            return switch (daysAhead) {
                case 2 -> TWO_DAYS;
                case 3 -> THREE_DAYS;
                default -> daysAhead < 2 ? ONE_DAY : null;
            };
        }

        /** The cone table's value for a blended percent. */
        int cone(int blend) {
            return cone[blend];
        }

        /** The far table's value for a blended percent (far point and upwind point). */
        int far(int blend) {
            return far[blend];
        }
    }

    /**
     * Whether a forecast hour can be read as the blend for a slot this many days ahead: always for
     * today and tomorrow, and two or three days ahead only at least {@link #FURTHER_AHEAD_MIN_LEAD}
     * after "now".
     *
     * @param daysAhead UK-civil days from today to the event
     * @param now       when the look is made (UTC)
     * @param eventHour the forecast hour read as the event (UTC)
     * @return true when the hour can be read
     */
    static boolean modelCovers(int daysAhead, LocalDateTime now, LocalDateTime eventHour) {
        return Tables.forDaysAhead(daysAhead) == Tables.ONE_DAY
                || Duration.between(now, eventHour).compareTo(FURTHER_AHEAD_MIN_LEAD) >= 0;
    }

    /**
     * Whether a point can have a blend: false where {@code best_match} is not the model the tables
     * were fitted on, which from 54.9&deg;N includes the strip where it is Norway's MET Nordic model.
     *
     * @param lat latitude in decimal degrees
     * @param lon longitude in decimal degrees
     * @return false inside the mask
     */
    static boolean hasBlend(double lat, double lon) {
        if (lat < MASK_SOUTH_LAT || lon >= MASK_EAST_LON || inNorthernStrip(lat, lon)) {
            return false;
        }
        return !(lat < MASK_CORNER_LAT
                && lon >= MASK_CORNER_SLOPE * (lat - MASK_SOUTH_LAT) - MASK_CORNER_OFFSET);
    }

    /** North of 54.9&deg;N, at or beyond the slanted edge of the Met Office area. */
    private static boolean inNorthernStrip(double lat, double lon) {
        return lat >= NORTH_EDGE_LAT
                && lon >= NORTH_EDGE_LON - NORTH_EDGE_SLOPE * (lat - NORTH_EDGE_LAT);
    }

    /**
     * Whether a point is in the eastern area of the mask: 51&deg;N and north, at 1.6&deg;E and beyond
     * or in the northern strip. There the Met Office member is asked for by name
     * (low-cloud-blend-north-sea-plan.md).
     *
     * @param lat latitude in decimal degrees
     * @param lon longitude in decimal degrees
     * @return true in the eastern area
     */
    static boolean inEasternArea(double lat, double lon) {
        return lat >= MASK_CORNER_LAT && (lon >= MASK_EAST_LON || inNorthernStrip(lat, lon));
    }

    /**
     * Whether the far point can have a blend: wherever {@link #hasBlend} is true, and in the eastern
     * area. The cone and the upwind point use {@link #hasBlend} alone.
     *
     * @param lat latitude in decimal degrees
     * @param lon longitude in decimal degrees
     * @return true when the far point can have a blend
     */
    static boolean hasFarBlend(double lat, double lon) {
        return hasBlend(lat, lon) || inEasternArea(lat, lon);
    }

    /**
     * The equal mean of the four models' whole percents, rounded half up.
     *
     * @return the mean, or {@code null} if any member is missing
     */
    static Integer blendPoint(Integer first, Integer second, Integer third, Integer fourth) {
        if (first == null || second == null || third == null || fourth == null) {
            return null;
        }
        return (first + second + third + fourth + 2) / 4;
    }

    /** The integer mean of the three cone points' blends, rounded down. */
    static int coneMean(int left, int centre, int right) {
        return (left + centre + right) / DirectionalSamplingGeometry.SOLAR_CONE_POINT_COUNT;
    }
}
