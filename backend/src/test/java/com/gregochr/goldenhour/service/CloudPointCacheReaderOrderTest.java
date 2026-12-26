package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.SolarCloudTrend;
import com.gregochr.goldenhour.model.UpwindCloudSample;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Pins which point and which time each read of {@link CloudPointCacheReader} uses, and the order in which a
 * missing or broken cell is met.
 */
class CloudPointCacheReaderOrderTest {

    private static final double LAT = 54.7753;
    private static final double LON = -1.5849;
    private static final int AZIMUTH = 245;
    private static final int WIND_FROM = 200;
    private static final double WIND_SPEED = 5.0;
    /** Sunset: the best slot is 20:00 (index 3). */
    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 6, 21, 20, 47);
    /** The nearest slot is 18:00 (index 1); 9420 s of 5 m/s wind is 47 km. */
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 6, 21, 18, 10);
    private static final List<String> TIMES = List.of("2026-06-21T17:00", "2026-06-21T18:00",
            "2026-06-21T19:00", "2026-06-21T20:00", "2026-06-21T21:00", "2026-06-21T22:00");

    private final ListAppender<ILoggingEvent> log = new ListAppender<>();
    private final Logger logger = (Logger) LoggerFactory.getLogger(CloudPointCacheReader.class);
    private final List<double[]> points =
            DirectionalSamplingGeometry.computeDirectionalCloudPoints(LAT, LON, AZIMUTH);

    @BeforeEach
    void captureLog() {
        log.start();
        logger.addAppender(log);
    }

    @AfterEach
    void releaseLog() {
        logger.detachAppender(log);
    }

    @Test
    @DisplayName("approach averages the cone and reads the upwind point at the current and event slots")
    void approachReadsEveryPointAtItsOwnTimes() {
        CloudApproachData result = approach(approachCells(), EVENT, NOW, WIND_SPEED);

        assertThat(result).isEqualTo(new CloudApproachData(trend(22, 52, 82),
                new UpwindCloudSample(47, WIND_FROM, 61, 63)));
        assertThat(log.list).isEmpty();
    }

    @Test
    @DisplayName("approach for a passed event has the trend and no upwind sample")
    void approachAfterTheEventHasNoUpwindSample() {
        CloudApproachData result = approach(approachCells(), EVENT, EVENT.plusHours(1), WIND_SPEED);

        assertThat(result).isEqualTo(new CloudApproachData(trend(22, 52, 82), null));
    }

    @Test
    @DisplayName("approach with one cone cell missing averages the other two")
    void approachSkipsAMissingConeCell() {
        Map<String, OpenMeteoForecastResponse> cells = approachCells();
        cells.remove(key(points.get(1)));

        CloudApproachData result = approach(cells, EVENT, NOW, 0.0);

        assertThat(result).isEqualTo(new CloudApproachData(trend(23, 53, 83), null));
        assertThat(log.list).isEmpty();
    }

    @Test
    @DisplayName("approach with no cone cell is null and silent, even with the upwind cell cached")
    void approachWithoutAnyConeCellIsNull() {
        Map<String, OpenMeteoForecastResponse> cells = approachCells();
        for (int i = 0; i < DirectionalSamplingGeometry.SOLAR_CONE_POINT_COUNT; i++) {
            cells.remove(key(points.get(i)));
        }

        assertThat(approach(cells, EVENT, NOW, WIND_SPEED)).isNull();
        assertThat(log.list).isEmpty();
    }

    @Test
    @DisplayName("approach with the upwind cell missing keeps the trend")
    void approachWithoutTheUpwindCellKeepsTheTrend() {
        Map<String, OpenMeteoForecastResponse> cells = approachCells();
        cells.remove(key(upwindPoint()));
        // The observer's own cell is cached: it must not stand in for the upwind one.
        cells.put(CloudPointCache.gridKey(LAT, LON), hourly(60, 1, 2));

        assertThat(approach(cells, EVENT, NOW, WIND_SPEED))
                .isEqualTo(new CloudApproachData(trend(22, 52, 82), null));
    }

    @Test
    @DisplayName("a broken upwind cell nulls the whole approach and warns")
    void approachWithABrokenUpwindCellIsNull() {
        Map<String, OpenMeteoForecastResponse> cells = approachCells();
        cells.put(key(upwindPoint()), new OpenMeteoForecastResponse());

        assertThat(approach(cells, EVENT, NOW, WIND_SPEED)).isNull();
        assertWarned("Cloud approach extraction from cache failed: ", "getTime()");
    }

    @Test
    @DisplayName("the upwind distance is cut to whole kilometres, not rounded")
    void approachCutsTheUpwindDistanceToWholeKilometres() {
        assertThat(approachWithUpwindCellFor(5.09).upwindSample())
                .isEqualTo(new UpwindCloudSample(47, WIND_FROM, 61, 63));
    }

    @Test
    @DisplayName("the upwind distance stops at 200 km")
    void approachCapsTheUpwindDistance() {
        assertThat(approachWithUpwindCellFor(25.0).upwindSample())
                .isEqualTo(new UpwindCloudSample(200, WIND_FROM, 61, 63));
    }

    @Test
    @DisplayName("a far cell with no low series nulls the whole directional result with one warning")
    void directionalFarCellWithoutLowSeriesIsNull() {
        assertFarLowSeriesBreaksTheResult(null, "getCloudCoverLow()");
    }

    @Test
    @DisplayName("a far cell with a short low series nulls the whole directional result with one warning")
    void directionalFarCellWithShortLowSeriesIsNull() {
        assertFarLowSeriesBreaksTheResult(List.of(1, 2), "Index: 3 Size: 2");
    }

    private void assertFarLowSeriesBreaksTheResult(List<Integer> farLow, String cause) {
        Map<String, OpenMeteoForecastResponse> cells = directionalCells();
        cells.put(key(points.get(4)), response(farLow, rising(1), rising(2)));

        assertThat(directional(cells)).isNull();
        assertWarned("Directional cloud extraction from cache failed: ", cause);
    }

    private CloudApproachData approachWithUpwindCellFor(double windSpeed) {
        Map<String, OpenMeteoForecastResponse> cells = approachCells();
        cells.remove(key(upwindPoint()));
        cells.put(key(upwindPoint(windSpeed)), hourly(60, 1, 2));
        return approach(cells, EVENT, NOW, windSpeed);
    }

    @Test
    @DisplayName("directional reads each point's own values")
    void directionalReadsEveryPointInItsPlace() {
        DirectionalCloudData result = directional(directionalCells());

        assertThat(result).isEqualTo(new DirectionalCloudData(20, 50, 80, 13, 43, 73,
                93, 123, 153, 94, 124, 154, null, null, null, null, null, null, null, null));
    }

    @Test
    @DisplayName("a broken cone cell met before a missing one warns")
    void directionalBrokenCellBeforeAMissingOneWarns() {
        Map<String, OpenMeteoForecastResponse> cells = directionalCells();
        cells.put(key(points.get(0)), new OpenMeteoForecastResponse());
        cells.remove(key(points.get(1)));

        assertThat(directional(cells)).isNull();
        assertWarned("Directional cloud extraction from cache failed: ", "getTime()");
    }

    @Test
    @DisplayName("a missing cone cell met before a broken one returns null without a warning")
    void directionalMissingCellBeforeABrokenOneIsSilent() {
        Map<String, OpenMeteoForecastResponse> cells = directionalCells();
        cells.remove(key(points.get(0)));
        cells.put(key(points.get(1)), new OpenMeteoForecastResponse());

        assertThat(directional(cells)).isNull();
        assertThat(log.list).isEmpty();
    }

    @Test
    @DisplayName("a missing antisolar cell is null and silent, whatever the far cell holds")
    void directionalMissingAntisolarCellIsSilent() {
        Map<String, OpenMeteoForecastResponse> cells = directionalCells();
        cells.remove(key(points.get(3)));
        cells.put(key(points.get(4)), new OpenMeteoForecastResponse());

        assertThat(directional(cells)).isNull();
        assertThat(log.list).isEmpty();
    }

    @Test
    @DisplayName("the antisolar values are read after the far point")
    void directionalFarFailureIsReportedBeforeTheAntisolarValues() {
        Map<String, OpenMeteoForecastResponse> cells = directionalCells();
        cells.put(key(points.get(3)), response(null, null, null));
        cells.put(key(points.get(4)), new OpenMeteoForecastResponse());

        assertThat(directional(cells)).isNull();
        assertWarned("Directional cloud extraction from cache failed: ", "getTime()");
    }

    private void assertWarned(String prefix, String cause) {
        assertThat(log.list).singleElement().satisfies(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.WARN);
            assertThat(event.getFormattedMessage()).startsWith(prefix).contains(cause);
        });
    }

    private CloudApproachData approach(Map<String, OpenMeteoForecastResponse> cells, LocalDateTime event,
            LocalDateTime now, double windSpeed) {
        return CloudPointCacheReader.fetchCloudApproachDataFromCache(
                new DirectionalCloudFetcher.ApproachQuery(LAT, LON, AZIMUTH, event, now, TargetType.SUNSET,
                WIND_FROM, windSpeed), new CloudPointCache(cells));
    }

    private DirectionalCloudData directional(Map<String, OpenMeteoForecastResponse> cells) {
        return CloudPointCacheReader.fetchDirectionalCloudDataFromCache(LAT, LON, AZIMUTH, EVENT,
                TargetType.SUNSET, new CloudPointCache(cells));
    }

    /** Cone low/mid/high start at 10/40/70, 20/50/80 and 36/66/96; the upwind low starts at 60. */
    private Map<String, OpenMeteoForecastResponse> approachCells() {
        Map<String, OpenMeteoForecastResponse> cells = new HashMap<>();
        cells.put(key(points.get(0)), hourly(10, 40, 70));
        cells.put(key(points.get(1)), hourly(20, 50, 80));
        cells.put(key(points.get(2)), hourly(36, 66, 96));
        cells.put(key(upwindPoint()), hourly(60, 1, 2));
        return cells;
    }

    /** Every point has its own values: the cone averages to 20/50/80 at 20:00. */
    private Map<String, OpenMeteoForecastResponse> directionalCells() {
        Map<String, OpenMeteoForecastResponse> cells = new HashMap<>();
        cells.put(key(points.get(0)), hourly(4, 34, 64));
        cells.put(key(points.get(1)), hourly(17, 47, 77));
        cells.put(key(points.get(2)), hourly(30, 60, 90));
        cells.put(key(points.get(3)), hourly(10, 40, 70));
        cells.put(key(points.get(4)), hourly(90, 120, 150));
        return cells;
    }

    private static double[] upwindPoint() {
        return upwindPoint(WIND_SPEED);
    }

    private static double[] upwindPoint(double windSpeed) {
        return DirectionalSamplingGeometry.computeUpwindPoint(LAT, LON, WIND_FROM, windSpeed, NOW, EVENT);
    }

    private static String key(double[] point) {
        return CloudPointCache.gridKey(point[0], point[1]);
    }

    private static SolarCloudTrend trend(int low, int mid, int high) {
        List<SolarCloudTrend.SolarCloudSlot> slots = new ArrayList<>();
        for (int back = 3; back >= 0; back--) {
            int hour = 3 - back;
            slots.add(new SolarCloudTrend.SolarCloudSlot(back, low + hour, mid + hour, high + hour));
        }
        return new SolarCloudTrend(slots);
    }

    /** Six hourly slots, each one percentage point above the last. */
    private static OpenMeteoForecastResponse hourly(int low, int mid, int high) {
        return response(rising(low), rising(mid), rising(high));
    }

    private static List<Integer> rising(int from) {
        return List.of(from, from + 1, from + 2, from + 3, from + 4, from + 5);
    }

    private static OpenMeteoForecastResponse response(List<Integer> low, List<Integer> mid,
            List<Integer> high) {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(TIMES);
        hourly.setCloudCoverLow(low);
        hourly.setCloudCoverMid(mid);
        hourly.setCloudCoverHigh(high);
        response.setHourly(hourly);
        return response;
    }
}
