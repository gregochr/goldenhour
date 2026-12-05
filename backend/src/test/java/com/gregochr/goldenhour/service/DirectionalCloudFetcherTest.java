package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/** The branches of {@link DirectionalCloudFetcher} the service-level tests do not reach. */
class DirectionalCloudFetcherTest {

    private static final long JOB_RUN_ID = 5L;
    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 6, 21, 20, 0);
    private static final LocalDateTime NOW = LocalDateTime.of(2026, 6, 21, 19, 0);

    private OpenMeteoClient client;
    private JobRunService jobRunService;
    private DirectionalCloudFetcher fetcher;
    private final JobRunEntity jobRun = JobRunEntity.builder().id(JOB_RUN_ID).runType(RunType.BRIEFING).build();

    @BeforeEach
    void setUp() {
        client = mock(OpenMeteoClient.class);
        jobRunService = mock(JobRunService.class);
        fetcher = new DirectionalCloudFetcher(client, jobRunService);
    }

    @Test
    @DisplayName("a null pressure-level answer is logged as an empty response and leaves every level null")
    void nullPressureAnswer_loggedAsEmpty() {
        when(client.fetchCloudOnlyBatch(anyList())).thenReturn(List.of(cloud(), cloud(), cloud(), cloud(), cloud()));
        when(client.fetchPressureLevelCloudBatch(anyList())).thenReturn(null);

        DirectionalCloudData result = fetcher.fetchDirectional(55.0, -1.5, 270, EVENT, TargetType.SUNSET, jobRun);

        assertThat(result.farSolarCloud850hPa()).isNull();
        assertThat(result.farSolarCloud200hPa()).isNull();
        ArgumentCaptor<HttpExchange> levelCall = ArgumentCaptor.forClass(HttpExchange.class);
        verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                levelCall.capture(), eq(CallOutcome.failed("empty pressure-level response")));
        assertThat(levelCall.getValue().requestUrl()).isEqualTo("pressure-level-cloud(1)");
        assertThat(levelCall.getValue().statusCode()).isEqualTo(200);
    }

    @Test
    @DisplayName("a cone with no readable slot gives no approach data, after its one call row")
    void coneWithoutSlots_returnsNull() {
        when(client.fetchCloudOnlyBatch(anyList())).thenReturn(List.of(empty(), empty(), empty()));

        CloudApproachData result = fetcher.fetchApproach(query(0.0), jobRun);

        assertThat(result).isNull();
        verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                org.mockito.ArgumentMatchers.argThat(x -> "cloud-approach-batch(3)".equals(x.requestUrl())
                        && x.statusCode() == 200), eq(CallOutcome.ok()));
        verifyNoMoreInteractions(jobRunService);
    }

    @Test
    @DisplayName("a wind too weak to reach the minimum upwind distance asks for the cone points only")
    void weakWind_noUpwindPoint() {
        when(client.fetchCloudOnlyBatch(anyList())).thenReturn(List.of(cloud(), cloud(), cloud()));

        CloudApproachData result = fetcher.fetchApproach(query(0.001), jobRun);

        assertThat(result).isNotNull();
        assertThat(result.upwindSample()).isNull();
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<double[]>> coords = ArgumentCaptor.forClass(List.class);
        verify(client).fetchCloudOnlyBatch(coords.capture());
        assertThat(coords.getValue()).hasSize(3);
    }

    @Test
    @DisplayName("an upwind point whose response never came back leaves the upwind sample null")
    void upwindResponseMissing_noSample() {
        when(client.fetchCloudOnlyBatch(anyList())).thenReturn(List.of(cloud(), cloud(), cloud()));

        CloudApproachData result = fetcher.fetchApproach(query(5.0), jobRun);

        assertThat(result).isNotNull();
        assertThat(result.upwindSample()).isNull();
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<double[]>> coords = ArgumentCaptor.forClass(List.class);
        verify(client).fetchCloudOnlyBatch(coords.capture());
        assertThat(coords.getValue()).hasSize(4);
    }

    private static DirectionalCloudFetcher.ApproachQuery query(double windSpeedMs) {
        return new DirectionalCloudFetcher.ApproachQuery(55.0, -1.5, 270, EVENT, NOW, TargetType.SUNSET, 225,
                windSpeedMs);
    }

    private static OpenMeteoForecastResponse cloud() {
        return build(List.of(10, 15), List.of(20, 25), List.of(30, 35));
    }

    private static OpenMeteoForecastResponse empty() {
        return build(new ArrayList<>(), new ArrayList<>(), new ArrayList<>());
    }

    private static OpenMeteoForecastResponse build(List<Integer> low, List<Integer> mid, List<Integer> high) {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(List.of("2026-06-21T19:00", "2026-06-21T20:00"));
        hourly.setCloudCoverLow(low);
        hourly.setCloudCoverMid(mid);
        hourly.setCloudCoverHigh(high);
        response.setHourly(hourly);
        return response;
    }
}
