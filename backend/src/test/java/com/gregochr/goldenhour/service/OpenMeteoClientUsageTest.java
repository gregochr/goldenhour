package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.client.OpenMeteoAirQualityApi;
import com.gregochr.goldenhour.client.OpenMeteoForecastApi;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.anything;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * The Open-Meteo usage count at {@link OpenMeteoClient}'s choke points: one record per HTTP request actually
 * sent, none for a request the cool-off refused, and one more for every retry.
 */
class OpenMeteoClientUsageTest {

    private static final long T0 = Instant.parse("2026-06-15T12:00:00Z").toEpochMilli();
    private static final String DAILY_LIMIT =
            "{\"error\":true,\"reason\":\"Daily API request limit exceeded. Please try again tomorrow.\"}";
    private static final double FORECAST_WEIGHT =
            OpenMeteoUsage.weight(OpenMeteoClient.FORECAST_PARAMS.split(",").length, 7);
    private static final double AIR_QUALITY_WEIGHT =
            OpenMeteoUsage.weight(OpenMeteoClient.AIR_QUALITY_PARAMS.split(",").length, 7);

    private final OpenMeteoForecastApi forecastApi = mock(OpenMeteoForecastApi.class);
    private final OpenMeteoAirQualityApi airQualityApi = mock(OpenMeteoAirQualityApi.class);

    private MockRestServiceServer forecastServer;
    private MockRestServiceServer airQualityServer;
    private OpenMeteoUsage usage;
    private OpenMeteoClient client;

    @BeforeEach
    void setUp() {
        usage = OpenMeteoUsageTestSupport.usage();
        RestClient.Builder forecastBuilder = RestClient.builder().baseUrl("http://open-meteo.test");
        forecastServer = MockRestServiceServer.bindTo(forecastBuilder).build();
        RestClient.Builder airQualityBuilder = RestClient.builder().baseUrl("http://air-quality.test");
        airQualityServer = MockRestServiceServer.bindTo(airQualityBuilder).build();
        client = new OpenMeteoClient(forecastApi, airQualityApi, new ObjectMapper(), usage,
                forecastBuilder.build(), airQualityBuilder.build());
        client.interChunkDelayMs = 0;
        client.elapsedClockMs = () -> T0;
        client.sleeper = ms -> { };
    }

