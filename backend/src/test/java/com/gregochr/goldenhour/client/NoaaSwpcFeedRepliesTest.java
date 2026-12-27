package com.gregochr.goldenhour.client;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.model.AuroraViewlineResponse;
import com.gregochr.goldenhour.model.AuroraViewlineResponse.ViewlinePoint;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.model.SpaceWeatherAlert;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * What each NOAA feed's value, age and log lines are for every shape of reply, pinned through the
 * client's fetch methods so they hold wherever the parsing lives. These numbers decide whether an
 * aurora alert goes out.
 */
class NoaaSwpcFeedRepliesTest {

    private static final AuroraProperties PROPERTIES = new AuroraProperties();
    private static final String KP_URL = PROPERTIES.getNoaa().getKpUrl();
    private static final String FORECAST_URL = PROPERTIES.getNoaa().getKpForecastUrl();
    private static final String OVATION_URL = PROPERTIES.getNoaa().getOvationUrl();
    private static final String MAG_URL = PROPERTIES.getNoaa().getSolarWindUrl();
    private static final String PLASMA_URL = PROPERTIES.getNoaa().getSolarWindPlasmaUrl();
    private static final String ALERTS_URL = PROPERTIES.getNoaa().getAlertsUrl();

    private static final Instant START = Instant.parse("2025-08-01T00:00:00Z");
    private static final ZonedDateTime T0 = ZonedDateTime.parse("2025-08-01T00:00:00Z");
    private static final ZonedDateTime T3 = ZonedDateTime.parse("2025-08-01T03:00:00Z");

    private static final String GOOD_KP = """
            [{"time_tag":"2025-08-01T00:00:00","Kp":2.0}]""";
    private static final String GOOD_FORECAST = """
            [{"time_tag":"2025-08-01T00:00:00","kp":2.0}]""";
    private static final String GOOD_OVATION = """
            {"Forecast Time":"2025-08-01T00:00:00Z","coordinates":[[0,55,10]]}""";
    private static final String GOOD_MAG = """
            [{"time_tag":"2025-08-01T00:00:00","active":true,"bz_gsm":-2.0}]""";
    private static final String GOOD_PLASMA = """
            [{"time_tag":"2025-08-01T00:00:00","active":true,"proton_speed":400,"proton_density":5}]""";
    private static final String GOOD_ALERTS = """
            [{"message_type":"A","message_id":"1","issue_datetime":"2025-08-01 00:00:00","message":"m"}]""";

    private final MutableClock clock = new MutableClock();
    private final ListAppender<ILoggingEvent> appender = new ListAppender<>();
    private final Logger logger = (Logger) LoggerFactory.getLogger(NoaaSwpcClient.class);
    private RestClient.Builder builder;
    private MockRestServiceServer server;
    private Level originalLevel;

    @BeforeEach
    void setUp() {
        builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        originalLevel = logger.getLevel();
        logger.setLevel(Level.DEBUG);
        appender.start();
        logger.addAppender(appender);
    }

    @AfterEach
    void tearDown() {
        logger.detachAppender(appender);
        logger.setLevel(originalLevel);
    }

    private NoaaSwpcClient client() {
        return new NoaaSwpcClient(builder.build(), PROPERTIES, new ObjectMapper(), clock);
    }

    private void reply(String url, String body) {
        server.expect(requestTo(url)).andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
    }

    private List<String> lines(Level level) {
        return appender.list.stream()
                .filter(e -> e.getLevel() == level)
                .map(ILoggingEvent::getFormattedMessage)
                .toList();
    }

