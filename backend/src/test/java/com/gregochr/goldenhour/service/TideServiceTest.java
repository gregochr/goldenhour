package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.TideDerivation;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.config.WorldTidesProperties;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideExtremeType;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.TideData;
import com.gregochr.goldenhour.model.TideStats;
import com.gregochr.goldenhour.model.WorldTidesResponse;
import com.gregochr.goldenhour.repository.TideExtremeRepository;
import com.gregochr.goldenhour.repository.TideFetchRepository;
import com.gregochr.goldenhour.util.RestClientMocks;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.time.LocalTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import org.mockito.ArgumentCaptor;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link TideService}.
 */
@ExtendWith(MockitoExtension.class)
class TideServiceTest {

    /**
     * Declared past-high-water count for fixtures that exercise the threshold arithmetic.
     *
     * <p>Above {@code TideService}'s minimum-sample floor on purpose: below one spring–neap cycle
     * the spring and king thresholds are deliberately withheld, so a fixture that wants to assert
     * a threshold has to describe a port with enough observed history to have one. The heights
     * list is stubbed from a separate query and stays as small as each assertion needs.
     */
    private static final long SAMPLE = 30L;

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

    private TideService tideService;

    private ListAppender<ILoggingEvent> logAppender;
    private ch.qos.logback.classic.Logger tideServiceLogger;

