package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.AppenderBase;
import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.entity.TideFetchEntity;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.TideFetchResult;
import com.gregochr.goldenhour.model.TideSourceChange;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentMatcher;
import org.mockito.Mock;
import org.mockito.invocation.Invocation;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.client.RestClient;

import java.lang.reflect.Method;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Optional;
import java.util.function.Consumer;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import java.util.stream.StreamSupport;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mockingDetails;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * Pins the order, arguments, dates and coordinates of every call {@link WorldTidesIngestionService}
 * makes, and the lines it logs, so that moving code out of it cannot change what WorldTides is asked
 * or what is stored.
 *
 * <p>Nothing here can reach WorldTides: the {@link RestClient} is bound to a
 * {@link MockRestServiceServer}, which answers in-process and fails any request it did not expect.
 * The recorded call log holds every repository, recorder, metrics and eviction invocation and every
 * HTTP request, in the order they happened.
 */
@ExtendWith(MockitoExtension.class)
class WorldTidesIngestionPinTest {

    private static final String SEED_URL = "https://www.worldtides.info/api/v3?extremes&lat=55.7702"
            + "&lon=-2.0054&start=1804204800&length=8380800&key=test-key";
    private static final List<String> FORWARD_REASONS = List.of(TideFetchEntity.SEED,
            TideFetchEntity.RESEED, TideFetchEntity.TAIL, TideFetchEntity.POINT_CHANGE);
    private static final LocalDateTime START_OF_DAY = LocalDateTime.of(2027, 3, 5, 0, 0);
    private static final LocalDateTime HORIZON = LocalDateTime.of(2027, 6, 10, 0, 0);
    private static final double LAT = 55.7702;
    private static final double LON = -2.0054;
    private static final double EDGE = 1e-6;

    @Mock private TideExtremeRepository tideExtremeRepository;
    @Mock private TideFetchRepository tideFetchRepository;
    @Mock private TideFetchRecorder tideFetchRecorder;
    @Mock private WorldTidesProperties worldTidesProperties;
    @Mock private JobRunService jobRunService;
    @Mock private Consumer<Long> evictions;
    @Mock private Consumer<String> requests;

    private final List<ILoggingEvent> logged = new ArrayList<>();
    private Logger tideLogger;
    private Level previousLevel;
    private AppenderBase<ILoggingEvent> appender;
    private MockRestServiceServer server;
    private RestClient restClient;