    /**
     * A good reply, then {@code next} once the value is stale. A readable {@code next} replaces the
     * value and restarts its age; an unreadable one keeps both the value and the old age, so the
     * following call asks again.
     */
    private <T> T secondReply(String url, int staleAfter, String good, String next,
            boolean unreadable, Function<NoaaSwpcClient, T> fetch, String failure) {
        reply(url, good);
        reply(url, next);
        if (unreadable) {
            reply(url, good);
        }
        NoaaSwpcClient client = client();
        T first = fetch.apply(client);
        clock.advanceMinutes(staleAfter);

        T second = fetch.apply(client);
        T third = fetch.apply(client);

        server.verify();
        if (unreadable) {
            assertThat(second).isSameAs(first);
            assertThat(third).isEqualTo(first).isNotSameAs(first);
            assertThat(lines(Level.WARN)).singleElement().asString().startsWith(failure);
        } else {
            assertThat(third).isSameAs(second);
            assertThat(lines(Level.WARN)).isEmpty();
        }
        return second;
    }

    private List<KpReading> kpAfter(String next, boolean unreadable) {
        return secondReply(KP_URL, 16, GOOD_KP, next, unreadable, NoaaSwpcClient::fetchKp,
                "NOAA Kp fetch failed (retaining cached): ");
    }

    private List<KpForecast> forecastAfter(String next, boolean unreadable) {
        return secondReply(FORECAST_URL, 16, GOOD_FORECAST, next, unreadable,
                NoaaSwpcClient::fetchKpForecast, "NOAA Kp forecast fetch failed (retaining cached): ");
    }

    private OvationReading ovationAfter(String next, boolean unreadable) {
        return secondReply(OVATION_URL, 6, GOOD_OVATION, next, unreadable,
                NoaaSwpcClient::fetchOvation, "NOAA OVATION fetch failed (retaining cached): ");
    }

    private AuroraViewlineResponse viewlineAfter(String next, boolean unreadable) {
        return secondReply(OVATION_URL, 6, GOOD_OVATION, next, unreadable,
                NoaaSwpcTestClients::viewline, "NOAA OVATION fetch failed (retaining cached): ");
    }

    private List<SpaceWeatherAlert> alertsAfter(String next, boolean unreadable) {
        return secondReply(ALERTS_URL, 6, GOOD_ALERTS, next, unreadable,
                NoaaSwpcClient::fetchAlerts, "NOAA alerts fetch failed (retaining cached): ");
    }

    private List<SolarWindReading> windAfter(String mag, String plasma, boolean unreadable) {
        reply(MAG_URL, GOOD_MAG);
        reply(PLASMA_URL, GOOD_PLASMA);
        reply(MAG_URL, mag);
        reply(PLASMA_URL, plasma);
        if (unreadable) {
            reply(MAG_URL, GOOD_MAG);
            reply(PLASMA_URL, GOOD_PLASMA);
        }
        NoaaSwpcClient client = client();
        List<SolarWindReading> first = client.fetchSolarWind();
        clock.advanceMinutes(2);

        List<SolarWindReading> second = client.fetchSolarWind();
        List<SolarWindReading> third = client.fetchSolarWind();

        server.verify();
        if (unreadable) {
            assertThat(second).isSameAs(first);
            assertThat(third).isEqualTo(first).isNotSameAs(first);
            assertThat(lines(Level.WARN)).singleElement().asString()
                    .startsWith("NOAA solar wind fetch failed (retaining cached): ");
        } else {
            assertThat(third).isEqualTo(second);
            assertThat(lines(Level.WARN)).isEmpty();
        }
        return second;
    }

    // ── a reply that holds nothing ───────────────────────────────────────────

    @ParameterizedTest
    @ValueSource(strings = {"<html>", "[]"})
    @DisplayName("the cached forecast is still the first list after a stale reply that cannot be used")
    void cachedForecastSurvivesAnUnusableReply(String next) {
        reply(FORECAST_URL, GOOD_FORECAST);
        reply(FORECAST_URL, next);
        NoaaSwpcClient client = client();
        List<KpForecast> first = client.fetchKpForecast();
        clock.advanceMinutes(16);

        client.fetchKpForecast();

        server.verify();
        assertThat(client.getCachedKpForecast()).isSameAs(first);
    }

