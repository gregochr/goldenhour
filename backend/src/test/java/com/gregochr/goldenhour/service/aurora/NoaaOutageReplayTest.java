package com.gregochr.goldenhour.service.aurora;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.client.NoaaSwpcTestClients;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.MutableTestClock;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.slf4j.LoggerFactory;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.mock.http.client.MockClientHttpResponse;
import org.springframework.web.client.RestClient;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Outages of NOAA replayed minute by minute through the real client, orchestrator and state machine:
 * a reader reads every feed once a minute and the poller polls every five. A storm is on from before
 * the outage until half an hour after it; then the sky is quiet. A night is 17:00 to 07:00 here.
 */
@ExtendWith(MockitoExtension.class)
@Timeout(10)
class NoaaOutageReplayTest {

    private static final AuroraProperties PROPERTIES = new AuroraProperties();
    private static final AuroraProperties.NoaaConfig NOAA = PROPERTIES.getNoaa();
    private static final Instant START = Instant.parse("2027-01-14T18:00:00Z");
    /** The minute after a poll. */
    private static final Instant OUTAGE_FROM = Instant.parse("2027-01-14T18:31:00Z");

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

    private final MutableTestClock clock = new MutableTestClock(START);
    private final Map<String, Integer> outageRequests = new HashMap<>();

    /** A week of failures is thousands of warnings, and writing them was most of the test's time. */
    private final Logger clientLog = (Logger) LoggerFactory.getLogger(NoaaSwpcClient.class);

    @BeforeEach
    void quietTheClient() {
        clientLog.setLevel(Level.ERROR);
    }

    @AfterEach
    void restoreTheLog() {
        clientLog.setLevel(null);
    }

    @ParameterizedTest(name = "{0} storm, {1} minutes down")
    @CsvSource(delimiter = '|', value = {
        // The oval's alert stands while its grid is kept (an hour), then ends; recovery raises a new one.
        "ovation  | 1     | 01-14 18:00 NOTIFY; 01-14 19:05 CLEAR",
        "ovation  | 60    | 01-14 18:00 NOTIFY; 01-14 19:30 CLEAR; 01-14 19:35 NOTIFY; 01-14 20:05 CLEAR",
        "ovation  | 1440  | 01-14 18:00 NOTIFY; 01-14 19:30 CLEAR; 01-15 18:35 NOTIFY; 01-15 19:05 CLEAR",
        "ovation  | 10080 | 01-14 18:00 NOTIFY; 01-14 19:30 CLEAR; 01-21 18:35 NOTIFY; 01-21 19:05 CLEAR",
        // A forecast storm is kept a day, and no daylight poll ends an alert. After a short outage the
        // quiet sky is seen when the forecast's 15-minute cache next runs out.
        "forecast | 1     | 01-14 18:00 NOTIFY; 01-14 19:15 CLEAR",
        "forecast | 60    | 01-14 18:00 NOTIFY; 01-14 20:05 CLEAR",
        "forecast | 1440  | 01-14 18:00 NOTIFY; 01-15 18:00 CLEAR; 01-15 18:35 NOTIFY; 01-15 19:05 CLEAR",
        "forecast | 10080 | 01-14 18:00 NOTIFY; 01-15 18:00 CLEAR; 01-21 18:35 NOTIFY; 01-21 19:05 CLEAR",
    })
    @DisplayName("alerts are raised, held and cleared by what NOAA last said, and recover")
    void outage(String storm, int minutesDown, String transitions) {
        Instant outageTo = OUTAGE_FROM.plus(Duration.ofMinutes(minutesDown));
        Instant stormTo = outageTo.plus(Duration.ofMinutes(30));
        Instant end = stormTo.plus(Duration.ofMinutes(100));
        RestClient restClient = RestClient.builder().requestFactory((uri, method) -> new MockClientHttpRequest(
                method, uri) {
            @Override
            protected ClientHttpResponse executeInternal() {
                String url = getURI().toString();
                Instant now = clock.instant();
                if (!now.isBefore(OUTAGE_FROM) && now.isBefore(outageTo)) {
                    outageRequests.merge(url, 1, Integer::sum);
                    return new MockClientHttpResponse(new byte[0], HttpStatus.INTERNAL_SERVER_ERROR);
                }
                MockClientHttpResponse response = new MockClientHttpResponse(
                        reply(url, storm, now.isBefore(stormTo), now).getBytes(StandardCharsets.UTF_8),
                        HttpStatus.OK);
                response.getHeaders().setContentType(MediaType.APPLICATION_JSON);
                return response;
            }
        }).build();
        NoaaSwpcClient client = NoaaSwpcTestClients.inline(restClient, PROPERTIES, clock);
        AuroraStateCache stateCache = new AuroraStateCache(clock);
        AuroraOrchestrator orchestrator = new AuroraOrchestrator(client, weatherTriage, stateCache,
                locationRepository, PROPERTIES, evaluationService, modelSelectionService, snapshotStore,
                new AuroraNightWindows(new SolarService()), clock);

        List<String> seen = new ArrayList<>();
        for (Instant now = START; !now.isAfter(end); now = now.plus(Duration.ofMinutes(1))) {
            client.getOrRefreshAsyncKp();
            client.getOrRefreshAsyncKpForecast();
            client.getOrRefreshAsyncOvation();
            client.getOrRefreshAsyncViewline();
            client.getOrRefreshAsyncSolarWind();
            if (ChronoUnit.MINUTES.between(START, now) % 5 == 0) {
                AuroraPollOutcome outcome = poll(orchestrator, ZonedDateTime.now(clock));
                if (outcome.action() == AuroraStateCache.Action.NOTIFY
                        || outcome.action() == AuroraStateCache.Action.CLEAR) {
                    seen.add(now.toString().substring(5, 16).replace('T', ' ') + " " + outcome.action());
                }
            }
            clock.advance(Duration.ofMinutes(1));
        }

        assertThat(String.join("; ", seen)).isEqualTo(transitions);
        assertThat(stateCache.isActive()).isFalse();
        // Readers alone would ask 4 + 96 a day; the poller adds at most one every five minutes.
        int mostPerFeed = 4 + minutesDown / 15 + minutesDown / 5 + 1;
        assertThat(outageRequests.entrySet().stream()
                .filter(e -> !e.getKey().equals(NOAA.getOvationUrl()))
                .allMatch(e -> e.getValue() <= mostPerFeed)).as("%s", outageRequests).isTrue();
        // The oval and the viewline are two feeds of one address.
        assertThat(outageRequests.getOrDefault(NOAA.getOvationUrl(), 0)).isLessThanOrEqualTo(2 * mostPerFeed);
    }