    @BeforeEach
    void setUp() {
        tideService = new TideService(restClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        tideServiceLogger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(TideService.class);
        logAppender = new ListAppender<>();
        logAppender.start();
        tideServiceLogger.addAppender(logAppender);
    }

    @AfterEach
    void tearDown() {
        tideServiceLogger.detachAppender(logAppender);
    }

    private List<String> warnLogMessages() {
        return logAppender.list.stream()
                .filter(e -> e.getLevel() == Level.WARN)
                .map(ILoggingEvent::getFormattedMessage)
                .toList();
    }

    // -------------------------------------------------------------------------
    // classifyTideState (List<TideExtremeEntity>)
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("classifyTideState() returns HIGH when event is within 90 min of a HIGH extreme")
    void classifyTideState_withinThresholdOfHighExtreme_returnsHigh() {
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 14, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 13, 30); // 30 min before

        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.8));

        assertThat(tideService.classifyTideState(extremes, event)).isEqualTo(TideState.HIGH);
    }

    @Test
    @DisplayName("classifyTideState() returns LOW when event is within 90 min of a LOW extreme")
    void classifyTideState_withinThresholdOfLowExtreme_returnsLow() {
        LocalDateTime lowTime = LocalDateTime.of(2026, 2, 24, 8, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 8, 45); // 45 min after

        List<TideExtremeEntity> extremes = List.of(
                extreme(lowTime, TideExtremeType.LOW, 0.2));

        assertThat(tideService.classifyTideState(extremes, event)).isEqualTo(TideState.LOW);
    }

    @Test
    @DisplayName("classifyTideState() returns MID when event is between extremes")
    void classifyTideState_betweenExtremes_returnsMid() {
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 6, 0);
        LocalDateTime lowTime = LocalDateTime.of(2026, 2, 24, 12, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 9, 0); // midway, >90 min from both

        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.8),
                extreme(lowTime, TideExtremeType.LOW, 0.2));

        assertThat(tideService.classifyTideState(extremes, event)).isEqualTo(TideState.MID);
    }

    @Test
    @DisplayName("classifyTideState() returns HIGH when event is exactly at 60-minute boundary")
    void classifyTideState_exactlyAtBoundary_returnsHigh() {
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 14, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 13, 0); // exactly 60 min before

        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.8));

        // <= 60 min threshold: 60 == 60 → HIGH
        assertThat(tideService.classifyTideState(extremes, event)).isEqualTo(TideState.HIGH);
    }

    @Test
    @DisplayName("classifyTideState() returns MID when event is 61 minutes from nearest extreme")
    void classifyTideState_justOutsideBoundary_returnsMid() {
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 14, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 12, 59); // 61 min before

        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.8));

        assertThat(tideService.classifyTideState(extremes, event)).isEqualTo(TideState.MID);
    }

    @Test
    @DisplayName("classifyTideState() returns HIGH when event is 59 minutes from extreme (within threshold)")
    void classifyTideState_59MinutesFromExtreme_returnsHigh() {
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 14, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 13, 1); // 59 min before

        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.8));

        assertThat(tideService.classifyTideState(extremes, event)).isEqualTo(TideState.HIGH);
    }

    // -------------------------------------------------------------------------
    // buildTideData
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("buildTideData() returns correct state and next tide events")
    void buildTideData_returnsStateAndNextTides() {
        // High at 03:00, Low at 09:00, event at 07:00 (>90 min from both → MID)
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 3, 0);
        LocalDateTime lowTime = LocalDateTime.of(2026, 2, 24, 9, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 7, 0);

        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.9),
                extreme(lowTime, TideExtremeType.LOW, -0.4));

        TideData result = tideService.buildTideData(extremes, event);

        assertThat(result.tideState()).isEqualTo(TideState.MID);
        // Next high after 07:00 → none (03:00 is before event)
        assertThat(result.nextHighTideTime()).isNull();
        // Next low after 07:00 → 09:00
        assertThat(result.nextLowTideTime()).isEqualTo(lowTime);
        assertThat(result.nextLowTideHeightMetres()).isEqualByComparingTo("-0.400");
    }

    @Test
    @DisplayName("buildTideData() sets nearMidPoint=true when event is within 45 min of midpoint")
    void buildTideData_nearMidpoint_setsNearMidPointTrue() {
        // HIGH at 06:00, LOW at 12:00 → midpoint at 09:00; event at 09:30 (30 min after)
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 6, 0);
        LocalDateTime lowTime = LocalDateTime.of(2026, 2, 24, 12, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 9, 30);

        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.8),
                extreme(lowTime, TideExtremeType.LOW, 0.2));

        assertThat(tideService.buildTideData(extremes, event).nearMidPoint()).isTrue();
    }

    @Test
    @DisplayName("buildTideData() sets nearMidPoint=false when event is more than 45 min from midpoint")
    void buildTideData_farFromMidpoint_setsNearMidPointFalse() {
        // HIGH at 06:00, LOW at 12:00 → midpoint at 09:00; event at 07:00 (2hr before midpoint)
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 6, 0);
        LocalDateTime lowTime = LocalDateTime.of(2026, 2, 24, 12, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 7, 0);

        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.8),
                extreme(lowTime, TideExtremeType.LOW, 0.2));

        assertThat(tideService.buildTideData(extremes, event).nearMidPoint()).isFalse();
    }

    // -------------------------------------------------------------------------
    // computeMidpointOffsetMinutes / nearestMidpointOffsetMinutes (C0)
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("computeMidpointOffsetMinutes: negative when the event falls AFTER the midpoint")
    void computeMidpointOffsetMinutes_negativeAfterMidpoint() {
        // HIGH at 06:00, LOW at 12:00 → midpoint at 09:00; event at 09:30, 30 min after it, so
        // the midpoint is 30 minutes in the event's own past — negative, matching the "positive
        // when the midpoint falls after eventTime" convention this method documents.
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 6, 0);
        LocalDateTime lowTime = LocalDateTime.of(2026, 2, 24, 12, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 9, 30);
        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.8),
                extreme(lowTime, TideExtremeType.LOW, 0.2));

        assertThat(TideService.computeMidpointOffsetMinutes(extremes, event)).isEqualTo(-30L);
    }

    @Test
    @DisplayName("computeMidpointOffsetMinutes: positive when the event falls BEFORE the midpoint")
    void computeMidpointOffsetMinutes_positiveBeforeMidpoint() {
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 6, 0);
        LocalDateTime lowTime = LocalDateTime.of(2026, 2, 24, 12, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 8, 15); // 45 min before 09:00
        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.8),
                extreme(lowTime, TideExtremeType.LOW, 0.2));

        assertThat(TideService.computeMidpointOffsetMinutes(extremes, event)).isEqualTo(45L);
    }

    @Test
    @DisplayName("computeMidpointOffsetMinutes: with several consecutive pairs, reports the "
            + "closest one — the same pair isMidPointAligned would have matched")
    void computeMidpointOffsetMinutes_picksTheClosestPair() {
        // Three extremes → two pairs, midpoints at 09:00 and 15:00. The event sits nearer the
        // second (15:05, 5 min after it) than the first (6h05m after it).
        LocalDateTime t1 = LocalDateTime.of(2026, 2, 24, 6, 0);
        LocalDateTime t2 = LocalDateTime.of(2026, 2, 24, 12, 0);
        LocalDateTime t3 = LocalDateTime.of(2026, 2, 24, 18, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 15, 5);
        List<TideExtremeEntity> extremes = List.of(
                extreme(t1, TideExtremeType.HIGH, 1.8),
                extreme(t2, TideExtremeType.LOW, 0.2),
                extreme(t3, TideExtremeType.HIGH, 1.9));

        assertThat(TideService.computeMidpointOffsetMinutes(extremes, event)).isEqualTo(-5L);
    }

    @Test
    @DisplayName("computeMidpointOffsetMinutes: fewer than two extremes → null")
    void computeMidpointOffsetMinutes_tooFewExtremes_returnsNull() {
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 9, 30);
        List<TideExtremeEntity> single = List.of(
                extreme(LocalDateTime.of(2026, 2, 24, 6, 0), TideExtremeType.HIGH, 1.8));

        assertThat(TideService.computeMidpointOffsetMinutes(single, event)).isNull();
        assertThat(TideService.computeMidpointOffsetMinutes(List.of(), event)).isNull();
    }

    @Test
    @DisplayName("nearestMidpointOffsetMinutes: fetches this location's extremes around the "
            + "event and reports the bracketing midpoint's signed offset")
    void nearestMidpointOffsetMinutes_fetchesAndComputes() {
        Long locationId = 42L;
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 6, 0);
        LocalDateTime lowTime = LocalDateTime.of(2026, 2, 24, 12, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 9, 30);
        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.8),
                extreme(lowTime, TideExtremeType.LOW, 0.2));
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(locationId), eq(event.minusDays(2)), eq(event.plusDays(2))))
                .thenReturn(extremes);

        Optional<Long> offset = tideService.nearestMidpointOffsetMinutes(locationId, event);

        assertThat(offset).contains(-30L);
    }

    @Test
    @DisplayName("nearestMidpointOffsetMinutes: no stored extremes around the event → empty")
    void nearestMidpointOffsetMinutes_noExtremes_returnsEmpty() {
        Long locationId = 42L;
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 9, 30);
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(locationId), any(), any()))
                .thenReturn(List.of());

        assertThat(tideService.nearestMidpointOffsetMinutes(locationId, event)).isEmpty();
    }

    @Test
    @DisplayName("buildTideData() returns null nextHighTideTime when no future HIGH extreme exists")
    void buildTideData_noFutureHigh_nextHighIsNull() {
        LocalDateTime highTime = LocalDateTime.of(2026, 2, 24, 6, 0);
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 12, 0); // after the only high

        List<TideExtremeEntity> extremes = List.of(
                extreme(highTime, TideExtremeType.HIGH, 1.5));

        TideData result = tideService.buildTideData(extremes, event);

        assertThat(result.nextHighTideTime()).isNull();
        assertThat(result.nextHighTideHeightMetres()).isNull();
    }

    // -------------------------------------------------------------------------
    // getTidesForDate
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("getTidesForDate() returns extremes within the given UTC calendar day")
    void getTidesForDate_returnsExtremesForDay() {
        Long locationId = 1L;
        java.time.LocalDate date = java.time.LocalDate.of(2026, 2, 24);
        LocalDateTime from = date.atStartOfDay();
        LocalDateTime to = date.plusDays(1).atStartOfDay().minusNanos(1);

        List<TideExtremeEntity> expected = List.of(
                extreme(LocalDateTime.of(2026, 2, 24, 6, 20), TideExtremeType.HIGH, 1.8),
                extreme(LocalDateTime.of(2026, 2, 24, 12, 45), TideExtremeType.LOW, 0.2));

        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(locationId), eq(from), eq(to))).thenReturn(expected);

        List<TideExtremeEntity> result = tideService.getTidesForDate(locationId, date);

        assertThat(result).hasSize(2);
        assertThat(result.get(0).getType()).isEqualTo(TideExtremeType.HIGH);
        assertThat(result.get(1).getType()).isEqualTo(TideExtremeType.LOW);
    }

    // -------------------------------------------------------------------------
    // deriveTideData
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("deriveTideData() returns TideData when DB has extremes")
    void deriveTideData_extremesPresent_returnsTideData() {
        Long locationId = 1L;
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 7, 0);

        List<TideExtremeEntity> extremes = List.of(
                extreme(LocalDateTime.of(2026, 2, 24, 3, 0), TideExtremeType.HIGH, 1.9),
                extreme(LocalDateTime.of(2026, 2, 24, 9, 0), TideExtremeType.LOW, -0.4));

        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(locationId), any(), any())).thenReturn(extremes);

        Optional<TideData> result = tideService.deriveTideData(locationId, event);

        assertThat(result).isPresent();
        assertThat(result.get().tideState()).isEqualTo(TideState.MID);
    }

    @Test
    @DisplayName("deriveTideData() returns empty when DB has no extremes")
    void deriveTideData_noExtremes_returnsEmpty() {
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                anyLong(), any(), any())).thenReturn(List.of());

        Optional<TideData> result = tideService.deriveTideData(1L, LocalDateTime.now());

        assertThat(result).isEmpty();
    }

    // -------------------------------------------------------------------------
    // deriveDualWindowTideData
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("deriveDualWindowTideData() returns both windows from a single extremes fetch")
    void deriveDualWindowTideData_fetchesOnce_returnsBothWindows() {
        Long locationId = 1L;
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 7, 0);

        List<TideExtremeEntity> extremes = List.of(
                extreme(LocalDateTime.of(2026, 2, 24, 3, 0), TideExtremeType.HIGH, 1.9),
                extreme(LocalDateTime.of(2026, 2, 24, 9, 0), TideExtremeType.LOW, -0.4));

        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(locationId), any(), any())).thenReturn(extremes);

        Optional<TideService.DualWindowTideData> result =
                tideService.deriveDualWindowTideData(locationId, event, 30L, 90L);

        assertThat(result).isPresent();
        assertThat(result.get().tight()).isNotNull();
        assertThat(result.get().widened()).isNotNull();
        // Both window classifications come from ONE database read — the fold's whole point.
        verify(tideExtremeRepository)
                .findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(eq(locationId), any(), any());
    }

    @Test
    @DisplayName("deriveDualWindowTideData() returns empty when DB has no extremes")
    void deriveDualWindowTideData_noExtremes_returnsEmpty() {
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                anyLong(), any(), any())).thenReturn(List.of());

        Optional<TideService.DualWindowTideData> result =
                tideService.deriveDualWindowTideData(1L, LocalDateTime.now(), 30L, 90L);

        assertThat(result).isEmpty();
    }

    @Test
    @DisplayName("deriveDualWindowTideData() carries the bracketing midpoint offset from the same read")
    void deriveDualWindowTideData_carriesMidpointOffset() {
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 7, 0);
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), eq(event.minusDays(2)), eq(event.plusDays(2)))).thenReturn(List.of(
                extreme(LocalDateTime.of(2026, 2, 24, 3, 0), TideExtremeType.HIGH, 1.9),
                extreme(LocalDateTime.of(2026, 2, 24, 9, 0), TideExtremeType.LOW, -0.4)));

        TideService.DualWindowTideData data =
                tideService.deriveDualWindowTideData(1L, event, 30L, 90L).orElseThrow();

        // The midpoint of 03:00 and 09:00 is 06:00, one hour before the event.
        assertThat(data.midpointOffsetMinutes()).isEqualTo(-60L);
    }

    @Test
    @DisplayName("a MID want that is not aligned gets a tide match from the one extremes read")
    void midTideMatch_needsNoSecondRead() {
        LocalDateTime event = LocalDateTime.of(2026, 2, 24, 8, 0);
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), eq(event.minusDays(2)), eq(event.plusDays(2)))).thenReturn(List.of(
                extreme(LocalDateTime.of(2026, 2, 24, 3, 0), TideExtremeType.HIGH, 1.9),
                extreme(LocalDateTime.of(2026, 2, 24, 9, 0), TideExtremeType.LOW, -0.4)));
        SolarService solarService = mock(SolarService.class);
        when(solarService.goldenBlueWindow(55.0, -1.6, event.toLocalDate(), true)).thenReturn(
                new SolarService.SolarWindow(event.minusMinutes(30), event, event, event.plusMinutes(30)));
        TideFactDeriver deriver = new TideFactDeriver(tideService,
                mock(LunarPhaseService.class), solarService, mock(TideLevelIndex.class));

        TideDerivation d = deriver.derive(1L, event, Set.of(TideType.MID), 55.0, -1.6,
                TargetType.SUNRISE).orElseThrow();

        // The midpoint 06:00 is 120 minutes away: outside the 30-minute window, so not aligned.
        assertThat(d.tideAligned()).isFalse();
        assertThat(d.tideMatch()).isEqualTo(52);
        verify(tideExtremeRepository).findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), eq(event.minusDays(2)), eq(event.plusDays(2)));
        verifyNoMoreInteractions(tideExtremeRepository);
    }

    // -------------------------------------------------------------------------
    // fetchAndStoreTideExtremes
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("fetchAndStoreTideExtremes() stores entities when API returns valid response")
    void fetchAndStoreTideExtremes_validResponse_storesEntities() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");

        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, buildWorldTidesResponse());

        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        LocationEntity location = locationEntity();
        service.fetchAndStoreTideExtremes(location);

        verify(tideExtremeRepository).deleteByLocationIdAndEventTimeBetween(
                eq(1L), any(LocalDateTime.class), any(LocalDateTime.class));
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<TideExtremeEntity>> captor = ArgumentCaptor.forClass(List.class);
        verify(tideExtremeRepository).saveAll(captor.capture());
        assertThat(captor.getValue()).isNotEmpty();
        assertThat(captor.getValue()).allMatch(e -> e.getLocationId().equals(1L));
    }

    @Test
    @DisplayName("fetchAndStoreTideExtremes() deletes only the forward fetch window, not all history")
    void fetchAndStoreTideExtremes_deletesOnlyFetchWindow() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");

        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class,
                buildWorldTidesResponse(LocalDateTime.of(2027, 3, 5, 0, 0)));

        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService,
                Clock.fixed(Instant.parse("2027-03-05T09:00:00Z"), ZoneOffset.UTC));

        service.fetchAndStoreTideExtremes(locationEntity());

        // Should NOT call deleteByLocationId (which would nuke all history)
        verify(tideExtremeRepository, never()).deleteByLocationId(anyLong());
        // Should call windowed delete
        var captor = org.mockito.ArgumentCaptor.forClass(LocalDateTime.class);
        verify(tideExtremeRepository).deleteByLocationIdAndEventTimeBetween(
                eq(1L), captor.capture(), captor.capture());
        List<LocalDateTime> args = captor.getAllValues();
        LocalDateTime from = args.get(0);
        LocalDateTime to = args.get(1);
        // The window opens at the start of today and runs the configured fetch length: 90 days
        // of almanac horizon plus a week of slack for the weekly refresh cadence. The 97 is
        // restated here as a literal on purpose — a test that reads the constant it is checking
        // cannot fail.
        assertThat(from).isEqualTo(LocalDateTime.of(2027, 3, 5, 0, 0));
        // The answer's last tide is six hours short of the horizon; the delete reaches three past it.
        assertThat(to).isEqualTo(from.plusDays(97).minusHours(3));

        // The lower bound is what protects history: it is pinned to today regardless of the
        // window length, so lengthening the horizon can only ever extend forwards. Backfilled
        // rows sit strictly in the past and are never in range.
        assertThat(from).isBefore(to);
    }

    @Test
    @DisplayName("fetchAndStoreTideExtremes() skips fetch when API key is blank")
    void fetchAndStoreTideExtremes_blankApiKey_skips() {
        when(worldTidesProperties.getApiKey()).thenReturn("");

        tideService.fetchAndStoreTideExtremes(locationEntity());

        verify(tideExtremeRepository, never()).deleteByLocationIdAndEventTimeBetween(
                anyLong(), any(LocalDateTime.class), any(LocalDateTime.class));
        verify(tideExtremeRepository, never()).saveAll(any());
    }

    @Test
    @DisplayName("fetchAndStoreTideExtremes() skips save when API returns non-200 status")
    void fetchAndStoreTideExtremes_nonOkStatus_skips() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        WorldTidesResponse errorResponse = new WorldTidesResponse();
        errorResponse.setStatus(400);

        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, errorResponse);

        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        service.fetchAndStoreTideExtremes(locationEntity());

        verify(tideExtremeRepository, never()).deleteByLocationIdAndEventTimeBetween(
                anyLong(), any(LocalDateTime.class), any(LocalDateTime.class));
        verify(tideExtremeRepository, never()).saveAll(any());
    }

    @Test
    @DisplayName("fetchAndStoreTideExtremes() swallows exception without throwing")
    void fetchAndStoreTideExtremes_exceptionDuringFetch_doesNotThrow() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");

        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGetThrows(mockClient, WorldTidesResponse.class,
                new RuntimeException("network error"));

        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        // Should not throw
        service.fetchAndStoreTideExtremes(locationEntity());

        verify(tideExtremeRepository, never()).deleteByLocationIdAndEventTimeBetween(
                anyLong(), any(LocalDateTime.class), any(LocalDateTime.class));
    }

    // -------------------------------------------------------------------------
    // sameKindAdjacencies — pure function, no database. The scan behind the post-merge
    // integrity check: two consecutive extremes of the same type is the physically impossible
    // sequence a lost extreme (like the frontier row fix 1 addresses) leaves behind.
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("sameKindAdjacencies() returns empty for an empty list")
    void sameKindAdjacencies_emptyList_returnsEmpty() {
        assertThat(TideService.sameKindAdjacencies(List.of())).isEmpty();
    }

    @Test
    @DisplayName("sameKindAdjacencies() returns empty for a single row")
    void sameKindAdjacencies_singleRow_returnsEmpty() {
        List<TideExtremeEntity> ordered = List.of(
                extreme(LocalDateTime.of(2026, 8, 16, 6, 0), TideExtremeType.HIGH, 1.8));

        assertThat(TideService.sameKindAdjacencies(ordered)).isEmpty();
    }

    @Test
    @DisplayName("sameKindAdjacencies() returns empty for a clean alternating series")
    void sameKindAdjacencies_alternatingSeries_returnsEmpty() {
        List<TideExtremeEntity> ordered = List.of(
                extreme(LocalDateTime.of(2026, 8, 16, 0, 0), TideExtremeType.HIGH, 1.8),
                extreme(LocalDateTime.of(2026, 8, 16, 6, 0), TideExtremeType.LOW, 0.2),
                extreme(LocalDateTime.of(2026, 8, 16, 12, 0), TideExtremeType.HIGH, 1.9),
                extreme(LocalDateTime.of(2026, 8, 16, 18, 0), TideExtremeType.LOW, 0.1));

        assertThat(TideService.sameKindAdjacencies(ordered)).isEmpty();
    }

    @Test
    @DisplayName("sameKindAdjacencies() finds a HIGH,HIGH pair — the missing-LOW shape that cost "
            + "the frontier extreme in production")
    void sameKindAdjacencies_oneHighHighPair_findsIt() {
        LocalDateTime firstHigh = LocalDateTime.of(2026, 8, 16, 17, 48);
        LocalDateTime secondHigh = LocalDateTime.of(2026, 8, 17, 5, 56);
        List<TideExtremeEntity> ordered = List.of(
                extreme(LocalDateTime.of(2026, 8, 16, 11, 30), TideExtremeType.LOW, 0.2),
                extreme(firstHigh, TideExtremeType.HIGH, 1.8),
                extreme(secondHigh, TideExtremeType.HIGH, 1.9));

        List<TideService.Adjacency> found = TideService.sameKindAdjacencies(ordered);

        assertThat(found).hasSize(1);
        assertThat(found.get(0).first().getEventTime()).isEqualTo(firstHigh);
        assertThat(found.get(0).second().getEventTime()).isEqualTo(secondHigh);
    }

    @Test
    @DisplayName("sameKindAdjacencies() finds a pair spanning the seam between pre-existing and "
            + "freshly-fetched rows")
    void sameKindAdjacencies_pairSpansTheSeam_findsIt() {
        LocalDateTime oldFetch = LocalDateTime.of(2026, 8, 3, 2, 0);
        LocalDateTime newFetch = LocalDateTime.of(2026, 8, 10, 2, 0);
        TideExtremeEntity staleHigh = TideExtremeEntity.builder()
                .locationId(1L)
                .eventTime(LocalDateTime.of(2026, 8, 16, 17, 48))
                .type(TideExtremeType.HIGH)
                .heightMetres(BigDecimal.valueOf(1.800))
                .fetchedAt(oldFetch)
                .build();
        TideExtremeEntity freshHigh = TideExtremeEntity.builder()
                .locationId(1L)
                .eventTime(LocalDateTime.of(2026, 8, 17, 5, 56))
                .type(TideExtremeType.HIGH)
                .heightMetres(BigDecimal.valueOf(1.900))
                .fetchedAt(newFetch)
                .build();

        List<TideService.Adjacency> found =
                TideService.sameKindAdjacencies(List.of(staleHigh, freshHigh));

        assertThat(found).hasSize(1);
        assertThat(found.get(0).first().getFetchedAt()).isEqualTo(oldFetch);
        assertThat(found.get(0).second().getFetchedAt()).isEqualTo(newFetch);
    }

    @Test
    @DisplayName("sameKindAdjacencies() finds every anomaly in one scan, not just the first")
    void sameKindAdjacencies_multipleAnomalies_findsAll() {
        List<TideExtremeEntity> ordered = List.of(
                extreme(LocalDateTime.of(2026, 8, 16, 0, 0), TideExtremeType.HIGH, 1.8),
                extreme(LocalDateTime.of(2026, 8, 16, 6, 0), TideExtremeType.HIGH, 1.7),
                extreme(LocalDateTime.of(2026, 8, 16, 12, 0), TideExtremeType.LOW, 0.2),
                extreme(LocalDateTime.of(2026, 8, 16, 18, 0), TideExtremeType.LOW, 0.3),
                extreme(LocalDateTime.of(2026, 8, 17, 0, 0), TideExtremeType.HIGH, 1.9));

        assertThat(TideService.sameKindAdjacencies(ordered)).hasSize(2);
    }

    // -------------------------------------------------------------------------
    // checkTideIntegrity — wiring: a merge that leaves a same-type adjacency emits the WARN.
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("fetchAndStoreTideExtremes() warns when the merged span leaves two same-type "
            + "extremes adjacent")
    void fetchAndStoreTideExtremes_mergeLeavesSameTypeAdjacency_warns() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");

        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, buildWorldTidesResponse());

        // The merged read-back reports two HIGHs in a row, as if the LOW between them had been
        // deleted and never restored — the exact production failure this check exists to catch.
        List<TideExtremeEntity> mergedWithHole = List.of(
                extreme(LocalDateTime.of(2026, 8, 16, 17, 48), TideExtremeType.HIGH, 1.8),
                extreme(LocalDateTime.of(2026, 8, 17, 5, 56), TideExtremeType.HIGH, 1.9));
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), any(LocalDateTime.class), any(LocalDateTime.class)))
                .thenReturn(mergedWithHole);

        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        service.fetchAndStoreTideExtremes(locationEntity());

        List<String> warnings = warnLogMessages();
        assertThat(warnings).hasSize(1);
        assertThat(warnings.get(0)).contains("Tide integrity")
                .contains("consecutive HIGH extremes")
                .contains("Berwick-Upon-Tweed");
    }

    @Test
    @DisplayName("fetchAndStoreTideExtremes() does not warn when the merged span alternates "
            + "cleanly")
    void fetchAndStoreTideExtremes_cleanMerge_doesNotWarn() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");

        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, buildWorldTidesResponse());

        List<TideExtremeEntity> cleanMerge = List.of(
                extreme(LocalDateTime.of(2026, 8, 16, 6, 0), TideExtremeType.HIGH, 1.8),
                extreme(LocalDateTime.of(2026, 8, 16, 12, 0), TideExtremeType.LOW, 0.2));
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), any(LocalDateTime.class), any(LocalDateTime.class)))
                .thenReturn(cleanMerge);

        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        service.fetchAndStoreTideExtremes(locationEntity());

        assertThat(warnLogMessages()).isEmpty();
    }

    @Test
    @DisplayName("fetchAndStoreTideExtremes() reads back the merged span including the seam with "
            + "pre-existing rows — window.from() minus a day, through window.to()")
    void fetchAndStoreTideExtremes_integrityCheckReadsSeamAndMergedSpan() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");

        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, buildWorldTidesResponse());

        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        service.fetchAndStoreTideExtremes(locationEntity());

        ArgumentCaptor<LocalDateTime> deleteBounds = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(tideExtremeRepository).deleteByLocationIdAndEventTimeBetween(
                eq(1L), deleteBounds.capture(), deleteBounds.capture());
        LocalDateTime windowFrom = deleteBounds.getAllValues().get(0);
        LocalDateTime windowTo = deleteBounds.getAllValues().get(1);

        verify(tideExtremeRepository).findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), eq(windowFrom.minusDays(1)), eq(windowTo.plusHours(3)));
    }

    @Test
    @DisplayName("fetchAndStoreTideExtremes() still records a billed call as successful when the "
            + "integrity read-back fails")
    void fetchAndStoreTideExtremes_integrityReadBackFails_callStillRecordedAsSuccessful() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");

        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, buildWorldTidesResponse());

        // The read-back is a diagnostic, and it runs after the call has been made, billed and
        // merged. Left inside the enclosing catch, a failure here would log a FAILED WorldTides
        // call and skip the successful one, losing the credit count with it — a smoke detector
        // that reports a fire in the room it is watching.
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), any(LocalDateTime.class), any(LocalDateTime.class)))
                .thenThrow(new IllegalStateException("connection reset"));

        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        service.fetchAndStoreTideExtremes(locationEntity(), JobRunEntity.builder().id(7L).build());

        verify(jobRunService).logMeteredApiCall(eq(7L), eq(ServiceName.WORLD_TIDES),
                argThat(e -> "GET".equals(e.requestMethod()) && e.requestUrl() != null
                        && Integer.valueOf(200).equals(e.statusCode())),
                eq(CallOutcome.ok()), isNull());
        // Nothing else at all: any logApiCall overload here would be the failure record.
        verifyNoMoreInteractions(jobRunService);
        // And the merge is reported as what it was — succeeded, with the check itself named as the
        // thing that did not run.
        assertThat(warnLogMessages()).anySatisfy(message ->
                assertThat(message).contains("Tide integrity check failed")
                        .contains("Berwick-Upon-Tweed"));
        assertThat(warnLogMessages())
                .noneSatisfy(message -> assertThat(message).contains("Failed to fetch tide"));
    }

    // -------------------------------------------------------------------------
    // hasStoredExtremes
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("hasStoredExtremes() returns true when repository has data for location")
    void hasStoredExtremes_whenExists_returnsTrue() {
        when(tideExtremeRepository.existsByLocationId(1L)).thenReturn(true);
        assertThat(tideService.hasStoredExtremes(1L)).isTrue();
    }

    @Test
    @DisplayName("hasStoredExtremes() returns false when repository has no data for location")
    void hasStoredExtremes_whenAbsent_returnsFalse() {
        when(tideExtremeRepository.existsByLocationId(1L)).thenReturn(false);
        assertThat(tideService.hasStoredExtremes(1L)).isFalse();
    }

    // -------------------------------------------------------------------------
    // backfillTideExtremes
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("backfillTideExtremes() skips chunks where data already exists")
    void backfillTideExtremes_existingData_skipsChunk() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        // All chunks already have data
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.DAYS);
        when(tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                eq(1L), argThat(from -> from.getHour() == 15), argThat(to -> to.getHour() == 9)))
                .thenReturn(InMemoryTides.rowsEverySixHours(now.minusDays(380), now.plusDays(10)));

        int fetched = tideService.backfillTideExtremes(locationEntity(), null);

        assertThat(fetched).isZero();
        // Verify no API calls were made (restClient.get() never called for backfill)
        verify(tideExtremeRepository, never()).saveAll(any());
    }

    @Test
    @DisplayName("backfillTideExtremes() returns 0 when API key not configured")
    void backfillTideExtremes_noApiKey_returnsZero() {
        when(worldTidesProperties.getApiKey()).thenReturn("");

        int fetched = tideService.backfillTideExtremes(locationEntity(), null);

        assertThat(fetched).isZero();
    }

    @Test
    @DisplayName("backfillTideExtremes() fetches and stores data for missing chunks")
    void backfillTideExtremes_missingData_fetchesAndStores() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");

        TideService service = new TideService(
                new FakeWorldTides().client(), tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);

        int fetched = service.backfillTideExtremes(locationEntity(), null);

        assertThat(fetched).isGreaterThan(0);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<TideExtremeEntity>> saved = ArgumentCaptor.forClass(List.class);
        verify(tideExtremeRepository, org.mockito.Mockito.times(fetched)).saveAll(saved.capture());
        assertThat(saved.getAllValues()).allSatisfy(week -> assertThat(week).hasSize(28));
    }

    // -------------------------------------------------------------------------
    // calculateTideAligned — single preferences
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("HIGH tide aligns with HIGH preference")
    void calculateTideAligned_highTide_highPreference_aligned() {
        assertTrue(tideService.calculateTideAligned(tideData(TideState.HIGH), Set.of(TideType.HIGH)));
    }

    @Test
    @DisplayName("LOW tide does not align with HIGH preference")
    void calculateTideAligned_lowTide_highPreference_notAligned() {
        assertFalse(tideService.calculateTideAligned(tideData(TideState.LOW), Set.of(TideType.HIGH)));
    }

    @Test
    @DisplayName("LOW tide aligns with LOW preference")
    void calculateTideAligned_lowTide_lowPreference_aligned() {
        assertTrue(tideService.calculateTideAligned(tideData(TideState.LOW), Set.of(TideType.LOW)));
    }

    @Test
    @DisplayName("MID tide aligns with MID preference")
    void calculateTideAligned_midTide_midPreference_aligned() {
        assertTrue(tideService.calculateTideAligned(tideData(TideState.MID), Set.of(TideType.MID)));
    }

    @Test
    @DisplayName("MID tide does not align with HIGH or LOW preference")
    void calculateTideAligned_midTide_highOrLowPreference_notAligned() {
        assertFalse(tideService.calculateTideAligned(
                tideData(TideState.MID), Set.of(TideType.HIGH, TideType.LOW)));
    }

    @Test
    @DisplayName("All three preferences always aligns with any tide state")
    void calculateTideAligned_allThreePreferences_alwaysAligned() {
        Set<TideType> allThree = Set.of(TideType.HIGH, TideType.MID, TideType.LOW);
        assertTrue(tideService.calculateTideAligned(tideData(TideState.LOW), allThree));
        assertTrue(tideService.calculateTideAligned(tideData(TideState.HIGH), allThree));
        assertTrue(tideService.calculateTideAligned(tideData(TideState.MID), allThree));
        // A genuine gap: classed MID but outside the midpoint band.
        TideData gap = gapTideData();
        assertTrue(tideService.calculateTideAligned(gap, allThree));
        // Two of three keep the narrow bands, so the same gap still misses.
        assertFalse(tideService.calculateTideAligned(gap, Set.of(TideType.HIGH, TideType.MID)));
        assertFalse(tideService.calculateTideAligned(gap, Set.of()));
    }

    // -------------------------------------------------------------------------
    // calculateTideAligned — multiple preferences
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("HIGH tide aligns when HIGH is one of multiple preferences")
    void calculateTideAligned_multiplePreferences_highMatches() {
        assertTrue(tideService.calculateTideAligned(
                tideData(TideState.HIGH), Set.of(TideType.HIGH, TideType.LOW)));
    }

    @Test
    @DisplayName("MID tide aligns when MID is one of multiple preferences")
    void calculateTideAligned_multiplePreferences_midMatches() {
        assertTrue(tideService.calculateTideAligned(
                tideData(TideState.MID), Set.of(TideType.HIGH, TideType.MID)));
    }

    // -------------------------------------------------------------------------
    // calculateTideAligned — edge cases
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("Empty preference set returns false")
    void calculateTideAligned_emptyPreferences_notAligned() {
        assertFalse(tideService.calculateTideAligned(tideData(TideState.HIGH), Set.of()));
    }

    @Test
    @DisplayName("MID preference returns false when tide is MID state but not near midpoint")
    void calculateTideAligned_midTide_notNearMidpoint_notAligned() {
        TideData data = new TideData(TideState.MID, false,
                LocalDateTime.of(2026, 2, 24, 14, 30), BigDecimal.valueOf(1.50),
                LocalDateTime.of(2026, 2, 24, 20, 45), BigDecimal.valueOf(0.30),
                null, null);
        assertFalse(tideService.calculateTideAligned(data, Set.of(TideType.MID)));
    }

    // -------------------------------------------------------------------------
    // getTideStats
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("getTideStats() returns stats with percentiles from high and low extremes")
    void getTideStats_withData_returnsStats() {
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(1.400), BigDecimal.valueOf(1.800),
                        BigDecimal.valueOf(1.100), SAMPLE
                });
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(-1.200), BigDecimal.valueOf(-0.800),
                        BigDecimal.valueOf(-1.500), SAMPLE
                });
        // 10 sorted HIGH heights for percentile calculation
        when(tideExtremeRepository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(List.of(
                        BigDecimal.valueOf(1.100), BigDecimal.valueOf(1.200),
                        BigDecimal.valueOf(1.250), BigDecimal.valueOf(1.300),
                        BigDecimal.valueOf(1.350), BigDecimal.valueOf(1.400),
                        BigDecimal.valueOf(1.500), BigDecimal.valueOf(1.600),
                        BigDecimal.valueOf(1.700), BigDecimal.valueOf(1.800)));

        Optional<TideStats> result = tideService.getTideStats(1L);

        assertThat(result).isPresent();
        TideStats stats = result.get();
        assertThat(stats.avgHighMetres()).isEqualByComparingTo(BigDecimal.valueOf(1.400));
        assertThat(stats.maxHighMetres()).isEqualByComparingTo(BigDecimal.valueOf(1.800));
        assertThat(stats.avgLowMetres()).isEqualByComparingTo(BigDecimal.valueOf(-1.200));
        assertThat(stats.minLowMetres()).isEqualByComparingTo(BigDecimal.valueOf(-1.500));
        assertThat(stats.dataPoints()).isEqualTo(60);
        assertThat(stats.avgRangeMetres()).isEqualByComparingTo(BigDecimal.valueOf(2.600));
        assertThat(stats.p75HighMetres()).isNotNull();
        assertThat(stats.p90HighMetres()).isNotNull();
        assertThat(stats.p95HighMetres()).isNotNull();
        // 1.75 threshold (125% of 1.4); only 1.800 exceeds it
        assertThat(stats.springTideCount()).isEqualTo(1);
        assertThat(stats.springTideFrequency()).isEqualByComparingTo(BigDecimal.valueOf(0.033));
        assertThat(stats.springTideThreshold()).isEqualByComparingTo(BigDecimal.valueOf(1.750));
        assertThat(stats.kingTideThreshold()).isNotNull();
        assertThat(stats.kingTideCount()).isGreaterThanOrEqualTo(0);
    }

    // -------------------------------------------------------------------------
    // getTideStats — per-day memo and its eviction on every write path
    // -------------------------------------------------------------------------

    private void stubSmallSample(long locationId) {
        for (TideExtremeType type : TideExtremeType.values()) {
            when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                    eq(locationId), eq(type), any(LocalDateTime.class)))
                    .thenReturn(new Object[]{
                            BigDecimal.valueOf(1.0), BigDecimal.valueOf(1.1), BigDecimal.valueOf(0.9), 2L});
        }
    }

    private void verifyStatsReads(long locationId, int times) {
        verify(tideExtremeRepository, times(times)).findHeightStatsByLocationIdAndTypeBefore(
                eq(locationId), eq(TideExtremeType.HIGH), any(LocalDateTime.class));
    }

    @Test
    @DisplayName("getTideStats() is answered from the day's memo — the second call reads nothing")
    void getTideStats_secondCallIsServedFromTheMemo() {
        stubSmallSample(1L);

        Optional<TideStats> first = tideService.getTideStats(1L);
        Optional<TideStats> second = tideService.getTideStats(1L);

        assertThat(second).isEqualTo(first);
        verifyStatsReads(1L, 1);
    }

    @Test
    @DisplayName("a location with no stored extremes is memoised too — an empty answer is an answer")
    void getTideStats_emptyAnswerIsMemoised() {
        for (TideExtremeType type : TideExtremeType.values()) {
            when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                    eq(1L), eq(type), any(LocalDateTime.class)))
                    .thenReturn(new Object[]{null, null, null, 0L});
        }

        assertThat(tideService.getTideStats(1L)).isEmpty();
        assertThat(tideService.getTideStats(1L)).isEmpty();

        verifyStatsReads(1L, 1);
    }

    @Test
    @DisplayName("evictTideStats() makes the next getTideStats() read again, for that location only")
    void evictTideStats_dropsOnlyThatLocation() {
        stubSmallSample(1L);
        stubSmallSample(2L);
        tideService.getTideStats(1L);
        tideService.getTideStats(2L);

        tideService.evictTideStats(1L);
        tideService.getTideStats(1L);
        tideService.getTideStats(2L);

        verifyStatsReads(1L, 2);
        verifyStatsReads(2L, 1);
    }

    @Test
    @DisplayName("a forward fetch that writes evicts the stats, and tells the registered derived caches")
    void fetchAndStore_evictsStatsAndNotifiesListeners() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, buildWorldTidesResponse());
        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);
        java.util.concurrent.atomic.AtomicInteger notified = new java.util.concurrent.atomic.AtomicInteger();
        service.onTideExtremesChanged(notified::incrementAndGet);
        stubSmallSample(1L);
        service.getTideStats(1L);

        service.fetchAndStoreTideExtremes(locationEntity());
        service.getTideStats(1L);

        verifyStatsReads(1L, 2);
        assertThat(notified).hasValue(1);
    }

    @Test
    @DisplayName("a backfill that stores a chunk evicts the stats, so new percentiles are served the "
            + "same day")
    void backfill_evictsStats() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, buildWorldTidesResponse());
        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);
        stubSmallSample(1L);
        service.getTideStats(1L);

        service.backfillTideExtremes(locationEntity(), null);
        service.getTideStats(1L);

        verifyStatsReads(1L, 2);
    }

    @Test
    @DisplayName("a fetch that wrote nothing (non-200) leaves the memo alone")
    void fetchAndStore_failedFetchDoesNotEvict() {
        when(worldTidesProperties.getApiKey()).thenReturn("test-key");
        WorldTidesResponse errorResponse = new WorldTidesResponse();
        errorResponse.setStatus(400);
        RestClient mockClient = mock(RestClient.class);
        RestClientMocks.stubGet(mockClient, WorldTidesResponse.class, errorResponse);
        TideService service = new TideService(
                mockClient, tideExtremeRepository, tideFetchRepository, tideFetchRecorder,
                worldTidesProperties, jobRunService);
        java.util.concurrent.atomic.AtomicInteger notified = new java.util.concurrent.atomic.AtomicInteger();
        service.onTideExtremesChanged(notified::incrementAndGet);
        stubSmallSample(1L);
        service.getTideStats(1L);

        service.fetchAndStoreTideExtremes(locationEntity());
        service.getTideStats(1L);

        verifyStatsReads(1L, 1);
        assertThat(notified).hasValue(0);
    }

    @Test
    @DisplayName("inside a transaction the eviction waits for it to complete, committed or rolled "
            + "back — evicting at the write would let a reader re-cache the old rows before the commit")
    void evictTideStats_insideATransactionWaitsForCompletion() {
        stubSmallSample(1L);
        tideService.getTideStats(1L);
        java.util.concurrent.atomic.AtomicInteger notified = new java.util.concurrent.atomic.AtomicInteger();
        tideService.onTideExtremesChanged(notified::incrementAndGet);
        org.springframework.transaction.support.TransactionSynchronizationManager.initSynchronization();
        try {
            tideService.evictTideStats(1L);

            // Still inside the transaction: the memo stands and nobody has been told.
            tideService.getTideStats(1L);
            verifyStatsReads(1L, 1);
            assertThat(notified).hasValue(0);

            org.springframework.transaction.support.TransactionSynchronizationManager.getSynchronizations()
                    .forEach(sync -> sync.afterCompletion(
                            org.springframework.transaction.support.TransactionSynchronization
                                    .STATUS_ROLLED_BACK));
        } finally {
            org.springframework.transaction.support.TransactionSynchronizationManager.clear();
        }

        tideService.getTideStats(1L);
        verifyStatsReads(1L, 2);
        assertThat(notified).hasValue(1);
    }

    @Test
    @DisplayName("getTideStats() withholds the spring and king thresholds when the sample is "
            + "shorter than one spring–neap cycle, but still reports the averages")
    void getTideStats_sampleShorterThanACycle_withholdsThresholds() {
        // A coastal location fetched forward-only holds about two past high waters on its second
        // day. Two neap samples would put the spring threshold under almost every later high
        // water — a standing king-tide flag on ordinary days, reaching a persisted column and the
        // Claude prompt. Bounding the sample to past extremes removed the accidental floor the
        // forward window used to supply, so the floor is now explicit.
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(0.520), BigDecimal.valueOf(0.560),
                        BigDecimal.valueOf(0.480), 2L});
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(-0.500), BigDecimal.valueOf(-0.450),
                        BigDecimal.valueOf(-0.550), 2L});

        Optional<TideStats> result = tideService.getTideStats(1L);

        assertThat(result).isPresent();
        TideStats stats = result.get();
        // The averages describe the sample honestly at any size and are still reported.
        assertThat(stats.avgHighMetres()).isEqualByComparingTo(BigDecimal.valueOf(0.520));
        assertThat(stats.avgLowMetres()).isEqualByComparingTo(BigDecimal.valueOf(-0.500));
        assertThat(stats.dataPoints()).isEqualTo(4);
        // The thresholds claim to know what is unusual for this port. Two tides cannot.
        assertThat(stats.springTideThreshold()).isNull();
        assertThat(stats.kingTideThreshold()).isNull();
        assertThat(stats.p95HighMetres()).isNull();
        assertThat(stats.springTideCount()).isZero();
        assertThat(stats.kingTideCount()).isZero();

        // The expensive full-height materialisation is skipped too.
        verify(tideExtremeRepository, never())
                .findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                        anyLong(), any(TideExtremeType.class), any(LocalDateTime.class));
    }

    @Test
    @DisplayName("getTideStats() derives thresholds at exactly one spring–neap cycle of highs")
    void getTideStats_sampleExactlyOneCycle_derivesThresholds() {
        // 28 = one 14.77-day cycle at ~1.93 high waters a day. One below is withheld; at it, the
        // sample has seen both a spring and a neap and can say what is unusual.
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(2.000), BigDecimal.valueOf(2.800),
                        BigDecimal.valueOf(1.500), 28L});
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{null, null, null, 0L});
        when(tideExtremeRepository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(List.of(BigDecimal.valueOf(1.500), BigDecimal.valueOf(2.000),
                        BigDecimal.valueOf(2.800)));

        Optional<TideStats> result = tideService.getTideStats(1L);

        assertThat(result).isPresent();
        assertThat(result.get().springTideThreshold())
                .isEqualByComparingTo(BigDecimal.valueOf(2.500));
        assertThat(result.get().kingTideThreshold()).isNotNull();
    }

    @Test
    @DisplayName("getTideStats() one high water below the cycle still withholds — the floor is "
            + "a boundary, not a suggestion")
    void getTideStats_oneBelowTheCycle_withholdsThresholds() {
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(2.000), BigDecimal.valueOf(2.800),
                        BigDecimal.valueOf(1.500), 27L});
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{null, null, null, 0L});

        Optional<TideStats> result = tideService.getTideStats(1L);

        assertThat(result).isPresent();
        assertThat(result.get().springTideThreshold()).isNull();
        assertThat(result.get().avgHighMetres()).isEqualByComparingTo(BigDecimal.valueOf(2.000));
    }

    @Test
    @DisplayName("getTideStats() returns empty when no data stored")
    void getTideStats_noData_returnsEmpty() {
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{null, null, null, 0L});
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{null, null, null, 0L});

        assertThat(tideService.getTideStats(1L)).isEmpty();
    }

    @Test
    @DisplayName("getTideStats() handles H2 returning single-element array when no rows match")
    void getTideStats_singleElementArray_returnsEmpty() {
        // H2 may return Object[]{null} instead of Object[]{null, null, null, 0L} when no rows
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{null});
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{null});

        assertThat(tideService.getTideStats(1L)).isEmpty();
    }

    @Test
    @DisplayName("getTideStats() unwraps nested Object[1]{Object[4]} from H2 aggregate query")
    void getTideStats_nestedArray_unwrapsAndReturnsStats() {
        // H2 may wrap the result as Object[1] containing Object[4]{avg,max,min,count}
        Object[] innerHigh = new Object[]{
                BigDecimal.valueOf(1.400), BigDecimal.valueOf(1.800),
                BigDecimal.valueOf(0.500), SAMPLE};
        Object[] innerLow = new Object[]{
                BigDecimal.valueOf(-1.200), BigDecimal.valueOf(-0.500),
                BigDecimal.valueOf(-1.500), SAMPLE};

        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{innerHigh});
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{innerLow});
        when(tideExtremeRepository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(List.of(BigDecimal.valueOf(1.200), BigDecimal.valueOf(1.400),
                        BigDecimal.valueOf(1.800)));

        Optional<TideStats> result = tideService.getTideStats(1L);
        assertThat(result).isPresent();
        assertThat(result.get().avgHighMetres()).isEqualByComparingTo(BigDecimal.valueOf(1.400));
        assertThat(result.get().dataPoints()).isEqualTo(60);
    }

    @Test
    @DisplayName("getTideStats() handles H2 returning Double for AVG instead of BigDecimal")
    void getTideStats_doubleValues_convertsCorrectly() {
        // H2 returns Double for AVG() and BigDecimal for MAX()/MIN()
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{1.635, BigDecimal.valueOf(2.753), BigDecimal.valueOf(0.559), 722L});
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{-1.625, BigDecimal.valueOf(-0.510), BigDecimal.valueOf(-2.906), 720L});
        when(tideExtremeRepository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(List.of(BigDecimal.valueOf(0.559), BigDecimal.valueOf(1.600),
                        BigDecimal.valueOf(2.753)));

        Optional<TideStats> result = tideService.getTideStats(1L);
        assertThat(result).isPresent();
        assertThat(result.get().avgHighMetres()).isEqualByComparingTo(BigDecimal.valueOf(1.635));
        assertThat(result.get().maxHighMetres()).isEqualByComparingTo(BigDecimal.valueOf(2.753));
        assertThat(result.get().avgLowMetres()).isEqualByComparingTo(BigDecimal.valueOf(-1.625));
        assertThat(result.get().dataPoints()).isEqualTo(1442);
    }

    @Test
    @DisplayName("getTideStats() handles location with only high extremes")
    void getTideStats_onlyHighData_returnsPartialStats() {
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(1.300), BigDecimal.valueOf(1.600),
                        BigDecimal.valueOf(1.000), SAMPLE
                });
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{null, null, null, 0L});
        when(tideExtremeRepository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(List.of(
                        BigDecimal.valueOf(1.000), BigDecimal.valueOf(1.200),
                        BigDecimal.valueOf(1.300), BigDecimal.valueOf(1.400),
                        BigDecimal.valueOf(1.600)));

        Optional<TideStats> result = tideService.getTideStats(1L);

        assertThat(result).isPresent();
        TideStats stats = result.get();
        assertThat(stats.avgHighMetres()).isNotNull();
        assertThat(stats.avgLowMetres()).isNull();
        assertThat(stats.avgRangeMetres()).isNull();
        assertThat(stats.p75HighMetres()).isNotNull();
        assertThat(stats.p95HighMetres()).isNotNull();
        assertThat(stats.dataPoints()).isEqualTo(30);
    }

    @Test
    @DisplayName("getTideStats() spring tide: height exactly at 125% threshold is NOT counted")
    void getTideStats_heightExactlyAtSpringThreshold_notCounted() {
        // avgHigh = 2.000, threshold = 2.000 * 1.25 = 2.500
        // Height of exactly 2.500 should NOT count (compareTo > 0 required, not >=)
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(2.000), BigDecimal.valueOf(2.500),
                        BigDecimal.valueOf(1.500), SAMPLE});
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{null, null, null, 0L});
        when(tideExtremeRepository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(List.of(
                        BigDecimal.valueOf(1.500),
                        BigDecimal.valueOf(2.000),
                        BigDecimal.valueOf(2.500)));  // exactly at threshold

        Optional<TideStats> result = tideService.getTideStats(1L);

        assertThat(result).isPresent();
        // 125% of 2.000 = 2.500; 2.500 is NOT > 2.500 → springCount = 0
        assertThat(result.get().springTideThreshold())
                .isEqualByComparingTo(BigDecimal.valueOf(2.500));
        assertThat(result.get().springTideCount()).isEqualTo(0);
    }

    @Test
    @DisplayName("getTideStats() spring tide: height one step above 125% threshold IS counted")
    void getTideStats_heightJustAboveSpringThreshold_counted() {
        // avgHigh = 2.000, threshold = 2.500
        // Height of 2.501 should count
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(2.000), BigDecimal.valueOf(2.501),
                        BigDecimal.valueOf(1.500), SAMPLE});
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{null, null, null, 0L});
        when(tideExtremeRepository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(List.of(
                        BigDecimal.valueOf(1.500),
                        BigDecimal.valueOf(2.000),
                        BigDecimal.valueOf(2.501)));

        Optional<TideStats> result = tideService.getTideStats(1L);

        assertThat(result).isPresent();
        assertThat(result.get().springTideCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("getTideStats() king tide: height exactly at P95 is NOT counted")
    void getTideStats_heightExactlyAtP95_kingTideNotCounted() {
        // 10 values where the top two are equal: P95 = 1.9 (no interpolation gap)
        // rank = 0.95 * (10-1) = 8.55 → lower=8, upper=9, value[8]=1.9, value[9]=1.9
        // P95 = 1.9 + (1.9-1.9)*0.55 = 1.900 exactly
        // No height is strictly > 1.900 → kingTideCount = 0
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(1.540), BigDecimal.valueOf(1.900),
                        BigDecimal.valueOf(1.100), SAMPLE});
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{null, null, null, 0L});
        when(tideExtremeRepository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(List.of(
                        BigDecimal.valueOf(1.100), BigDecimal.valueOf(1.200),
                        BigDecimal.valueOf(1.300), BigDecimal.valueOf(1.400),
                        BigDecimal.valueOf(1.500), BigDecimal.valueOf(1.600),
                        BigDecimal.valueOf(1.700), BigDecimal.valueOf(1.800),
                        BigDecimal.valueOf(1.900), BigDecimal.valueOf(1.900)));

        Optional<TideStats> result = tideService.getTideStats(1L);

        assertThat(result).isPresent();
        assertThat(result.get().p95HighMetres()).isEqualByComparingTo(BigDecimal.valueOf(1.900));
        assertThat(result.get().kingTideCount()).isEqualTo(0);
    }

    @Test
    @DisplayName("percentile() returns correct values for known distribution")
    void percentile_knownDistribution_returnsCorrectValues() {
        List<BigDecimal> sorted = List.of(
                BigDecimal.valueOf(1.000), BigDecimal.valueOf(1.100),
                BigDecimal.valueOf(1.200), BigDecimal.valueOf(1.300),
                BigDecimal.valueOf(1.400), BigDecimal.valueOf(1.500),
                BigDecimal.valueOf(1.600), BigDecimal.valueOf(1.700),
                BigDecimal.valueOf(1.800), BigDecimal.valueOf(1.900),
                BigDecimal.valueOf(2.000));

        // p50 = median of 11 values (index 5) = 1.500
        assertThat(TideService.percentile(sorted, 50))
                .isEqualByComparingTo(BigDecimal.valueOf(1.500));
        // p0 = first element
        assertThat(TideService.percentile(sorted, 0))
                .isEqualByComparingTo(BigDecimal.valueOf(1.000));
        // p100 = last element
        assertThat(TideService.percentile(sorted, 100))
                .isEqualByComparingTo(BigDecimal.valueOf(2.000));
    }

    @Test
    @DisplayName("percentile() handles single-element list")
    void percentile_singleElement_returnsThatElement() {
        List<BigDecimal> single = List.of(BigDecimal.valueOf(1.500));
        assertThat(TideService.percentile(single, 95))
                .isEqualByComparingTo(BigDecimal.valueOf(1.500));
    }

    @Test
    @DisplayName("getTideStats() samples only extremes before today, so the spring and king "
            + "thresholds cannot move with the WorldTides fetch horizon")
    void getTideStats_boundsEverySampleAtStartOfTodayUtc() {
        // Both queries must receive the SAME cutoff: the P95 and the mean have to describe
        // one population, or the king threshold is drawn from a different set of tides than
        // the spring threshold it is compared against.
        LocalDateTime beforeCall = LocalDate.now(ZoneOffset.UTC).atStartOfDay();

        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(1.400), BigDecimal.valueOf(1.800),
                        BigDecimal.valueOf(1.100), SAMPLE
                });
        when(tideExtremeRepository.findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), eq(TideExtremeType.LOW), any(LocalDateTime.class)))
                .thenReturn(new Object[]{
                        BigDecimal.valueOf(-1.200), BigDecimal.valueOf(-0.800),
                        BigDecimal.valueOf(-1.500), SAMPLE
                });
        when(tideExtremeRepository.findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                eq(1L), eq(TideExtremeType.HIGH), any(LocalDateTime.class)))
                .thenReturn(List.of(BigDecimal.valueOf(1.100), BigDecimal.valueOf(1.800)));

        tideService.getTideStats(1L);

        LocalDateTime afterCall = LocalDate.now(ZoneOffset.UTC).atStartOfDay();

        ArgumentCaptor<LocalDateTime> statsCutoff = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(tideExtremeRepository, times(2)).findHeightStatsByLocationIdAndTypeBefore(
                eq(1L), any(TideExtremeType.class), statsCutoff.capture());

        ArgumentCaptor<LocalDateTime> heightsCutoff = ArgumentCaptor.forClass(LocalDateTime.class);
        verify(tideExtremeRepository).findHeightsByLocationIdAndTypeBeforeOrderByHeightAsc(
                eq(1L), eq(TideExtremeType.HIGH), heightsCutoff.capture());

        // Tolerant of the test straddling UTC midnight, intolerant of anything else:
        // both bounds collapse to the same value on every run but one per year.
        assertThat(statsCutoff.getAllValues())
                .allSatisfy(cutoff -> assertThat(cutoff).isIn(beforeCall, afterCall));
        assertThat(heightsCutoff.getValue()).isIn(beforeCall, afterCall);
        assertThat(heightsCutoff.getValue()).isEqualTo(statsCutoff.getValue());

        // Start of day, not "now" — a mid-day cutoff would drop this morning's extremes
        // from the sample and make the threshold wobble hour to hour.
        assertThat(heightsCutoff.getValue().toLocalTime()).isEqualTo(LocalTime.MIDNIGHT);
    }

    // -------------------------------------------------------------------------
    // findNearestExtreme
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("findNearestExtreme() returns the closest HIGH extreme within ±12h")
    void findNearestExtreme_highWithinWindow_returnsClosest() {
        LocalDateTime eventTime = LocalDateTime.of(2026, 6, 21, 20, 0);
        // 30 min before event — within ±12h
        LocalDateTime nearHighTime = eventTime.minusMinutes(30);
        // 6h after event — also within ±12h but further
        LocalDateTime farHighTime = eventTime.plusHours(6);
        List<TideExtremeEntity> extremes = List.of(
                extreme(nearHighTime, TideExtremeType.HIGH, 4.5),
                extreme(farHighTime, TideExtremeType.HIGH, 4.2));

        LocalDateTime result = tideService.findNearestExtreme(extremes, TideExtremeType.HIGH,
                eventTime);

        assertThat(result).isEqualTo(nearHighTime);
    }

    @Test
    @DisplayName("findNearestExtreme() returns null when no HIGH extreme within ±12h")
    void findNearestExtreme_highOutsideWindow_returnsNull() {
        LocalDateTime eventTime = LocalDateTime.of(2026, 6, 21, 20, 0);
        // 13h before event — outside ±12h window
        List<TideExtremeEntity> extremes = List.of(
                extreme(eventTime.minusHours(13), TideExtremeType.HIGH, 4.5));

        LocalDateTime result = tideService.findNearestExtreme(extremes, TideExtremeType.HIGH,
                eventTime);

        assertThat(result).isNull();
    }

    @Test
    @DisplayName("findNearestExtreme() returns null when no extremes of the requested type exist")
    void findNearestExtreme_wrongType_returnsNull() {
        LocalDateTime eventTime = LocalDateTime.of(2026, 6, 21, 20, 0);
        List<TideExtremeEntity> extremes = List.of(
                extreme(eventTime.plusHours(1), TideExtremeType.LOW, 0.5));

        LocalDateTime result = tideService.findNearestExtreme(extremes, TideExtremeType.HIGH,
                eventTime);

        assertThat(result).isNull();
    }

    @Test
    @DisplayName("findNearestExtreme() includes extremes exactly at the ±12h boundary")
    void findNearestExtreme_exactlyAtBoundary_included() {
        LocalDateTime eventTime = LocalDateTime.of(2026, 6, 21, 20, 0);
        LocalDateTime atBoundary = eventTime.minusHours(12);
        List<TideExtremeEntity> extremes = List.of(
                extreme(atBoundary, TideExtremeType.HIGH, 4.0));

        LocalDateTime result = tideService.findNearestExtreme(extremes, TideExtremeType.HIGH,
                eventTime);

        assertThat(result).isEqualTo(atBoundary);
    }

    @Test
    @DisplayName("buildTideData() populates nearestHighTideTime and nearestLowTideTime within ±12h")
    void buildTideData_populatesNearestTides() {
        LocalDateTime eventTime = LocalDateTime.of(2026, 6, 21, 20, 0);
        // High tide 2h before — within ±12h
        LocalDateTime nearHigh = eventTime.minusHours(2);
        // Low tide 4h after — within ±12h
        LocalDateTime nearLow = eventTime.plusHours(4);
        // High tide 14h before — outside ±12h
        LocalDateTime farHigh = eventTime.minusHours(14);

        List<TideExtremeEntity> extremes = List.of(
                extreme(farHigh, TideExtremeType.HIGH, 4.8),
                extreme(nearHigh, TideExtremeType.HIGH, 4.5),
                extreme(eventTime.plusHours(2), TideExtremeType.HIGH, 4.3), // next high
                extreme(nearLow, TideExtremeType.LOW, 0.5));

        TideData data = tideService.buildTideData(extremes, eventTime);

        assertThat(data.nearestHighTideTime()).isEqualTo(nearHigh);
        assertThat(data.nearestLowTideTime()).isEqualTo(nearLow);
    }

    @Test
    @DisplayName("buildTideData() sets nearestHighTideTime to null when no high within ±12h")
    void buildTideData_noHighWithin12h_nearestHighIsNull() {
        LocalDateTime eventTime = LocalDateTime.of(2026, 6, 21, 20, 0);
        List<TideExtremeEntity> extremes = List.of(
                extreme(eventTime.minusHours(14), TideExtremeType.HIGH, 4.5),
                extreme(eventTime.plusHours(1), TideExtremeType.LOW, 0.5));

        TideData data = tideService.buildTideData(extremes, eventTime);

        assertThat(data.nearestHighTideTime()).isNull();
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private TideExtremeEntity extreme(LocalDateTime time, TideExtremeType type, double height) {
        return TideExtremeEntity.builder()
                .locationId(1L)
                .eventTime(time)
                .type(type)
                .heightMetres(BigDecimal.valueOf(height).setScale(3, java.math.RoundingMode.HALF_UP))
                .fetchedAt(LocalDateTime.of(2026, 2, 24, 2, 0))
                .build();
    }

    private TideData gapTideData() {
        return new TideData(
                TideState.MID,
                false,
                LocalDateTime.of(2026, 2, 24, 14, 30),
                BigDecimal.valueOf(1.50),
                LocalDateTime.of(2026, 2, 24, 20, 45),
                BigDecimal.valueOf(0.30),
                null,
                null);
    }

    private TideData tideData(TideState state) {
        // nearMidPoint=true for MID state to keep existing alignment tests meaningful
        return new TideData(
                state,
                state == TideState.MID,
                LocalDateTime.of(2026, 2, 24, 14, 30),
                BigDecimal.valueOf(1.50),
                LocalDateTime.of(2026, 2, 24, 20, 45),
                BigDecimal.valueOf(0.30),
                null,
                null);
    }

    private LocationEntity locationEntity() {
        return LocationEntity.builder()
                .id(1L)
                .name("Berwick-Upon-Tweed")
                .lat(55.7702)
                .lon(-2.0054)
                .build();
    }

    /** A full answer from the start of today, by the wall clock the service under test reads. */
    private WorldTidesResponse buildWorldTidesResponse() {
        return buildWorldTidesResponse(LocalDateTime.now(ZoneOffset.UTC).truncatedTo(ChronoUnit.DAYS));
    }

    /** A high and a low water by turns, every six hours of the 97 days from {@code start}. */
    private static WorldTidesResponse buildWorldTidesResponse(LocalDateTime start) {
        List<WorldTidesResponse.Extreme> extremes = new ArrayList<>();
        for (int i = 0; i < 97 * 4; i++) {
            WorldTidesResponse.Extreme extreme = new WorldTidesResponse.Extreme();
            extreme.setDt(start.plusHours(6L * i).toEpochSecond(ZoneOffset.UTC));
            extreme.setHeight(i % 2 == 0 ? 1.488 : -1.359);
            extreme.setType(i % 2 == 0 ? "High" : "Low");
            extremes.add(extreme);
        }
        WorldTidesResponse response = new WorldTidesResponse();
        response.setStatus(200);
        response.setExtremes(extremes);
        return response;
    }
}
