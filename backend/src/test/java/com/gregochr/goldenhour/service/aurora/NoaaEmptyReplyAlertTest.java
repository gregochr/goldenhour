package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.MutableTestClock;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * A NOAA reply that parses but holds nothing must not end an alert: the real client (over a mocked
 * transport), orchestrator and state machine, one night poll after another. A reply that really shows
 * quiet still ends it.
 */
@ExtendWith(MockitoExtension.class)
class NoaaEmptyReplyAlertTest {

    private static final AuroraProperties PROPERTIES = new AuroraProperties();
    private static final TonightWindow TONIGHT = new TonightWindow(
            ZonedDateTime.parse("2027-01-14T18:00:00Z"), ZonedDateTime.parse("2027-01-15T06:00:00Z"));

    private static final String QUIET_KP = """
            [{"time_tag":"2027-01-14T15:00:00","Kp":2.0}]""";
    private static final String STORM_KP = """
            [{"time_tag":"2027-01-14T15:00:00","Kp":5.33}]""";
    private static final String QUIET_FORECAST = """
            [{"time_tag":"2027-01-14T21:00:00","kp":2.0}]""";
    private static final String STORM_FORECAST = """
            [{"time_tag":"2027-01-14T21:00:00","kp":5.33}]""";
    private static final String QUIET_OVATION = """
            {"coordinates":[[0,55,5]]}""";
    private static final String STORM_OVATION = """
            {"coordinates":[[0,55,35]]}""";

    @Mock
    private WeatherTriageService weatherTriage;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private EvaluationService evaluationService;
    @Mock
    private ModelSelectionService modelSelectionService;
    @Mock
    private AuroraAlertSnapshotStore snapshotStore;

