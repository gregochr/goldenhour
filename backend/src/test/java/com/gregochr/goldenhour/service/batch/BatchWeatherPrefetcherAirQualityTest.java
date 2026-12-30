package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.ForecastRequest;
import com.gregochr.goldenhour.model.OpenMeteoAirQualityResponse;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.AirQualityModelRuns;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.OpenMeteoService;
import com.gregochr.goldenhour.service.RecentAirQualityCache;
import com.gregochr.goldenhour.service.RecentCloudCache;
import com.gregochr.goldenhour.service.RecentForecastCache;
import com.gregochr.goldenhour.service.SolarService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentMatcher;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.notNull;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Air-quality reuse across forecast cycles: {@link BatchWeatherPrefetcher} over a real
 * {@link OpenMeteoService} and a mocked client, on a clock the test moves.
 */
@ExtendWith(MockitoExtension.class)
class BatchWeatherPrefetcherAirQualityTest {

    private static final double[] A = {55.0, -1.5};
    private static final double[] B = {54.0, -2.0};
    private static final double[] C = {53.0, -3.0};

    @Mock
    private OpenMeteoClient client;

    @Mock
    private JobRunService jobRunService;

    @Mock
    private SolarService solarService;

    @Mock
    private AirQualityModelRuns modelRuns;

    private Instant now = Instant.parse("2026-06-01T13:15:00Z");

    private final Clock clock = new Clock() {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    };

    private BatchWeatherPrefetcher prefetcher() {
        return new BatchWeatherPrefetcher(new OpenMeteoService(client, jobRunService), solarService, clock,
                new RecentForecastCache(), new RecentCloudCache(),
                new RecentAirQualityCache(clock, modelRuns));
    }

    private static ForecastCandidate candidate(double[] at) {
        LocationEntity loc = new LocationEntity();
        loc.setId((long) at[0]);
        loc.setName("Loc" + at[0]);
        loc.setLat(at[0]);
        loc.setLon(at[1]);
        return new ForecastCandidate(loc, LocalDate.of(2026, 6, 1), TargetType.SUNSET);
    }

    private static List<ForecastCandidate> candidates(double[]... places) {
        return Arrays.stream(places).map(BatchWeatherPrefetcherAirQualityTest::candidate).toList();
    }

    private static ArgumentMatcher<List<double[]>> points(double[]... expected) {
        return actual -> actual != null && actual.size() == expected.length
                && java.util.stream.IntStream.range(0, expected.length)
                        .allMatch(i -> Arrays.equals(actual.get(i), expected[i]));
    }

    private static String key(double[] at) {
        return OpenMeteoService.coordKey(at[0], at[1]);
    }

    private static OpenMeteoForecastResponse forecast() {
        return new OpenMeteoForecastResponse();
    }

    private static OpenMeteoAirQualityResponse airQuality() {
        OpenMeteoAirQualityResponse response = new OpenMeteoAirQualityResponse();
        OpenMeteoAirQualityResponse.Hourly hourly = new OpenMeteoAirQualityResponse.Hourly();
        hourly.setTime(List.of("2026-06-01T20:00"));
        response.setHourly(hourly);
        return response;
    }

    private void forecastsFor(double[]... places) {
        when(client.fetchForecastBriefingBatch(argThat(points(places)), notNull()))
                .thenAnswer(invocation -> Collections.nCopies(places.length, forecast()));
    }

    private Map<String, WeatherExtractionResult> run(BatchWeatherPrefetcher prefetcher, double[]... places) {
        return prefetcher.prefetchBatchWeather(candidates(places), call -> { });
    }

    /** Runs a cycle at each instant and returns how often air quality was asked for. */
    private void cycles(String... instants) {
        BatchWeatherPrefetcher prefetcher = prefetcher();
        for (String instant : instants) {
            now = Instant.parse(instant);
            run(prefetcher, A);
        }
    }

    private void newestRun(String availableAt) {
        when(modelRuns.newestRunAvailableAt()).thenReturn(Optional.of(Instant.parse(availableAt)));
    }

