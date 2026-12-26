package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.TideFetchResult;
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

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Which WorldTides answers email the admins, and how often, through the real tide service.
 */
@ExtendWith(MockitoExtension.class)
class WorldTidesRefusalAlertTest {

    @Mock private TideExtremeRepository tideExtremeRepository;
    @Mock private TideFetchRepository tideFetchRepository;
    @Mock private TideFetchRecorder tideFetchRecorder;
    @Mock private WorldTidesProperties worldTidesProperties;
    @Mock private JobRunService jobRunService;
    @Mock private AdminAlertService adminAlerts;

    private final FakeWorldTides worldTides = new FakeWorldTides();
    private final MovableClock clock = new MovableClock(Instant.parse("2027-06-05T09:00:00Z"));
    private TideService tideService;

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
        new WorldTidesRefusalAlert(tideService, adminAlerts, clock);
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
    }

    private static LocationEntity place(long id) {
        return LocationEntity.builder().id(id).name("Bay " + id).lat(55.0).lon(-2.0).build();
    }

    private TideFetchResult fetch(long placeId) {
        return tideService.fetchAndStoreTideExtremesWithOutcome(place(placeId), null);
    }

    @ParameterizedTest(name = "status {0}")
    @ValueSource(ints = {401, 402, 403})
    @DisplayName("a refused key or credits emails once, whether said by the HTTP status or inside a 200")
    void refusalEmails(int status) {
        worldTides.answer(uri -> FakeWorldTides.http(status));
        fetch(1);
        worldTides.answer(uri -> FakeWorldTides.inside200(status));
        fetch(2);

        verify(adminAlerts).sendWorldTidesRefusedAlert(status);
    }

    @ParameterizedTest(name = "status {0}")
    @ValueSource(ints = {400, 429, 500, 503})
    @DisplayName("a rate limit, a bad request or a server error sends nothing, either way it is said")
    void otherAnswersDoNotEmail(int status) {
        worldTides.answer(uri -> FakeWorldTides.http(status));
        fetch(1);
        worldTides.answer(uri -> FakeWorldTides.inside200(status));
        fetch(2);

        verifyNoInteractions(adminAlerts);
    }

    @Test
    @DisplayName("a timeout sends nothing")
    void timeoutDoesNotEmail() {
        worldTides.answer(uri -> FakeWorldTides.timeout());

        fetch(1);

        verifyNoInteractions(adminAlerts);
    }

    @ParameterizedTest(name = "{0} then 402")
    @ValueSource(strings = {"timeout", "429", "500"})
    @DisplayName("an earlier failure that needs no admin leaves the day's email for a later refusal")
    void earlierFailureDoesNotUseUpTheDay(String first) {
        worldTides.answer(uri -> "timeout".equals(first)
                ? FakeWorldTides.timeout() : FakeWorldTides.http(Integer.parseInt(first)));
        fetch(1);
        worldTides.answer(uri -> FakeWorldTides.http(402));
        fetch(2);

        verify(adminAlerts).sendWorldTidesRefusedAlert(402);
        verifyNoMoreInteractions(adminAlerts);
    }

    @Test
    @DisplayName("a refused backfill emails too")
    void backfillEmails() {
        worldTides.answer(uri -> FakeWorldTides.http(402));

        tideService.backfillTideExtremesWithOutcome(place(1), null);

        verify(adminAlerts).sendWorldTidesRefusedAlert(402);
    }

    @Test
    @DisplayName("one email per UK day, and another on the next day it still refuses")
    void oncePerUkDay() {
        worldTides.answer(uri -> FakeWorldTides.http(402));
        fetch(1);
        // 22:59 UTC on the 5th is 23:59 in the UK: still the same day.
        clock.now = Instant.parse("2027-06-05T22:59:00Z");
        fetch(2);
        verify(adminAlerts).sendWorldTidesRefusedAlert(402);

        // A minute later it is the 6th in the UK, though not yet in UTC.
        clock.now = clock.now.plus(Duration.ofMinutes(1));
        fetch(3);
        fetch(4);

        verify(adminAlerts, times(2)).sendWorldTidesRefusedAlert(402);
    }

    @Test
    @DisplayName("a send that throws does not fail the fetch")
    void failedSendDoesNotFailTheFetch() {
        doThrow(new IllegalStateException("no executor")).when(adminAlerts).sendWorldTidesRefusedAlert(402);
        worldTides.answer(uri -> FakeWorldTides.http(402));

        assertThat(fetch(1)).isEqualTo(TideFetchResult.accountRefused());
    }
}
