package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.config.CostProperties;
import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.model.TideFetchResult;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.List;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Real-transaction proofs on H2, against {@link FakeWorldTides}: an empty answer keeps the stored
 * tides, a failing metrics write loses nothing, and what a stopped run leaves is fetched by the next.
 */
@DataJpaTest
@Transactional(propagation = Propagation.NOT_SUPPORTED)
@Import({TideFetchRecorder.class, JobRunService.class, CostCalculator.class,
        WorldTidesStoppedRunTransactionTest.Config.class})
class WorldTidesStoppedRunTransactionTest {

    private static final Instant MORNING = Instant.parse("2027-03-05T09:00:00Z");

    /** A UTC clock the test moves between runs. */
    static final class MovableClock extends Clock {

        private Instant now = MORNING;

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

    /** The collaborators outside the persistence slice. */
    @TestConfiguration
    static class Config {

        @Bean
        MovableClock movableClock() {
            return new MovableClock();
        }

        @Bean
        FakeWorldTides fakeWorldTides() {
            return new FakeWorldTides();
        }

        @Bean
        CostProperties costProperties() {
            return new CostProperties();
        }

        @Bean
        ExchangeRateService exchangeRateService() {
            return mock(ExchangeRateService.class);
        }

        @Bean
        ObjectMapper objectMapper() {
            return new ObjectMapper();
        }

        @Bean
        TideService tideService(FakeWorldTides worldTides, TideExtremeRepository extremes,
                TideFetchRepository fetches, TideFetchRecorder recorder, JobRunService jobRunService,
                MovableClock clock) {
            WorldTidesProperties properties = new WorldTidesProperties();
            properties.setApiKey("test-key");
            return new TideService(worldTides.client(), extremes, fetches, recorder, properties,
                    jobRunService, clock);
        }
    }

    @Autowired private TideService tideService;
    @Autowired private JobRunService jobRunService;
    @Autowired private FakeWorldTides worldTides;
    @Autowired private MovableClock clock;
    @Autowired private JdbcTemplate jdbc;

    @BeforeEach
    void setUp() {
        cleanUp();
        clock.now = MORNING;
        worldTides.answer(FakeWorldTides::tides);
    }

    @AfterEach
    void cleanUp() {
        jdbc.execute("ALTER TABLE api_call_log DROP CONSTRAINT IF EXISTS chk_no_metrics");
        for (String table : List.of("tide_extreme", "tide_fetch", "api_call_log", "job_run")) {
            jdbc.update("DELETE FROM " + table);
        }
    }

    private static LocationEntity location(long id) {
        return LocationEntity.builder().id(id).name("Bay " + id).lat(54.5).lon(-0.8)
                .locationType(Set.of(LocationType.SEASCAPE)).build();
    }

    private int count(String sql) {
        return jdbc.queryForObject("SELECT count(*) FROM " + sql, Integer.class);
    }

    private ScheduledForecastService scheduledService(LocationEntity... places) {
        LocationService locations = mock(LocationService.class);
        when(locations.findAllEnabled()).thenReturn(List.of(places));
        for (LocationEntity place : places) {
            when(locations.isCoastal(place)).thenReturn(true);
        }
        return new ScheduledForecastService(tideService, locations, jobRunService,
                mock(DynamicSchedulerService.class), mock(AdminAlertService.class),
                mock(TideGaugeCheckService.class), mock(WorldTidesRefusalAlert.class));
    }

    @Test
    @DisplayName("an empty answer keeps every stored tide and records a failed fetch")
    void emptyAnswerKeepsTheStoredTides() {
        tideService.fetchAndStoreTideExtremes(location(1));
        int stored = count("tide_extreme");
        clock.now = MORNING.plus(Duration.ofDays(91));
        worldTides.answer(uri -> FakeWorldTides.json("{\"status\":200,\"extremes\":[]}"));

        TideFetchResult result = tideService.fetchAndStoreTideExtremesWithOutcome(location(1), null);

        assertThat(result).isEqualTo(TideFetchResult.failed());
        assertThat(stored).isPositive().isEqualTo(count("tide_extreme"));
        assertThat(count("tide_fetch WHERE success = FALSE")).isEqualTo(1);
    }

