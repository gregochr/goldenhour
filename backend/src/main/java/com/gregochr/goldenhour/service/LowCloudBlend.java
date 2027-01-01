package com.gregochr.goldenhour.service;

/**
 * The frozen numbers of the low-cloud blend (low-cloud-blend-rescue-plan.md §2), copied from
 * {@code scripts/low-cloud-blend/cone_common.py} and {@code data-cone/choice.json}, and the mask of
 * places with no blend. Pure.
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

    /** South of this latitude there is no blend. */
    private static final double MASK_SOUTH_LAT = 50.0;

    /** East of this longitude there is no blend. */
    private static final double MASK_EAST_LON = 1.6;

    /** South of this latitude the sloping corner of the mask applies. */
    private static final double MASK_CORNER_LAT = 51.0;

    private static final double MASK_CORNER_SLOPE = 2.0;
    private static final double MASK_CORNER_OFFSET = 0.3;

    private LowCloudBlend() {
    }

    /**
     * Whether a point can have a blend: false where {@code best_match} is not the model the tables
     * were fitted on.
     *
     * @param lat latitude in decimal degrees
     * @param lon longitude in decimal degrees
     * @return false inside the mask
     */
    static boolean hasBlend(double lat, double lon) {
        if (lat < MASK_SOUTH_LAT || lon >= MASK_EAST_LON) {
            return false;
        }
        return !(lat < MASK_CORNER_LAT
                && lon >= MASK_CORNER_SLOPE * (lat - MASK_SOUTH_LAT) - MASK_CORNER_OFFSET);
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

    /** The cone table's value for a blended percent. */
    static int viaConeTable(int blend) {
        return TABLE_CONE[blend];
    }

    /** The far table's value for a blended percent (far point and upwind point). */
    static int viaFarTable(int blend) {
        return TABLE_FAR[blend];
    }
}