    @BeforeEach
    void setUp() {
        tideLogger = (Logger) LoggerFactory.getLogger(TideService.class);
        previousLevel = tideLogger.getLevel();
        tideLogger.setLevel(Level.DEBUG);
        appender = new AppenderBase<>() {
            @Override
            protected void append(ILoggingEvent event) {
                logged.add(event);
            }
        };
        appender.start();
        tideLogger.addAppender(appender);
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).ignoreExpectOrder(true).build();
        restClient = builder.build();
    }

    @AfterEach
    void tearDown() {
        tideLogger.detachAppender(appender);
        tideLogger.setLevel(previousLevel);
    }

    // -------------------------------------------------------------------------
    // Shared set-up
    // -------------------------------------------------------------------------

    private WorldTidesIngestionService service(String now) {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        return unkeyed(now);
    }

    /** A service for the window decision alone, which reads no API key. */
    private WorldTidesIngestionService unkeyed(String now) {
        return new WorldTidesIngestionService(restClient, tideExtremeRepository, tideFetchRepository,
                tideFetchRecorder, worldTidesProperties, jobRunService, evictions,
                Clock.fixed(Instant.parse(now), ZoneOffset.UTC));
    }

    private WorldTidesIngestionService service() {
        return service("2027-03-05T09:00:00Z");
    }

    private void answer(ExpectedCount count, HttpStatus status, String body) {
        server.expect(count, request -> requests.accept(request.getURI().toString()))
                .andRespond(withStatus(status).body(body).contentType(MediaType.APPLICATION_JSON));
    }

    /** Answers each request with a tide every six hours of the span it asks for. */
    private void answerTides(ExpectedCount count) {
        server.expect(count, request -> requests.accept(request.getURI().toString()))
                .andRespond(request -> FakeWorldTides.tides(request.getURI()).createResponse(request));
    }

    private void answerOnce(String body) {
        server.expect(request -> requests.accept(request.getURI().toString()))
                .andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
    }

    /** A good answer holding {@code extremes}, or one ordinary high water when none is named. */
    private static String body(String... extremes) {
        String listed = extremes.length == 0 ? defaultExtreme() : String.join(",", extremes);
        return "{\"status\":200,\"extremes\":[" + listed + "]}";
    }

    /** A full answer: a high water every six hours from {@code from} up to {@code to}. */
    private static String fullBody(LocalDateTime from, LocalDateTime to) {
        return body(InMemoryTides.rowsEverySixHours(from, to).stream()
                .map(row -> extreme(row.getEventTime().toInstant(ZoneOffset.UTC).toString(), "4", "High"))
                .toArray(String[]::new));
    }

    private static String defaultExtreme() {
        return extreme("2027-03-05T06:00:00Z", "4", "High");
    }

    private static String sourced(String atlas, String station, String lat, String lon) {
        return "{\"status\":200,\"atlas\":" + atlas + ",\"station\":" + station + ",\"responseLat\":" + lat
                + ",\"responseLon\":" + lon + ",\"extremes\":["
                // Inside both a seed's window and a tail's from a frontier 20 days out.
                + extreme("2027-03-25T06:00:00Z", "4", "High") + "]}";
    }

    private static String extreme(String time, String height, String type) {
        return "{\"dt\":" + Instant.parse(time).getEpochSecond() + ",\"height\":" + height
                + ",\"type\":\"" + type + "\"}";
    }

    private static LocationEntity location(long id, double lat, double lon) {
        return LocationEntity.builder().id(id).name("Bay " + id).lat(lat).lon(lon).build();
    }

    private static LocationEntity location() {
        return location(1L, LAT, LON);
    }

    private static TideExtremeEntity stored(String time, String height, TideExtremeType type) {
        return TideExtremeEntity.builder().locationId(1L)
                .eventTime(LocalDateTime.ofInstant(Instant.parse(time), ZoneOffset.UTC))
                .heightMetres(new BigDecimal(height)).type(type).build();
    }

    private static TideFetchEntity.TideFetchEntityBuilder previousAt(Double lat, Double lng) {
        return TideFetchEntity.builder().locationId(1L).success(true).reason(TideFetchEntity.TAIL)
                .requestLat(lat).requestLng(lng);
    }

    private void previousForward(TideFetchEntity row) {
        when(tideFetchRepository.findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(
                1L, FORWARD_REASONS)).thenReturn(Optional.of(row));
    }

    private void frontierAt(LocalDateTime frontier) {
        when(tideExtremeRepository.findLatestEventTimeFrom(1L, START_OF_DAY)).thenReturn(frontier);
        when(tideExtremeRepository.findOldestFetchedAtFrom(1L, START_OF_DAY))
                .thenReturn(START_OF_DAY.minusDays(1));
    }

    private static ArgumentMatcher<LocalDateTime> midnight() {
        return time -> time.toLocalTime().toSecondOfDay() == 0;
    }

    /** Every recorded invocation on the mocks, and every HTTP request, in the order made. */
    private List<String> calls() {
        return Stream.of(tideExtremeRepository, tideFetchRepository, tideFetchRecorder, jobRunService,
                        evictions, requests)
                .flatMap(mock -> mockingDetails(mock).getInvocations().stream())
                .sorted(Comparator.comparingInt(Invocation::getSequenceNumber))
                .map(WorldTidesIngestionPinTest::describe)
                .toList();
    }

    private static String describe(Invocation invocation) {
        return invocation.getMethod().getName() + Arrays.stream(invocation.getRawArguments())
                .map(WorldTidesIngestionPinTest::describeArgument)
                .collect(Collectors.joining(", ", "(", ")"));
    }

    private static String describeArgument(Object argument) {
        if (argument instanceof TideExtremeEntity row) {
            return row.getType() + " " + row.getEventTime() + " " + row.getHeightMetres();
        }
        if (argument instanceof TideFetchEntity row) {
            return String.join(" ", row.getReason(), String.valueOf(row.isSuccess()),
                    String.valueOf(row.getExtremesStored()), String.valueOf(row.getWindowFrom()),
                    String.valueOf(row.getWindowTo()), String.valueOf(row.getOverlapPairs()));
        }
        if (argument instanceof HttpExchange exchange) {
            return exchange.statusCode() + " " + exchange.requestUrl();
        }
        if (argument instanceof CallOutcome outcome) {
            return outcome.succeeded() + " " + outcome.errorMessage();
        }
        if (argument instanceof Iterable<?> many) {
            return StreamSupport.stream(many.spliterator(), false)
                    .map(WorldTidesIngestionPinTest::describeArgument)
                    .collect(Collectors.joining("; ", "[", "]"));
        }
        return String.valueOf(argument);
    }

    private List<String> lines() {
        return logged.stream().map(e -> e.getLevel() + " " + e.getFormattedMessage()).toList();
    }

    // -------------------------------------------------------------------------
    // The whole conversation: order, arguments, log lines
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a tail fetch makes exactly these calls, in this order, and logs exactly these lines")
    void tailFetch_callOrderAndLogs() {
        frontierAt(START_OF_DAY.plusDays(20).plusHours(6));
        answerOnce(body(extreme("2027-03-25T06:20:00Z", "4.2", "High")));
        // lenient(): the window choice first asks the same query about the last week, and gets nothing.
        lenient().when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                1L, START_OF_DAY.plusDays(13).plusHours(6), HORIZON))
                .thenReturn(List.of(stored("2027-03-25T06:00:00Z", "4.000", TideExtremeType.HIGH)));

        TideFetchResult result = service().fetchAndStoreTideExtremesWithOutcome(
                location(), JobRunEntity.builder().id(9L).build());

        String url = "https://www.worldtides.info/api/v3?extremes&lat=55.7702&lon=-2.0054"
                + "&start=1805349600&length=";
        long length = 1812585600L - 1805349600L;
        assertThat(calls()).containsExactly(
                "findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(1, "
                        + "[SEED; RESEED; TAIL; POINT_CHANGE])",
                "findLatestEventTimeFrom(1, 2027-03-05T00:00)",
                "findOldestFetchedAtFrom(1, 2027-03-05T00:00)",
                // Is the week before the horizon already held?
                "findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(1, 2027-06-02T15:00, 2027-06-10T00:00)",
                "accept(" + url + length + "&key=test-key)",
                "findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(1, "
                        + "[SEED; RESEED; TAIL; POINT_CHANGE])",
                "findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(1, 2027-03-18T06:00, 2027-06-10T00:00)",
                "deleteByLocationIdAndEventTimeBetween(1, 2027-03-25T03:20, 2027-03-25T09:20)",
                "saveAll([HIGH 2027-03-25T06:20 4.200])",
                "accept(1)",
                "findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(1, 2027-03-17T06:00, 2027-06-10T00:00)",
                "record(TAIL true 1 2027-03-18T06:00 2027-06-10T00:00 1)",
                "logMeteredApiCall(9, WORLD_TIDES, 200 " + url + length + "&key=test***, true null, null)");
        assertThat(result).isEqualTo(TideFetchResult.stored(new TideSourceChange("Bay 1", null,
                List.of("HIGH 2027-03-25T06:00 UTC -> 2027-03-25T06:20 UTC (+20 min), 4.000 m -> 4.200 m"))));
        assertThat(lines()).containsExactly(
                "INFO WorldTides \u2190 Bay 1 (55.7702, -2.0054) \u2014 2027-03-18 to 2027-06-10 "
                        + "(tail \u2014 extending stored coverage)",
                "WARN WorldTides answered only part of 2027-03-18T06:00 to 2027-06-10T00:00 for Bay 1 "
                        + "\u2014 stored tides outside it are kept",
                "INFO Stored 1 tide extremes for Bay 1 (2027-03-18 to 2027-06-10, ? credit(s)) \u2014 "
                        + "atlas=null station=null answered for (null, null)");
        assertThat(logged).allSatisfy(e -> assertThat(e.getLoggerName()).isEqualTo(TideService.class.getName()));
    }

    @Test
    @DisplayName("a place with no data is asked about the whole 97 days, once")
    void seed_requestsTheWholeWindowOnce() {
        answerOnce(body());

        service().fetchAndStoreTideExtremes(location());

        assertThat(calls().stream().filter(c -> c.startsWith("accept(http"))).containsExactly(
                "accept(" + SEED_URL + ")");
        assertThat(calls()).doesNotContain("findOldestFetchedAtFrom(1, 2027-03-05T00:00)",
                "findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(1, 2027-03-05T00:00, "
                        + "2027-06-10T00:00)");
    }

    @Test
    @DisplayName("complete data makes no request and says so at debug")
    void completeData_noRequestAndDebugLine() {
        frontierAt(HORIZON);
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), argThat(from -> from.isBefore(HORIZON)), eq(HORIZON)))
                .thenAnswer(InMemoryTides.answering(InMemoryTides.rowsEverySixHours(HORIZON.minusDays(8), HORIZON)));

        TideFetchResult result = service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(result).isEqualTo(TideFetchResult.unchanged());
        assertThat(calls()).hasSize(4);
        assertThat(lines()).containsExactly(
                "DEBUG Tides of Bay 1 are complete to 2027-06-10 \u2014 no fetch needed");
    }

    @Test
    @DisplayName("a frontier already past but still today re-buys from midnight, never earlier")
    void partialData_neverReachesBackwards() {
        frontierAt(START_OF_DAY.plusHours(1));
        answerOnce(body());

        service().fetchAndStoreTideExtremes(location());

        assertThat(calls()).contains("accept(" + SEED_URL + ")");
    }

    @Test
    @DisplayName("a tail overlap that would cross midnight by hours is clamped to midnight")
    void partialData_clampsJustBeforeMidnight() {
        frontierAt(START_OF_DAY.plusDays(7).minusSeconds(1));
        answerOnce(body());

        service().fetchAndStoreTideExtremes(location());

        assertThat(calls()).contains("accept(" + SEED_URL + ")");
    }

    // -------------------------------------------------------------------------
    // Which day is "today": UTC, at midnight, clock changes, month and year ends
    // -------------------------------------------------------------------------

    @ParameterizedTest(name = "{0} asks from {1} to {2}")
    @CsvSource({
        "2027-06-15T23:30:00Z, 2027-06-15T00:00, 2027-09-20T00:00",
        "2027-06-16T00:00:00Z, 2027-06-16T00:00, 2027-09-21T00:00",
        "2027-03-27T23:59:59Z, 2027-03-27T00:00, 2027-07-02T00:00",
        "2027-03-28T01:00:00Z, 2027-03-28T00:00, 2027-07-03T00:00",
        "2027-10-30T23:30:00Z, 2027-10-30T00:00, 2028-02-04T00:00",
        "2027-10-31T01:00:00Z, 2027-10-31T00:00, 2028-02-05T00:00",
        "2027-01-31T12:00:00Z, 2027-01-31T00:00, 2027-05-08T00:00",
        "2027-12-31T23:59:59Z, 2027-12-31T00:00, 2028-04-06T00:00",
        "2028-02-29T00:00:00Z, 2028-02-29T00:00, 2028-06-05T00:00"
    })
    @DisplayName("the window starts at UTC midnight of the clock's day and spans 97 days")
    void window_startsAtUtcMidnight(String now, LocalDateTime from, LocalDateTime to) {
        answerOnce(fullBody(from, to));

        service(now).fetchAndStoreTideExtremes(location());

        assertThat(calls()).contains("accept(https://www.worldtides.info/api/v3?extremes&lat=55.7702"
                + "&lon=-2.0054&start=" + from.toEpochSecond(ZoneOffset.UTC) + "&length=8380800&key=test-key)",
                "deleteByLocationIdAndEventTimeBetween(1, " + from + ", " + to.minusHours(3) + ")");
    }

    @ParameterizedTest(name = "{0}: {1} chunks from {2} to {3}")
    @CsvSource({
        "2027-06-15T23:30:00Z, 53, 2026-06-15, 2027-06-14",
        "2028-02-29T12:00:00Z, 53, 2027-02-28, 2028-02-27",
        "2027-12-31T00:00:00Z, 53, 2026-12-31, 2027-12-30",
        "2027-03-28T01:00:00Z, 53, 2026-03-28, 2027-03-27"
    })
    @DisplayName("backfill asks for one seven-day chunk per week of the last 12 months, oldest first")
    void backfill_requestsEveryChunkOnce(String now, int chunks, String first, String last) {
        answerTides(ExpectedCount.manyTimes());

        assertThat(service(now).backfillTideExtremes(location(), null)).isEqualTo(chunks);

        List<String> asked = calls().stream().filter(c -> c.startsWith("accept(http")).toList();
        assertThat(asked).hasSize(chunks).doesNotHaveDuplicates();
        assertThat(asked.get(0)).isEqualTo("accept(https://www.worldtides.info/api/v3?extremes&date=" + first
                + "&lat=55.7702&lon=-2.0054&days=7&key=test-key)");
        assertThat(asked.get(chunks - 1)).contains("&date=" + last + "&");
    }

    // -------------------------------------------------------------------------
    // Which places are asked about
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("two places at one tide point are each bought separately")
    void placesSharingAPointAreEachRequested() {
        answer(ExpectedCount.twice(), HttpStatus.OK, body());
        WorldTidesIngestionService svc = service();

        svc.fetchAndStoreTideExtremes(location(1L, LAT, LON));
        svc.fetchAndStoreTideExtremes(location(2L, LAT, LON));

        assertThat(calls().stream().filter(c -> c.startsWith("accept(http"))).hasSize(2);
    }

    @Test
    @DisplayName("a disabled place is still fetched: filtering is the caller's job")
    void disabledPlaceIsStillFetched() {
        answerOnce(body());
        LocationEntity location = location();
        location.setEnabled(false);

        assertThat(service().fetchAndStoreTideExtremesWithOutcome(location, null).status())
                .isEqualTo(TideFetchResult.Status.STORED);
    }

    @ParameterizedTest(name = "stored request point ({0}, {1}) is the same point: {2}")
    @CsvSource({
        "1.0E-6, 0.0, true",
        "0.0, -1.0E-6, true",
        "1.0000000000000002E-6, 0.0, false",
        "0.0, -1.0000000000000002E-6, false"
    })
    @DisplayName("the point tolerance is inclusive at exactly a micro-degree, on each axis")
    void pointToleranceEdge(double lat, double lng, boolean same) {
        previousForward(previousAt(lat, lng).build());

        WorldTidesIngestionService.FetchWindow window = unkeyed("2027-03-05T09:00:00Z").resolveFetchWindow(1L,
                new LocationEntity.TidePoint(9, 9), new LocationEntity.TidePoint(0, 0), START_OF_DAY, HORIZON);

        assertThat(window.code()).isEqualTo(same ? TideFetchEntity.SEED : TideFetchEntity.POINT_CHANGE);
        assertThat(window.reason())
                .isEqualTo(same ? "seed \u2014 no forward data" : "re-seed \u2014 tide point changed");
    }

    @ParameterizedTest(name = "stored request point ({0}, {1}) falls back to the pin")
    @CsvSource(value = {"null, 0.0", "0.0, null"}, nullValues = "null")
    @DisplayName("a row with only one request coordinate is taken to have used the pin")
    void halfRecordedRequestPointFallsBackToPin(Double lat, Double lng) {
        previousForward(previousAt(lat, lng).build());

        assertThat(unkeyed("2027-03-05T09:00:00Z").resolveFetchWindow(1L, new LocationEntity.TidePoint(9, 9),
                new LocationEntity.TidePoint(9, 9), START_OF_DAY, HORIZON).code())
                .isEqualTo(TideFetchEntity.SEED);
    }

    // -------------------------------------------------------------------------
    // Failure part of the way through
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a failing delete stores nothing, evicts nothing and records one failed row")
    void failingDeleteStopsTheMerge() {
        answerOnce(fullBody(START_OF_DAY, HORIZON));
        doThrow(new IllegalStateException("db")).when(tideExtremeRepository)
                .deleteByLocationIdAndEventTimeBetween(1L, START_OF_DAY, HORIZON.minusHours(3));

        TideFetchResult result = service().fetchAndStoreTideExtremesWithOutcome(location(), null);

        assertThat(result).isEqualTo(TideFetchResult.failed());
        assertThat(calls()).noneMatch(c -> c.startsWith("saveAll") || "accept(1)".equals(c))
                .last().isEqualTo("record(SEED false 0 2027-03-05T00:00 2027-06-10T00:00 null)");
        assertThat(lines()).last().isEqualTo("WARN Failed to fetch tide extremes for Bay 1: db");
    }

    @Test
    @DisplayName("metrics failing after a merge leaves the fetch stored, with its one success row")
    void failingMetricsAfterTheMerge() {
        answerOnce(body());
        doThrow(new IllegalStateException()).when(jobRunService)
                .logMeteredApiCall(eq(9L),
                        eq(ServiceName.WORLD_TIDES),
                        argThat(e -> e.statusCode() == 200), eq(CallOutcome.ok()),
                        isNull());

        TideFetchResult result = service().fetchAndStoreTideExtremesWithOutcome(
                location(), JobRunEntity.builder().id(9L).build());

        assertThat(result).isEqualTo(TideFetchResult.stored(null));
        assertThat(calls()).filteredOn(c -> c.startsWith("record(") || c.startsWith("logApiCall("))
                .containsExactly("record(SEED true 1 2027-03-05T00:00 2027-06-10T00:00 null)");
    }

    @Test
    @DisplayName("a rate-limited answer records the status and keeps nothing")
    void rateLimited() {
        answer(ExpectedCount.once(), HttpStatus.TOO_MANY_REQUESTS, "{}");

        service().fetchAndStoreTideExtremesWithOutcome(location(), JobRunEntity.builder().id(9L).build());

        assertThat(calls()).anyMatch(c -> c.startsWith("logMeteredApiCall(9, WORLD_TIDES, 429 "))
                .noneMatch(c -> c.startsWith("delete") || c.startsWith("saveAll"));
    }

    @Test
    @DisplayName("a body that is not JSON fails the fetch and touches no stored row")
    void malformedBody() {
        answerOnce("<html>oops</html>");

        assertThat(service().fetchAndStoreTideExtremesWithOutcome(location(), null))
                .isEqualTo(TideFetchResult.failed());
        assertThat(calls()).noneMatch(c -> c.startsWith("delete") || c.startsWith("saveAll"));
    }

    @Test
    @DisplayName("backfill stops at a rate limit, keeping the chunks already stored")
    void backfill_stopsAtARateLimit() {
        answerTides(ExpectedCount.twice());
        answer(ExpectedCount.manyTimes(), HttpStatus.TOO_MANY_REQUESTS, "{}");

        int fetched = service().backfillTideExtremes(location(), null);

        assertThat(fetched).isEqualTo(2);
        assertThat(calls().stream().filter(c -> c.startsWith("accept(http"))).hasSize(3);
        assertThat(calls().stream().filter(c -> c.startsWith("saveAll"))).hasSize(2);
    }

    @Test
    @DisplayName("a failing existence check ends the backfill, after the earlier chunks were stored")
    void backfill_existenceCheckThrows() {
        answerTides(ExpectedCount.once());
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), argThat(from -> from.isBefore(START_OF_DAY)),
                argThat(to -> to.isBefore(START_OF_DAY.plusDays(8)))))
                .thenReturn(List.of()).thenThrow(new IllegalStateException("db"));

        assertThatThrownBy(() -> service().backfillTideExtremes(location(), null)).hasMessage("db");

        assertThat(calls().stream().filter(c -> c.startsWith("saveAll"))).hasSize(1);
    }

    @Test
    @DisplayName("a backfill chunk saved before its metrics fail still counts as fetched")
    void backfill_metricsFailAfterSave() {
        answerTides(ExpectedCount.manyTimes());
        doAnswer(invocation -> {
            CallOutcome outcome = invocation.getArgument(3);
            if (outcome.succeeded()) {
                throw new IllegalStateException("m");
            }
            return null;
        }).when(jobRunService).logApiCall(eq(9L),
                eq(ServiceName.WORLD_TIDES),
                argThat(e -> "GET".equals(e.requestMethod())),
                argThat(o -> o.succeeded() || "m".equals(o.errorMessage())));

        assertThat(service().backfillTideExtremes(location(), JobRunEntity.builder().id(9L).build()))
                .isEqualTo(53);
    }

    @Test
    @DisplayName("backfill logs its skips, failures and total")
    void backfill_logLines() {
        answer(ExpectedCount.once(), HttpStatus.OK, body(extreme("2026-03-05T06:00:00Z", "4", "High")));
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), argThat(from -> from.isBefore(START_OF_DAY)),
                argThat(to -> to.isBefore(START_OF_DAY.plusDays(8)))))
                .thenReturn(List.of(), InMemoryTides.rowsEverySixHours(
                        START_OF_DAY.minusDays(380), START_OF_DAY.plusDays(10)));

        service().backfillTideExtremes(location(), null);

        assertThat(lines()).hasSize(54).contains("DEBUG Backfill skip Bay 1 2026-03-12 \u2014 data exists")
                .startsWith("INFO Backfill Bay 1 2026-03-05 \u2014 1 extremes stored")
                .endsWith("INFO Backfill complete for Bay 1 \u2014 1 chunks fetched");
    }

    @Test
    @DisplayName("without a key nothing is asked and both paths warn")
    void noKeyWarnings() {
        WorldTidesIngestionService svc = new WorldTidesIngestionService(restClient, tideExtremeRepository,
                tideFetchRepository, tideFetchRecorder, worldTidesProperties, jobRunService);

        svc.fetchAndStoreTideExtremes(location());
        svc.backfillTideExtremes(location(), null);

        assertThat(calls()).isEmpty();
        assertThat(lines()).containsExactly(
                "WARN WorldTides API key not configured \u2014 skipping tide fetch for Bay 1",
                "WARN WorldTides API key not configured \u2014 skipping backfill for Bay 1");
    }

    // -------------------------------------------------------------------------
    // The comparison with the previous forward fetch
    // -------------------------------------------------------------------------

    private String sourceChangeOf(TideFetchEntity previous, String answer) {
        previousForward(previous);
        frontierAt(START_OF_DAY.plusDays(20));
        answerOnce(answer);
        TideSourceChange change = storedChange();
        return change == null ? null : change.sourceChange();
    }

    /** Fetches, requires that the fetch was stored, and returns the change it reported. */
    private TideSourceChange storedChange() {
        TideFetchResult result = service().fetchAndStoreTideExtremesWithOutcome(location(), null);
        assertThat(result.status()).isEqualTo(TideFetchResult.Status.STORED);
        return result.change();
    }

    @Test
    @DisplayName("atlas, station and response point changes are listed in that order")
    void sourceChange_allThreeInOrder() {
        String change = sourceChangeOf(previousAt(LAT, LON).atlas("A").station("S").responseLat(1.0)
                .responseLng(2.0).build(), sourced("\"B\"", "\"T\"", "1.5", "2.0"));

        assertThat(change).isEqualTo("atlas A -> B; station S -> T; response point (1.0, 2.0) -> (1.5, 2.0)");
    }

    @ParameterizedTest(name = "previous atlas {0}, station {1}, response lat {2}: {3}")
    @CsvSource(value = {
        "A, null, null, atlas A -> B; station null -> T",
        "null, S, null, atlas null -> B; station S -> T",
        "null, null, 1.0, atlas null -> B; station null -> T",
        "null, null, null, null"
    }, nullValues = "null")
    @DisplayName("any one of atlas, station or response latitude makes the previous fetch comparable")
    void sourceChange_whatMakesAPreviousFetchComparable(String atlas, String station, Double respLat,
            String expected) {
        String change = sourceChangeOf(
                previousAt(LAT, LON).atlas(atlas).station(station).responseLat(respLat).build(),
                sourced("\"B\"", "\"T\"", "null", "null"));

        assertThat(change).isEqualTo(expected);
    }

    @Test
    @DisplayName("a station that the answer no longer names is a change")
    void sourceChange_stationGone() {
        assertThat(sourceChangeOf(previousAt(LAT, LON).station("S").build(),
                sourced("null", "null", "null", "null"))).isEqualTo("station S -> null");
    }

    @ParameterizedTest(name = "previous ({0}, {1}) answered ({2}, {3}): moved {4}")
    @CsvSource(value = {
        "0.0, 0.0, 1.0E-6, 0.0, false",
        "0.0, 0.0, 0.0, 1.0000000000000002E-6, true",
        "0.0, 0.0, 1.0000000000000002E-6, 0.0, true",
        "null, 0.0, 1.0, 1.0, false",
        "0.0, null, 1.0, 1.0, false",
        "0.0, 0.0, null, 1.0, false",
        "0.0, 0.0, 1.0, null, false"
    }, nullValues = "null")
    @DisplayName("the response point moves only beyond the tolerance and with all four coordinates")
    void sourceChange_responsePoint(Double prevLat, Double prevLng, String lat, String lon, boolean moved) {
        String change = sourceChangeOf(
                previousAt(LAT, LON).atlas("A").responseLat(prevLat).responseLng(prevLng).build(),
                sourced("\"A\"", "null", String.valueOf(lat), String.valueOf(lon)));

        assertThat(change != null).isEqualTo(moved);
    }

    @ParameterizedTest(name = "previous request ({0}, {1}) compared: {2}")
    @CsvSource(value = {"null, -2.0054", "55.7702, null", "55.8, -2.0054"}, nullValues = "null")
    @DisplayName("a previous fetch at another or unknown request point is not compared")
    void sourceChange_otherRequestPoint(Double lat, Double lng) {
        previousForward(previousAt(lat, lng).atlas("A").build());
        answerOnce(sourced("\"B\"", "null", "null", "null"));

        assertThat(storedChange()).isNull();
    }

    @ParameterizedTest(name = "stored {0} to {1}: {2}")
    @CsvSource(delimiter = '|', value = {
        "2027-03-25T06:00:00Z | 2027-03-25T05:14:00Z | (-46 min), 4.000 m -> 4.000 m",
        "2027-03-25T06:00:00Z | 2027-03-25T06:05:59Z | (+5 min), 4.000 m -> 4.000 m"
    })
    @DisplayName("an example states the signed whole minutes between stored and fetched")
    void timingExample_signAndTruncation(String before, String after, String tail) {
        frontierAt(START_OF_DAY.plusDays(20));
        // lenient(): the window choice first asks the same query about the last week, and gets nothing.
        lenient().when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                1L, START_OF_DAY.plusDays(13), HORIZON))
                .thenReturn(List.of(stored(before, "4.000", TideExtremeType.HIGH)));
        answerOnce(body(extreme(after, "4", "High")));

        TideSourceChange change = service().fetchAndStoreTideExtremes(location());

        assertThat(change.timingExamples()).singleElement().asString().endsWith(tail);
    }

    @Test
    @DisplayName("an identical stored row is equal times: compared, zero deltas, no alert")
    void equalTimes() {
        frontierAt(START_OF_DAY.plusDays(20));
        // lenient(): the window choice first asks the same query about the last week, and gets nothing.
        lenient().when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                1L, START_OF_DAY.plusDays(13), HORIZON))
                .thenReturn(List.of(stored("2027-03-25T06:00:00Z", "4.000", TideExtremeType.HIGH)));
        answerOnce(body(extreme("2027-03-25T06:00:00Z", "4", "High")));

        assertThat(service().fetchAndStoreTideExtremes(location())).isNull();

        assertThat(calls()).contains("record(TAIL true 1 2027-03-18T00:00 2027-06-10T00:00 1)");
    }

    @Test
    @DisplayName("a failing diff read and a failing previous read each warn with their cause")
    void sideChannelWarningsCarryTheCause() {
        frontierAt(START_OF_DAY.plusDays(20));
        IllegalStateException diffCause = new IllegalStateException("diff");
        // lenient(): the window choice first asks the same query about the last week, and gets nothing.
        lenient().when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                1L, START_OF_DAY.plusDays(13), HORIZON)).thenThrow(diffCause);
        IllegalStateException readCause = new IllegalStateException("previous");
        when(tideFetchRepository.findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(
                1L, FORWARD_REASONS)).thenReturn(Optional.empty()).thenThrow(readCause);
        answerOnce(fullBody(START_OF_DAY.plusDays(13), HORIZON));

        service().fetchAndStoreTideExtremes(location());

        assertThat(logged).filteredOn(e -> e.getLevel() == Level.WARN)
                .extracting(e -> e.getFormattedMessage() + " / " + e.getThrowableProxy().getMessage())
                .containsExactly(
                        "Could not read the previous WorldTides fetch of Bay 1 \u2014 source-change "
                                + "detection skipped / previous",
                        "Tide diff failed for Bay 1 \u2014 the merge proceeds without it / diff");
    }

    // -------------------------------------------------------------------------
    // The annotations the Spring proxy depends on
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("the three forward fetch methods are transactional and the backfill is not")
    void transactionBoundaries() {
        assertThat(Arrays.stream(WorldTidesIngestionService.class.getDeclaredMethods())
                .filter(m -> m.isAnnotationPresent(Transactional.class))
                .map(Method::getName)
                .sorted())
                .containsExactly("fetchAndStoreTideExtremes", "fetchAndStoreTideExtremes",
                        "fetchAndStoreTideExtremesWithOutcome");
    }
}