    @Test
    @DisplayName("a metrics insert the database refuses loses no tides and writes one success row")
    void failingMetricsWriteLosesNothing() {
        JobRunEntity run = jobRunService.startRun(RunType.TIDE, false, null);
        jdbc.execute("ALTER TABLE api_call_log ADD CONSTRAINT chk_no_metrics CHECK (status_code <> 200)");

        TideFetchResult result = tideService.fetchAndStoreTideExtremesWithOutcome(location(1), run);

        assertThat(result.status()).isEqualTo(TideFetchResult.Status.STORED);
        assertThat(count("tide_extreme")).isPositive();
        assertThat(jdbc.queryForList("SELECT success FROM tide_fetch", Boolean.class))
                .containsExactly(true);
    }

    @Test
    @DisplayName("a rate limit hitting every run still reaches every place, week after week")
    void recurringRefusalStarvesNoPlace() {
        ScheduledForecastService scheduled = scheduledService(location(1), location(2), location(3),
                location(4), location(5), location(6));
        int first = worldTides.requestCount();
        worldTides.answer(uri -> (worldTides.requestCount() - first) % 4 == 0
                ? FakeWorldTides.http(429) : FakeWorldTides.tides(uri));

        assertStaysFreshForFifteenWeeks(scheduled, 1L, 2L, 3L, 4L, 5L, 6L);
    }

    /** Refreshes weekly for fifteen weeks, then asserts these places, and no others, reach far ahead. */
    private void assertStaysFreshForFifteenWeeks(ScheduledForecastService scheduled, Long... ids) {
        for (int week = 0; week < 15; week++) {
            clock.now = MORNING.plus(Duration.ofDays(7L * week));
            scheduled.refreshTideExtremes();
        }

        LocalDateTime threeWeeksShort = LocalDateTime.ofInstant(clock.now, ZoneOffset.UTC).plusDays(97 - 21);
        assertThat(tideService.storedTideReach(List.of(1L, 2L, 3L, 4L, 5L, 6L)))
                .containsOnlyKeys(ids)
                .allSatisfy((id, reach) -> assertThat(reach).isAfter(threeWeeksShort));
    }

    /** A place at its own latitude, so the fake can tell it from the others. */
    private static LocationEntity placeAt(long id) {
        LocationEntity place = location(id);
        place.setLat(50.0 + id);
        return place;
    }

    @Test
    @DisplayName("one place that is always refused starves no other, week after week")
    void oneRefusedPlaceStarvesNoOther() {
        ScheduledForecastService scheduled = scheduledService(placeAt(1), placeAt(2), placeAt(3), placeAt(4),
                placeAt(5));
        worldTides.answer(uri -> uri.getQuery().contains("lat=53.0&")
                ? FakeWorldTides.http(403) : FakeWorldTides.tides(uri));

        assertStaysFreshForFifteenWeeks(scheduled, 1L, 2L, 4L, 5L);
    }

    @Test
    @DisplayName("an account refused outright costs two requests, and every place is counted not fetched")
    void outrightRefusalCostsTwoRequests() {
        ScheduledForecastService scheduled = scheduledService(location(1), location(2), location(3),
                location(4), location(5));
        worldTides.answer(uri -> FakeWorldTides.http(429));
        int before = worldTides.requestCount();

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(scheduled::refreshTideExtremes);

        assertThat(worldTides.requestCount() - before).isEqualTo(2);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary())
                .isEqualTo("0 refreshed · 0 unchanged · 5 not fetched: WorldTides refused the account");
    }

    @Test
    @DisplayName("refused, good, refused does not stop the run; the two refused count as failed")
    void separatedRefusalsDoNotStop() {
        ScheduledForecastService scheduled = scheduledService(location(1), location(2), location(3),
                location(4));
        worldTides.script(Arrays.asList(FakeWorldTides.http(429), null, FakeWorldTides.http(429), null));
        int before = worldTides.requestCount();

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(scheduled::refreshTideExtremes);

        assertThat(worldTides.requestCount() - before).isEqualTo(4);
        assertThat(report.summary()).isEqualTo("2 refreshed · 0 unchanged · 2 failed");
    }

    @Test
    @DisplayName("a refusal at the end of one run does not count towards the next")
    void refusalCountStartsFreshEachRun() {
        ScheduledForecastService scheduled = scheduledService(location(1), location(2), location(3));
        worldTides.script(Arrays.asList(null, null, FakeWorldTides.http(429)));
        scheduled.refreshTideExtremes();
        // Emptied, or the two fetched places would be fresh and not asked again.
        jdbc.execute("DELETE FROM tide_extreme");
        worldTides.script(Arrays.asList(FakeWorldTides.http(429), null));
        int before = worldTides.requestCount();

        scheduled.refreshTideExtremes();

        assertThat(worldTides.requestCount() - before).isEqualTo(3);
    }