    private static List<double[]> coords(int count) {
        List<double[]> coords = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            coords.add(new double[]{54.0 + i * 0.01, -3.0});
        }
        return coords;
    }

    private static String forecastArray(int count) {
        return "[" + String.join(",", java.util.Collections.nCopies(count, "{\"latitude\":54.0}")) + "]";
    }

    private static String airQualityArray(int count) {
        return "[" + String.join(",", java.util.Collections.nCopies(count, "{\"latitude\":54.0}")) + "]";
    }

    @Test
    @DisplayName("a forecast chunk records its coordinates at the full 24-variable, 7-day weight")
    void forecastChunk_recordsOncePerRequest() {
        forecastServer.expect(once(), anything())
                .andRespond(withSuccess(forecastArray(3), MediaType.APPLICATION_JSON));

        client.fetchForecastBatch(coords(3));

        forecastServer.verify();
        assertThat(usage.used()).isEqualTo(3 * FORECAST_WEIGHT);
    }

    @Test
    @DisplayName("a forecast chunk with past_days adds them to the days: 6 variables over 14 days weigh 1")
    void snowChunk_recordsPastDays() {
        forecastServer.expect(once(), anything())
                .andRespond(withSuccess(forecastArray(4), MediaType.APPLICATION_JSON));

        client.fetchSnowStateBatch(List.of(new double[]{54.0, -3.0, 100}, new double[]{54.1, -3.0, 100},
                new double[]{54.2, -3.0, 100}, new double[]{54.3, -3.0, 100}));

        forecastServer.verify();
        assertThat(usage.used()).isEqualTo(4.0);
    }

    @Test
    @DisplayName("two chunks are two requests and are recorded as two")
    void twoChunks_recordTwice() {
        forecastServer.expect(once(), anything())
                .andRespond(withSuccess(forecastArray(20), MediaType.APPLICATION_JSON));
        forecastServer.expect(once(), anything())
                .andRespond(withSuccess(forecastArray(5), MediaType.APPLICATION_JSON));

        client.fetchForecastBatch(coords(25));

        forecastServer.verify();
        assertThat(usage.used()).isEqualTo(25 * FORECAST_WEIGHT);
    }

    @Test
    @DisplayName("an air-quality chunk records its coordinates at the 3-variable, 7-day weight")
    void airQualityChunk_recordsOncePerRequest() {
        airQualityServer.expect(once(), anything())
                .andRespond(withSuccess(airQualityArray(2), MediaType.APPLICATION_JSON));

        client.fetchAirQualityBatch(coords(2));

        airQualityServer.verify();
        assertThat(usage.used()).isEqualTo(2 * AIR_QUALITY_WEIGHT);
    }

    @Test
    @DisplayName("a retried chunk records twice: the failed request and the one that succeeded")
    void retriedChunk_recordsTwice() {
        forecastServer.expect(once(), anything()).andRespond(withServerError());
        forecastServer.expect(once(), anything())
                .andRespond(withSuccess(forecastArray(1), MediaType.APPLICATION_JSON));

        client.fetchForecastBriefingBatch(coords(1));

        forecastServer.verify();
        assertThat(usage.used()).isEqualTo(2 * FORECAST_WEIGHT);
    }

    @Test
    @DisplayName("the single-point forecast and air-quality calls each record once")
    void singlePointCalls_recordOnce() {
        client.fetchForecast(54.0, -3.0);
        assertThat(usage.used()).isEqualTo(FORECAST_WEIGHT);

        client.fetchAirQuality(54.0, -3.0);
        assertThat(usage.used()).isEqualTo(FORECAST_WEIGHT + AIR_QUALITY_WEIGHT);
    }

    @Test
    @DisplayName("coolOffSummary is empty when no cool-off is in force")
    void coolOffSummary_emptyWhenNotCoolingOff() {
        assertThat(client.coolOffSummary()).isEmpty();
    }

    @Test
    @DisplayName("coolOffSummary names the end time and reason of an active daily cool-off, then clears")
    void coolOffSummary_describesDailyCoolOff() {
        forecastServer.expect(once(), anything()).andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS)
                .contentType(MediaType.APPLICATION_JSON).body(DAILY_LIMIT));
        assertThatThrownBy(() -> client.fetchForecastBatch(coords(1))).isInstanceOf(RuntimeException.class);

        assertThat(client.coolOffSummary()).contains("until 00:00 UTC (daily limit)");

        client.elapsedClockMs = () -> T0 + java.time.Duration.ofHours(13).toMillis();
        assertThat(client.coolOffSummary()).isEmpty();
    }

    @Test
    @DisplayName("a request the cool-off refuses records nothing, on every path")
    void coolOffSkip_recordsNothing() {
        forecastServer.expect(once(), anything()).andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS)
                .contentType(MediaType.APPLICATION_JSON).body(DAILY_LIMIT));
        assertThatThrownBy(() -> client.fetchForecastBatch(coords(1))).isInstanceOf(RuntimeException.class);
        double afterTheRefusedRequest = usage.used();
        assertThat(afterTheRefusedRequest).isEqualTo(FORECAST_WEIGHT);
        assertThat(client.isCoolingOff()).isTrue();

        assertThatThrownBy(() -> client.fetchForecast(54.0, -3.0))
                .isInstanceOf(OpenMeteoCoolOffException.class);
        assertThatThrownBy(() -> client.fetchAirQuality(54.0, -3.0))
                .isInstanceOf(OpenMeteoCoolOffException.class);
        assertThatThrownBy(() -> client.fetchForecastBatch(coords(1)))
                .isInstanceOf(OpenMeteoCoolOffException.class);
        client.fetchSnowStateBatch(List.of(new double[]{54.0, -3.0, 100}));
        assertThatThrownBy(() -> client.fetchAirQualityBatch(coords(1)))
                .isInstanceOf(OpenMeteoCoolOffException.class);

        assertThat(usage.used()).isEqualTo(afterTheRefusedRequest);
        forecastServer.verify();
    }

    @Test
    @DisplayName("logUsageToday asks the counter to log")
    void logUsageToday_delegates() {
        OpenMeteoUsage mockUsage = mock(OpenMeteoUsage.class);
        OpenMeteoClient withMock = new OpenMeteoClient(forecastApi, airQualityApi, new ObjectMapper(), mockUsage,
                null, null);

        withMock.logUsageToday();

        org.mockito.Mockito.verify(mockUsage).logToday();
    }
}
