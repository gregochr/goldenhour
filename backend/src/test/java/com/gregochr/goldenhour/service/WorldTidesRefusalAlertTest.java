package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.test.web.client.ResponseCreator;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;
import java.util.stream.LongStream;

import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * When a tide refresh or backfill emails the admins, through the real run logic, tide service and alert against a
 * stand-in WorldTides. A {@code null} reply in a script is a good answer.
 */
@ExtendWith(MockitoExtension.class)
class WorldTidesRefusalAlertTest {

    @Mock private TideExtremeRepository tideExtremeRepository;
    @Mock private TideFetchRepository tideFetchRepository;
    @Mock private TideFetchRecorder tideFetchRecorder;
    @Mock private WorldTidesProperties worldTidesProperties;
    @Mock private JobRunService jobRunService;
    @Mock private LocationService locationService;
    @Mock private DynamicSchedulerService dynamicSchedulerService;
    @Mock private TideGaugeCheckService tideGaugeCheckService;
    @Mock private AdminAlertService adminAlerts;

    private final FakeWorldTides worldTides = new FakeWorldTides();
    private final MovableClock clock = new MovableClock(Instant.parse("2027-06-05T09:00:00Z"));
    private TideService tideService;
    private ScheduledForecastService runs;

    /** A clock the test moves. */
    private static final class MovableClock extends Clock {
        private Instant now;