    @Test
    @DisplayName("on a cold start an empty Kp or forecast reply reads as an unreadable one, with one warning")
    void coldStartKpFeeds() {
        reply(KP_URL, "[]");
        reply(FORECAST_URL, "{}");
        NoaaSwpcClient client = client();

        assertThat(client.fetchKp()).isEmpty();
        assertThat(client.fetchKpForecast()).isEmpty();
        assertThat(client.getCachedKpForecast()).isNull();

        server.verify();
        assertThat(lines(Level.WARN)).containsExactly(
                "NOAA Kp fetch failed (retaining cached): no usable Kp reading in the reply",
                "NOAA Kp forecast fetch failed (retaining cached): no Kp forecast block still to come in the reply");
    }

    @Test
    @DisplayName("on a cold start an OVATION reply without coordinates gives no reading and no viewline")
    void coldStartOvationFeeds() {
        reply(OVATION_URL, "{}");
        reply(OVATION_URL, "{\"coordinates\":[]}");
        NoaaSwpcClient client = client();

        assertThat(client.fetchOvation()).isNull();
        AuroraViewlineResponse line = NoaaSwpcTestClients.viewline(client);

        server.verify();
        assertThat(line.summary()).isEqualTo("Aurora viewline unavailable");
        assertInactive(line);
        assertThat(lines(Level.WARN)).containsExactly(
                "NOAA OVATION fetch failed (retaining cached): no usable OVATION point at 55 N in the reply",
                "NOAA OVATION fetch failed (retaining cached): no usable OVATION point at 55 N in the reply");
    }