    private void oneCellResponds() {
        forecastsFor(A);
        when(client.fetchAirQualityBatchResilient(argThat(points(A)), notNull()))
                .thenReturn(List.of(airQuality()));
    }

    @Test
    @DisplayName("afternoon then evening with no newer run: the evening reuses the afternoon's air quality")
    void afternoonThenEvening_reuses() {
        oneCellResponds();
        newestRun("2026-06-01T11:36:00Z");

        cycles("2026-06-01T13:15:00Z", "2026-06-01T21:00:00Z");

        verify(client, times(1)).fetchAirQualityBatchResilient(argThat(points(A)), notNull());
        verify(modelRuns, times(1)).newestRunAvailableAt();
    }

    @Test
    @DisplayName("a run published since the evening fetch: the overnight asks again")
    void eveningThenOvernight_newerRun_refetches() {
        oneCellResponds();
        newestRun("2026-06-01T21:56:00Z");

        cycles("2026-06-01T21:00:00Z", "2026-06-02T05:00:00Z");

        verify(client, times(2)).fetchAirQualityBatchResilient(argThat(points(A)), notNull());
    }

    @Test
    @DisplayName("overnight then a 07:30 run with no newer run: the later run reuses")
    void overnightThenMorning_reuses() {
        oneCellResponds();
        newestRun("2026-06-01T21:56:00Z");

        cycles("2026-06-02T05:00:00Z", "2026-06-02T07:30:00Z");

        verify(client, times(1)).fetchAirQualityBatchResilient(argThat(points(A)), notNull());
    }

    @Test
    @DisplayName("metadata unreadable: the full fetch runs as before and every cell gets its readings")
    void metadataUnreadable_fullFetch() {
        forecastsFor(A, B);
        OpenMeteoAirQualityResponse first = airQuality();
        OpenMeteoAirQualityResponse second = airQuality();
        when(client.fetchAirQualityBatchResilient(argThat(points(A, B)), notNull()))
                .thenReturn(List.of(first, first), List.of(second, second));
        when(modelRuns.newestRunAvailableAt()).thenReturn(Optional.empty());
        BatchWeatherPrefetcher prefetcher = prefetcher();
        run(prefetcher, A, B);

        Map<String, WeatherExtractionResult> result = run(prefetcher, A, B);

        assertThat(result.get(key(A)).airQualityResponse()).isSameAs(second);
        assertThat(result.get(key(B)).airQualityResponse()).isSameAs(second);
    }

    @Test
    @DisplayName("nothing held: the publication times are not read")
    void nothingHeld_noMetadataRead() {
        oneCellResponds();

        cycles("2026-06-01T13:15:00Z");

        verify(modelRuns, never()).newestRunAvailableAt();
    }

    @Test
    @DisplayName("a reused response keeps the instant it was fetched, so a run published after that ends it")
    void reuseDoesNotRestamp() {
        oneCellResponds();
        when(modelRuns.newestRunAvailableAt()).thenReturn(
                Optional.of(Instant.parse("2026-06-01T11:36:00Z")),
                Optional.of(Instant.parse("2026-06-01T13:20:00Z")));

        cycles("2026-06-01T13:00:00Z", "2026-06-01T14:00:00Z", "2026-06-01T15:00:00Z");

        verify(client, times(2)).fetchAirQualityBatchResilient(argThat(points(A)), notNull());
    }

    @Test
    @DisplayName("a fetch is dated from before the call, not from when it returned")
    void fetchStampedBeforeTheCall() {
        newestRun("2026-06-01T10:00:00Z");
        when(client.fetchForecastBriefingBatch(argThat(points(A)), notNull())).thenAnswer(invocation -> {
            now = now.plusSeconds(120);
            return List.of(forecast());
        });
        when(client.fetchAirQualityBatchResilient(argThat(points(A)), notNull()))
                .thenReturn(List.of(airQuality()));
        BatchWeatherPrefetcher prefetcher = prefetcher();
        now = Instant.parse("2026-06-01T10:29:00Z");

        run(prefetcher, A);
        assertThat(now).isEqualTo(Instant.parse("2026-06-01T10:31:00Z"));
        run(prefetcher, A);

        verify(client, times(2)).fetchAirQualityBatchResilient(argThat(points(A)), notNull());
    }

