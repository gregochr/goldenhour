package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TideFetchEntity;
import com.gregochr.goldenhour.model.WorldTidesResponse;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import com.gregochr.goldenhour.util.RestClientMocks;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@code TideService.resolveFetchWindow} — the decision that sets both the
 * WorldTides credit cost and the range the merge deletes.
 *
 * <p>Before this existed the weekly refresh re-fetched the entire forward window every Monday:
 * ~14 credits per coastal location for roughly 90 days of data already stored, and ~375 rows
 * deleted and rewritten bit-identically. Tide predictions are deterministic astronomy, so almost
 * none of that bought anything.
 */
@ExtendWith(MockitoExtension.class)
class TideFetchWindowTest {

    private static final Long LOCATION = 7L;
    private static final LocationEntity.TidePoint PIN = new LocationEntity.TidePoint(54.5, -0.8);
    private static final LocalDateTime START_OF_DAY = LocalDate.of(2026, 8, 10).atStartOfDay();
    private static final LocalDateTime HORIZON = START_OF_DAY.plusDays(97);

    /** "Now" is pinned to the morning of {@link #START_OF_DAY}, never the wall clock. */
    private static final Clock CLOCK = Clock.fixed(
            START_OF_DAY.plusHours(9).toInstant(ZoneOffset.UTC), ZoneOffset.UTC);

    @Mock
    private RestClient restClient;

    @Mock
    private TideExtremeRepository tideExtremeRepository;

    @Mock
    private TideFetchRepository tideFetchRepository;

    @Mock
    private TideFetchRecorder tideFetchRecorder;

    @Mock
    private WorldTidesProperties worldTidesProperties;

    @Mock
    private JobRunService jobRunService;

    private TideService service() {
        return new TideService(restClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties,
                jobRunService, CLOCK);
    }