    private final Map<String, String> replies = new HashMap<>();
    /** Starts inside tonight's dark window, ten minutes before a 3-hour block ends. */
    private final MutableTestClock clock = new MutableTestClock(Instant.parse("2027-01-14T20:50:00Z"));
    private NoaaSwpcClient client;
    private AuroraStateCache stateCache;
    private AuroraOrchestrator orchestrator;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).ignoreExpectOrder(true).build();
        AuroraProperties.NoaaConfig noaa = PROPERTIES.getNoaa();
        replies.put(noaa.getKpUrl(), QUIET_KP);
        replies.put(noaa.getKpForecastUrl(), QUIET_FORECAST);
        replies.put(noaa.getOvationUrl(), QUIET_OVATION);
        replies.put(noaa.getSolarWindUrl(), "[]");
        replies.put(noaa.getSolarWindPlasmaUrl(), "[]");
        replies.put(noaa.getAlertsUrl(), "[]");
        replies.keySet().forEach(url -> server.expect(ExpectedCount.manyTimes(), requestTo(url))
                .andRespond(request -> withSuccess(replies.get(url), MediaType.APPLICATION_JSON)
                        .createResponse(request)));
        client = new NoaaSwpcClient(builder.build(), PROPERTIES, new ObjectMapper(), clock);
        stateCache = new AuroraStateCache(clock);
        orchestrator = new AuroraOrchestrator(client, weatherTriage, stateCache, locationRepository,
                PROPERTIES, evaluationService, modelSelectionService, snapshotStore,
                new AuroraNightWindows(new SolarService()), clock);
    }

    @ParameterizedTest(name = "{0} then {2}")
    @CsvSource(delimiter = '|', value = {
        "forecast | 5.33 | []",
        "forecast | 5.33 | {}",
        "forecast | 5.33 | [[\"time_tag\",\"kp\"]]",
        "forecast | 5.33 | [{\"time_tag\":\"2027-01-14T21:00:00\",\"Kp\":5.33}]",
        "readings | 5.33 | []",
        "readings | 5.33 | {}",
        "readings | 5.33 | [[\"time_tag\",\"Kp\"]]",
        "readings | 5.33 | [{\"time_tag\":\"2027-01-14T15:00:00\",\"kp\":5.33}]",
        "ovation  | 35   | {}",
        "ovation  | 35   | []",
        "ovation  | 35   | {\"coordinates\":[]}",
        "ovation  | 35   | {\"points\":[[0,55,35]]}",
    })
    @DisplayName("an alert stands, and is not notified again, when the feed that raised it then holds nothing")
    void emptyReplyKeepsTheAlert(String feed, String raisedAt, String empty) {
        raiseAlert(feed);

        replies.put(url(feed), empty);
        AuroraPollOutcome next = pollAfter(16);
        replies.put(url(feed), storm(feed));
        AuroraPollOutcome afterwards = pollAfter(16);

        assertThat(next.action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        assertThat(afterwards.action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        assertThat(stateCache.isActive()).isTrue();
        verifyScoredOnce();
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "[0,70,\"\"]", "[0,70,\"x\"]", "[0,70,\"NaN\"]", "[0,70,null]", "[0,\"x\",9]",
        "[\"east\",40,9]", "[\"\",40,9]",
    })
    @DisplayName("one bad cell away from 55 N keeps the reading and the alert; the line is at worst unavailable")
    void badCellAwayFromTheTargetKeepsTheAlert(String cell) {
        raiseAlert("ovation");

        replies.put(url("ovation"), "{\"coordinates\":[[0,55,35]," + cell + "]}");
        AuroraPollOutcome next = pollAfter(16);

        assertThat(next.action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        assertThat(stateCache.isActive()).isTrue();
        assertThat(client.fetchOvation().probabilityAtLatitude()).isEqualTo(35.0);
        assertThat(client.getOrRefreshAsyncViewline().summary())
                .isIn("Aurora viewline unavailable", "Visible as far south as northern England");
        verifyScoredOnce();
    }

    @ParameterizedTest
    @CsvSource({"forecast", "readings", "ovation"})
    @DisplayName("a good reply that shows quiet still clears the alert")
    void quietReplyClearsTheAlert(String feed) {
        raiseAlert(feed);

        replies.put(url(feed), quiet(feed));
        AuroraPollOutcome next = pollAfter(16);

        assertThat(next.action()).isEqualTo(AuroraStateCache.Action.CLEAR);
        assertThat(stateCache.isActive()).isFalse();
        verifyScoredOnce();
    }

    @Test
    @DisplayName("an empty forecast does not end the hold that waits for a block's published reading")
    void emptyForecastKeepsTheHold() {
        String forecast = PROPERTIES.getNoaa().getKpForecastUrl();
        replies.put(forecast, "[{\"time_tag\":\"2027-01-14T18:00:00\",\"kp\":2.0}]");
        replies.put(url("ovation"), STORM_OVATION);
        assertThat(poll().action()).isEqualTo(AuroraStateCache.Action.NOTIFY);

        replies.put(url("ovation"), QUIET_OVATION);
        replies.put(forecast, "[]");
        AuroraPollOutcome next = pollAfter(16);

        assertThat(next.action()).isEqualTo(AuroraStateCache.Action.NONE);
        assertThat(stateCache.isActive()).isTrue();
    }

    @ParameterizedTest(name = "{0} minutes: {1}")
    @CsvSource({"59, SUPPRESS", "61, CLEAR"})
    @DisplayName("an OVATION alert outlasts a short run of empty replies and not a long one")
    void emptyRepliesHoldAnAlertOnlyForTheKeepLimit(int minutes, AuroraStateCache.Action action) {
        raiseAlert("ovation");

        replies.put(url("ovation"), "{}");
        AuroraPollOutcome next = pollAfter(minutes);

        assertThat(next.action()).isEqualTo(action);
    }

    @ParameterizedTest(name = "{0} minutes after the grid: {1}")
    @CsvSource({"59, NOTIFY", "61, NONE"})
    @DisplayName("after a reset an old grid raises an alert only while it is within the keep limit")
    void oldGridAfterAReset(int minutes, AuroraStateCache.Action action) {
        raiseAlert("ovation");
        replies.put(url("ovation"), "{}");
        stateCache.reset();

        assertThat(pollAfter(minutes).action()).isEqualTo(action);
    }

    @ParameterizedTest(name = "{0} minutes after the grid: {1}")
    @CsvSource({"59, NOTIFY", "61, NONE"})
    @DisplayName("a grid fetched for a status request raises no alert at a later poll past the keep limit")
    void gridFetchedByAStatusRequest(int minutes, AuroraStateCache.Action action) {
        replies.put(url("ovation"), STORM_OVATION);
        client.getOrRefreshAsyncOvation();
        // Shares the request the status read started, so it has landed before the reply changes.
        client.fetchOvation();
        replies.put(url("ovation"), "{}");

        assertThat(pollAfter(minutes).action()).isEqualTo(action);
    }

    @Test
    @DisplayName("a reader's request that fails just after a restart neither ends the alert nor scores it again")
    void failedReaderRequestAfterARestart() throws Exception {
        raiseAlert("ovation");
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicBoolean first = new AtomicBoolean(true);
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).ignoreExpectOrder(true).build();
        replies.keySet().forEach(url -> server.expect(ExpectedCount.manyTimes(), requestTo(url))
                .andRespond(request -> {
                    if (url.equals(url("ovation")) && first.getAndSet(false)) {
                        entered.countDown();
                        try {
                            assertThat(release.await(5, TimeUnit.SECONDS)).isTrue();
                        } catch (InterruptedException e) {
                            throw new IllegalStateException(e);
                        }
                        return withServerError().createResponse(request);
                    }
                    return withSuccess(replies.get(url), MediaType.APPLICATION_JSON).createResponse(request);
                }));
        // The restarted server: nothing kept, the alert restored.
        NoaaSwpcClient restarted = new NoaaSwpcClient(builder.build(), PROPERTIES, new ObjectMapper(), clock);
        AuroraOrchestrator after = new AuroraOrchestrator(restarted, weatherTriage, stateCache,
                locationRepository, PROPERTIES, evaluationService, modelSelectionService, snapshotStore,
                new AuroraNightWindows(new SolarService()), clock);
        restarted.fetchKp();
        restarted.fetchKpForecast();
        restarted.getOrRefreshAsyncOvation();
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        AtomicReference<AuroraPollOutcome> outcome = new AtomicReference<>();
        Thread poll = Thread.startVirtualThread(
                () -> outcome.set(after.runNightPoll(TONIGHT, ZonedDateTime.now(clock))));
        await().atMost(5, TimeUnit.SECONDS).until(() -> poll.getState() == Thread.State.WAITING);

        release.countDown();

        assertThat(poll.join(Duration.ofSeconds(5))).isTrue();
        assertThat(outcome.get().action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        assertThat(stateCache.isActive()).isTrue();
        verifyScoredOnce();
    }

    private void raiseAlert(String feed) {
        replies.put(url(feed), storm(feed));
        AuroraPollOutcome first = poll();

        assertThat(first.action()).isEqualTo(AuroraStateCache.Action.NOTIFY);
        assertThat(stateCache.isActive()).isTrue();
    }

    private AuroraPollOutcome pollAfter(int minutes) {
        clock.advance(Duration.ofMinutes(minutes));
        return poll();
    }

    private AuroraPollOutcome poll() {
        return orchestrator.runNightPoll(TONIGHT, ZonedDateTime.now(clock));
    }

    /** The Bortle roster is read once by each NOTIFY, so this counts the scorings. */
    private void verifyScoredOnce() {
        verify(locationRepository).findByBortleClassLessThanEqualAndEnabledTrue(
                PROPERTIES.getBortleThreshold().getModerate());
    }

    private static String url(String feed) {
        AuroraProperties.NoaaConfig noaa = PROPERTIES.getNoaa();
        return switch (feed) {
            case "forecast" -> noaa.getKpForecastUrl();
            case "readings" -> noaa.getKpUrl();
            default -> noaa.getOvationUrl();
        };
    }

    private static String storm(String feed) {
        return switch (feed) {
            case "forecast" -> STORM_FORECAST;
            case "readings" -> STORM_KP;
            default -> STORM_OVATION;
        };
    }

    private static String quiet(String feed) {
        return switch (feed) {
            case "forecast" -> QUIET_FORECAST;
            case "readings" -> QUIET_KP;
            default -> QUIET_OVATION;
        };
    }
}
