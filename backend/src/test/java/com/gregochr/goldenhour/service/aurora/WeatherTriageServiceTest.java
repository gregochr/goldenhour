package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.service.CloudScoringRules;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link WeatherTriageService} cloud-based location triage.
 */
@ExtendWith(MockitoExtension.class)
class WeatherTriageServiceTest {

    @Mock
    private OpenMeteoClient openMeteoClient;

    private WeatherTriageService service;

    /** Seven hours, 18:00 to 00:00, of a night that opened at dusk. */
    private static final Instant BASE = Instant.parse("2027-01-14T18:00:00Z");
    private static final TriagePeriod PERIOD = TriagePeriod.fromDusk(BASE, BASE.plusSeconds(7 * 3600));

    @BeforeEach
    void setUp() {
        // Construct with a real sampler wrapping the mocked client, so the existing
        // fetchCloudOnlyBatch stubs still drive the transect sampling.
        service = new WeatherTriageService(
                new com.gregochr.goldenhour.service.NorthwardTransectSampler(openMeteoClient));
    }

    // -------------------------------------------------------------------------
    // Fallback paths (HTTP error → default cloud = 75 = overcast → rejected)
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a candidate whose chunk failed (even after retry) is unsampled — not viable, not overcast")
    void triage_nullEntryInBatch_isUnsampled() {
        LocationEntity loc = buildLocation(11L, "Loc A", 55.0, -2.0, 2);

        when(openMeteoClient.fetchCloudOnlyBatch(any()))
                .thenReturn(java.util.Arrays.asList(null, null, null));

        WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

        assertThat(result.unsampled()).containsExactly(loc);
        assertThat(result.rejected()).isEmpty();
        assertThat(result.viable()).isEmpty();
        assertThat(result.cloudByLocation()).doesNotContainKey(loc);
        // first attempt plus exactly one bounded retry
        org.mockito.Mockito.verify(openMeteoClient, org.mockito.Mockito.times(2))
                .fetchCloudOnlyBatch(any());
    }

    @Test
    @DisplayName("a failed point recovered by the retry is measured normally")
    void triage_retryRecoversFailedPoints() {
        LocationEntity loc = buildLocation(12L, "Loc B", 55.0, -2.0, 2);
        OpenMeteoForecastResponse clear = buildCloudResponse(new int[]{10, 10, 10, 10, 10, 10, 10});
        when(openMeteoClient.fetchCloudOnlyBatch(any()))
                .thenReturn(java.util.Arrays.asList(null, null, null))
                .thenReturn(List.of(clear, clear, clear));

        WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

        assertThat(result.viable()).containsExactly(loc);
        assertThat(result.unsampled()).isEmpty();
    }

    @Test
    @DisplayName("triage leaves a location unsampled when the batch fetch throws")
    void triage_httpException_locationUnsampled() {
        when(openMeteoClient.fetchCloudOnlyBatch(any()))
                .thenThrow(new RuntimeException("timeout"));

        LocationEntity loc = buildLocation(1L, "Northumberland", 55.2, -2.0, 2);

        WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

        assertThat(result.viable()).isEmpty();
        assertThat(result.rejected()).isEmpty();
        assertThat(result.unsampled()).containsExactly(loc);
    }

    @Test
    @DisplayName("triage passes location when at least one hour has cloud < 75%")
    void triage_anyHourClear_locationIsViable() {
        int[] cloudValues = {80, 90, 20, 85, 80, 75, 80};
        stubBatchReturnsCloudData(cloudValues);

        LocationEntity loc = buildLocation(3L, "Cairngorms", 57.1, -3.8, 1);

        WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

        assertThat(result.viable()).containsExactly(loc);
        assertThat(result.rejected()).isEmpty();
    }

    @Test
    @DisplayName("triage rejects location when all hours have cloud >= 75%")
    void triage_allHoursOvercast_locationRejected() {
        int[] cloudValues = {80, 90, 75, 85, 80, 75, 80};
        stubBatchReturnsCloudData(cloudValues);

        LocationEntity loc = buildLocation(4L, "Skye", 57.5, -6.2, 2);

        WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

        assertThat(result.viable()).isEmpty();
        assertThat(result.rejected()).containsExactly(loc);
    }

