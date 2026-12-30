package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.ForecastRequest;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.OpenMeteoAirQualityResponse;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.web.client.RestClientResponseException;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.notNull;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins the order and the exact arguments of the calls {@link OpenMeteoService} makes on its client, its job-run
 * recorder and the sinks it is handed. A refactor of the fetch methods into steps must leave every one of these
 * sequences untouched; each test names the sequence it holds. Callback arguments are matched with
 * {@code notNull()} and the captured callback is then exercised; coordinate lists are matched by value.
 */
class OpenMeteoServiceStepOrderTest {

    private static final long JOB_RUN_ID = 7L;
    private static final String FORECAST_URL = "https://api.open-meteo.com/v1/forecast?latitude=55.0"
            + "&longitude=-1.5&hourly=" + OpenMeteoClient.FORECAST_PARAMS + "&wind_speed_unit=ms&timezone=UTC";
    private static final String AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality"
            + "?latitude=55.0&longitude=-1.5&hourly=" + OpenMeteoClient.AIR_QUALITY_PARAMS + "&timezone=UTC";
    private static final String DIRECTIONAL_LABEL = "directional-cloud-batch(5)";
    private static final String LEVELS_LABEL = "pressure-level-cloud(1)";
    private static final LocalDateTime EVENT = LocalDateTime.of(2026, 6, 21, 20, 0);
    private static final List<String> TIMES = List.of("2026-06-21T19:00", "2026-06-21T20:00");

    private OpenMeteoClient client;
    private JobRunService jobRunService;
    private OpenMeteoService service;
    private final JobRunEntity jobRun = JobRunEntity.builder().id(JOB_RUN_ID).runType(RunType.BRIEFING).build();
    private final ForecastRequest request = new ForecastRequest(
            55.0, -1.5, "Test", LocalDate.of(2026, 6, 21), TargetType.SUNSET);

    @BeforeEach
    void setUp() {
        client = mock(OpenMeteoClient.class);
        jobRunService = mock(JobRunService.class);
        service = new OpenMeteoService(client, jobRunService);
    }

    // ---------------------------------------------------------------- the single-location fetch

