package com.gregochr.goldenhour.client;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.service.MutableTestClock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Function;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.params.provider.Arguments.arguments;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * How long a kept value is served once its feed only holds nothing: up to its keep limit every read
 * gives it, and past the limit every read answers as before the first fetch.
 */
class NoaaSwpcKeepLimitTest {

    private static final AuroraProperties PROPERTIES = new AuroraProperties();

    private final Map<String, String> replies = new HashMap<>();
    private final MutableTestClock clock = new MutableTestClock(Instant.parse("2025-08-01T00:00:00Z"));
    private NoaaSwpcClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).ignoreExpectOrder(true).build();
        AuroraProperties.NoaaConfig noaa = PROPERTIES.getNoaa();
        replies.put(noaa.getKpUrl(), "[{\"time_tag\":\"2025-08-01T00:00:00\",\"Kp\":6}]");
        // Still ahead when the day-long keep runs out, so only the limit decides.
        replies.put(noaa.getKpForecastUrl(), "[{\"time_tag\":\"2025-08-03T00:00:00\",\"kp\":6}]");
        replies.put(noaa.getOvationUrl(), "{\"coordinates\":[[0,55,35]]}");
        replies.keySet().forEach(url -> server.expect(ExpectedCount.manyTimes(), requestTo(url))
                .andRespond(request -> withSuccess(replies.get(url), MediaType.APPLICATION_JSON)
                        .createResponse(request)));
        client = new NoaaSwpcClient(builder.build(), PROPERTIES, new ObjectMapper(), clock);
    }

    /** Each way a kept value is read, its keep limit, and what it answers when it has none. */
    private static Stream<Arguments> reads() {
        return Stream.of(
                read("Kp", 6 * 60, NoaaSwpcClient::fetchKp, List.of()),
                read("background Kp", 6 * 60, NoaaSwpcClient::getOrRefreshAsyncKp, List.of()),
                read("forecast", 24 * 60, NoaaSwpcClient::fetchKpForecast, List.of()),
                read("cached forecast", 24 * 60, NoaaSwpcClient::getCachedKpForecast, null),
                read("OVATION", 60, NoaaSwpcClient::fetchOvation, null),
                read("background OVATION", 60, NoaaSwpcClient::getOrRefreshAsyncOvation, null),
                read("viewline", 60, c -> NoaaSwpcTestClients.viewline(c).points(), List.of()));
    }

    private static Arguments read(String name, int keepMinutes, Function<NoaaSwpcClient, Object> read,
            Object withNothing) {
        return arguments(name, keepMinutes, read, withNothing);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("reads")
    @DisplayName("a kept value is served a minute inside its limit")
    void servedInsideTheLimit(String name, int keepMinutes, Function<NoaaSwpcClient, Object> read,
            Object withNothing) {
        Object first = fetchThenOnlyNothing(read);
        clock.advance(Duration.ofMinutes(keepMinutes - 1L));

        assertThat(read.apply(client)).isEqualTo(first).isNotEqualTo(withNothing);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("reads")
    @DisplayName("a kept value is gone a minute past its limit")
    void goneOutsideTheLimit(String name, int keepMinutes, Function<NoaaSwpcClient, Object> read,
            Object withNothing) {
        fetchThenOnlyNothing(read);
        clock.advance(Duration.ofMinutes(keepMinutes + 1L));

        assertThat(read.apply(client)).isEqualTo(withNothing);
    }

    /** Primes every cache, turns every feed empty, and returns what {@code read} gave while good. */
    private Object fetchThenOnlyNothing(Function<NoaaSwpcClient, Object> read) {
        client.fetchKp();
        client.fetchKpForecast();
        client.fetchOvation();
        NoaaSwpcTestClients.viewline(client);
        Object first = read.apply(client);
        replies.replaceAll((url, body) -> "[]");
        return first;
    }
}