    @Test
    @DisplayName("part held, part fetched: only the unheld cells are asked for, and each lands on its own cell")
    void partHeld_mergedByPosition() {
        newestRun("2026-06-01T11:36:00Z");
        OpenMeteoAirQualityResponse heldB = airQuality();
        OpenMeteoAirQualityResponse fetchedA = airQuality();
        OpenMeteoAirQualityResponse fetchedC = airQuality();
        forecastsFor(B);
        forecastsFor(A, B, C);
        when(client.fetchAirQualityBatchResilient(argThat(points(B)), notNull())).thenReturn(List.of(heldB));
        when(client.fetchAirQualityBatchResilient(argThat(points(A, C)), notNull()))
                .thenReturn(List.of(fetchedA, fetchedC));
        BatchWeatherPrefetcher prefetcher = prefetcher();
        run(prefetcher, B);

        Map<String, WeatherExtractionResult> result = run(prefetcher, A, B, C);

        assertThat(result.get(key(A)).airQualityResponse()).isSameAs(fetchedA);
        assertThat(result.get(key(B)).airQualityResponse()).isSameAs(heldB);
        assertThat(result.get(key(C)).airQualityResponse()).isSameAs(fetchedC);
    }

    @Test
    @DisplayName("a cell whose air quality failed is not held, so the next cycle asks for it alone")
    void failedCellNotStored() {
        newestRun("2026-06-01T11:36:00Z");
        OpenMeteoAirQualityResponse good = airQuality();
        OpenMeteoAirQualityResponse retried = airQuality();
        forecastsFor(A, B);
        when(client.fetchAirQualityBatchResilient(argThat(points(A, B)), notNull()))
                .thenReturn(Arrays.asList(good, null));
        when(client.fetchAirQualityBatchResilient(argThat(points(B)), notNull())).thenReturn(List.of(retried));
        BatchWeatherPrefetcher prefetcher = prefetcher();

        run(prefetcher, A, B);
        Map<String, WeatherExtractionResult> second = run(prefetcher, A, B);

        assertThat(second.get(key(A)).airQualityResponse()).isSameAs(good);
        assertThat(second.get(key(B)).airQualityResponse()).isSameAs(retried);
    }

    @Test
    @DisplayName("the air-quality call failing keeps the held cells, leaves the rest absent, and records one row")
    void callFailsWithSomeHeld() {
        newestRun("2026-06-01T11:36:00Z");
        OpenMeteoAirQualityResponse heldA = airQuality();
        forecastsFor(A);
        forecastsFor(A, B);
        when(client.fetchAirQualityBatchResilient(argThat(points(A)), notNull())).thenReturn(List.of(heldA));
        when(client.fetchAirQualityBatchResilient(argThat(points(B)), notNull()))
                .thenThrow(new IllegalStateException("AQ down"));
        BatchWeatherPrefetcher prefetcher = prefetcher();
        run(prefetcher, A);
        List<PrefetchCall> calls = new ArrayList<>();

        Map<String, WeatherExtractionResult> result = prefetcher.prefetchBatchWeather(candidates(A, B), calls::add);

        assertThat(result.get(key(A)).airQualityResponse()).isSameAs(heldA);
        assertThat(result.get(key(B)).airQualityResponse()).isNull();
        assertThat(calls).singleElement().satisfies(call -> {
            assertThat(call.service()).isEqualTo(ServiceName.OPEN_METEO_AIR_QUALITY);
            assertThat(call.coordsRequested()).isEqualTo(1);
        });
    }