        private MovableClock(Instant now) {
            this.now = now;
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return Clock.fixed(now, zone);
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    @BeforeEach
    void setUp() {
        tideService = new TideService(worldTides.client(), tideExtremeRepository, tideFetchRepository,
                tideFetchRecorder, worldTidesProperties, jobRunService, clock);
        runs = new ScheduledForecastService(tideService, locationService, jobRunService, dynamicSchedulerService,
                adminAlerts, tideGaugeCheckService, new WorldTidesRefusalAlert(adminAlerts, clock));
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
    }

    private static LocationEntity place(long id) {
        return LocationEntity.builder().id(id).name("Bay " + id).lat(55.0).lon(-2.0)
                .locationType(Set.of(LocationType.SEASCAPE)).build();
    }

    /** A roster of {@code count} coastal places, asked in order, one request each on a first refresh. */
    private void roster(int count) {
        List<LocationEntity> places = LongStream.rangeClosed(1, count).mapToObj(WorldTidesRefusalAlertTest::place)
                .toList();
        when(locationService.findAllEnabled()).thenReturn(places);
        places.forEach(p -> when(locationService.isCoastal(p)).thenReturn(true));
    }

    private void replies(ResponseCreator... script) {
        worldTides.script(new ArrayList<>(Arrays.asList(script)));
    }

    private void switchedOn() {
        when(adminAlerts.isEnabled()).thenReturn(true);
    }

    private static ResponseCreator refused(int status) {
        return FakeWorldTides.http(status);
    }

    private void verifyNoEmail() {
        verify(adminAlerts, never()).sendWorldTidesRefusedAlert(401, false);
        verify(adminAlerts, never()).sendWorldTidesRefusedAlert(402, false);
        verify(adminAlerts, never()).sendWorldTidesRefusedAlert(403, false);
    }

    @ParameterizedTest(name = "status {0}")
    @ValueSource(ints = {401, 402, 403})
    @DisplayName("two refusals in a row stop the refresh and send one email, by HTTP status or inside a 200")
    void twoInARow(int status) {
        switchedOn();
        roster(4);
        replies(null, refused(status), FakeWorldTides.inside200(status), null);

        runs.refreshTideExtremes();

        verify(adminAlerts).sendWorldTidesRefusedAlert(status, false);
    }

    @Test
    @DisplayName("one refused place among good ones sends nothing, and leaves the day for a real stop")
    void oneRefusedPlace() {
        switchedOn();
        roster(3);
        replies(null, refused(403), null);

        runs.refreshTideExtremes();
        verifyNoEmail();

        replies(refused(402));
        runs.refreshTideExtremes();
        verify(adminAlerts).sendWorldTidesRefusedAlert(402, false);
    }

    @Test
    @DisplayName("a refusal at the last place alone sends nothing")
    void refusedLastPlace() {
        roster(2);
        replies(null, refused(402));

        runs.refreshTideExtremes();

        verifyNoInteractions(adminAlerts);
    }

    @Test
    @DisplayName("every place asked being refused emails, even when that is only one")
    void everyPlaceAskedRefused() {
        switchedOn();
        roster(1);
        replies(refused(402));

        runs.refreshTideExtremes();

        verify(adminAlerts).sendWorldTidesRefusedAlert(402, false);
    }

    @ParameterizedTest(name = "status {0}")
    @ValueSource(ints = {429, 400, 500})
    @DisplayName("a run stopped by a rate limit, or failing for another reason, sends nothing")
    void otherStops(int status) {
        roster(3);
        replies(refused(status));

        runs.refreshTideExtremes();

        verifyNoInteractions(adminAlerts);
    }

    @Test
    @DisplayName("timeouts send nothing")
    void timeouts() {
        roster(3);
        replies(FakeWorldTides.timeout());

        runs.refreshTideExtremes();

        verifyNoInteractions(adminAlerts);
    }

    @Test
    @DisplayName("an earlier lone 402 does not turn a later stop on a rate limit into an email")
    void earlierRefusalForgotten() {
        roster(4);
        replies(refused(402), null, refused(429), refused(429));

        runs.refreshTideExtremes();

        verifyNoInteractions(adminAlerts);
    }

    @Test
    @DisplayName("a stop on a 402 then a 429 emails the 402")
    void mixedStop() {
        switchedOn();
        roster(2);
        replies(refused(402), refused(429));

        runs.refreshTideExtremes();

        verify(adminAlerts).sendWorldTidesRefusedAlert(402, false);
    }

    @Test
    @DisplayName("a refused backfill emails with the backfill's words")
    void backfill() {
        switchedOn();
        roster(2);
        replies(refused(402));

        runs.backfillTideExtremes();

        verify(adminAlerts).sendWorldTidesRefusedAlert(402, true);
    }

    @Test
    @DisplayName("a backfill stopped by a rate limit sends nothing")
    void backfillRateLimited() {
        roster(2);
        replies(refused(429));

        runs.backfillTideExtremes();

        verifyNoInteractions(adminAlerts);
    }

    @Test
    @DisplayName("a single place's own fetch sends nothing")
    void singlePlaceFetch() {
        replies(refused(402));

        tideService.fetchAndStoreTideExtremes(place(1));

        verifyNoInteractions(adminAlerts);
    }

    @Test
    @DisplayName("one email per UK day across runs, and another on the next day it still refuses")
    void oncePerUkDay() {
        switchedOn();
        roster(2);
        replies(refused(402));
        runs.refreshTideExtremes();
        // 22:59 UTC on the 5th is 23:59 in the UK: still the same day.
        clock.now = Instant.parse("2027-06-05T22:59:00Z");
        runs.backfillTideExtremes();
        verify(adminAlerts).sendWorldTidesRefusedAlert(402, false);
        verify(adminAlerts, never()).sendWorldTidesRefusedAlert(402, true);

        // A minute later it is the 6th in the UK, though not yet in UTC.
        clock.now = clock.now.plus(Duration.ofMinutes(1));
        runs.refreshTideExtremes();
        runs.refreshTideExtremes();

        verify(adminAlerts, times(2)).sendWorldTidesRefusedAlert(402, false);
    }

    @Test
    @DisplayName("a refusal while alerts are off does not use up the day")
    void switchedOffKeepsTheDay() {
        when(adminAlerts.isEnabled()).thenReturn(false, true);
        roster(2);
        replies(refused(402));

        runs.refreshTideExtremes();
        verifyNoEmail();
        runs.refreshTideExtremes();

        verify(adminAlerts).sendWorldTidesRefusedAlert(402, false);
    }

    @Test
    @DisplayName("a send that throws does not stop the run finishing")
    void failedSend() {
        switchedOn();
        doThrow(new IllegalStateException("no executor")).when(adminAlerts).sendWorldTidesRefusedAlert(402, false);
        roster(2);
        replies(refused(402));

        runs.refreshTideExtremes();

        verify(jobRunService).completeRun(null, 0, 2);
    }
}