    @Test
    @DisplayName("triage computes average cloud across transect and stores in cloudByLocation")
    void triage_storesAverageCloud() {
        int[] cloudValues = {20, 20, 20, 20, 20, 20, 20};
        stubBatchReturnsCloudData(cloudValues);

        LocationEntity loc = buildLocation(5L, "Kielder", 55.2, -2.6, 2);

        WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

        assertThat(result.cloudByLocation()).containsKey(loc);
        // low 20 + mid 20 + high 20 = 60 per hour; 3 transect points all identical → avg 60;
        // 7-hour average of 60 = 60
        assertThat(result.cloudByLocation().get(loc)).isEqualTo(60);
    }

    // -------------------------------------------------------------------------
    // Multiple locations
    // -------------------------------------------------------------------------
    // Note: stubBatchReturnsCloudData applies the same cloud data to all
    // grid points, so both locations always get the same triage result.
    // Per-location discrimination requires per-coordinate stubbing.

    @Test
    @DisplayName("triage handles two locations independently when both overcast")
    void triage_twoLocations_bothRejectedWhenOvercast() {
        int[] overcast = {80, 80, 80, 80, 80, 80, 80};
        stubBatchReturnsCloudData(overcast);

        LocationEntity locA = buildLocation(6L, "A", 55.0, -2.0, 2);
        LocationEntity locB = buildLocation(7L, "B", 57.0, -4.0, 2);

        WeatherTriageService.TriageResult result = service.triage(List.of(locA, locB), PERIOD);

        assertThat(result.viable()).isEmpty();
        assertThat(result.rejected()).containsExactlyInAnyOrder(locA, locB);
    }

    @Test
    @DisplayName("triage handles two locations independently when both clear")
    void triage_twoLocations_bothViableWhenClear() {
        int[] clear = {20, 20, 20, 20, 20, 20, 20};
        stubBatchReturnsCloudData(clear);

        LocationEntity locA = buildLocation(8L, "A", 55.0, -2.0, 2);
        LocationEntity locB = buildLocation(9L, "B", 57.0, -4.0, 2);

        WeatherTriageService.TriageResult result = service.triage(List.of(locA, locB), PERIOD);

        assertThat(result.viable()).containsExactlyInAnyOrder(locA, locB);
        assertThat(result.rejected()).isEmpty();
    }

    // -------------------------------------------------------------------------
    // Overcast threshold boundary (75%)
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("Overcast threshold boundary (75%)")
    class OvercastThresholdBoundaryTests {

        @Test
        @DisplayName("All hours at exactly 75% — rejected (threshold is strictly < 75)")
        void allHoursExactly75_rejected() {
            int[] allAt75 = {75, 75, 75, 75, 75, 75, 75};
            stubBatchReturnsCloudData(allAt75);

            LocationEntity loc = buildLocation(20L, "Boundary", 55.0, -2.0, 2);
            WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

            assertThat(result.rejected()).containsExactly(loc);
            assertThat(result.viable()).isEmpty();
        }

        @Test
        @DisplayName("One hour combined at 72% (24+24+24), rest at 78% — viable (one hour below threshold)")
        void oneHourAt74_viable() {
            // Stub sets all three layers to the same value; combined = 3×value.
            // 24 per layer → 72% combined (< 75, viable); 26 per layer → 78% (≥ 75, overcast).
            int[] oneBelow = {26, 26, 24, 26, 26, 26, 26};
            stubBatchReturnsCloudData(oneBelow);

            LocationEntity loc = buildLocation(21L, "JustViable", 55.0, -2.0, 2);
            WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

            assertThat(result.viable()).containsExactly(loc);
            assertThat(result.rejected()).isEmpty();
        }

        @Test
        @DisplayName("All hours combined at 72% (24+24+24) — viable (all below threshold)")
        void allHoursAt74_viable() {
            // 24 per layer × 3 layers = 72% combined, which is < 75 → viable
            int[] allAt24 = {24, 24, 24, 24, 24, 24, 24};
            stubBatchReturnsCloudData(allAt24);

            LocationEntity loc = buildLocation(22L, "AllJustBelow", 55.0, -2.0, 2);
            WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

            assertThat(result.viable()).containsExactly(loc);
        }

