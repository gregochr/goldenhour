package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.BlendedCloud;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.SolarCloudTrend;
import com.gregochr.goldenhour.model.UpwindCloudSample;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.EVENT_INDEX;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.cells;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.flat;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.points;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.put;
import static com.gregochr.goldenhour.service.LowCloudBlendFixtures.response;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link LowCloudBlendReader}.
 */
class LowCloudBlendReaderTest {

    private static Optional<BlendedCloud> read(Map<String, OpenMeteoForecastResponse> cells) {
        return LowCloudBlendReader.read(new CloudPointCache(cells), LowCloudBlendFixtures.query(), 0);
    }

    /** Blend values per hour 12:00 to 17:00. */
    private static OpenMeteoForecastResponse hourly(Integer... blend) {
        return response(90, 40, 30, Arrays.asList(blend));
    }

    @Test
    @DisplayName("cone, far, trend and upwind are each the blend after their own table")
    void readsEveryFigure() {
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(50)));
        List<double[]> points = points();
        put(cells, points.get(0), hourly(0, 80, 60, 40, 30, 0));
        put(cells, points.get(1), hourly(0, 80, 60, 40, 31, 0));
        put(cells, points.get(2), hourly(0, 80, 60, 40, 33, 0));
        put(cells, points.get(4), hourly(0, 0, 0, 0, 20, 0));
        put(cells, LowCloudBlendFixtures.upwindPoint(), hourly(0, 20, 0, 0, 40, 0));

        BlendedCloud blend = read(cells).orElseThrow();

        // cone blends 80/60/40/31 -> cone table 81/61/40->38.../
        assertThat(blend.cone()).isEqualTo(LowCloudBlend.Tables.ONE_DAY.cone(31));
        assertThat(blend.far()).isEqualTo(LowCloudBlend.Tables.ONE_DAY.far(20));
        assertThat(blend.trend().slots()).containsExactly(
                new SolarCloudTrend.SolarCloudSlot(3, LowCloudBlend.Tables.ONE_DAY.cone(80), 40, 30),
                new SolarCloudTrend.SolarCloudSlot(2, LowCloudBlend.Tables.ONE_DAY.cone(60), 40, 30),
                new SolarCloudTrend.SolarCloudSlot(1, LowCloudBlend.Tables.ONE_DAY.cone(40), 40, 30),
                new SolarCloudTrend.SolarCloudSlot(0, LowCloudBlend.Tables.ONE_DAY.cone(31), 40, 30));
        // "now" 13:10 is nearest the 13:00 slot, the event is the 16:00 slot.
        UpwindCloudSample upwind = blend.upwind();
        assertThat(upwind.currentLowCloudPercent()).isEqualTo(LowCloudBlend.Tables.ONE_DAY.far(20));
        assertThat(upwind.eventLowCloudPercent()).isEqualTo(LowCloudBlend.Tables.ONE_DAY.far(40));
        assertThat(upwind.windFromBearing()).isEqualTo(270);
        assertThat(upwind.distanceKm()).isEqualTo(86);
    }

    @Test
    @DisplayName("the trend's slot hours and the cone's event hour are those today's figures are read at")
    void sameHoursAsTodaysReader() {
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(70)));
        CloudPointCache cache = new CloudPointCache(cells);

        SolarCloudTrend today = CloudPointCacheReader
                .fetchCloudApproachDataFromCache(LowCloudBlendFixtures.query(), cache).solarTrend();
        SolarCloudTrend blended = read(cells).orElseThrow().trend();

        assertThat(blended.slots()).extracting(SolarCloudTrend.SolarCloudSlot::hoursBeforeEvent)
                .containsExactlyElementsOf(today.slots().stream()
                        .map(SolarCloudTrend.SolarCloudSlot::hoursBeforeEvent).toList());
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2, 4})
    @DisplayName("a model missing at any cone point or the far point at the event hour reads nothing")
    void missingAtEventHour(int point) {
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(30)));
        List<Integer> blend = flat(30);
        blend.set(EVENT_INDEX, null);
        put(cells, points().get(point), response(90, 40, 30, blend));

        assertThat(read(cells)).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(ints = {1, 2, 3})
    @DisplayName("a model missing at any trend hour before the event reads nothing")
    void missingAtTrendHour(int index) {
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(30)));
        List<Integer> blend = flat(30);
        blend.set(index, null);
        put(cells, points().get(1), response(90, 40, 30, blend));

        assertThat(read(cells)).isEmpty();
    }

    @Test
    @DisplayName("an hour outside the trend may be missing")
    void missingOutsideTheTrendIsIgnored() {
        List<Integer> blend = flat(30);
        blend.set(0, null);
        blend.set(5, null);
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(30)));
        put(cells, points().get(1), response(90, 40, 30, blend));

        assertThat(read(cells)).isPresent();
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2, 4})
    @DisplayName("an uncached or plain-form cell at any cone point or the far point reads nothing")
    void uncachedOrPlainCell(int point) {
        Map<String, OpenMeteoForecastResponse> plain = cells(response(90, 40, 30, flat(30)));
        put(plain, points().get(point), response(90, 40, 30, null));
        Map<String, OpenMeteoForecastResponse> uncached = cells(response(90, 40, 30, flat(30)));
        uncached.remove(CloudPointCache.gridKey(points().get(point)[0], points().get(point)[1]));

        assertThat(read(plain)).isEmpty();
        assertThat(read(uncached)).isEmpty();
    }

    @Test
    @DisplayName("a missing model at the upwind point drops only the upwind sample")
    void upwindMissingKeepsTheRest() {
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(30)));
        List<Integer> blend = flat(30);
        blend.set(1, null);
        put(cells, LowCloudBlendFixtures.upwindPoint(), response(90, 40, 30, blend));

        BlendedCloud read = read(cells).orElseThrow();

        assertThat(read.upwind()).isNull();
        assertThat(read.cone()).isEqualTo(LowCloudBlend.Tables.ONE_DAY.cone(30));
    }

    @Test
    @DisplayName("an upwind cell that cannot be read drops only the upwind sample")
    void brokenUpwindKeepsTheRest() {
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(30)));
        OpenMeteoForecastResponse broken = response(90, 40, 30, flat(30));
        broken.getHourly().setTime(List.of("not a time"));
        put(cells, LowCloudBlendFixtures.upwindPoint(), broken);

        BlendedCloud read = read(cells).orElseThrow();

        assertThat(read.upwind()).isNull();
        assertThat(read.far()).isEqualTo(LowCloudBlend.Tables.ONE_DAY.far(30));
    }

    @Test
    @DisplayName("a masked horizon point reads nothing even though its cell holds a blend")
    void maskedHorizonPoint() {
        // An observer on the south coast looking south-west: the horizon points are south of 50.0.
        DirectionalCloudFetcher.ApproachQuery query = new DirectionalCloudFetcher.ApproachQuery(50.3, -4.0, 235,
                LowCloudBlendFixtures.SUNSET, LowCloudBlendFixtures.NOW, LowCloudBlendFixtures.TARGET, 270, 8.0);
        Map<String, OpenMeteoForecastResponse> cells = new java.util.HashMap<>();
        for (double[] point : DirectionalSamplingGeometry.computeDirectionalCloudPoints(50.3, -4.0, 235)) {
            put(cells, point, response(90, 40, 30, flat(30)));
        }

        assertThat(LowCloudBlendReader.read(new CloudPointCache(cells), query, 0)).isEmpty();
    }

    /** An observer looking east at sunrise geometry: every point is cached with the same blend. */
    private static Optional<BlendedCloud> readLookingEast(double lon, int daysAhead) {
        return readLookingEast(55.0, lon, daysAhead);
    }

    private static Optional<BlendedCloud> readLookingEast(double lat, double lon, int daysAhead) {
        DirectionalCloudFetcher.ApproachQuery query = new DirectionalCloudFetcher.ApproachQuery(lat, lon, 90,
                LowCloudBlendFixtures.SUNSET, LowCloudBlendFixtures.NOW.minusDays(3),
                LowCloudBlendFixtures.TARGET, 270, 8.0);
        Map<String, OpenMeteoForecastResponse> cells = new java.util.HashMap<>();
        for (double[] point : DirectionalSamplingGeometry.computeDirectionalCloudPoints(lat, lon, 90)) {
            put(cells, point, response(90, 40, 30, flat(30)));
        }
        return LowCloudBlendReader.read(new CloudPointCache(cells), query, daysAhead);
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2, 3})
    @DisplayName("an eastern far point reads on every day, through that day's far table")
    void easternFarPointOpen(int daysAhead) {
        List<double[]> points = DirectionalSamplingGeometry.computeDirectionalCloudPoints(55.0, -1.5, 90);
        assertThat(points.get(4)[1]).isGreaterThan(1.6);
        assertThat(points.subList(0, 3)).allSatisfy(p -> assertThat(p[1]).isLessThan(0.9));

        BlendedCloud blend = readLookingEast(-1.5, daysAhead).orElseThrow();

        assertThat(blend.far()).isEqualTo(LowCloudBlend.Tables.forDaysAhead(daysAhead).far(30));
    }

    @Test
    @DisplayName("a cone point in the northern strip reads nothing")
    void stripConePointClosed() {
        List<double[]> points = DirectionalSamplingGeometry.computeDirectionalCloudPoints(55.5, -0.8, 90);
        assertThat(points.get(1)[1]).isBetween(0.9, 1.1);

        assertThat(readLookingEast(55.5, -0.8, 0)).isEmpty();
        assertThat(readLookingEast(55.5, -1.5, 0)).isPresent();
    }

    @Test
    @DisplayName("an eastern cone point still reads nothing, even for today")
    void easternConePointClosed() {
        List<double[]> points = DirectionalSamplingGeometry.computeDirectionalCloudPoints(55.0, 0.0, 90);
        assertThat(points.get(1)[1]).isGreaterThan(1.6);

        assertThat(readLookingEast(0.0, 0)).isEmpty();
    }

    @Test
    @DisplayName("a malformed cell reads nothing and never throws")
    void malformedCellNeverThrows() {
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(30)));
        OpenMeteoForecastResponse broken = response(90, 40, 30, flat(30));
        broken.getHourly().setTime(null);
        put(cells, points().get(0), broken);

        assertThat(read(cells)).isEmpty();
    }

    @Test
    @DisplayName("a cached cell with no hourly block reads nothing")
    void noHourlyBlock() {
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(30)));
        put(cells, points().get(2), new OpenMeteoForecastResponse());

        assertThat(read(cells)).isEmpty();
    }

    @Test
    @DisplayName("a cone point from which today's trend cannot be built reads nothing")
    void noTrendForAPoint() {
        Map<String, OpenMeteoForecastResponse> cells = cells(response(90, 40, 30, flat(30)));
        OpenMeteoForecastResponse noLow = response(90, 40, 30, flat(30));
        noLow.getHourly().setCloudCoverLow(List.of());
        put(cells, points().get(1), noLow);

        assertThat(read(cells)).isEmpty();
    }
}
