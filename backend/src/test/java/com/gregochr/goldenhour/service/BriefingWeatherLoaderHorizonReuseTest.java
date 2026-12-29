package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.util.GeoUtils;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * {@link BriefingWeatherLoader#fetchHorizonCloud} reading its horizon points from the cloud cells the
 * forecast cycle fetched ({@link RecentCloudCache}).
 */
@ExtendWith(MockitoExtension.class)
class BriefingWeatherLoaderHorizonReuseTest {

    private static final long JOB_RUN_ID = 77L;
    private static final LocalDate DATE = LocalDate.of(2026, 11, 16);
    private static final int SUNRISE_AZIMUTH = 135;
    private static final int SUNSET_AZIMUTH = 225;
    /** Seven days, as Open-Meteo returns. */
    private static final int HOURS = 168;
    /** The last hour the five-day briefing window reads. */
    private static final int LAST_WINDOW_HOUR = 119;

    @Mock
    private OpenMeteoClient openMeteoClient;

    @Mock
    private LocationRepository locationRepository;

    @Mock
    private JobRunService jobRunService;

    @Mock
    private ServedBriefingEpoch servedEpoch;

    @Mock
    private SolarService solarService;

    private final RecentCloudCache cloudCache = new RecentCloudCache();
    private final LocationEntity location = LocationEntity.builder()
            .id(1L).name("Loc1").lat(54.51).lon(-1.51).enabled(true).build();
    private BriefingWeatherLoader loader;
    private JobRunEntity jobRun;

    @BeforeEach
    void setUp() {
        loader = new BriefingWeatherLoader(openMeteoClient, locationRepository, jobRunService, servedEpoch,
                solarService, new RecentForecastCache(), cloudCache);
        jobRun = new JobRunEntity();
        jobRun.setId(JOB_RUN_ID);
    }

    private void stubAzimuths() {
        when(solarService.sunriseAzimuthDeg(location.getLat(), location.getLon(), DATE))
                .thenReturn(SUNRISE_AZIMUTH);
        when(solarService.sunsetAzimuthDeg(location.getLat(), location.getLon(), DATE))
                .thenReturn(SUNSET_AZIMUTH);
    }

    /** Sunrise sun, sunrise anti-sun, sunset sun, sunset anti-sun. */
    private List<double[]> fourPoints() {
        return Stream.of(SUNRISE_AZIMUTH, SUNRISE_AZIMUTH + 180, SUNSET_AZIMUTH, SUNSET_AZIMUTH - 180)
                .map(bearing -> GeoUtils.offsetPoint(location.getLat(), location.getLon(), bearing, 113_000.0))
                .toList();
    }

    private static String cellOf(double[] point) {
        return CloudPointCache.gridKey(point[0], point[1]);
    }

    private static List<Integer> layer() {
        return new ArrayList<>(Collections.nCopies(HOURS, 10));
    }

    private static OpenMeteoForecastResponse cloud() {
        return cloudFrom(DATE);
    }

    private static OpenMeteoForecastResponse cloudFrom(LocalDate firstDay) {
        LocalDateTime start = firstDay.atStartOfDay();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(IntStream.range(0, HOURS).mapToObj(i -> start.plusHours(i).toString()).toList());
        hourly.setCloudCoverLow(layer());
        hourly.setCloudCoverMid(layer());
        hourly.setCloudCoverHigh(layer());
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(hourly);
        return response;
    }

    private void hold(Map<double[], OpenMeteoForecastResponse> cells) {
        Map<String, OpenMeteoForecastResponse> byKey = new LinkedHashMap<>();
        cells.forEach((point, response) -> byKey.put(cellOf(point), response));
        cloudCache.putAll(new CloudPointCache(byKey));
    }

    private static boolean samePoints(List<double[]> actual, List<double[]> expected) {
        return actual.size() == expected.size() && IntStream.range(0, expected.size())
                .allMatch(i -> Arrays.equals(actual.get(i), expected.get(i)));
    }

    @Test
    @DisplayName("every point held: no request, no API-call row, and each event and side reads its own cell")
    void allHeld_noFetchNoRow() {
        stubAzimuths();
        List<double[]> points = fourPoints();
        List<OpenMeteoForecastResponse> held = List.of(cloud(), cloud(), cloud(), cloud());
        hold(Map.of(points.get(0), held.get(0), points.get(1), held.get(1),
                points.get(2), held.get(2), points.get(3), held.get(3)));

        BriefingWeatherLoader.HorizonCloudData data = loader.fetchHorizonCloud(List.of(location), DATE, jobRun);

        assertThat(data.getForLocation(1L, TargetType.SUNRISE)).isSameAs(held.get(0));
        assertThat(data.getAntiSunForLocation(1L, TargetType.SUNRISE)).isSameAs(held.get(1));
        assertThat(data.getForLocation(1L, TargetType.SUNSET)).isSameAs(held.get(2));
        assertThat(data.getAntiSunForLocation(1L, TargetType.SUNSET)).isSameAs(held.get(3));
        verifyNoInteractions(openMeteoClient, jobRunService);
    }

    @Test
    @DisplayName("cells held from before midnight UTC, starting a day earlier, are still used")
    void heldFromBeforeMidnight_isUsed() {
        stubAzimuths();
        List<double[]> points = fourPoints();
        OpenMeteoForecastResponse yesterday = cloudFrom(DATE.minusDays(1));
        hold(Map.of(points.get(0), yesterday, points.get(1), cloudFrom(DATE.minusDays(1)),
                points.get(2), cloudFrom(DATE.minusDays(1)), points.get(3), cloudFrom(DATE.minusDays(1))));

        BriefingWeatherLoader.HorizonCloudData data = loader.fetchHorizonCloud(List.of(location), DATE, jobRun);

        assertThat(data.getForLocation(1L, TargetType.SUNRISE)).isSameAs(yesterday);
        verifyNoInteractions(openMeteoClient, jobRunService);
    }

    @Test
    @DisplayName("the cycle's solar-cone centre and anti-solar points are the briefing's horizon points")
    void cycleGeometry_coversEveryHorizonPoint() {
        stubAzimuths();
        Map<double[], OpenMeteoForecastResponse> cycle = new LinkedHashMap<>();
        for (int azimuth : List.of(SUNRISE_AZIMUTH, SUNSET_AZIMUTH)) {
            List<double[]> sampled = DirectionalSamplingGeometry.computeDirectionalCloudPoints(
                    location.getLat(), location.getLon(), azimuth);
            cycle.put(sampled.get(1), cloud());
            cycle.put(sampled.get(DirectionalSamplingGeometry.ANTISOLAR_POINT_INDEX), cloud());
        }
        hold(cycle);

        loader.fetchHorizonCloud(List.of(location), DATE, jobRun);

        verifyNoInteractions(openMeteoClient);
    }

    @Test
    @DisplayName("some points held: only the others are fetched, in one batch, and each lands where it belongs")
    void someHeld_fetchesOnlyTheMisses() {
        stubAzimuths();
        List<double[]> points = fourPoints();
        OpenMeteoForecastResponse sunriseSun = cloud();
        OpenMeteoForecastResponse sunsetAnti = cloud();
        hold(Map.of(points.get(0), sunriseSun, points.get(3), sunsetAnti));
        OpenMeteoForecastResponse sunriseAnti = cloud();
        OpenMeteoForecastResponse sunsetSun = cloud();
        ArgumentCaptor<List<double[]>> coords = ArgumentCaptor.captor();
        when(openMeteoClient.fetchCloudOnlyBatch(coords.capture())).thenReturn(List.of(sunriseAnti, sunsetSun));

        BriefingWeatherLoader.HorizonCloudData data = loader.fetchHorizonCloud(List.of(location), DATE, jobRun);

        assertThat(samePoints(coords.getValue(), List.of(points.get(1), points.get(2)))).isTrue();
        assertThat(data.getForLocation(1L, TargetType.SUNRISE)).isSameAs(sunriseSun);
        assertThat(data.getAntiSunForLocation(1L, TargetType.SUNRISE)).isSameAs(sunriseAnti);
        assertThat(data.getForLocation(1L, TargetType.SUNSET)).isSameAs(sunsetSun);
        assertThat(data.getAntiSunForLocation(1L, TargetType.SUNSET)).isSameAs(sunsetAnti);
        assertRow(2, 200, true, null);
    }

    static Stream<Consumer<OpenMeteoForecastResponse>> unusable() {
        return Stream.of(
                r -> r.setHourly(null),
                r -> r.getHourly().setTime(null),
                r -> r.getHourly().setTime(r.getHourly().getTime().subList(0, LAST_WINDOW_HOUR)),
                r -> r.getHourly().setCloudCoverLow(null),
                r -> r.getHourly().setCloudCoverMid(null),
                r -> r.getHourly().setCloudCoverHigh(null),
                r -> r.getHourly().setCloudCoverLow(r.getHourly().getCloudCoverLow().subList(0, LAST_WINDOW_HOUR)),
                r -> r.getHourly().getCloudCoverLow().set(0, null),
                r -> r.getHourly().getCloudCoverMid().set(LAST_WINDOW_HOUR, null),
                r -> r.getHourly().getCloudCoverHigh().set(50, null));
    }

    @ParameterizedTest
    @MethodSource("unusable")
    @DisplayName("a held cell lacking an hour or a layer the window reads is a miss")
    void heldCellLackingData_isFetched(Consumer<OpenMeteoForecastResponse> damage) {
        stubAzimuths();
        List<double[]> points = fourPoints();
        OpenMeteoForecastResponse damaged = cloud();
        damage.accept(damaged);
        hold(Map.of(points.get(0), damaged, points.get(1), cloud(), points.get(2), cloud(), points.get(3), cloud()));
        OpenMeteoForecastResponse fresh = cloud();
        ArgumentCaptor<List<double[]>> coords = ArgumentCaptor.captor();
        when(openMeteoClient.fetchCloudOnlyBatch(coords.capture())).thenReturn(List.of(fresh));

        BriefingWeatherLoader.HorizonCloudData data = loader.fetchHorizonCloud(List.of(location), DATE, jobRun);

        assertThat(samePoints(coords.getValue(), List.of(points.get(0)))).isTrue();
        assertThat(data.getForLocation(1L, TargetType.SUNRISE)).isSameAs(fresh);
    }

    @Test
    @DisplayName("a gap after the last day of the window does not make a held cell a miss")
    void gapOutsideWindow_isStillHeld() {
        stubAzimuths();
        List<double[]> points = fourPoints();
        OpenMeteoForecastResponse gapLater = cloud();
        gapLater.getHourly().getCloudCoverLow().set(LAST_WINDOW_HOUR + 1, null);
        hold(Map.of(points.get(0), gapLater, points.get(1), cloud(), points.get(2), cloud(), points.get(3), cloud()));

        BriefingWeatherLoader.HorizonCloudData data = loader.fetchHorizonCloud(List.of(location), DATE, jobRun);

        assertThat(data.getForLocation(1L, TargetType.SUNRISE)).isSameAs(gapLater);
        verifyNoInteractions(openMeteoClient);
    }

    @Test
    @DisplayName("a partial fetch is logged as not succeeded, with the count missing")
    void partialFetch_logsShortfall() {
        stubAzimuths();
        List<double[]> points = fourPoints();
        hold(Map.of(points.get(0), cloud(), points.get(1), cloud()));
        OpenMeteoForecastResponse sunsetSun = cloud();
        when(openMeteoClient.fetchCloudOnlyBatch(argThat(
                c -> c != null && samePoints(c, List.of(points.get(2), points.get(3))))))
                .thenReturn(Arrays.asList(sunsetSun, null));

        BriefingWeatherLoader.HorizonCloudData data = loader.fetchHorizonCloud(List.of(location), DATE, jobRun);

        assertThat(data.getForLocation(1L, TargetType.SUNSET)).isSameAs(sunsetSun);
        assertThat(data.getAntiSunForLocation(1L, TargetType.SUNSET)).isNull();
        assertRow(2, 200, false, "1 of 2 cells not fetched");
    }

    @Test
    @DisplayName("a fetch that returns nothing has no status")
    void nothingReturned_logsNoStatus() {
        stubAzimuths();
        List<double[]> points = fourPoints();
        hold(Map.of(points.get(0), cloud(), points.get(1), cloud(), points.get(2), cloud()));
        when(openMeteoClient.fetchCloudOnlyBatch(argThat(
                c -> c != null && samePoints(c, List.of(points.get(3))))))
                .thenReturn(Collections.singletonList(null));

        loader.fetchHorizonCloud(List.of(location), DATE, jobRun);

        assertRow(1, null, false, "1 of 1 cells not fetched");
    }

    @Test
    @DisplayName("a failed fetch keeps the held readings, leaves the rest empty and logs the failure")
    void failedFetch_keepsHeld() {
        stubAzimuths();
        List<double[]> points = fourPoints();
        OpenMeteoForecastResponse sunriseSun = cloud();
        hold(Map.of(points.get(0), sunriseSun));
        when(openMeteoClient.fetchCloudOnlyBatch(argThat(
                c -> c != null && c.size() == 3)))
                .thenThrow(new IllegalStateException("429 Too Many Requests"));

        BriefingWeatherLoader.HorizonCloudData data = loader.fetchHorizonCloud(List.of(location), DATE, jobRun);

        assertThat(data.getForLocation(1L, TargetType.SUNRISE)).isSameAs(sunriseSun);
        assertThat(data.getAntiSunForLocation(1L, TargetType.SUNRISE)).isNull();
        assertThat(data.getForLocation(1L, TargetType.SUNSET)).isNull();
        assertRow(3, null, false, "429 Too Many Requests");
    }

    @Test
    @DisplayName("what the briefing fetches is not written to the cycle's cache: a second build fetches again")
    void briefingNeverWritesTheCache() {
        stubAzimuths();
        List<double[]> points = fourPoints();
        when(openMeteoClient.fetchCloudOnlyBatch(argThat(
                c -> c != null && samePoints(c, points))))
                .thenReturn(List.of(cloud(), cloud(), cloud(), cloud()));

        loader.fetchHorizonCloud(List.of(location), DATE, jobRun);
        loader.fetchHorizonCloud(List.of(location), DATE, jobRun);

        verify(openMeteoClient, times(2)).fetchCloudOnlyBatch(argThat(
                c -> c != null && samePoints(c, points)));
        points.forEach(point -> assertThat(cloudCache.get(cellOf(point))).isEmpty());
    }

    private void assertRow(int cells, Integer status, boolean succeeded, String error) {
        ArgumentCaptor<HttpExchange> exchange = ArgumentCaptor.captor();
        ArgumentCaptor<CallOutcome> outcome = ArgumentCaptor.captor();
        verify(jobRunService).logApiCall(eq(JOB_RUN_ID),
                eq(ServiceName.OPEN_METEO_FORECAST),
                exchange.capture(), outcome.capture());
        assertThat(exchange.getValue().requestUrl()).isEqualTo("horizon-cloud-batch(" + cells + ")");
        assertThat(exchange.getValue().statusCode()).isEqualTo(status);
        assertThat(outcome.getValue().succeeded()).isEqualTo(succeeded);
        assertThat(outcome.getValue().errorMessage()).isEqualTo(error);
    }
}