        @Test
        @DisplayName("All hours at 100% — rejected")
        void allHoursAt100_rejected() {
            // low 100 + mid 100 + high 100 = 300, capped at 100 per hour
            int[] allAt100 = {100, 100, 100, 100, 100, 100, 100};
            stubBatchReturnsCloudData(allAt100);

            LocationEntity loc = buildLocation(23L, "TotalOvercast", 55.0, -2.0, 2);
            WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

            assertThat(result.rejected()).containsExactly(loc);
        }

        @Test
        @DisplayName("All hours at 0% — viable with cloud average of 0")
        void allHoursAt0_viable() {
            int[] allClear = {0, 0, 0, 0, 0, 0, 0};
            stubBatchReturnsCloudData(allClear);

            LocationEntity loc = buildLocation(24L, "PerfectlyClear", 55.0, -2.0, 2);
            WeatherTriageService.TriageResult result = service.triage(List.of(loc), PERIOD);

            assertThat(result.viable()).containsExactly(loc);
            assertThat(result.cloudByLocation().get(loc)).isEqualTo(0);
        }
    }

    @Test
    @DisplayName("OVERCAST_PERCENT constant is 75")
    void defaultCloud_matchesThreshold() {
        assertThat(CloudScoringRules.OVERCAST_PERCENT).isEqualTo(75);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private LocationEntity buildLocation(long id, String name, double lat, double lon, int bortle) {
        return LocationEntity.builder()
                .id(id).name(name).lat(lat).lon(lon).bortleClass(bortle).build();
    }

    /**
     * Stubs the batch fetch to return an OpenMeteoForecastResponse with the given
     * cloud cover values for every grid point requested.
     */
    private void stubBatchReturnsCloudData(int[] cloudValues) {
        when(openMeteoClient.fetchCloudOnlyBatch(any())).thenAnswer(inv -> {
            List<double[]> coords = inv.getArgument(0);
            List<OpenMeteoForecastResponse> responses = new ArrayList<>();
            for (int i = 0; i < coords.size(); i++) {
                responses.add(buildCloudResponse(cloudValues));
            }
            return responses;
        });
    }

    private OpenMeteoForecastResponse buildCloudResponse(int[] cloudValues) {
        OpenMeteoForecastResponse resp = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();

        List<String> times = buildHourlyTimeStrings(cloudValues.length);
        List<Integer> lowCloud = new ArrayList<>();
        for (int v : cloudValues) {
            lowCloud.add(v);
        }

        hourly.setTime(times);
        hourly.setCloudCoverLow(lowCloud);
        hourly.setCloudCoverMid(lowCloud);
        hourly.setCloudCoverHigh(lowCloud);
        resp.setHourly(hourly);
        return resp;
    }

    @Test
    @DisplayName("triage with empty candidate list returns empty result without calling API")
    void triage_emptyList_returnsEmptyResult() {
        WeatherTriageService.TriageResult result = service.triage(List.of(), PERIOD);

        assertThat(result.viable()).isEmpty();
        assertThat(result.rejected()).isEmpty();
        assertThat(result.cloudByLocation()).isEmpty();
        org.mockito.Mockito.verify(openMeteoClient, org.mockito.Mockito.never())
                .fetchCloudOnlyBatch(any());
    }

    @Test
    @DisplayName("triage calls fetchCloudOnlyBatch exactly once, not individual fetchCloudOnly")
    void triage_usesBatchNotIndividual() {
        stubBatchReturnsCloudData(new int[]{20, 20, 20, 20, 20, 20, 20});
        LocationEntity loc = buildLocation(10L, "TestLoc", 55.0, -2.0, 2);

        service.triage(List.of(loc), PERIOD);

        org.mockito.Mockito.verify(openMeteoClient).fetchCloudOnlyBatch(any());
    }

    private List<String> buildHourlyTimeStrings(int count) {
        DateTimeFormatter fmt = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm");
        ZonedDateTime base = BASE.atZone(ZoneOffset.UTC);
        List<String> times = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            times.add(base.plusHours(i).format(fmt));
        }
        return times;
    }
}
