package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.model.OpenMeteoAirQualityResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.client.ResponseCreator;
import org.springframework.web.client.RestClient;

import java.net.SocketTimeoutException;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * Tests for {@link AirQualityModelRuns}, over a stubbed server, and for what {@link RecentAirQualityCache} then
 * reuses.
 */
@ExtendWith(MockitoExtension.class)
class AirQualityModelRunsTest {

    private static final String EUROPE = "https://api.open-meteo.com/data/cams_europe/static/meta.json";
    private static final String GLOBAL = "https://api.open-meteo.com/data/cams_global/static/meta.json";
    private static final Instant NOW = Instant.parse("2026-06-01T21:00:00Z");
    private static final Instant FETCHED = Instant.parse("2026-06-01T13:15:00Z");
    private static final Instant OLD = Instant.parse("2026-06-01T10:00:00Z");
    private static final Instant NEWER = Instant.parse("2026-06-01T14:00:00Z");

    @Mock
    private OpenMeteoClient openMeteoClient;

    private final RestClient.Builder builder = RestClient.builder().baseUrl("https://api.open-meteo.com");
    private final MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();

    private AirQualityModelRuns runs() {
        return new AirQualityModelRuns(openMeteoClient, new ObjectMapper(), Clock.fixed(NOW, ZoneOffset.UTC),
                builder.build());
    }

    private static String meta(Instant availableAt) {
        return "{\"last_run_initialisation_time\":" + availableAt.minusSeconds(36000).getEpochSecond()
                + ",\"last_run_availability_time\":" + availableAt.getEpochSecond() + ",\"update_interval_seconds\":1}";
    }

    private static ResponseCreator json(String body) {
        return withSuccess(body, MediaType.APPLICATION_JSON);
    }

    private void serve(String url, ResponseCreator answer) {
        server.expect(requestTo(url)).andRespond(answer);
    }

    private static boolean reused(AirQualityModelRuns runs) {
        RecentAirQualityCache cache = new RecentAirQualityCache(Clock.fixed(NOW, ZoneOffset.UTC), runs);
        OpenMeteoAirQualityResponse response = new OpenMeteoAirQualityResponse();
        OpenMeteoAirQualityResponse.Hourly hourly = new OpenMeteoAirQualityResponse.Hourly();
        hourly.setTime(List.of("2026-06-01T00:00"));
        response.setHourly(hourly);
        cache.put("cell", response, FETCHED);
        return cache.reusable(List.of("cell")).containsKey("cell");
    }

    @Test
    @DisplayName("both read: the later publication time, and a held response older than both is reused")
    void bothRead_laterTime() {
        serve(EUROPE, json(meta(OLD.plusSeconds(60))));
        serve(GLOBAL, json(meta(OLD)));
        serve(EUROPE, json(meta(OLD)));
        serve(GLOBAL, json(meta(OLD)));
        AirQualityModelRuns runs = runs();

        assertThat(runs.newestRunAvailableAt()).contains(OLD.plusSeconds(60));
        assertThat(reused(runs)).isTrue();
        server.verify();
    }

    @Test
    @DisplayName("Europe has published since the fetch: not reused")
    void europeNewer_notReused() {
        serve(EUROPE, json(meta(NEWER)));
        serve(GLOBAL, json(meta(OLD)));

        assertThat(reused(runs())).isFalse();
        server.verify();
    }

    @Test
    @DisplayName("global has published since the fetch: not reused")
    void globalNewer_notReused() {
        serve(EUROPE, json(meta(OLD)));
        serve(GLOBAL, json(meta(NEWER)));

        assertThat(reused(runs())).isFalse();
        server.verify();
    }

    static Stream<Arguments> unusable() {
        long old = OLD.getEpochSecond();
        long future = NOW.plusSeconds(1).getEpochSecond();
        String init = "\"last_run_initialisation_time\":";
        String available = "\"last_run_availability_time\":";
        return Stream.of(
                Arguments.of("server error", withStatus(HttpStatus.INTERNAL_SERVER_ERROR)),
                Arguments.of("rate limited", withStatus(HttpStatus.TOO_MANY_REQUESTS)),
                Arguments.of("timeout", withException(new SocketTimeoutException("Read timed out"))),
                Arguments.of("not JSON", json("<html>nope</html>")),
                Arguments.of("empty body", json("")),
                Arguments.of("no availability", json("{" + init + old + "}")),
                Arguments.of("no initialisation", json("{" + available + old + "}")),
                Arguments.of("zero", json("{" + init + old + "," + available + "0}")),
                Arguments.of("text", json("{" + init + old + "," + available + "\"" + old + "\"}")),
                Arguments.of("future", json("{" + init + old + "," + available + future + "}")),
                Arguments.of("future initialisation", json("{" + init + future + "," + available + old + "}")));
    }

    @ParameterizedTest(name = "Europe {0}: empty, nothing reused, global not asked for")
    @MethodSource("unusable")
    void europeUnusable(String kind, ResponseCreator answer) {
        serve(EUROPE, answer);

        assertThat(reused(runs())).isFalse();
        server.verify();
    }

    @ParameterizedTest(name = "global {0}: nothing reused")
    @MethodSource("unusable")
    void globalUnusable(String kind, ResponseCreator answer) {
        serve(EUROPE, json(meta(OLD)));
        serve(GLOBAL, answer);

        assertThat(reused(runs())).isFalse();
        server.verify();
    }

    @Test
    @DisplayName("while the client is cooling off nothing is requested or reused")
    void coolingOff_noRequest() {
        when(openMeteoClient.isCoolingOff()).thenReturn(true);

        assertThat(reused(runs())).isFalse();
        server.verify();
    }
}
