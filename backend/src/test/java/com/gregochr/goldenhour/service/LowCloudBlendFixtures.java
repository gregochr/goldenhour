package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Cloud responses for the low-cloud blend tests: hourly slots 12:00 to 17:00 on a winter afternoon,
 * with a sunset at 16:10, so the event slot is index 4 (16:00) and the trend hours are indexes 1 to 4.
 */
final class LowCloudBlendFixtures {

    static final double LAT = 55.0;
    static final double LON = -1.5;
    static final int AZIMUTH = 235;
    static final LocalDateTime SUNSET = LocalDateTime.of(2030, 1, 15, 16, 10);
    static final LocalDateTime NOW = LocalDateTime.of(2030, 1, 15, 13, 10);
    static final TargetType TARGET = TargetType.SUNSET;
    static final int HOURS = 6;
    static final int EVENT_INDEX = 4;
    static final int WIND_FROM = 270;
    static final double WIND_SPEED = 8.0;

    private LowCloudBlendFixtures() {
    }

    /** A response with today's low, mid and high held flat and the given blend series (null for none). */
    static OpenMeteoForecastResponse response(int low, int mid, int high, List<Integer> blend) {
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        List<String> times = new ArrayList<>();
        for (int i = 0; i < HOURS; i++) {
            times.add(LocalDateTime.of(2030, 1, 15, 12 + i, 0).toString());
        }
        hourly.setTime(times);
        hourly.setCloudCoverLow(Collections.nCopies(HOURS, low));
        hourly.setCloudCoverMid(Collections.nCopies(HOURS, mid));
        hourly.setCloudCoverHigh(Collections.nCopies(HOURS, high));
        hourly.setBlendLowCloud(blend);
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(hourly);
        return response;
    }

    static List<Integer> flat(int value) {
        return new ArrayList<>(Collections.nCopies(HOURS, value));
    }

    /** The five directional points of the fixture observer. */
    static List<double[]> points() {
        return DirectionalSamplingGeometry.computeDirectionalCloudPoints(LAT, LON, AZIMUTH);
    }

    static double[] upwindPoint() {
        return DirectionalSamplingGeometry.computeUpwindPoint(LAT, LON, WIND_FROM, WIND_SPEED, NOW, SUNSET);
    }

    static DirectionalCloudFetcher.ApproachQuery query() {
        return new DirectionalCloudFetcher.ApproachQuery(LAT, LON, AZIMUTH, SUNSET, NOW, TARGET, WIND_FROM,
                WIND_SPEED);
    }

    /** A cache with the same response at every directional point and the upwind point. */
    static Map<String, OpenMeteoForecastResponse> cells(OpenMeteoForecastResponse everywhere) {
        Map<String, OpenMeteoForecastResponse> cells = new HashMap<>();
        for (double[] point : points()) {
            cells.put(CloudPointCache.gridKey(point[0], point[1]), everywhere);
        }
        cells.put(CloudPointCache.gridKey(upwindPoint()[0], upwindPoint()[1]), everywhere);
        return cells;
    }

    static void put(Map<String, OpenMeteoForecastResponse> cells, double[] point,
            OpenMeteoForecastResponse response) {
        cells.put(CloudPointCache.gridKey(point[0], point[1]), response);
    }
}