    @Test
    @DisplayName("all held: no air-quality request is made and nothing is recorded")
    void allHeld_noCallNoRow() {
        newestRun("2026-06-01T11:36:00Z");
        oneCellResponds();
        BatchWeatherPrefetcher prefetcher = prefetcher();
        run(prefetcher, A);
        List<PrefetchCall> calls = new ArrayList<>();

        prefetcher.prefetchBatchWeather(candidates(A), calls::add);

        InOrder order = inOrder(client);
        order.verify(client).fetchForecastBriefingBatch(argThat(points(A)), notNull());
        order.verify(client).fetchAirQualityBatchResilient(argThat(points(A)), notNull());
        order.verify(client).logUsageToday();
        order.verify(client).fetchForecastBriefingBatch(argThat(points(A)), notNull());
        order.verify(client, never()).fetchAirQualityBatchResilient(argThat(points(A)), notNull());
        order.verify(client).logUsageToday();
        order.verifyNoMoreInteractions();
        assertThat(calls).isEmpty();
    }

    @Test
    @DisplayName("fetched at 23:50 and reused at 07:30: every slot to T+3 reads its own hour")
    void heldOverMidnight_readsTheRightHour() {
        OpenMeteoAirQualityResponse fiveDays = new OpenMeteoAirQualityResponse();
        OpenMeteoAirQualityResponse.Hourly hourly = new OpenMeteoAirQualityResponse.Hourly();
        List<String> times = new ArrayList<>();
        List<Double> dust = new ArrayList<>();
        LocalDateTime start = LocalDateTime.of(2026, 6, 1, 0, 0);
        for (int i = 0; i < 5 * 24; i++) {
            times.add(start.plusHours(i).toString());
            dust.add((double) i);
        }
        hourly.setTime(times);
        hourly.setDust(dust);
        fiveDays.setHourly(hourly);
        when(client.fetchAirQualityBatchResilient(argThat(points(A)), notNull())).thenReturn(List.of(fiveDays));
        when(client.fetchForecastBriefingBatch(argThat(points(A)), notNull()))
                .thenReturn(List.of(forecast()), List.of(hourAt("2026-06-02T03:00")),
                        List.of(hourAt("2026-06-05T21:00")));
        OpenMeteoService service = new OpenMeteoService(client, jobRunService);
        BatchWeatherPrefetcher prefetcher = new BatchWeatherPrefetcher(service, solarService, clock,
                new RecentForecastCache(), new RecentCloudCache(),
                new RecentAirQualityCache(clock, modelRuns));
        newestRun("2026-06-01T21:56:00Z");
        now = Instant.parse("2026-06-01T23:50:00Z");
        run(prefetcher, A);
        now = Instant.parse("2026-06-02T07:30:00Z");

        AtmosphericData today = read(service, run(prefetcher, A), LocalDateTime.of(2026, 6, 2, 3, 0));
        AtmosphericData dayThree = read(service, run(prefetcher, A), LocalDateTime.of(2026, 6, 5, 21, 0));

        assertThat(today.aerosol().dustUgm3()).isEqualByComparingTo("27");
        assertThat(dayThree.aerosol().dustUgm3()).isEqualByComparingTo("117");
        verify(client, times(1)).fetchAirQualityBatchResilient(argThat(points(A)), notNull());
    }

    private static AtmosphericData read(OpenMeteoService service, Map<String, WeatherExtractionResult> weather,
            LocalDateTime event) {
        ForecastRequest request = new ForecastRequest(A[0], A[1], "Loc", event.toLocalDate(), TargetType.SUNSET);
        return service.getAtmosphericDataFromCache(request, event, weather).atmosphericData();
    }

    private static OpenMeteoForecastResponse hourAt(String time) {
        OpenMeteoForecastResponse.Hourly h = new OpenMeteoForecastResponse.Hourly();
        h.setTime(List.of(time));
        h.setCloudCoverLow(List.of(10));
        h.setCloudCoverMid(List.of(50));
        h.setCloudCoverHigh(List.of(30));
        h.setVisibility(List.of(25000.0));
        h.setWindSpeed10m(List.of(4.0));
        h.setWindDirection10m(List.of(225));
        h.setPrecipitation(List.of(0.0));
        h.setRelativeHumidity2m(List.of(62));
        h.setWeatherCode(List.of(3));
        h.setShortwaveRadiation(List.of(180.0));
        h.setBoundaryLayerHeight(List.of(1200.0));
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(h);
        return response;
    }
}