    @Test
    @DisplayName("a location with no forward data is seeded across the whole window")
    void noForwardDataSeeds() {
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY))).thenReturn(null);

        var window = service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        assertThat(window.from()).isEqualTo(START_OF_DAY);
        assertThat(window.to()).isEqualTo(HORIZON);
        assertThat(window.reason()).startsWith("seed");
        assertThat(window.reason()).doesNotContain("re-seed");
    }

    @Test
    @DisplayName("a location already covered to T+90 fetches only the seven-day tail, not the "
            + "whole window again")
    void coveredLocationFetchesOnlyTheTail() {
        // A real frontier is a tide instant, not a midnight — MAX(event_time) over stored rows.
        // The fixture used to sit on midnight, which made the span look like exactly seven days
        // and a one-credit fetch. It is not: the horizon IS midnight, so the tail spans a week of overlap,
        // the week of new coverage and up to one inter-extreme gap, and bills three credits under the
        // per-seven-days rule. Still ~4.6x cheaper than re-buying the whole 97-day window.
        LocalDateTime frontier = START_OF_DAY.plusDays(90).plusHours(17).plusMinutes(52);
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(frontier);
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.minusDays(7));

        var window = service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        // frontier minus the 7-day overlap margin — see TAIL_OVERLAP_DAYS. Production
        // proved WorldTides does not reliably return an extreme sitting exactly on `start`, so
        // the tail now starts just before the frontier instead of on it.
        assertThat(window.from()).isEqualTo(frontier.minusDays(7));
        assertThat(window.to()).isEqualTo(HORIZON);
        assertThat(window.lengthSeconds())
                .isGreaterThan(13L * 24 * 3600)
                .isLessThanOrEqualTo(15L * 24 * 3600);
        assertThat(window.reason()).contains("tail");
    }

    @Test
    @DisplayName("a missed refresh heals itself — the tail is simply longer, no gap is left behind")
    void aMissedWeekProducesALongerTail() {
        // Last Monday failed, so the frontier is 83 days out instead of 90.
        LocalDateTime frontier = START_OF_DAY.plusDays(83);
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(frontier);
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.minusDays(14));

        var window = service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        assertThat(window.from()).isEqualTo(frontier.minusDays(7));
        assertThat(window.lengthSeconds()).isEqualTo(21L * 24 * 3600);
    }

    @Test
    @DisplayName("coverage already at the horizon fetches nothing at all, rather than buying a "
            + "zero-day window")
    void alreadyAtHorizonSkipsTheCall() {
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(LOCATION), argThat(from -> from.isBefore(HORIZON)), eq(HORIZON)))
                .thenAnswer(InMemoryTides.answering(InMemoryTides.rowsEverySixHours(HORIZON.minusDays(8), HORIZON)));
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(HORIZON.plusDays(1));
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.minusDays(1));

        assertThat(service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON)).isNull();
    }

    @Test
    @DisplayName("a forward window older than the re-seed interval is refetched in full, so an "
            + "upstream revision is eventually picked up")
    void staleForwardWindowTriggersAReseed() {
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.plusDays(90));
        // Oldest forward row was fetched 91 days ago — past the 90-day interval.
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.minusDays(91));

        var window = service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        assertThat(window.from()).isEqualTo(START_OF_DAY);
        assertThat(window.to()).isEqualTo(HORIZON);
        assertThat(window.reason()).contains("re-seed");
    }

    @Test
    @DisplayName("one day inside the re-seed interval still takes the tail — the boundary is a "
            + "boundary, not a suggestion")
    void justInsideTheReseedIntervalStillTails() {
        LocalDateTime frontier = START_OF_DAY.plusDays(90);
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(frontier);
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.minusDays(89));

        var window = service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON);

        assertThat(window.reason()).contains("tail");
        assertThat(window.from()).isEqualTo(frontier.minusDays(7));
    }

    @Test
    @DisplayName("the tail margin sits strictly before the frontier, so a boundary-exclusive API "
            + "still returns it")
    void tailMarginSitsStrictlyBeforeTheFrontier() {
        // The whole point of fix 1: production proved WorldTides does not reliably return an
        // extreme sitting exactly on `start`. Starting the tail a week earlier means the
        // frontier is no longer on the boundary, so a response whose first extreme is the
        // frontier's own dt (now strictly greater than `start`) genuinely comes back and is
        // re-inserted after the delete.
        LocalDateTime frontier = START_OF_DAY.plusDays(90).plusHours(17).plusMinutes(52);
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(frontier);
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.minusDays(7));

        var window = service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        assertThat(window.from()).isBefore(frontier);
        assertThat(window.from()).isEqualTo(frontier.minusDays(7));
    }

    @Test
    @DisplayName("a frontier within the margin of the start of today clamps to the start of "
            + "today — the margin never reaches into yesterday")
    void frontierWithinMarginOfStartOfDayClampsToStartOfDay() {
        // 30 seconds after midnight — less than the 7-day margin, so a naive subtraction
        // would land before startOfDay and reach into the previous day's backfilled history.
        LocalDateTime frontier = START_OF_DAY.plusSeconds(30);
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(frontier);
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.minusDays(1));

        var window = service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        assertThat(window.from()).isEqualTo(START_OF_DAY);
    }

    @Test
    @DisplayName("⚠️ every branch starts at or after the start of today — the delete is derived "
            + "from this, and backfilled history sits strictly before it")
    void noBranchEverReachesBackwards() {
        // The 12-month backfill writes strictly into the past. If any branch returned a window
        // starting before today, the windowed delete would destroy it.
        record Case(String name, LocalDateTime frontier, LocalDateTime oldestFetch) { }
        var cases = new Case[]{
            new Case("seed", null, null),
            new Case("tail", START_OF_DAY.plusDays(90), START_OF_DAY.minusDays(1)),
            new Case("re-seed", START_OF_DAY.plusDays(90), START_OF_DAY.minusDays(400)),
            new Case("frontier in the past somehow", START_OF_DAY, START_OF_DAY.minusDays(1)),
            new Case("tail frontier just after start of day (clamp)",
                    START_OF_DAY.plusSeconds(30), START_OF_DAY.minusDays(1)),
        };

        for (Case c : cases) {
            var repo = org.mockito.Mockito.mock(TideExtremeRepository.class);
            org.mockito.Mockito.lenient()
                    .when(repo.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                    .thenReturn(c.frontier());
            org.mockito.Mockito.lenient()
                    .when(repo.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                    .thenReturn(c.oldestFetch());
            var svc = new TideService(restClient, repo, tideFetchRepository, tideFetchRecorder,
                    worldTidesProperties, jobRunService, CLOCK);

            var window = svc.resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON);
            if (window != null) {
                assertThat(window.from())
                        .as("%s must not start before the start of today", c.name())
                        .isAfterOrEqualTo(START_OF_DAY);
            }
        }
    }

    // -------------------------------------------------------------------------
    // Tide point — a moved point re-seeds the whole forward window (tide-source-integrity-plan P1a)
    // -------------------------------------------------------------------------

    private static final LocationEntity.TidePoint TIDE_POINT = new LocationEntity.TidePoint(54.4, -0.7);

    private static TideFetchEntity forwardRow(String reason, double lat, double lng) {
        return TideFetchEntity.builder().locationId(LOCATION).reason(reason).success(true)
                .requestLat(lat).requestLng(lng).build();
    }

    private void stubLatestForwardRow(TideFetchEntity row) {
        when(tideFetchRepository.findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(
                eq(LOCATION), eq(List.of("SEED", "RESEED", "TAIL", "POINT_CHANGE"))))
                .thenReturn(Optional.ofNullable(row));
    }

    private void stubCoveredToHorizonMinusAWeek() {
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.plusDays(90));
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.minusDays(7));
    }

    @Test
    @DisplayName("no forward fetch on record: the pin is the baseline, so an unchanged location "
            + "does not re-seed")
    void noForwardRowComparesAgainstThePin() {
        stubLatestForwardRow(null);
        stubCoveredToHorizonMinusAWeek();

        var window = service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        assertThat(window.code()).isEqualTo(TideFetchEntity.TAIL);
    }

    @Test
    @DisplayName("no forward fetch on record and a tide point set: the whole window is re-seeded "
            + "with POINT_CHANGE")
    void noForwardRowAndATidePointReseeds() {
        stubLatestForwardRow(null);

        var window = service().resolveFetchWindow(LOCATION, PIN, TIDE_POINT, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        assertThat(window.code()).isEqualTo(TideFetchEntity.POINT_CHANGE);
        assertThat(window.from()).isEqualTo(START_OF_DAY);
        assertThat(window.to()).isEqualTo(HORIZON);
        assertThat(window.reason()).contains("tide point changed");
    }

    @Test
    @DisplayName("the latest forward fetch already used the effective point: the normal tail")
    void samePointAsLastForwardFetchTails() {
        stubLatestForwardRow(forwardRow(TideFetchEntity.POINT_CHANGE, 54.4, -0.7));
        stubCoveredToHorizonMinusAWeek();

        var window = service().resolveFetchWindow(LOCATION, PIN, TIDE_POINT, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        assertThat(window.code()).isEqualTo(TideFetchEntity.TAIL);
    }

    @Test
    @DisplayName("the tide point moved since the latest forward fetch: full re-seed with POINT_CHANGE")
    void changedPointReseeds() {
        stubLatestForwardRow(forwardRow(TideFetchEntity.TAIL, 54.5, -0.8));

        var window = service().resolveFetchWindow(LOCATION, PIN, TIDE_POINT, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        assertThat(window.code()).isEqualTo(TideFetchEntity.POINT_CHANGE);
        assertThat(window.from()).isEqualTo(START_OF_DAY);
        assertThat(window.to()).isEqualTo(HORIZON);
    }

    @Test
    @DisplayName("a BACKFILL row is never consulted: only the forward reason codes are queried")
    @SuppressWarnings("unchecked")
    void backfillRowsNeverCount() {
        stubLatestForwardRow(null);

        service().resolveFetchWindow(LOCATION, PIN, TIDE_POINT, START_OF_DAY, HORIZON);

        ArgumentCaptor<java.util.Collection<String>> reasons = ArgumentCaptor.forClass(java.util.Collection.class);
        verify(tideFetchRepository).findFirstByLocationIdAndSuccessTrueAndReasonInOrderByFetchedAtDescIdDesc(
                eq(LOCATION), reasons.capture());
        assertThat(reasons.getValue()).containsExactlyInAnyOrder(
                TideFetchEntity.SEED, TideFetchEntity.RESEED, TideFetchEntity.TAIL,
                TideFetchEntity.POINT_CHANGE);
    }

    @Test
    @DisplayName("a difference inside 1e-6 degrees is the same point; one outside it is a change")
    void toleranceBoundary() {
        stubLatestForwardRow(forwardRow(TideFetchEntity.TAIL, 54.5000004, -0.8));
        stubCoveredToHorizonMinusAWeek();
        assertThat(service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON).code())
                .isEqualTo(TideFetchEntity.TAIL);

        stubLatestForwardRow(forwardRow(TideFetchEntity.TAIL, 54.50001, -0.8));
        assertThat(service().resolveFetchWindow(LOCATION, PIN, PIN, START_OF_DAY, HORIZON).code())
                .isEqualTo(TideFetchEntity.POINT_CHANGE);
    }

    @Test
    @DisplayName("a moved point re-seeds even when coverage already reaches the horizon, which "
            + "would otherwise fetch nothing")
    void changedPointPrecedesTheAtHorizonSkip() {
        stubLatestForwardRow(forwardRow(TideFetchEntity.TAIL, 54.5, -0.8));

        var window = service().resolveFetchWindow(LOCATION, PIN, TIDE_POINT, START_OF_DAY, HORIZON);

        assertThat(window).isNotNull();
        assertThat(window.code()).isEqualTo(TideFetchEntity.POINT_CHANGE);
    }

    // -------------------------------------------------------------------------
    // Wiring — the resolver decides, but the delete bounds and the API call are what
    // actually happen. Nothing tested the seam between them, so a correct resolver
    // feeding a wrong delete would have shipped green.
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("the tail branch deletes only the tail, leaving stored forward days untouched")
    void tailBranchNarrowsTheDeleteToTheFetchedSpan() {
        LocalDateTime frontier = START_OF_DAY.plusDays(90).plusHours(17).plusMinutes(52);
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(frontier);
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.minusDays(7));

        RestClient client = mock(RestClient.class);
        RestClientMocks.stubGet(client, WorldTidesResponse.class, fullResponse());
        TideService service = new TideService(client, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService, CLOCK);

        service.fetchAndStoreTideExtremes(location());

        ArgumentCaptor<LocalDateTime> bounds = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(tideExtremeRepository).deleteByLocationIdAndEventTimeBetween(
                eq(LOCATION), bounds.capture(), bounds.capture());

        // The lower bound is a week before the frontier, NOT the start of today — which is
        // the whole point. Deleting from today would destroy the 90 stored days this fetch did
        // not re-buy. The week of overlap is compared with what is stored before it is replaced.
        assertThat(bounds.getAllValues().get(0)).isEqualTo(frontier.minusDays(7));
        assertThat(bounds.getAllValues().get(1))
                .isAfterOrEqualTo(frontier)
                .isEqualTo(HORIZON.minusHours(3));
    }

    @Test
    @DisplayName("when the frontier's overlap margin reaches back before today, the delete starts "
            + "at the start of today and never earlier")
    void tailBranchClampsTheDeleteToTheStartOfToday() {
        // Clock a day after START_OF_DAY: frontier - 7d is before the start of today.
        LocalDateTime today = START_OF_DAY.plusDays(1);
        Clock later = Clock.fixed(today.plusHours(9).toInstant(ZoneOffset.UTC), ZoneOffset.UTC);
        LocalDateTime frontier = today.plusDays(3).plusHours(17).plusMinutes(52);
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(today)))
                .thenReturn(frontier);
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(today)))
                .thenReturn(today.minusDays(7));

        RestClient client = mock(RestClient.class);
        RestClientMocks.stubGet(client, WorldTidesResponse.class, fullResponse());
        TideService service = new TideService(client, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService, later);

        service.fetchAndStoreTideExtremes(location());

        ArgumentCaptor<LocalDateTime> bounds = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(tideExtremeRepository).deleteByLocationIdAndEventTimeBetween(
                eq(LOCATION), bounds.capture(), bounds.capture());
        assertThat(frontier.minusDays(7)).isBefore(today);
        assertThat(bounds.getAllValues().get(0)).isEqualTo(today);
    }

    @Test
    @DisplayName("a location already at the horizon makes no HTTP call, deletes nothing and "
            + "writes nothing")
    void skipBranchTouchesNothingAtAll() {
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(LOCATION), argThat(from -> from.isBefore(HORIZON)), eq(HORIZON)))
                .thenAnswer(InMemoryTides.answering(InMemoryTides.rowsEverySixHours(HORIZON.minusDays(8), HORIZON)));
        LocalDateTime horizonNow = HORIZON;
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        when(tideExtremeRepository.findLatestEventTimeFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(horizonNow.plusDays(1));
        when(tideExtremeRepository.findOldestFetchedAtFrom(eq(LOCATION), eq(START_OF_DAY)))
                .thenReturn(START_OF_DAY.minusDays(1));

        RestClient client = mock(RestClient.class);
        TideService service = new TideService(client, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService, CLOCK);

        service.fetchAndStoreTideExtremes(location());

        // No credits spent, and — more importantly — no delete. An early return that still
        // deleted would silently erase a whole window for the locations it meant to spare.
        verifyNoInteractions(client);
        verify(tideExtremeRepository, never()).deleteByLocationIdAndEventTimeBetween(
                any(), any(), any());
        verify(tideExtremeRepository, never()).saveAll(any());
    }

    private static LocationEntity location() {
        return LocationEntity.builder().id(LOCATION).name("Bamburgh Beach")
                .lat(55.6086).lon(-1.7092).build();
    }

    /** A full answer: a high water every six hours of the 97-day window. */
    private static WorldTidesResponse fullResponse() {
        WorldTidesResponse response = new WorldTidesResponse();
        response.setStatus(200);
        response.setCallCount(2);
        response.setExtremes(InMemoryTides.rowsEverySixHours(START_OF_DAY, HORIZON).stream().map(row -> {
            WorldTidesResponse.Extreme extreme = new WorldTidesResponse.Extreme();
            extreme.setDt(row.getEventTime().toEpochSecond(ZoneOffset.UTC));
            extreme.setHeight(4.2);
            extreme.setType("High");
            return extreme;
        }).toList());
        return response;
    }
}