    @Test
    @DisplayName("getAtmosphericDataWithResponse: forecast, air quality, then one forecast row and one air-quality row")
    void getAtmosphericDataWithResponse_successSequence() {
        OpenMeteoForecastResponse forecast = fullForecast();
        when(client.fetchForecast(55.0, -1.5)).thenReturn(forecast);
        when(client.fetchAirQuality(55.0, -1.5)).thenReturn(airQuality());

        WeatherExtractionResult result = service.getAtmosphericDataWithResponse(request, EVENT, jobRun);

        assertThat(result.forecastResponse()).isSameAs(forecast);
        assertThat(result.atmosphericData().locationName()).isEqualTo("Test");
        InOrder order = inOrder(client, jobRunService);
        order.verify(client).fetchForecast(55.0, -1.5);
        order.verify(client).fetchAirQuality(55.0, -1.5);
        ArgumentCaptor<HttpExchange> forecastCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                forecastCall.capture(), eq(CallOutcome.ok()));
        ArgumentCaptor<HttpExchange> airCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_AIR_QUALITY),
                airCall.capture(), eq(CallOutcome.ok()));
        verifyNoMoreInteractions(client, jobRunService);
        assertExchange(forecastCall.getValue(), FORECAST_URL, 200);
        assertExchange(airCall.getValue(), AIR_QUALITY_URL, 200);
        assertThat(airCall.getValue().durationMs()).isEqualTo(forecastCall.getValue().durationMs());
    }

    @Test
    @DisplayName("getAtmosphericData: no job run, no row, and the same two client calls")
    void getAtmosphericData_noJobRun_noRows() {
        when(client.fetchForecast(55.0, -1.5)).thenReturn(fullForecast());
        when(client.fetchAirQuality(55.0, -1.5)).thenReturn(airQuality());

        service.getAtmosphericData(request, EVENT);

        InOrder order = inOrder(client);
        order.verify(client).fetchForecast(55.0, -1.5);
        order.verify(client).fetchAirQuality(55.0, -1.5);
        verifyNoMoreInteractions(client, jobRunService);
    }

    @Test
    @DisplayName("getAtmosphericDataWithResponse: an air-quality failure logs the forecast row ok and its own "
            + "row failed")
    void getAtmosphericDataWithResponse_airQualityFailureSequence() {
        RestClientResponseException failure = new RestClientResponseException(
                "air quality down", 503, "Service Unavailable", null, null, null);
        OpenMeteoForecastResponse forecast = fullForecast();
        when(client.fetchForecast(55.0, -1.5)).thenReturn(forecast);
        when(client.fetchAirQuality(55.0, -1.5)).thenThrow(failure);

        WeatherExtractionResult result = service.getAtmosphericDataWithResponse(request, EVENT, jobRun);

        assertThat(result.forecastResponse()).isSameAs(forecast);
        assertThat(result.atmosphericData().aerosol().aerosolOpticalDepth()).isNull();
        InOrder order = inOrder(client, jobRunService);
        order.verify(client).fetchForecast(55.0, -1.5);
        order.verify(client).fetchAirQuality(55.0, -1.5);
        ArgumentCaptor<HttpExchange> forecastCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                forecastCall.capture(), eq(CallOutcome.ok()));
        ArgumentCaptor<HttpExchange> airCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_AIR_QUALITY),
                airCall.capture(), eq(CallOutcome.failed("air quality down")));
        verifyNoMoreInteractions(client, jobRunService);
        assertExchange(forecastCall.getValue(), FORECAST_URL, 200);
        assertExchange(airCall.getValue(), AIR_QUALITY_URL, 503);
    }

    @Test
    @DisplayName("getAtmosphericDataWithResponse: a failure with no message logs the exception's simple name")
    void getAtmosphericDataWithResponse_failureWithoutMessage() {
        IllegalStateException failure = new IllegalStateException();
        when(client.fetchForecast(55.0, -1.5)).thenThrow(failure);

        assertThatThrownBy(() -> service.getAtmosphericDataWithResponse(request, EVENT, jobRun))
                .isSameAs(failure);

        InOrder order = inOrder(client, jobRunService);
        order.verify(client).fetchForecast(55.0, -1.5);
        ArgumentCaptor<HttpExchange> forecastCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                forecastCall.capture(), eq(CallOutcome.failed("IllegalStateException")));
        ArgumentCaptor<HttpExchange> airCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_AIR_QUALITY),
                airCall.capture(), eq(CallOutcome.failed("IllegalStateException")));
        verifyNoMoreInteractions(client, jobRunService);
        assertExchange(forecastCall.getValue(), FORECAST_URL, null);
        assertExchange(airCall.getValue(), AIR_QUALITY_URL, null);
    }

    @Test
    @DisplayName("getHourlyAtmosphericData: forecast, air quality, then both rows, one slot per hour")
    void getHourlyAtmosphericData_successSequence() {
        when(client.fetchForecast(55.0, -1.5)).thenReturn(fullForecast());
        when(client.fetchAirQuality(55.0, -1.5)).thenReturn(airQuality());

        List<AtmosphericData> slots = service.getHourlyAtmosphericData(request,
                LocalDateTime.of(2026, 6, 21, 19, 30), LocalDateTime.of(2026, 6, 21, 20, 10), jobRun);

        assertThat(slots).hasSize(2);
        InOrder order = inOrder(client, jobRunService);
        order.verify(client).fetchForecast(55.0, -1.5);
        order.verify(client).fetchAirQuality(55.0, -1.5);
        ArgumentCaptor<HttpExchange> forecastCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                forecastCall.capture(), eq(CallOutcome.ok()));
        ArgumentCaptor<HttpExchange> airCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_AIR_QUALITY),
                airCall.capture(), eq(CallOutcome.ok()));
        verifyNoMoreInteractions(client, jobRunService);
        assertExchange(forecastCall.getValue(), FORECAST_URL, 200);
        assertExchange(airCall.getValue(), AIR_QUALITY_URL, 200);
    }

    @Test
    @DisplayName("getHourlyAtmosphericData: a failure logs both rows failed with the status and rethrows")
    void getHourlyAtmosphericData_failureSequence() {
        RestClientResponseException failure = new RestClientResponseException(
                "forecast down", 500, "Server Error", null, null, null);
        when(client.fetchForecast(55.0, -1.5)).thenThrow(failure);

        assertThatThrownBy(() -> service.getHourlyAtmosphericData(request, EVENT, EVENT, jobRun))
                .isSameAs(failure);

        InOrder order = inOrder(client, jobRunService);
        order.verify(client).fetchForecast(55.0, -1.5);
        ArgumentCaptor<HttpExchange> forecastCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                forecastCall.capture(), eq(CallOutcome.failed("forecast down")));
        ArgumentCaptor<HttpExchange> airCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_AIR_QUALITY),
                airCall.capture(), eq(CallOutcome.failed("forecast down")));
        verifyNoMoreInteractions(client, jobRunService);
        assertExchange(forecastCall.getValue(), FORECAST_URL, 500);
        assertExchange(airCall.getValue(), AIR_QUALITY_URL, 500);
    }

    // ---------------------------------------------------------------- the resilient weather pre-fetch

    @Test
    @DisplayName("prefetchWeatherBatchResilient: forecast chunks, air-quality chunks, usage log, one sink")
    @SuppressWarnings("unchecked")
    void prefetchWeatherBatchResilient_successSequence() {
        List<double[]> coords = List.of(new double[]{55.0, -1.5}, new double[]{54.0, -2.0});
        OpenMeteoForecastResponse first = fullForecast();
        OpenMeteoAirQualityResponse firstAir = airQuality();
        List<OpenMeteoForecastResponse> forecasts = new ArrayList<>();
        forecasts.add(first);
        forecasts.add(null);
        List<OpenMeteoAirQualityResponse> airQualities = new ArrayList<>();
        airQualities.add(firstAir);
        airQualities.add(null);
        when(client.fetchForecastBriefingBatch(eq(coords),
                notNull())).thenReturn(forecasts);
        when(client.fetchAirQualityBatchResilient(eq(coords),
                notNull())).thenReturn(airQualities);
        Consumer<PrefetchCall> sink = mock(Consumer.class);

        Map<String, WeatherExtractionResult> cache = service.prefetchWeatherBatchResilient(coords, Map.of(), sink);

        assertThat(cache).containsOnlyKeys("55.0,-1.5");
        assertThat(cache.get("55.0,-1.5").forecastResponse()).isSameAs(first);
        assertThat(cache.get("55.0,-1.5").airQualityResponse()).isSameAs(firstAir);
        ArgumentCaptor<Consumer<PrefetchCall>> forecastSink = ArgumentCaptor.forClass(Consumer.class);
        ArgumentCaptor<Consumer<PrefetchCall>> airSink = ArgumentCaptor.forClass(Consumer.class);
        InOrder order = inOrder(client);
        order.verify(client).fetchForecastBriefingBatch(eq(coords), forecastSink.capture());
        order.verify(client).fetchAirQualityBatchResilient(eq(coords), airSink.capture());
        order.verify(client).logUsageToday();
        verifyNoMoreInteractions(client);
        assertThat(airSink.getValue()).isSameAs(forecastSink.getValue());
        PrefetchCall reported = chunkCall();
        forecastSink.getValue().accept(reported);
        org.mockito.Mockito.verify(sink).accept(reported);
        verifyNoMoreInteractions(sink);
    }

    @Test
    @DisplayName("prefetchWeatherBatchResilient: an empty list makes no call at all")
    void prefetchWeatherBatchResilient_emptyMakesNoCall() {
        List<PrefetchCall> calls = new ArrayList<>();

        assertThat(service.prefetchWeatherBatchResilient(List.of(), Map.of(), calls::add)).isEmpty();

        assertThat(calls).isEmpty();
        verifyNoMoreInteractions(client, jobRunService);
    }

    @Test
    @DisplayName("prefetchWeatherBatchResilient: a forecast failure reports one call-level row and stops there")
    @SuppressWarnings("unchecked")
    void prefetchWeatherBatchResilient_forecastFailureSequence() {
        List<double[]> coords = List.of(new double[]{55.0, -1.5}, new double[]{54.0, -2.0});
        RestClientResponseException failure = new RestClientResponseException(
                "open breaker", 503, "Service Unavailable", null, null, null);
        when(client.fetchForecastBriefingBatch(eq(coords),
                notNull())).thenThrow(failure);
        List<PrefetchCall> calls = new ArrayList<>();

        assertThat(service.prefetchWeatherBatchResilient(coords, Map.of(), calls::add)).isEmpty();

        ArgumentCaptor<Consumer<PrefetchCall>> forecastSink = ArgumentCaptor.forClass(Consumer.class);
        InOrder order = inOrder(client);
        order.verify(client).fetchForecastBriefingBatch(eq(coords), forecastSink.capture());
        verifyNoMoreInteractions(client, jobRunService);
        assertThat(calls).hasSize(1);
        assertCallLevelRow(calls.get(0), ServiceName.OPEN_METEO_FORECAST, "batch-prefetch forecast", 2,
                503, "open breaker");
        PrefetchCall chunk = chunkCall();
        forecastSink.getValue().accept(chunk);
        assertThat(calls).hasSize(2);
        assertThat(calls.get(1)).isSameAs(chunk);
    }

    @Test
    @DisplayName("prefetchWeatherBatchResilient: an air-quality failure reports one 429 row, still logs usage")
    @SuppressWarnings("unchecked")
    void prefetchWeatherBatchResilient_airQualityFailureSequence() {
        List<double[]> coords = List.of(new double[]{55.0, -1.5}, new double[]{54.0, -2.0});
        OpenMeteoForecastResponse first = fullForecast();
        OpenMeteoForecastResponse second = fullForecast();
        when(client.fetchForecastBriefingBatch(eq(coords),
                notNull())).thenReturn(List.of(first, second));
        when(client.fetchAirQualityBatchResilient(eq(coords),
                notNull()))
                .thenThrow(new IllegalStateException("limit 429 reached"));
        List<PrefetchCall> calls = new ArrayList<>();

        Map<String, WeatherExtractionResult> cache = service.prefetchWeatherBatchResilient(coords, Map.of(),
                calls::add);

        assertThat(cache).containsOnlyKeys("55.0,-1.5", "54.0,-2.0");
        assertThat(cache.get("54.0,-2.0").forecastResponse()).isSameAs(second);
        assertThat(cache.get("54.0,-2.0").airQualityResponse()).isNull();
        ArgumentCaptor<Consumer<PrefetchCall>> forecastSink = ArgumentCaptor.forClass(Consumer.class);
        ArgumentCaptor<Consumer<PrefetchCall>> airSink = ArgumentCaptor.forClass(Consumer.class);
        InOrder order = inOrder(client);
        order.verify(client).fetchForecastBriefingBatch(eq(coords), forecastSink.capture());
        order.verify(client).fetchAirQualityBatchResilient(eq(coords), airSink.capture());
        order.verify(client).logUsageToday();
        verifyNoMoreInteractions(client, jobRunService);
        assertThat(calls).hasSize(1);
        assertCallLevelRow(calls.get(0), ServiceName.OPEN_METEO_AIR_QUALITY, "batch-prefetch air-quality", 2,
                429, "limit 429 reached");
        assertThat(airSink.getValue()).isSameAs(forecastSink.getValue());
        PrefetchCall chunk = chunkCall();
        airSink.getValue().accept(chunk);
        assertThat(calls).hasSize(2);
        assertThat(calls.get(1)).isSameAs(chunk);
    }

    // ---------------------------------------------------------------- the cloud pre-fetch

    @Test
    @DisplayName("prefetchCloudBatch: deduped cloud call, its row, deduped pressure call, its row, in that order")
    @SuppressWarnings("unchecked")
    void prefetchCloudBatch_successSequence() {
        double[] a = {54.0, -1.0};
        double[] b = {55.0, -2.0};
        double[] farA = {56.0, -3.0};
        double[] farB = {57.0, -4.0};
        List<double[]> all = List.of(a, b, new double[]{54.0, -1.0});
        List<double[]> far = List.of(farA, farB, new double[]{56.0, -3.0});
        when(client.fetchCloudOnlyBatch(List.of(a, b))).thenReturn(List.of(cloudOnly(), cloudOnly()));
        when(client.fetchPressureLevelCloudBatch(List.of(farA, farB)))
                .thenReturn(List.of(cloudOnly(), cloudOnly()));
        Consumer<PrefetchCall> sink = mock(Consumer.class);

        CloudPointCache cache = service.prefetchCloudBatch(all, far, sink);

        assertThat(cache.get(a[0], a[1])).isNotNull();
        InOrder order = inOrder(client, sink);
        order.verify(client).fetchCloudOnlyBatch(List.of(a, b));
        ArgumentCaptor<PrefetchCall> cloudRow = ArgumentCaptor.forClass(PrefetchCall.class);
        order.verify(sink).accept(cloudRow.capture());
        order.verify(client).fetchPressureLevelCloudBatch(List.of(farA, farB));
        ArgumentCaptor<PrefetchCall> levelRow = ArgumentCaptor.forClass(PrefetchCall.class);
        order.verify(sink).accept(levelRow.capture());
        verifyNoMoreInteractions(client, sink);
        assertRow(cloudRow.getValue(), "batch-prefetch cloud points (2)", 2, 2, 200, true, null);
        assertRow(levelRow.getValue(), "batch-prefetch pressure levels (2)", 2, 2, 200, true, null);
    }

    @Test
    @DisplayName("prefetchCloudBatch: a partial answer reports the shortfall and still asks for pressure levels")
    @SuppressWarnings("unchecked")
    void prefetchCloudBatch_partialSequence() {
        double[] a = {54.0, -1.0};
        double[] b = {55.0, -2.0};
        double[] far = {56.0, -3.0};
        List<OpenMeteoForecastResponse> partial = new ArrayList<>();
        partial.add(cloudOnly());
        partial.add(null);
        List<OpenMeteoForecastResponse> noLevels = new ArrayList<>();
        noLevels.add(null);
        when(client.fetchCloudOnlyBatch(List.of(a, b))).thenReturn(partial);
        when(client.fetchPressureLevelCloudBatch(List.of(far))).thenReturn(noLevels);
        Consumer<PrefetchCall> sink = mock(Consumer.class);

        service.prefetchCloudBatch(List.of(a, b), List.of(far), sink);

        InOrder order = inOrder(client, sink);
        order.verify(client).fetchCloudOnlyBatch(List.of(a, b));
        ArgumentCaptor<PrefetchCall> cloudRow = ArgumentCaptor.forClass(PrefetchCall.class);
        order.verify(sink).accept(cloudRow.capture());
        order.verify(client).fetchPressureLevelCloudBatch(List.of(far));
        ArgumentCaptor<PrefetchCall> levelRow = ArgumentCaptor.forClass(PrefetchCall.class);
        order.verify(sink).accept(levelRow.capture());
        verifyNoMoreInteractions(client, sink);
        assertRow(cloudRow.getValue(), "batch-prefetch cloud points (2)", 2, 1, null, false,
                "cloud: 1/2 points returned");
        assertRow(levelRow.getValue(), "batch-prefetch pressure levels (1)", 1, 0, null, false,
                "pressure levels: 0/1 cells returned");
    }

    @Test
    @DisplayName("prefetchCloudBatch: a cloud failure reports one failed row and makes no pressure call")
    @SuppressWarnings("unchecked")
    void prefetchCloudBatch_cloudFailureSequence() {
        double[] a = {54.0, -1.0};
        double[] far = {56.0, -3.0};
        when(client.fetchCloudOnlyBatch(List.of(a))).thenThrow(new IllegalStateException("HTTP 429 slow down"));
        Consumer<PrefetchCall> sink = mock(Consumer.class);

        CloudPointCache cache = service.prefetchCloudBatch(List.of(a), List.of(far), sink);

        assertThat(cache.get(a[0], a[1])).isNull();
        InOrder order = inOrder(client, sink);
        order.verify(client).fetchCloudOnlyBatch(List.of(a));
        ArgumentCaptor<PrefetchCall> row = ArgumentCaptor.forClass(PrefetchCall.class);
        order.verify(sink).accept(row.capture());
        verifyNoMoreInteractions(client, sink);
        assertRow(row.getValue(), "batch-prefetch cloud points (1)", 1, 0, 429, false, "HTTP 429 slow down");
    }

    @Test
    @DisplayName("prefetchCloudBatch: a pressure failure reports a failed row that keeps the cloud cache")
    @SuppressWarnings("unchecked")
    void prefetchCloudBatch_pressureFailureSequence() {
        double[] a = {54.0, -1.0};
        double[] far = {56.0, -3.0};
        when(client.fetchCloudOnlyBatch(List.of(a))).thenReturn(List.of(cloudOnly()));
        when(client.fetchPressureLevelCloudBatch(List.of(far))).thenThrow(new IllegalStateException());
        Consumer<PrefetchCall> sink = mock(Consumer.class);

        CloudPointCache cache = service.prefetchCloudBatch(List.of(a), List.of(far), sink);

        assertThat(cache.get(a[0], a[1])).isNotNull();
        InOrder order = inOrder(client, sink);
        order.verify(client).fetchCloudOnlyBatch(List.of(a));
        ArgumentCaptor<PrefetchCall> cloudRow = ArgumentCaptor.forClass(PrefetchCall.class);
        order.verify(sink).accept(cloudRow.capture());
        order.verify(client).fetchPressureLevelCloudBatch(List.of(far));
        ArgumentCaptor<PrefetchCall> levelRow = ArgumentCaptor.forClass(PrefetchCall.class);
        order.verify(sink).accept(levelRow.capture());
        verifyNoMoreInteractions(client, sink);
        assertRow(cloudRow.getValue(), "batch-prefetch cloud points (1)", 1, 1, 200, true, null);
        assertRow(levelRow.getValue(), "batch-prefetch pressure levels (1)", 1, 0, null, false,
                "IllegalStateException");
    }

    @Test
    @DisplayName("prefetchCloudBatch: a null sink is tolerated and an empty input makes no call")
    void prefetchCloudBatch_nullSinkAndEmpty() {
        double[] a = {54.0, -1.0};
        when(client.fetchCloudOnlyBatch(List.of(a))).thenReturn(List.of(cloudOnly()));

        assertThat(service.prefetchCloudBatch(List.of(a), null).get(a[0], a[1])).isNotNull();
        assertThat(service.prefetchCloudBatch(List.of(), List.of(), null).get(a[0], a[1])).isNull();

        InOrder order = inOrder(client);
        order.verify(client).fetchCloudOnlyBatch(List.of(a));
        verifyNoMoreInteractions(client, jobRunService);
    }

    // ---------------------------------------------------------------- the directional cloud fetch

    @Test
    @DisplayName("fetchDirectionalCloudData: cloud batch, its row, the far pressure call, its row")
    void fetchDirectionalCloudData_successSequence() {
        List<double[]> points = directionalPoints();
        when(client.fetchCloudOnlyBatch(argThat(sameCoords(points))))
                .thenReturn(List.of(cloudOnly(), cloudOnly(), cloudOnly(), cloudOnly(), cloudOnly()));
        when(client.fetchPressureLevelCloudBatch(argThat(sameCoords(farPoint()))))
                .thenReturn(List.of(pressureLevels()));

        DirectionalCloudData result = service.fetchDirectionalCloudData(55.0, -1.5, 270, EVENT,
                TargetType.SUNSET, jobRun);

        assertThat(result).isNotNull();
        assertThat(result.farSolarCloud850hPa()).isEqualTo(81);
        assertThat(result.farSolarCloud200hPa()).isEqualTo(11);
        InOrder order = inOrder(client, jobRunService);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<double[]>> cloudCoords = ArgumentCaptor.forClass(List.class);
        order.verify(client).fetchCloudOnlyBatch(cloudCoords.capture());
        ArgumentCaptor<HttpExchange> cloudCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                cloudCall.capture(), eq(CallOutcome.ok()));
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<double[]>> levelCoords = ArgumentCaptor.forClass(List.class);
        order.verify(client).fetchPressureLevelCloudBatch(levelCoords.capture());
        ArgumentCaptor<HttpExchange> levelCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                levelCall.capture(), eq(CallOutcome.ok()));
        verifyNoMoreInteractions(client, jobRunService);
        assertThat(cloudCoords.getValue()).hasSize(5);
        for (int i = 0; i < 5; i++) {
            assertThat(cloudCoords.getValue().get(i)).containsExactly(points.get(i));
        }
        assertThat(levelCoords.getValue()).hasSize(1);
        assertThat(levelCoords.getValue().get(0)).containsExactly(
                points.get(DirectionalSamplingGeometry.FAR_SOLAR_POINT_INDEX));
        assertExchange(cloudCall.getValue(), DIRECTIONAL_LABEL, 200);
        assertExchange(levelCall.getValue(), LEVELS_LABEL, 200);
    }

    @Test
    @DisplayName("fetchDirectionalCloudData: an empty pressure answer is logged failed after the cloud row")
    void fetchDirectionalCloudData_emptyPressureAnswer() {
        when(client.fetchCloudOnlyBatch(argThat(sameCoords(directionalPoints()))))
                .thenReturn(List.of(cloudOnly(), cloudOnly(), cloudOnly(), cloudOnly(), cloudOnly()));
        when(client.fetchPressureLevelCloudBatch(argThat(sameCoords(farPoint())))).thenReturn(List.of());

        DirectionalCloudData result = service.fetchDirectionalCloudData(55.0, -1.5, 270, EVENT,
                TargetType.SUNSET, jobRun);

        assertThat(result.farSolarCloud850hPa()).isNull();
        InOrder order = inOrder(client, jobRunService);
        order.verify(client).fetchCloudOnlyBatch(argThat(sameCoords(directionalPoints())));
        ArgumentCaptor<HttpExchange> cloudCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                cloudCall.capture(), eq(CallOutcome.ok()));
        order.verify(client).fetchPressureLevelCloudBatch(argThat(sameCoords(farPoint())));
        ArgumentCaptor<HttpExchange> levelCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                levelCall.capture(), eq(CallOutcome.failed("empty pressure-level response")));
        verifyNoMoreInteractions(client, jobRunService);
        assertExchange(cloudCall.getValue(), DIRECTIONAL_LABEL, 200);
        assertExchange(levelCall.getValue(), LEVELS_LABEL, 200);
    }

    @Test
    @DisplayName("fetchDirectionalCloudData: a null pressure cell is logged as no data")
    void fetchDirectionalCloudData_nullPressureCell() {
        when(client.fetchCloudOnlyBatch(argThat(sameCoords(directionalPoints()))))
                .thenReturn(List.of(cloudOnly(), cloudOnly(), cloudOnly(), cloudOnly(), cloudOnly()));
        List<OpenMeteoForecastResponse> nullCell = new ArrayList<>();
        nullCell.add(null);
        when(client.fetchPressureLevelCloudBatch(argThat(sameCoords(farPoint())))).thenReturn(nullCell);

        service.fetchDirectionalCloudData(55.0, -1.5, 270, EVENT, TargetType.SUNSET, jobRun);

        InOrder order = inOrder(client, jobRunService);
        order.verify(client).fetchCloudOnlyBatch(argThat(sameCoords(directionalPoints())));
        ArgumentCaptor<HttpExchange> cloudCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                cloudCall.capture(), eq(CallOutcome.ok()));
        order.verify(client).fetchPressureLevelCloudBatch(argThat(sameCoords(farPoint())));
        ArgumentCaptor<HttpExchange> levelCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                levelCall.capture(), eq(CallOutcome.failed("no pressure-level data")));
        verifyNoMoreInteractions(client, jobRunService);
        assertExchange(cloudCall.getValue(), DIRECTIONAL_LABEL, 200);
        assertExchange(levelCall.getValue(), LEVELS_LABEL, 200);
    }

    @Test
    @DisplayName("fetchDirectionalCloudData: a pressure failure is logged with its status and message")
    void fetchDirectionalCloudData_pressureFailure() {
        when(client.fetchCloudOnlyBatch(argThat(sameCoords(directionalPoints()))))
                .thenReturn(List.of(cloudOnly(), cloudOnly(), cloudOnly(), cloudOnly(), cloudOnly()));
        when(client.fetchPressureLevelCloudBatch(argThat(sameCoords(farPoint()))))
                .thenThrow(new RestClientResponseException("levels down", 502, "Bad Gateway", null, null, null));

        DirectionalCloudData result = service.fetchDirectionalCloudData(55.0, -1.5, 270, EVENT,
                TargetType.SUNSET, jobRun);

        assertThat(result).isNotNull();
        assertThat(result.farSolarCloud850hPa()).isNull();
        InOrder order = inOrder(client, jobRunService);
        order.verify(client).fetchCloudOnlyBatch(argThat(sameCoords(directionalPoints())));
        ArgumentCaptor<HttpExchange> cloudCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                cloudCall.capture(), eq(CallOutcome.ok()));
        order.verify(client).fetchPressureLevelCloudBatch(argThat(sameCoords(farPoint())));
        ArgumentCaptor<HttpExchange> levelCall = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                levelCall.capture(), eq(CallOutcome.failed("levels down")));
        verifyNoMoreInteractions(client, jobRunService);
        assertExchange(cloudCall.getValue(), DIRECTIONAL_LABEL, 200);
        assertExchange(levelCall.getValue(), LEVELS_LABEL, 502);
    }

    @Test
    @DisplayName("fetchDirectionalCloudData: a cloud failure logs one failed row with the status and returns null")
    void fetchDirectionalCloudData_cloudFailureSequence() {
        when(client.fetchCloudOnlyBatch(argThat(sameCoords(directionalPoints()))))
                .thenThrow(new RestClientResponseException("cloud down", 429, "Too Many", null, null, null));

        assertThat(service.fetchDirectionalCloudData(55.0, -1.5, 270, EVENT, TargetType.SUNSET, jobRun))
                .isNull();

        InOrder order = inOrder(client, jobRunService);
        order.verify(client).fetchCloudOnlyBatch(argThat(sameCoords(directionalPoints())));
        ArgumentCaptor<HttpExchange> call = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                call.capture(), eq(CallOutcome.failed("cloud down")));
        verifyNoMoreInteractions(client, jobRunService);
        assertExchange(call.getValue(), DIRECTIONAL_LABEL, 429);
    }

    // ---------------------------------------------------------------- the cloud approach fetch

    @Test
    @DisplayName("fetchCloudApproachData: one batch of cone points plus the upwind point, then one row")
    void fetchCloudApproachData_successSequence() {
        LocalDateTime now = LocalDateTime.of(2026, 6, 21, 19, 0);
        List<double[]> cone = DirectionalSamplingGeometry.computeSolarConePoints(55.0, -1.5, 270);
        double[] upwind = service.computeUpwindPoint(55.0, -1.5, 225, 5.0, now, EVENT);
        assertThat(upwind).isNotNull();
        List<OpenMeteoForecastResponse> responses = new ArrayList<>();
        for (int i = 0; i <= cone.size(); i++) {
            responses.add(cloudOnly());
        }
        List<double[]> expectedCoords = new ArrayList<>(cone);
        expectedCoords.add(upwind);
        when(client.fetchCloudOnlyBatch(argThat(sameCoords(expectedCoords)))).thenReturn(responses);

        CloudApproachData result = service.fetchCloudApproachData(
                new DirectionalCloudFetcher.ApproachQuery(55.0, -1.5, 270, EVENT, now, TargetType.SUNSET, 225,
                5.0), jobRun);

        assertThat(result).isNotNull();
        assertThat(result.upwindSample()).isNotNull();
        InOrder order = inOrder(client, jobRunService);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<double[]>> coords = ArgumentCaptor.forClass(List.class);
        order.verify(client).fetchCloudOnlyBatch(coords.capture());
        ArgumentCaptor<HttpExchange> call = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                call.capture(), eq(CallOutcome.ok()));
        verifyNoMoreInteractions(client, jobRunService);
        assertThat(coords.getValue()).hasSize(cone.size() + 1);
        for (int i = 0; i < cone.size(); i++) {
            assertThat(coords.getValue().get(i)).containsExactly(cone.get(i));
        }
        assertThat(coords.getValue().get(cone.size())).containsExactly(upwind);
        assertExchange(call.getValue(), "cloud-approach-batch(" + (cone.size() + 1) + ")", 200);
    }

    @Test
    @DisplayName("fetchCloudApproachData: a failure logs the bare label at zero duration with the status")
    void fetchCloudApproachData_failureSequence() {
        List<double[]> coneOnly = DirectionalSamplingGeometry.computeSolarConePoints(55.0, -1.5, 270);
        when(client.fetchCloudOnlyBatch(argThat(sameCoords(coneOnly))))
                .thenThrow(new RestClientResponseException("approach down", 504, "Timeout", null, null, null));

        assertThat(service.fetchCloudApproachData(new DirectionalCloudFetcher.ApproachQuery(55.0, -1.5, 270,
                EVENT, EVENT, TargetType.SUNSET, 225, 5.0), jobRun)).isNull();

        InOrder order = inOrder(client, jobRunService);
        order.verify(client).fetchCloudOnlyBatch(argThat(sameCoords(coneOnly)));
        ArgumentCaptor<HttpExchange> call = ArgumentCaptor.forClass(HttpExchange.class);
        order.verify(jobRunService).logApiCall(eq(JOB_RUN_ID), eq(ServiceName.OPEN_METEO_FORECAST),
                call.capture(), eq(CallOutcome.failed("approach down")));
        verifyNoMoreInteractions(client, jobRunService);
        assertExchange(call.getValue(), "cloud-approach-batch", 504);
        assertThat(call.getValue().durationMs()).isZero();
    }

    // ---------------------------------------------------------------- helpers

    private static List<double[]> directionalPoints() {
        return DirectionalSamplingGeometry.computeDirectionalCloudPoints(55.0, -1.5, 270);
    }

    private static List<double[]> farPoint() {
        return List.of(directionalPoints().get(DirectionalSamplingGeometry.FAR_SOLAR_POINT_INDEX));
    }

    /** Matches a coordinate list by value: same length, each [lat, lon] pair equal. */
    private static org.mockito.ArgumentMatcher<List<double[]>> sameCoords(List<double[]> expected) {
        return actual -> actual != null && actual.size() == expected.size()
                && java.util.stream.IntStream.range(0, expected.size())
                        .allMatch(i -> java.util.Arrays.equals(expected.get(i), actual.get(i)));
    }

    private static void assertExchange(HttpExchange exchange, String url, Integer status) {
        assertThat(exchange.requestMethod()).isEqualTo("GET");
        assertThat(exchange.requestUrl()).isEqualTo(url);
        assertThat(exchange.statusCode()).isEqualTo(status);
        assertThat(exchange.requestBody()).isNull();
        assertThat(exchange.responseBody()).isNull();
        assertThat(exchange.durationMs()).isGreaterThanOrEqualTo(0L);
    }

    private static void assertRow(PrefetchCall row, String label, int requested, int returned, Integer status,
            boolean succeeded, String error) {
        assertThat(row.service()).isEqualTo(ServiceName.OPEN_METEO_FORECAST);
        assertThat(row.label()).isEqualTo(label);
        assertThat(row.coordsRequested()).isEqualTo(requested);
        assertThat(row.coordsReturned()).isEqualTo(returned);
        assertThat(row.statusCode()).isEqualTo(status);
        assertThat(row.succeeded()).isEqualTo(succeeded);
        assertThat(row.error()).isEqualTo(error);
        assertThat(row.attempts()).isEqualTo(1);
        assertThat(row.calledAt()).isNotNull();
        assertThat(row.durationMs()).isGreaterThanOrEqualTo(0L);
    }

    private static void assertCallLevelRow(PrefetchCall row, ServiceName service, String label, int requested,
            Integer status, String error) {
        assertThat(row.service()).isEqualTo(service);
        assertThat(row.label()).isEqualTo(label);
        assertThat(row.coordsRequested()).isEqualTo(requested);
        assertThat(row.coordsReturned()).isZero();
        assertThat(row.statusCode()).isEqualTo(status);
        assertThat(row.succeeded()).isFalse();
        assertThat(row.error()).isEqualTo(error);
        assertThat(row.attempts()).isEqualTo(1);
        assertThat(row.calledAt()).isNotNull();
        assertThat(row.durationMs()).isGreaterThanOrEqualTo(0L);
    }

    private static PrefetchCall chunkCall() {
        return new PrefetchCall(ServiceName.OPEN_METEO_FORECAST, "chunk", 2, 2,
                LocalDateTime.of(2026, 6, 21, 19, 0), 5L, 200, true, null, 1);
    }

    private static OpenMeteoForecastResponse cloudOnly() {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(TIMES);
        hourly.setCloudCoverLow(List.of(10, 15));
        hourly.setCloudCoverMid(List.of(20, 25));
        hourly.setCloudCoverHigh(List.of(30, 35));
        response.setHourly(hourly);
        return response;
    }

    private static OpenMeteoForecastResponse pressureLevels() {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(TIMES);
        hourly.setCloudCover850hPa(List.of(80, 81));
        hourly.setCloudCover700hPa(List.of(70, 71));
        hourly.setCloudCover600hPa(List.of(60, 61));
        hourly.setCloudCover500hPa(List.of(50, 51));
        hourly.setCloudCover400hPa(List.of(40, 41));
        hourly.setCloudCover300hPa(List.of(30, 31));
        hourly.setCloudCover250hPa(List.of(20, 21));
        hourly.setCloudCover200hPa(List.of(10, 11));
        response.setHourly(hourly);
        return response;
    }

    private static OpenMeteoForecastResponse fullForecast() {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(TIMES);
        hourly.setCloudCoverLow(List.of(10, 15));
        hourly.setCloudCoverMid(List.of(20, 25));
        hourly.setCloudCoverHigh(List.of(30, 35));
        hourly.setVisibility(List.of(20000.0, 20000.0));
        hourly.setWindSpeed10m(List.of(4.0, 4.0));
        hourly.setWindDirection10m(List.of(225, 225));
        hourly.setPrecipitation(List.of(0.0, 0.0));
        hourly.setWeatherCode(List.of(1, 1));
        hourly.setRelativeHumidity2m(List.of(60, 60));
        hourly.setBoundaryLayerHeight(List.of(1000.0, 1000.0));
        hourly.setShortwaveRadiation(List.of(100.0, 100.0));
        response.setHourly(hourly);
        return response;
    }

    private static OpenMeteoAirQualityResponse airQuality() {
        OpenMeteoAirQualityResponse response = new OpenMeteoAirQualityResponse();
        OpenMeteoAirQualityResponse.Hourly hourly = new OpenMeteoAirQualityResponse.Hourly();
        hourly.setTime(TIMES);
        hourly.setPm25(List.of(3.0, 3.5));
        hourly.setDust(List.of(0.5, 0.6));
        hourly.setAerosolOpticalDepth(List.of(0.05, 0.06));
        response.setHourly(hourly);
        return response;
    }
}