    @Test
    @DisplayName("a Kp reply with one usable row among unusable ones is accepted")
    void partlyUsableKpReplyIsAccepted() {
        assertThat(kpAfter("[{\"time_tag\":\"soon\",\"Kp\":9},{\"time_tag\":\"2025-08-01T03:00:00\",\"Kp\":6}]",
                false)).containsExactly(new KpReading(T3, 6.0));
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "{\"coordinates\":[[0,54,90]]}", "{\"coordinates\":[[0,55]]}", "{\"coordinates\":[[0,55,null]]}",
        "{\"coordinates\":[[0,55,\"high\"]]}", "{\"coordinates\":[[0,55,\"-9999.9\"]]}"})
    @DisplayName("an OVATION grid without a readable point at 55 N keeps the reading and the line")
    void gridWithNothingAtTheTargetLatitude(String body) {
        reply(OVATION_URL, GOOD_OVATION);
        reply(OVATION_URL, body);
        reply(OVATION_URL, body);
        NoaaSwpcClient client = client();
        OvationReading reading = client.fetchOvation();
        AuroraViewlineResponse line = NoaaSwpcTestClients.viewline(client);
        clock.advanceMinutes(6);

        assertThat(client.fetchOvation()).isSameAs(reading);
        assertThat(NoaaSwpcTestClients.viewline(client)).isSameAs(line);
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "{\"coordinates\":[[0,55,\"40\"]]}", "{\"coordinates\":[[0,\"55\",40]]}",
        "{\"coordinates\":[[0,\"55\",\"40\"]]}"})
    @DisplayName("an OVATION grid whose numbers come as text is read")
    void gridWithNumbersAsText(String body) {
        reply(OVATION_URL, body);
        NoaaSwpcClient client = client();

        assertThat(client.fetchOvation().probabilityAtLatitude()).isEqualTo(40.0);
        assertThat(NoaaSwpcTestClients.viewline(client).points()).containsExactly(point(0, 55));
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "[{\"time_tag\":\"2025-07-31T21:00:00\",\"kp\":2}]",
        "[{\"time_tag\":\"2025-07-31T18:00:00\",\"kp\":8},{\"time_tag\":\"2025-07-31T21:16:00\",\"kp\":8}]"})
    @DisplayName("a forecast with no block ending after now keeps the value and its age")
    void forecastOfPastBlocksOnly(String body) {
        assertThat(forecastAfter(body, true)).containsExactly(new KpForecast(T0, T3, 2.0));
    }

    // ── Kp and Kp forecast ───────────────────────────────────────────────────

    @ParameterizedTest
    @ValueSource(strings = {"", "[{\"time_tag\":\"2025-08-01T00:00:00\",\"Kp\":2", "<html>",
            "[[\"h\",\"h\"],[{},\"2.0\"]]"})
    @DisplayName("an empty, truncated or unreadable Kp reply keeps the value and its age")
    void kpUnreadable(String body) {
        assertThat(kpAfter(body, true)).containsExactly(new KpReading(T0, 2.0));
    }

    @ParameterizedTest
    @ValueSource(strings = {"[]", "{}", "[[\"time_tag\",\"Kp\"]]",
            "[{\"time_tag\":\"2025-08-01T00:00:00\",\"kp\":2}]",
            "[{\"when\":\"2025-08-01T00:00:00\",\"Kp\":2}]",
            "[{\"time_tag\":\"2025-08-01T00:00:00\",\"Kp\":null}]",
            "[{\"time_tag\":\"2025-08-01T00:00:00\",\"Kp\":\"high\"}]",
            "[{\"time_tag\":\"soon\",\"Kp\":2}]", "[[\"h\",\"h\"],[\"2025-08-01 00:00:00\"]]",
            "[{\"time_tag\":{},\"Kp\":2}]"})
    @DisplayName("an empty list, header row, renamed column or bad number keeps the value and its age")
    void kpReadableButEmpty(String body) {
        assertThat(kpAfter(body, true)).containsExactly(new KpReading(T0, 2.0));
    }

    @Test
    @DisplayName("Kp rows stay in the order sent, doubled rows and all, so the last row is the latest")
    void kpKeepsRowOrder() {
        String body = """
                [{"time_tag":"2025-08-01T03:00:00","Kp":6,"extra":{"a":1}},
                 {"time_tag":"2025-08-01T00:00:00","Kp":"1.5"},
                 {"time_tag":"2025-08-01T00:00:00","Kp":"1.5"},
                 ["2025-08-01 00:00:00","9","taken as the header"],
                 ["2025-08-01 03:00:00","4","x"]]""";

        assertThat(kpAfter(body, false)).containsExactly(
                new KpReading(T3, 6.0), new KpReading(T0, 1.5), new KpReading(T0, 1.5),
                new KpReading(T3, 4.0));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "[{\"time_tag\":\"2025-08-01T00:00:00\",\"kp\":2", "<html>",
            "[[\"h\",\"h\"],[{},\"2.0\"]]"})
    @DisplayName("an empty, truncated or unreadable forecast reply keeps the value and its age")
    void forecastUnreadable(String body) {
        assertThat(forecastAfter(body, true))
                .containsExactly(new KpForecast(T0, T3, 2.0));
    }

    @ParameterizedTest
    @ValueSource(strings = {"[]", "[[\"time_tag\",\"Kp\"]]",
            "[{\"time_tag\":\"2025-08-01T00:00:00\",\"Kp\":2}]",
            "[{\"time_tag\":\"2025-08-01T00:00:00\",\"kp\":\"-9999.9\"}]",
            "[{\"time_tag\":\"soon\",\"kp\":2}]", "[{\"time_tag\":{},\"kp\":2}]"})
    @DisplayName("an empty list, header row, renamed column or bad number keeps the forecast and its age")
    void forecastReadableButEmpty(String body) {
        assertThat(forecastAfter(body, true)).containsExactly(new KpForecast(T0, T3, 2.0));
    }

    @Test
    @DisplayName("forecast windows stay in the order sent and are three hours long")
    void forecastKeepsRowOrder() {
        String body = """
                [["time_tag","kp","observed"],
                 ["2025-08-01 03:00:00","5","predicted"],
                 ["2025-08-01 00:00:00","3","observed"]]""";

        assertThat(forecastAfter(body, false)).containsExactly(
                new KpForecast(T3, T3.plusHours(3), 5.0), new KpForecast(T0, T3, 3.0));
    }

    @Test
    @DisplayName("an unparseable time is logged at DEBUG on the client's logger and the row is dropped")
    void unparseableTimeIsLoggedAtDebug() {
        kpAfter("[{\"time_tag\":\"soon\",\"Kp\":2}]", true);

        assertThat(lines(Level.DEBUG)).containsExactly(
                "Could not parse NOAA datetime 'soon': Text 'soonZ' could not be parsed at index 0");
    }

    @Test
    @DisplayName("a row without a number is dropped before its time is read")
    void badNumberSkipsTheTime() {
        kpAfter("[{\"time_tag\":\"soon\",\"Kp\":null},[\"h\"],[\"soon\",\"x\"]]", true);

        assertThat(lines(Level.DEBUG)).isEmpty();
    }

    // ── OVATION ──────────────────────────────────────────────────────────────

    @ParameterizedTest
    @ValueSource(strings = {"", "{\"coordinates\":[[0,55,1", "<html>",
            "{\"coordinates\":[[0,\"north\",1]]}", "{\"coordinates\":[[0,55,\"high\"]]}"})
    @DisplayName("an empty, truncated or unreadable OVATION reply keeps the reading and its age")
    void ovationUnreadable(String body) {
        assertThat(ovationAfter(body, true)).isEqualTo(new OvationReading(T0, 10.0, 55.0));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
        "{\"coordinates\":[[0,55],[0,54,90],[0,55,0],[0,56,90]]}     | 0",
        "{\"coordinates\":[[0,55,null],[0,55,0]]}                    | 0",
        "{\"coordinates\":[[180,55,9],[0,55,3],[0,55,3]],\"x\":1}    | 5",
        "{\"Forecast Time\":{},\"coordinates\":[[0,55,1]]}           | 1",
    })
    @DisplayName("a readable OVATION reply without a usable point reads as zero, timed now")
    void ovationReadable(String body, double probability) {
        ZonedDateTime before = ZonedDateTime.now(ZoneOffset.UTC);

        OvationReading reading = ovationAfter(body, false);

        assertThat(reading.probabilityAtLatitude()).isEqualTo(probability);
        assertThat(reading.latitude()).isEqualTo(55.0);
        assertThat(reading.forecastTime()).isBetween(before, ZonedDateTime.now(ZoneOffset.UTC));
    }

    @ParameterizedTest
    @ValueSource(strings = {"[]", "{}", "{\"coordinates\":[]}", "{\"points\":[[0,55,90]]}"})
    @DisplayName("an OVATION reply with no coordinates keeps the reading and its age")
    void ovationNoCoordinates(String body) {
        assertThat(ovationAfter(body, true)).isEqualTo(new OvationReading(T0, 10.0, 55.0));
    }

    // ── viewline ─────────────────────────────────────────────────────────────

    private static ViewlinePoint point(double longitude, double latitude) {
        return new ViewlinePoint(longitude, latitude);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "{\"coordinates\":[[0,55,1", "<html>",
            "{\"coordinates\":[[90,\"north\",9]]}", "{\"coordinates\":[[90,55,\"high\"]]}"})
    @DisplayName("an unreadable viewline reply, even a bad value outside the UK, keeps the line and its age")
    void viewlineUnreadable(String body) {
        assertThat(viewlineAfter(body, true).points()).containsExactly(point(0, 55));
    }

    @Test
    @DisplayName("a reading whose line cannot be read is kept, and the line answer is the unavailable one")
    void readingWithoutALine() {
        reply(OVATION_URL, "{\"coordinates\":[[\"east\",55,9]]}");
        NoaaSwpcClient client = client();

        assertThat(client.fetchOvation().probabilityAtLatitude()).isEqualTo(9.0);
        AuroraViewlineResponse line = NoaaSwpcTestClients.viewline(client);

        assertThat(line.summary()).isEqualTo("Aurora viewline unavailable");
        assertThat(line.points()).isEmpty();
        assertThat(line.active()).isFalse();
        assertThat(lines(Level.WARN)).singleElement().asString()
                .startsWith("NOAA OVATION viewline not read (keeping the reading): ");
        server.verify();
    }

    @ParameterizedTest
    @ValueSource(strings = {"[]", "{}", "{\"coordinates\":[]}", "{\"points\":[[0,55,90]]}"})
    @DisplayName("a viewline reply with no coordinates keeps the line and its age")
    void viewlineNoData(String body) {
        AuroraViewlineResponse line = viewlineAfter(body, true);

        assertThat(line.points()).containsExactly(point(0, 55));
        assertThat(line.active()).isTrue();
        assertThat(line.asOf()).isEqualTo(T0);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "{\"coordinates\":[[0,55,4]]}", "{\"coordinates\":[[0,55],[90,55,0]]}",
        "{\"coordinates\":[[13,55,9],[347,55,9]]}", "{\"coordinates\":[[180,55,9],[181,55,9]]}",
        "{\"coordinates\":[[0,55,null],[90,55,0]]}"})
    @DisplayName("no point over the threshold in the UK range is an inactive line")
    void viewlineNothingOverThreshold(String body) {
        AuroraViewlineResponse line = viewlineAfter(body, false);

        assertThat(line.summary()).isEqualTo("No significant aurora in UK range");
        assertInactive(line);
    }

    private static void assertInactive(AuroraViewlineResponse line) {
        assertThat(line.points()).isEmpty();
        assertThat(line.southernmostLatitude()).isEqualTo(90.0);
        assertThat(line.active()).isFalse();
        assertThat(line.isForecast()).isFalse();
        assertThat(line.kp()).isNull();
        assertThat(line.asOf()).isNull();
    }

    @Test
    @DisplayName("the grid's edges are included, on both sides of 0 and 360")
    void viewlineGridEdges() {
        String body = """
                {"Forecast Time":"2025-08-01T03:00:00Z","coordinates":[
                 [348,58,5],[-12,59,5],[0,54,5],[360,52,5],[4,50,5],[364,49,5],
                 [347,10,99],[5,10,99],[181,10,99],[90,55,0]]}""";

        AuroraViewlineResponse line = viewlineAfter(body, false);

        // Each longitude takes its southernmost point; 360 folds onto 0 and 364 onto 4.
        assertThat(line.points()).containsExactly(
                point(-12, (58 + 52 + 49) / 3.0), point(0, (58 + 52 + 49) / 3.0),
                point(4, (58 + 52 + 49) / 3.0));
        assertThat(line.forecastTime()).isEqualTo(T3);
        assertThat(line.asOf()).isEqualTo(T3);
        assertThat(line.active()).isTrue();
        assertThat(line.isForecast()).isFalse();
        assertThat(line.kp()).isNull();
    }

    @Test
    @DisplayName("a fractional longitude counts towards the nearest whole one")
    void viewlineRoundsLongitude() {
        AuroraViewlineResponse line = viewlineAfter("{\"coordinates\":[[356.4,55,9],[2.6,55,9]]}", false);

        assertThat(line.points()).containsExactly(point(-4, 55), point(3, 55));
    }

    @Test
    @DisplayName("points are smoothed over two neighbours each side, in longitude order")
    void viewlineSmooths() {
        String body = """
                {"coordinates":[[3,66,9],[0,50,9],[2,62,9],[1,54,9],[358,70,9],[0,51,9],[359,60,9],[90,55,0]]}""";

        AuroraViewlineResponse line = viewlineAfter(body, false);

        assertThat(line.points()).containsExactly(
                point(-2, 60.0), point(-1, 58.5), point(0, 59.2), point(1, 58.4), point(2, 58.0),
                point(3, (54 + 62 + 66) / 3.0));
        assertThat(line.southernmostLatitude()).isEqualTo(58.0);
        assertThat(line.summary()).isEqualTo("Visible as far south as northern Scotland");
    }

    @ParameterizedTest
    @CsvSource({
        "51, Visible across the whole of the UK", "51.1, Visible as far south as the Midlands",
        "53, Visible as far south as the Midlands", "53.1, Visible as far south as northern England",
        "55, Visible as far south as northern England",
        "55.1, Visible as far south as central Scotland",
        "57, Visible as far south as central Scotland",
        "57.1, Visible as far south as northern Scotland",
        "59, Visible as far south as northern Scotland",
        "59.1, Faint aurora possible in far north Scotland"})
    @DisplayName("each summary band includes its northern edge")
    void summaryBandEdges(double latitude, String summary) {
        assertThat(client().viewlineSummary(latitude)).isEqualTo(summary);
    }

    // ── solar wind ───────────────────────────────────────────────────────────

    @ParameterizedTest
    @ValueSource(strings = {"", "[{\"time_tag\":\"2025-08-01T00:00:00\",\"bz_gsm\":", "<html>",
            "[{\"time_tag\":\"x\",\"bz_gsm\":{}}]"})
    @DisplayName("an unreadable mag or plasma reply keeps the readings and their age")
    void windUnreadable(String bad) {
        assertThat(windAfter(bad, GOOD_PLASMA, true)).containsExactly(new SolarWindReading(T0, -2, 400, 5));
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "[{\"time_tag\"", "<html>"})
    @DisplayName("an unreadable plasma reply alone also keeps the readings")
    void windPlasmaUnreadable(String bad) {
        assertThat(windAfter(GOOD_MAG, bad, true)).containsExactly(new SolarWindReading(T0, -2, 400, 5));
    }

    @ParameterizedTest
    @ValueSource(strings = {"[]", "{}", "[[\"time_tag\",\"bz_gsm\"]]", "[{\"time_tag\":{},\"bz_gsm\":1}]",
            "[{\"time_tag\":\"2025-08-01T00:00:00\",\"bz\":1}]",
            "[{\"time_tag\":\"2025-08-01T00:00:00\",\"bz_gsm\":null}]",
            "[{\"time_tag\":\"2025-08-01T00:00:00\",\"bz_gsm\":\"south\"}]",
            "[{\"time_tag\":\"2025-08-01T00:00\",\"bz_gsm\":1,\"active\":false},"
                    + "{\"time_tag\":\"2025-08-01T00\",\"bz_gsm\":1,\"active\":true}]"})
    @DisplayName("a mag reply with no usable Bz replaces the readings with nothing")
    void windNoBz(String mag) {
        assertThat(windAfter(mag, GOOD_PLASMA, false)).isEmpty();
    }

    @ParameterizedTest
    @ValueSource(strings = {"[]", "[{\"time_tag\":\"2025-08-01T00:00:00\",\"speed\":1}]",
            "[{\"time_tag\":\"2025-08-01T00:00:00\",\"proton_speed\":null,\"proton_density\":\"x\"}]"})
    @DisplayName("Bz without usable plasma reads with zero speed and density")
    void windNoPlasma(String plasma) {
        assertThat(windAfter(GOOD_MAG, plasma, false)).containsExactly(new SolarWindReading(T0, -2, 0, 0));
    }

    @Test
    @DisplayName("rows are merged by minute, the first usable row winning, and sorted oldest first")
    void windMergesByMinute() {
        String mag = """
                [{"time_tag":"2025-08-01 00:02:30","bz_gsm":3,"extra":1},
                 {"time_tag":"2025-08-01T00:01:00","bz_gsm":null},
                 {"time_tag":"2025-08-01T00:01:10","bz_gsm":-1},
                 {"time_tag":"2025-08-01T00:01:50","bz_gsm":-9},
                 {"time_tag":"2025-08-01T00:00:00","bz_gsm":1}]""";
        String plasma = """
                [{"time_tag":"2025-08-01T00:02:00","proton_speed":null,"proton_density":null},
                 {"time_tag":"2025-08-01T00:02:10","proton_speed":500},
                 {"time_tag":"2025-08-01T00:02:20","proton_speed":1,"proton_density":1},
                 {"time_tag":"2025-08-01T00:01:00","proton_density":7}]""";

        assertThat(windAfter(mag, plasma, false)).containsExactly(
                new SolarWindReading(T0, 1, 0, 0),
                new SolarWindReading(T0.plusMinutes(1), -1, 0, 7),
                new SolarWindReading(T0.plusMinutes(2), 3, 500, 0));
    }

    @Test
    @DisplayName("a row without the active flag is ignored beside one that has it")
    void windIgnoresUnflaggedRows() {
        String mag = """
                [{"time_tag":"2025-08-01T00:01:00","bz_gsm":-9},
                 {"time_tag":"2025-08-01T00:00:00","bz_gsm":1,"active":true}]""";

        assertThat(windAfter(mag, "[]", false)).containsExactly(new SolarWindReading(T0, 1, 0, 0));
    }

    @Test
    @DisplayName("only the newest sixty minutes are kept")
    void windKeepsNewestSixty() {
        List<String> rows = new ArrayList<>();
        for (int minute = 61; minute >= 0; minute--) {
            rows.add("{\"time_tag\":\"" + T0.plusMinutes(minute).toLocalDateTime() + ":00\",\"bz_gsm\":1}");
        }

        List<SolarWindReading> readings = windAfter("[" + String.join(",", rows) + "]", "[]", false);

        assertThat(readings).hasSize(60);
        assertThat(readings.getFirst().timestamp()).isEqualTo(T0.plusMinutes(2));
        assertThat(readings.getLast().timestamp()).isEqualTo(T0.plusMinutes(61));
    }

    // ── alerts ───────────────────────────────────────────────────────────────

    @ParameterizedTest
    @ValueSource(strings = {"", "[{\"message_type\":\"A\"", "<html>"})
    @DisplayName("an empty, truncated or unreadable alerts reply keeps the alerts and their age")
    void alertsUnreadable(String body) {
        assertThat(alertsAfter(body, true)).containsExactly(new SpaceWeatherAlert("A", "1", T0, "m"));
    }

    @ParameterizedTest
    @ValueSource(strings = {"[]", "{}"})
    @DisplayName("an empty alerts list replaces the alerts with nothing")
    void alertsEmpty(String body) {
        assertThat(alertsAfter(body, false)).isEmpty();
    }

    @Test
    @DisplayName("alert rows with missing, renamed or null fields are kept in order, blank and timed now")
    void alertsMissingFields() {
        ZonedDateTime before = ZonedDateTime.now(ZoneOffset.UTC);

        List<SpaceWeatherAlert> alerts = alertsAfter(
                "[{\"type\":\"A\",\"extra\":1},{\"message_id\":\"2\",\"message\":null,"
                        + "\"issue_datetime\":\"2025-08-01 03:00:00.123\"}]", false);

        assertThat(alerts).hasSize(2);
        SpaceWeatherAlert blank = alerts.getFirst();
        assertThat(List.of(blank.messageType(), blank.messageId(), blank.message()))
                .containsExactly("", "", "");
        assertThat(blank.issueDatetime()).isBetween(before, ZonedDateTime.now(ZoneOffset.UTC));
        assertThat(alerts.getLast()).isEqualTo(new SpaceWeatherAlert("", "2", T3, ""));
    }

    /** A clock the test advances by hand. */
    private static final class MutableClock extends Clock {
        private Instant now = START;

        void advanceMinutes(long minutes) {
            now = now.plus(Duration.ofMinutes(minutes));
        }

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
    }
}
