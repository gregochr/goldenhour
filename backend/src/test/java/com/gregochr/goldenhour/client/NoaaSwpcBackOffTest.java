package com.gregochr.goldenhour.client;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.service.MutableTestClock;
import com.gregochr.goldenhour.util.Rewind;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.junit.jupiter.params.provider.Arguments.arguments;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * When a feed is asked again after a bad answer, and how old a kept value is taken to be. A reader's
 * refresh runs on the calling thread here, so every count is exact.
 */
@Timeout(10)
class NoaaSwpcBackOffTest {

    private static final AuroraProperties PROPERTIES = new AuroraProperties();
    private static final AuroraProperties.NoaaConfig NOAA = PROPERTIES.getNoaa();
    private static final Instant START = Instant.parse("2025-08-01T12:00:00Z");

    private final MutableTestClock clock = new MutableTestClock(START);
    /** A URL's reply; absent means the server answers 500. */
    private final Map<String, String> replies = new HashMap<>();
    private final Map<String, Integer> requests = new HashMap<>();
    private RestClient restClient;
    private NoaaSwpcClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).ignoreExpectOrder(true).build();
        for (String url : List.of(NOAA.getKpUrl(), NOAA.getKpForecastUrl(), NOAA.getOvationUrl(),
                NOAA.getSolarWindUrl(), NOAA.getSolarWindPlasmaUrl(), NOAA.getAlertsUrl())) {
            server.expect(ExpectedCount.manyTimes(), requestTo(url)).andRespond(request -> {
                requests.merge(url, 1, Integer::sum);
                String body = replies.get(url);
                return (body == null ? withServerError() : withSuccess(body, MediaType.APPLICATION_JSON))
                        .createResponse(request);
            });
        }
        restClient = builder.build();
        client = client(PROPERTIES);
    }

    @AfterEach
    void clearRewind() {
        Rewind.clear();
    }

    private NoaaSwpcClient client(AuroraProperties properties) {
        return NoaaSwpcTestClients.inline(restClient, properties, clock);
    }

    private int asked(String url) {
        return requests.getOrDefault(url, 0);
    }

    /** Reads every 15 seconds for {@code minutes}, returning the second at which each request went. */
    private List<Long> requestSeconds(Consumer<NoaaSwpcClient> read, String url, int minutes) {
        List<Long> seconds = new ArrayList<>();
        for (long second = 0; second <= minutes * 60L; second += 15) {
            int before = asked(url);
            read.accept(client);
            if (asked(url) > before) {
                seconds.add(Duration.between(START, clock.instant()).toSeconds());
            }
            clock.advance(Duration.ofSeconds(15));
        }
        return seconds;
    }

    private static Stream<Arguments> readerReads() {
        return Stream.of(
                read("Kp", NOAA.getKpUrl(), NoaaSwpcClient::getOrRefreshAsyncKp),
                read("Kp forecast", NOAA.getKpForecastUrl(), NoaaSwpcClient::getOrRefreshAsyncKpForecast),
                read("OVATION", NOAA.getOvationUrl(), NoaaSwpcClient::getOrRefreshAsyncOvation),
                read("viewline", NOAA.getOvationUrl(), NoaaSwpcClient::getOrRefreshAsyncViewline),
                read("solar wind", NOAA.getSolarWindUrl(), NoaaSwpcClient::getOrRefreshAsyncSolarWind));
    }

    private static Arguments read(String name, String url, Consumer<NoaaSwpcClient> read) {
        return arguments(name, url, read);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("readerReads")
    @DisplayName("a dead feed is asked after 1, 2, 4 and 8 minutes, then every 15")
    void deadFeedBacksOff(String name, String url, Consumer<NoaaSwpcClient> read) {
        assertThat(requestSeconds(read, url, 61))
                .containsExactly(0L, 60L, 180L, 420L, 900L, 1800L, 2700L, 3600L);
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource({"[]", "{}", "<html>"})
    @DisplayName("an empty or unusable answer backs off like a failure")
    void unusableAnswerBacksOff(String body) {
        replies.put(NOAA.getOvationUrl(), body);

        assertThat(requestSeconds(NoaaSwpcClient::getOrRefreshAsyncOvation, NOAA.getOvationUrl(), 4))
                .containsExactly(0L, 60L, 180L);
    }

    @Test
    @DisplayName("an empty solar wind is kept but leaves the feed alone too")
    void emptySolarWindBacksOff() {
        replies.put(NOAA.getSolarWindUrl(), "[]");
        replies.put(NOAA.getSolarWindPlasmaUrl(), "[]");

        assertThat(requestSeconds(NoaaSwpcClient::getOrRefreshAsyncSolarWind, NOAA.getSolarWindUrl(), 4))
                .containsExactly(0L, 60L, 180L);
        assertThat(client.getCachedSolarWind()).isEmpty();
    }

    @Test
    @DisplayName("one good answer puts the feed back to normal")
    void goodAnswerResets() {
        for (int i = 0; i < 6; i++) {
            client.getOrRefreshAsyncOvation();
            clock.advance(Duration.ofMinutes(15));
        }
        replies.put(NOAA.getOvationUrl(), grid(clock.instant(), 30));
        client.getOrRefreshAsyncOvation();
        int afterGood = asked(NOAA.getOvationUrl());
        replies.remove(NOAA.getOvationUrl());
        clock.advance(Duration.ofMinutes(5));
        client.getOrRefreshAsyncOvation();
        clock.advance(Duration.ofSeconds(60));
        client.getOrRefreshAsyncOvation();

        assertThat(asked(NOAA.getOvationUrl())).isEqualTo(afterGood + 2);
    }

    @Test
    @DisplayName("the poller asks however long the feed is being left alone, and its good answer ends that")
    void pollerIsNotHeldBack() {
        for (int i = 0; i < 6; i++) {
            client.getOrRefreshAsyncOvation();
            clock.advance(Duration.ofMinutes(15));
        }
        int before = asked(NOAA.getOvationUrl());
        client.getOrRefreshAsyncOvation();
        client.fetchOvation();
        client.fetchOvation();
        assertThat(asked(NOAA.getOvationUrl())).isEqualTo(before + 3);

        replies.put(NOAA.getOvationUrl(), grid(clock.instant(), 30));
        assertThat(client.fetchOvation().probabilityAtLatitude()).isEqualTo(30.0);
        replies.remove(NOAA.getOvationUrl());
        clock.advance(Duration.ofMinutes(5));
        client.getOrRefreshAsyncOvation();
        assertThat(asked(NOAA.getOvationUrl())).isEqualTo(before + 5);
    }

    @Test
    @DisplayName("the waits come from aurora.noaa.back-off-initial and back-off-max")
    void waitsAreConfigurable() {
        AuroraProperties properties = new AuroraProperties();
        properties.getNoaa().setBackOffInitial(Duration.ofMinutes(2));
        properties.getNoaa().setBackOffMax(Duration.ofMinutes(5));
        client = client(properties);

        assertThat(requestSeconds(NoaaSwpcClient::getOrRefreshAsyncKp, NOAA.getKpUrl(), 17))
                .containsExactly(0L, 120L, 360L, 660L, 960L);
    }

    @Test
    @DisplayName("an admin's rewound request reads what is kept and never asks NOAA")
    void rewoundRequestNeverAsks() {
        Rewind.set(START.minus(Duration.ofDays(3)));

        assertThat(client.fetchKpForecast()).isEmpty();
        assertThat(client.getOrRefreshAsyncKp()).isEmpty();
        assertThat(requests).isEmpty();
    }

    // ── how old a kept value is ──────────────────────────────────────────────

    private static String grid(Instant observed, int probability) {
        return "{\"Observation Time\":\"" + observed + "\",\"Forecast Time\":\""
                + observed.plus(Duration.ofHours(1)) + "\",\"coordinates\":[[0,55," + probability + "]]}";
    }

    private static Stream<Arguments> ages() {
        Function<Instant, String> observed = at -> grid(at, 30);
        Function<Instant, String> forecastOnly = at ->
                "{\"Forecast Time\":\"" + at + "\",\"coordinates\":[[0,55,30]]}";
        Function<Instant, String> noTime = at -> "{\"coordinates\":[[0,55,30]]}";
        Function<Instant, String> unreadable = at ->
                "{\"Observation Time\":\"soon\",\"coordinates\":[[0,55,30]]}";
        return Stream.of(
                arguments("observed 50 minutes ago", observed, -50, 10),
                arguments("forecast time only, 50 minutes ago", forecastOnly, -50, 10),
                arguments("observed in the future", observed, 600, 60),
                arguments("no time", noTime, 0, 60),
                arguments("unreadable time", unreadable, 0, 60));
    }

    @ParameterizedTest(name = "{0}: served for {3} minutes")
    @MethodSource("ages")
    @DisplayName("age is counted from the reply's own time, never later than when it was first seen")
    void ageComesFromTheReplyOrFirstSight(String name, Function<Instant, String> reply, int offsetMinutes,
            int servedFor) {
        replies.put(NOAA.getOvationUrl(), reply.apply(START.plus(Duration.ofMinutes(offsetMinutes))));
        client.fetchOvation();
        replies.remove(NOAA.getOvationUrl());

        clock.advance(Duration.ofMinutes(servedFor).minusSeconds(1));
        assertThat(client.getOrRefreshAsyncOvation()).isNotNull();
        clock.advance(Duration.ofSeconds(1));
        assertThat(client.getOrRefreshAsyncOvation()).isNull();
    }

    @ParameterizedTest(name = "{0} minutes old: {1}")
    @CsvSource({"59, true", "60, false", "600, false"})
    @DisplayName("a grid already past its limit is not an answer, on a cold start either")
    void oldGridIsNotAnAnswer(int minutesOld, boolean accepted) {
        replies.put(NOAA.getOvationUrl(), grid(START.minus(Duration.ofMinutes(minutesOld)), 30));

        assertThat(client.fetchOvation() != null).isEqualTo(accepted);
        assertThat(NoaaSwpcTestClients.viewline(client).active()).isEqualTo(accepted);
    }

    @Test
    @DisplayName("a grid that runs out inside its cache time is asked for again at once")
    void runOutValueIsNotTreatedAsFresh() {
        replies.put(NOAA.getOvationUrl(), grid(START.minus(Duration.ofMinutes(59)), 30));
        client.fetchOvation();
        replies.put(NOAA.getOvationUrl(), grid(START, 40));
        clock.advance(Duration.ofMinutes(2));

        assertThat(client.fetchOvation().probabilityAtLatitude()).isEqualTo(40.0);
    }

    @Test
    @DisplayName("a value fetched before the clock came back is not fresh, and its first sight is not kept")
    void clockThatJumpedAheadAndBack() {
        replies.put(NOAA.getOvationUrl(), "{\"coordinates\":[[0,55,30]]}");
        clock.advance(Duration.ofDays(2));
        client.fetchOvation();
        clock.advance(Duration.ofDays(-2));

        client.fetchOvation();
        assertThat(asked(NOAA.getOvationUrl())).isEqualTo(2);
        replies.remove(NOAA.getOvationUrl());
        clock.advance(Duration.ofMinutes(61));
        assertThat(client.fetchOvation()).isNull();
    }

    @Test
    @DisplayName("a wait set before the clock came back does not leave the feed alone for days")
    void backOffSetBeforeTheClockCameBack() {
        clock.advance(Duration.ofDays(2));
        client.getOrRefreshAsyncKp();
        clock.advance(Duration.ofDays(-2));

        client.getOrRefreshAsyncKp();

        assertThat(asked(NOAA.getKpUrl())).isEqualTo(2);
    }

    @Test
    @DisplayName("alerts are kept for five minutes")
    void alertsAreKeptFiveMinutes() {
        replies.put(NOAA.getAlertsUrl(), "[]");
        client.fetchAlerts();
        clock.advance(Duration.ofMinutes(5).minusSeconds(1));
        client.fetchAlerts();
        assertThat(asked(NOAA.getAlertsUrl())).isEqualTo(1);
        clock.advance(Duration.ofSeconds(1));
        client.fetchAlerts();

        assertThat(asked(NOAA.getAlertsUrl())).isEqualTo(2);
    }

    @ParameterizedTest(name = "{0}={1}")
    @CsvSource({"back-off-initial, 0", "back-off-initial, -60", "back-off-initial, ", "back-off-max, 0",
        "back-off-max, -60", "back-off-max, "})
    @DisplayName("a back-off that cannot be used stops the start, naming its key")
    void unusableBackOffNamesItsKey(String key, Long seconds) {
        AuroraProperties properties = new AuroraProperties();
        Duration value = seconds == null ? null : Duration.ofSeconds(seconds);
        if (key.endsWith("initial")) {
            properties.getNoaa().setBackOffInitial(value);
        } else {
            properties.getNoaa().setBackOffMax(value);
        }

        assertThatThrownBy(() -> client(properties))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageStartingWith("aurora.noaa." + key + " must be a duration");
    }

    @Test
    @DisplayName("an older grid does not replace a newer one that is still within its limit")
    void olderGridKeepsTheNewerOne() {
        replies.put(NOAA.getOvationUrl(), grid(START, 30));
        OvationReading kept = client.fetchOvation();
        clock.advance(Duration.ofMinutes(6));
        replies.put(NOAA.getOvationUrl(), grid(START.minus(Duration.ofHours(3)), 90));

        assertThat(client.fetchOvation()).isSameAs(kept);
    }

    @Test
    @DisplayName("the same content again and again runs out; new content starts its age afresh")
    void repeatedContentRunsOut() {
        String url = NOAA.getOvationUrl();
        replies.put(url, "{\"coordinates\":[[0,55,30]]}");
        for (int i = 0; i < 11; i++) {
            assertThat(client.fetchOvation().probabilityAtLatitude()).isEqualTo(30.0);
            clock.advance(Duration.ofMinutes(5));
        }
        clock.advance(Duration.ofMinutes(5));
        assertThat(client.fetchOvation()).isNull();
        assertThat(client.getOrRefreshAsyncViewline().points()).as("the line is the same reply").isEmpty();

        replies.put(url, "{\"coordinates\":[[0,55,31]]}");
        assertThat(client.fetchOvation().probabilityAtLatitude()).isEqualTo(31.0);
    }

    @ParameterizedTest(name = "newest block started {0} minutes ago, served {1} more")
    @CsvSource({"180, 360", "360, 180", "539, 1", "0, 360"})
    @DisplayName("Kp readings are as old as the end of their newest block")
    void kpReadingsAgeFromTheirBlock(int startedMinutesAgo, int servedFor) {
        String time = START.minus(Duration.ofMinutes(startedMinutesAgo)).toString().replace("Z", "");
        replies.put(NOAA.getKpUrl(),
                "[{\"time_tag\":\"2025-07-31T00:00:00\",\"Kp\":9},{\"time_tag\":\"" + time + "\",\"Kp\":4}]");
        client.fetchKp();
        replies.remove(NOAA.getKpUrl());

        clock.advance(Duration.ofMinutes(servedFor).minusSeconds(1));
        assertThat(client.fetchKp()).hasSize(2);
        clock.advance(Duration.ofSeconds(1));
        assertThat(client.fetchKp()).isEmpty();
    }

    @Test
    @DisplayName("an unchanged Kp forecast, which gives no time of its own, runs out after a day")
    void unchangedForecastRunsOut() {
        replies.put(NOAA.getKpForecastUrl(), "[{\"time_tag\":\"2025-08-05T00:00:00\",\"kp\":6}]");
        client.fetchKpForecast();
        clock.advance(Duration.ofHours(24).minusSeconds(1));
        assertThat(client.fetchKpForecast()).hasSize(1);
        clock.advance(Duration.ofSeconds(1));

        assertThat(client.fetchKpForecast()).isEmpty();
        assertThat(client.getCachedKpForecast()).isNull();
    }
}