    private static AuroraPollOutcome poll(AuroraOrchestrator orchestrator, ZonedDateTime now) {
        LocalDate evening = now.getHour() < 7 ? now.toLocalDate().minusDays(1) : now.toLocalDate();
        TonightWindow tonight = new TonightWindow(evening.atTime(17, 0).atZone(ZoneOffset.UTC),
                evening.plusDays(1).atTime(7, 0).atZone(ZoneOffset.UTC));
        return now.isBefore(tonight.dusk())
                ? orchestrator.runForecastLookahead(tonight, now)
                : orchestrator.runNightPoll(tonight, now);
    }

    /** What NOAA would say at {@code now}. */
    private static String reply(String url, String storm, boolean stormOn, Instant now) {
        Instant block = now.truncatedTo(ChronoUnit.DAYS)
                .plus(Duration.ofHours(now.atZone(ZoneOffset.UTC).getHour() / 3 * 3L));
        if (url.equals(NOAA.getKpUrl())) {
            return rows(block, -4, 0, "Kp", 2.0);
        }
        if (url.equals(NOAA.getKpForecastUrl())) {
            return rows(block, -8, 24, "kp", stormOn && storm.equals("forecast") ? 5.33 : 2.0);
        }
        if (url.equals(NOAA.getOvationUrl())) {
            return "{\"Observation Time\":\"" + now.minus(Duration.ofMinutes(3)) + "\",\"coordinates\":[[0,55,"
                    + (stormOn && storm.equals("ovation") ? 35 : 5) + "]]}";
        }
        return "[]";
    }

    private static String rows(Instant block, int from, int to, String field, double kp) {
        return IntStream.range(from, to)
                .mapToObj(i -> "{\"time_tag\":\"" + block.plus(Duration.ofHours(3L * i)).toString().replace("Z", "")
                        + "\",\"" + field + "\":" + kp + "}")
                .collect(Collectors.joining(",", "[", "]"));
    }
}