    @Test
    @DisplayName("a refused account still stops the fetch when the metrics table refuses the failed call")
    void refusalSurvivesAFailingMetricsWrite() {
        JobRunEntity run = jobRunService.startRun(RunType.TIDE, false, null);
        jdbc.execute("ALTER TABLE api_call_log ADD CONSTRAINT chk_no_metrics CHECK (status_code <> 429)");
        worldTides.answer(uri -> FakeWorldTides.http(429));

        TideFetchResult result = tideService.fetchAndStoreTideExtremesWithOutcome(location(1), run);

        assertThat(result).isEqualTo(TideFetchResult.accountRefused(429));
    }

    @Test
    @DisplayName("a refresh refused at the second place asks no further; the next run fetches the rest")
    void refusedRefreshIsPickedUpNextRun() {
        ScheduledForecastService scheduled = scheduledService(location(1), location(2), location(3));
        worldTides.answerGoodThen(1, FakeWorldTides.http(429));
        int before = worldTides.requestCount();

        SchedulerFireOutcome.Report refused = SchedulerFireOutcome.capture(scheduled::refreshTideExtremes);

        assertThat(worldTides.requestCount() - before).isEqualTo(3);
        assertThat(refused.status()).isEqualTo(SchedulerFireStatus.PARTIAL);
        assertThat(refused.summary())
                .isEqualTo("1 refreshed · 0 unchanged · 2 not fetched: WorldTides refused the account");
        assertThat(jdbc.queryForMap("SELECT succeeded, failed FROM job_run"))
                .containsEntry("SUCCEEDED", 1).containsEntry("FAILED", 2);

        worldTides.answer(FakeWorldTides::tides);
        SchedulerFireOutcome.Report next = SchedulerFireOutcome.capture(scheduled::refreshTideExtremes);

        // The first place was fetched minutes ago, so it is not bought again.
        assertThat(next.summary()).isEqualTo("2 refreshed · 1 unchanged");
        assertThat(jdbc.queryForList("SELECT DISTINCT location_id FROM tide_extreme ORDER BY location_id",
                Long.class)).containsExactly(1L, 2L, 3L);
    }

    @Test
    @DisplayName("a backfill refused part way is completed days later with no gap and no repeat")
    void refusedBackfillLeavesNoGap() {
        ScheduledForecastService scheduled = scheduledService(location(1), location(2));
        worldTides.answerGoodThen(10, FakeWorldTides.http(402));
        int before = worldTides.requestCount();

        scheduled.backfillTideExtremes();

        assertThat(worldTides.requestCount() - before).isEqualTo(11);

        assertThat(count("tide_extreme WHERE location_id = 1")).isEqualTo(10 * 28);
        assertThat(count("tide_extreme WHERE location_id = 2")).isZero();
        assertThat(jdbc.queryForMap("SELECT succeeded, failed FROM job_run"))
                .containsEntry("SUCCEEDED", 0).containsEntry("FAILED", 2);

        clock.now = MORNING.plus(Duration.ofDays(3));
        worldTides.answer(FakeWorldTides::tides);
        scheduled.backfillTideExtremes();

        List<LocalDateTime> times = jdbc.queryForList(
                "SELECT event_time FROM tide_extreme WHERE location_id = 1 ORDER BY event_time",
                LocalDateTime.class);
        assertThat(times.get(0)).isBeforeOrEqualTo(LocalDateTime.of(2026, 3, 8, 0, 0));
        assertThat(times.get(times.size() - 1)).isAfter(LocalDateTime.of(2027, 3, 7, 0, 0));
        for (int i = 1; i < times.size(); i++) {
            assertThat(Duration.between(times.get(i - 1), times.get(i))).isEqualTo(Duration.ofHours(6));
        }
        assertThat(count("tide_extreme WHERE location_id = 2")).isPositive();
    }

    @Test
    @DisplayName("a place whose backfill stops counts as failed and the next place is still asked for")
    void refusedPlaceDoesNotStopTheOthers() {
        ScheduledForecastService scheduled = scheduledService(location(1), location(2));
        worldTides.script(Arrays.asList(FakeWorldTides.http(400), null));

        scheduled.backfillTideExtremes();

        assertThat(count("tide_extreme WHERE location_id = 1")).isZero();
        assertThat(count("tide_extreme WHERE location_id = 2")).isPositive();
        assertThat(jdbc.queryForMap("SELECT succeeded, failed FROM job_run"))
                .containsEntry("SUCCEEDED", 1).containsEntry("FAILED", 1);
    }
}
