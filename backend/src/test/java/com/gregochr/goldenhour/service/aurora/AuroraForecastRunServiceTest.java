package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastPreview;
import com.gregochr.goldenhour.model.AuroraForecastResultDto;
import com.gregochr.goldenhour.model.AuroraForecastRunRequest;
import com.gregochr.goldenhour.model.AuroraForecastRunResponse;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.CurrentNight;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.solarutils.SolarCalculator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link AuroraForecastRunService}.
 *
 * <p>Verifies the preview generation, per-night forecast pipeline, and database persistence
 * logic without making real HTTP or Claude API calls.
 */
@ExtendWith(MockitoExtension.class)
class AuroraForecastRunServiceTest {

    @Mock private NoaaSwpcClient noaaClient;
    @Mock private WeatherTriageService weatherTriage;
    @Mock private ClaudeAuroraInterpreter claudeInterpreter;
    @Mock private LocationRepository locationRepository;
    @Mock private AuroraForecastResultRepository resultRepository;
    @Mock private SolarCalculator solarCalculator;
    @Mock private AuroraStateCache stateCache;
    @Mock private AuroraForecastResultWriter resultWriter;

    private AuroraForecastRunService service;
    private AuroraProperties properties;

    /**
     * 22:00 UTC on 10 February 2027 — GMT, so London and UTC agree, and well after that date's
     * dawn, so {@link AuroraForecastRunService#currentNightDate()} resolves to {@link #TODAY} and
     * every "tonight" fixture below keeps the meaning it had when this class read the wall clock.
     *
     * <p>A date no real clock will return, deliberately: the interesting mutation here is code that
     * ignores the injected clock and reads the system date, and a fixture resolving to the real
     * today would agree with it by coincidence.
     */
    private static final Clock CLOCK =
            Clock.fixed(Instant.parse("2027-02-10T22:00:00Z"), ZoneOffset.UTC);

    /** The night in progress at {@link #CLOCK} — dusk was two hours ago. */
    private static final LocalDate TODAY = LocalDate.of(2027, 2, 10);

    /** What is left of the night of the 10th at {@link #CLOCK}. */
    private static final TriagePeriod TONIGHT_HOURS =
            TriagePeriod.fromNow(Instant.parse("2027-02-10T22:00:00Z"), Instant.parse("2027-02-11T03:25:00Z"));

    /** What is left of that night at 02:00, the small hours of the 11th. */
    private static final TriagePeriod SMALL_HOURS =
            TriagePeriod.fromNow(Instant.parse("2027-02-11T02:00:00Z"), Instant.parse("2027-02-11T03:25:00Z"));

    @BeforeEach
    void setUp() {
        properties = new AuroraProperties();
        service = new AuroraForecastRunService(noaaClient, weatherTriage,
                claudeInterpreter, locationRepository, resultRepository, properties,
                TestNightWindows.over(solarCalculator),
                stateCache, resultWriter, CLOCK);
        // Exactly two lenient stubs, and only because the class mixes pure-function tests with
        // pipeline tests. The civil dusk/dawn pair is consumed only by the code paths that resolve a
        // dark window — computeWindowForDate, getPreview* and every runForecast* case — never by the
        // calculators (gScaleFromKp, maxKpInWindow, buildDateLabel). No default stub for
        // getSimulatedData() is needed: production reads it once and derives "simulated" from
        // != null (never a separate isSimulated() call, which used to leave a gap for an admin's
        // CLEAR/reset to null the data out from under an already-true flag), and Mockito's own
        // default answer for an unstubbed method — null — already means "not simulated". Everything
        // stubbed inside a test method is strict; there is no class-level leniency here.

        ZoneId utc = ZoneId.of("UTC");
        // Answers per requested date rather than returning one fixed pair. That matters now:
        // currentNightDate() asks for *today's* dawn and compares the clock against it, so a stub
        // that returned tomorrow's dawn for every date would put the answer permanently before
        // dawn and select yesterday's night forever. The old flat stub was invisible while nothing
        // read a per-date answer, and it is exactly what let a date-confused selection look fine.
        lenient().when(solarCalculator.civilDusk(eq(AuroraForecastRunService.DURHAM_LAT),
                eq(AuroraForecastRunService.DURHAM_LON), any(LocalDate.class), eq(utc)))
                .thenAnswer(inv -> LocalDateTime.of(
                        inv.<LocalDate>getArgument(2), java.time.LocalTime.of(20, 0)));
        lenient().when(solarCalculator.civilDawn(eq(AuroraForecastRunService.DURHAM_LAT),
                eq(AuroraForecastRunService.DURHAM_LON), any(LocalDate.class), eq(utc)))
                .thenAnswer(inv -> LocalDateTime.of(
                        inv.<LocalDate>getArgument(2), java.time.LocalTime.of(4, 0)));
    }

    // -------------------------------------------------------------------------
    // currentNightDate — a night is not a day
    // -------------------------------------------------------------------------

    /**
     * Builds a service on a clock of its own, so a case can stand at a chosen point of the night.
     */
    private AuroraForecastRunService serviceAt(String instant) {
        return new AuroraForecastRunService(noaaClient, weatherTriage, claudeInterpreter,
                locationRepository, resultRepository, properties, TestNightWindows.over(solarCalculator), stateCache,
                resultWriter, Clock.fixed(Instant.parse(instant), ZoneOffset.UTC));
    }

    @Test
    @DisplayName("between midnight and dawn the current night is the one that began yesterday")
    void currentNightDate_beforeDawn_isYesterday() {
        // 02:00 on the 11th. Dawn (04:00 − 35 min = 03:25) has not happened, so the window that
        // opened at 20:35 on the 10th is still running — and that is the night you are under.
        // Keyed to the calendar date this returned the 11th, whose window starts in 18½ hours.
        assertThat(serviceAt("2027-02-11T02:00:00Z").currentNightDate())
                .isEqualTo(LocalDate.of(2027, 2, 10));
    }

    @Test
    @DisplayName("after dawn the current night is tonight's, not the one that just ended")
    void currentNightDate_afterDawn_isToday() {
        // 03:26 — one minute past nautical dawn. The old night is over; the next one is tonight's.
        assertThat(serviceAt("2027-02-11T03:26:00Z").currentNightDate())
                .isEqualTo(LocalDate.of(2027, 2, 11));
    }

    @Test
    @DisplayName("at the dawn boundary itself the night has ended")
    void currentNightDate_atDawn_isToday() {
        // 03:25 exactly. isBefore is strict, so this is the first instant of the new day's count.
        assertThat(serviceAt("2027-02-11T03:25:00Z").currentNightDate())
                .isEqualTo(LocalDate.of(2027, 2, 11));
        assertThat(serviceAt("2027-02-11T03:24:00Z").currentNightDate())
                .isEqualTo(LocalDate.of(2027, 2, 10));
    }

    @Test
    @DisplayName("before dawn the selected night's window is the one now falls inside")
    void currentNightDate_selectsTheWindowNowIsInside() {
        // This does NOT compare against AuroraPollingJob; AuroraNightRuleAgreementTest does, now that
        // the job's calculateTonightWindow takes its instant as an argument. What this pins is the
        // property that makes the rule right — the selected window contains `now` — which is the
        // same property that method satisfies.
        AuroraForecastRunService preDawn = serviceAt("2027-02-11T02:00:00Z");
        TonightWindow window = preDawn.computeWindowForDate(preDawn.currentNightDate());

        assertThat(window.dusk().toLocalDateTime())
                .isEqualTo(LocalDateTime.of(2027, 2, 10, 20, 35));
        assertThat(window.dawn().toLocalDateTime())
                .isEqualTo(LocalDateTime.of(2027, 2, 11, 3, 25));
        // And the instant we are standing at is inside it, which is the whole claim.
        assertThat(Instant.parse("2027-02-11T02:00:00Z"))
                .isBetween(window.dusk().toInstant(), window.dawn().toInstant());
    }

    // -------------------------------------------------------------------------
    // maxKpRestOfCurrentNight — the poller's own rest-of-tonight figure, for the viewline endpoint
    // -------------------------------------------------------------------------

    private static KpForecast block(String from, String to, double kp) {
        return new KpForecast(ZonedDateTime.parse(from), ZonedDateTime.parse(to), kp);
    }

    @Test
    @DisplayName("before dawn the rest of the current night counts the running block, not ended ones or after dawn")
    void maxKpRestOfCurrentNight_beforeDawn_countsRunningAndLaterBlocksBeforeDawn() {
        // 02:00 on the 11th; the night is 20:35 on the 10th to 03:25 on the 11th.
        List<KpForecast> forecast = List.of(
                block("2027-02-10T18:00:00Z", "2027-02-10T21:00:00Z", 9.0),   // ended: not "the rest"
                block("2027-02-11T00:00:00Z", "2027-02-11T03:00:00Z", 5.67),  // running
                block("2027-02-11T03:00:00Z", "2027-02-11T06:00:00Z", 4.33),  // starts before dawn
                block("2027-02-11T06:00:00Z", "2027-02-11T09:00:00Z", 9.0));  // starts after dawn

        assertThat(serviceAt("2027-02-11T02:00:00Z").maxKpRestOfCurrentNight(forecast)).isEqualTo(5.67);
    }

    @Test
    @DisplayName("in daylight it reads tonight's window, and follows a revised forecast")
    void maxKpRestOfCurrentNight_daylight_readsTonightAndFollowsRevision() {
        AuroraForecastRunService afternoon = serviceAt("2027-02-11T15:00:00Z");
        List<KpForecast> forecast = List.of(
                block("2027-02-11T15:00:00Z", "2027-02-11T18:00:00Z", 8.0),   // ends before dusk
                block("2027-02-11T21:00:00Z", "2027-02-12T00:00:00Z", 5.67),
                block("2027-02-12T00:00:00Z", "2027-02-12T03:00:00Z", 4.0));
        List<KpForecast> revised = List.of(
                block("2027-02-11T21:00:00Z", "2027-02-12T00:00:00Z", 5.67),
                block("2027-02-12T00:00:00Z", "2027-02-12T03:00:00Z", 7.0));

        assertThat(afternoon.maxKpRestOfCurrentNight(forecast)).isEqualTo(5.67);
        assertThat(afternoon.maxKpRestOfCurrentNight(revised)).isEqualTo(7.0);
    }

    // -------------------------------------------------------------------------
    // currentNight — the night in progress, and the instant it stops being current
    // -------------------------------------------------------------------------

    /**
     * Re-stubs civil dawn to move a minute a day — {@code 04:00} plus the day of the month — for the
     * cases that pin an END. Under the class's stub every morning's dawn is 04:00, so the next
     * morning's dawn and this morning's plus a day are one instant; real dawn at this latitude moves
     * by up to about two minutes a day, so an end taken from the wrong morning would be off by that
     * much and pass. Nautical dawn is 35 minutes earlier: 03:36 on the 11th, 03:37 on the 12th.
     */
    private void stubDawnMovingByDate() {
        ZoneId utc = ZoneId.of("UTC");
        lenient().when(solarCalculator.civilDawn(eq(AuroraForecastRunService.DURHAM_LAT),
                eq(AuroraForecastRunService.DURHAM_LON), any(LocalDate.class), eq(utc)))
                .thenAnswer(inv -> {
                    LocalDate date = inv.getArgument(2);
                    return LocalDateTime.of(date, java.time.LocalTime.of(4, 0).plusMinutes(date.getDayOfMonth()));
                });
    }

    @Test
    @DisplayName("before dawn the current night ends at this morning's dawn")
    void currentNight_beforeDawn_endsAtThisMorningsDawn() {
        // 02:00 on the 11th: the night of the 10th is still running, and this morning's nautical dawn
        // ends it. A status the map took now must stop naming the 10th at 03:36.
        stubDawnMovingByDate();
        CurrentNight night = serviceAt("2027-02-11T02:00:00Z").currentNight();

        assertThat(night.date()).isEqualTo(LocalDate.of(2027, 2, 10));
        assertThat(night.endsAt()).isEqualTo(Instant.parse("2027-02-11T03:36:00Z"));
    }

    @Test
    @DisplayName("from dawn on the current night is tonight's, and tomorrow's own dawn ends it")
    void currentNight_fromDawn_endsAtTomorrowsDawn() {
        // 03:36 exactly — the first instant of the new count. Tomorrow's dawn is 03:37, not this
        // morning's 03:36 plus a day. And an end taken from TODAY's dawn would already have arrived:
        // every status served then would be born expired.
        stubDawnMovingByDate();
        CurrentNight night = serviceAt("2027-02-11T03:36:00Z").currentNight();

        assertThat(night.date()).isEqualTo(LocalDate.of(2027, 2, 11));
        assertThat(night.endsAt()).isEqualTo(Instant.parse("2027-02-12T03:37:00Z"));
    }

    @ParameterizedTest(name = "from {0}")
    @ValueSource(strings = {
        "2027-02-11T00:30:00Z", "2027-02-11T03:35:59Z", "2027-02-11T09:00:00Z", "2027-02-11T23:59:59Z",
    })
    @DisplayName("the end is the first instant the next night is current — wherever in the day it is read")
    void currentNight_endsAt_isWhenCurrentNightDateMovesOn(String at) {
        // The property the map relies on: it stops believing a status at `endsAt`, so `endsAt` must
        // be exactly when this service starts naming the next night. Earlier, and the map drops a
        // night still running; later, and it keeps one that is over. The small hours, a second
        // before dawn, the morning, and a second before UTC midnight — with dawn moving by the day.
        stubDawnMovingByDate();
        CurrentNight night = serviceAt(at).currentNight();

        assertThat(serviceAt(night.endsAt().minusSeconds(1).toString()).currentNightDate())
                .isEqualTo(night.date());
        assertThat(serviceAt(night.endsAt().toString()).currentNightDate())
                .isEqualTo(night.date().plusDays(1));
    }

    @ParameterizedTest(name = "from {0}")
    @ValueSource(strings = {"2027-02-11T02:00:00Z", "2027-02-11T15:00:00Z"})
    @DisplayName("the end is the dawn of the night's own window, as the run pipeline computes it")
    void currentNight_endsAtItsOwnWindowsDawn(String at) {
        // Before dawn and after it, so both branches' ends are checked against the window the run
        // pipeline scores that night over — the map and the pipeline end a night at one instant.
        // With dawn moving by the day, so a window that ended on the wrong morning would show.
        stubDawnMovingByDate();
        AuroraForecastRunService service = serviceAt(at);
        CurrentNight night = service.currentNight();

        assertThat(night.endsAt())
                .isEqualTo(service.computeWindowForDate(night.date()).dawn().toInstant());
    }

    @Test
    @DisplayName("in the small hours the preview leads with the night in progress, labelled Tonight")
    void getPreview_beforeDawn_leadsWithTheNightInProgress() {
        AuroraForecastRunService preDawn = serviceAt("2027-02-11T02:00:00Z");
        when(noaaClient.fetchKpForecast()).thenReturn(List.of());
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of());

        AuroraForecastPreview preview = preDawn.getPreview();

        // "Tonight" used to name 11 Feb — a window that had not started — while the user stood
        // under the one that opened on the 10th.
        assertThat(preview.nights()).hasSize(3);
        assertThat(preview.nights().get(0).date()).isEqualTo(LocalDate.of(2027, 2, 10));
        assertThat(preview.nights().get(0).label()).startsWith("Tonight");
        assertThat(preview.nights().get(1).date()).isEqualTo(LocalDate.of(2027, 2, 11));
        assertThat(preview.nights().get(2).date()).isEqualTo(LocalDate.of(2027, 2, 12));
    }

    @Test
    @DisplayName("in the small hours real triage goes to the night in progress, not the next one")
    void runForecast_beforeDawn_realTriageFollowsTheNightInProgress() {
        // The other half of the fix, and the half with a cost attached. The triage switch keys off
        // the same selection, so before dawn the night in progress gets WeatherTriageService —
        // whose lookahead is the next few hours and so actually overlaps that window — while the
        // following night gets the optimistic 50%-cloud default. Keyed to the calendar date it was
        // the wrong way round: real triage was spent on a window ~18 h away, and its verdict
        // persisted, while the window overhead got defaults.
        AuroraForecastRunService preDawn = serviceAt("2027-02-11T02:00:00Z");
        ZoneId utc = ZoneId.of("UTC");
        LocalDate nightInProgress = LocalDate.of(2027, 2, 10);
        LocalDate nextNight = LocalDate.of(2027, 2, 11);

        SpaceWeatherData data = new SpaceWeatherData(
                List.of(),
                List.of(new KpForecast(nightInProgress.atTime(20, 35).atZone(utc),
                                nightInProgress.plusDays(1).atTime(3, 25).atZone(utc), 6.0),
                        new KpForecast(nextNight.atTime(20, 35).atZone(utc),
                                nextNight.plusDays(1).atTime(3, 25).atZone(utc), 6.0)),
                null, List.of(), List.of());
        when(noaaClient.fetchAll()).thenReturn(data);

        LocationEntity loc = LocationEntity.builder()
                .id(1L).name("Kielder").lat(55.2).lon(-2.5).bortleClass(2).build();
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of(loc));
        when(weatherTriage.triage(List.of(loc), SMALL_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(loc), List.of(), Map.of(loc, 20)));
        when(claudeInterpreter.interpret(any(), any(), any(), any(), any(), any()))
                .thenReturn(List.of(new AuroraForecastScore(loc, 4, AlertLevel.MODERATE, 20,
                        "Clear", "✓ Cloud: 20%")));

        preDawn.runForecast(new AuroraForecastRunRequest(
                List.of(nightInProgress, nextNight)));

        // Counting the calls is not enough — triage runs exactly once either way, just for the
        // wrong night. (Written that way first; the mutation survived.) What distinguishes them is
        // which window got the measured cloud: the real stub returns 20%, buildFutureNightTriage
        // fabricates 50%, so pairing each interpret call's window with its cloud figure says
        // precisely which night was measured and which was assumed.
        verify(weatherTriage, times(1)).triage(List.of(loc), SMALL_HOURS);

        ArgumentCaptor<Map<LocationEntity, Integer>> cloudCaptor =
                ArgumentCaptor.forClass(Map.class);
        ArgumentCaptor<TonightWindow> windowCaptor = ArgumentCaptor.forClass(TonightWindow.class);
        verify(claudeInterpreter, times(2)).interpret(any(), any(), cloudCaptor.capture(),
                any(), any(), windowCaptor.capture());

        for (int i = 0; i < 2; i++) {
            LocalDate duskDate = windowCaptor.getAllValues().get(i).dusk().toLocalDate();
            int cloud = cloudCaptor.getAllValues().get(i).get(loc);
            if (duskDate.equals(nightInProgress)) {
                assertThat(cloud).as("night in progress is measured").isEqualTo(20);
            } else {
                assertThat(duskDate).isEqualTo(nextNight);
                assertThat(cloud).as("the following night is assumed").isEqualTo(50);
            }
        }
    }

    @Test
    @DisplayName("a night whose window has closed is skipped, and its stored results survive")
    void runForecast_closedWindow_isSkippedAndNotOverwritten() {
        // The regression selecting the in-progress night introduced, and the reason the guard
        // exists. A modal opened at 02:00 offers D-1 as "Tonight"; run it at 08:00 and D-1 is no
        // longer current. Without the guard it takes the future-night branch, fabricates 50%
        // cloud, spends a Claude call, and hands the result to replaceNightResults — which deletes
        // before it inserts, so last night's *measured* results are replaced by assumed ones.
        AuroraForecastRunService afterDawn = serviceAt("2027-02-11T08:00:00Z");
        LocalDate lastNight = LocalDate.of(2027, 2, 10);

        when(noaaClient.fetchAll()).thenReturn(
                new SpaceWeatherData(List.of(), List.of(), null, List.of(), List.of()));

        AuroraForecastRunResponse response =
                afterDawn.runForecast(new AuroraForecastRunRequest(List.of(lastNight)));

        assertThat(response.nights()).hasSize(1);
        assertThat(response.nights().get(0).status()).isEqualTo("window_closed");
        // Nothing written and nothing spent — note this is never(), not "written with empty":
        // clearing the night would destroy the same rows by a different route.
        verify(resultWriter, never()).replaceNightResults(any(), any(), anyBoolean());
        verify(claudeInterpreter, never()).interpret(any(), any(), any(), any(), any(), any());
        verify(weatherTriage, never()).triage(any(), any());
    }

    @Test
    @DisplayName("the night still in progress is run, not mistaken for a closed one")
    void runForecast_windowStillOpen_isNotSkipped() {
        // The boundary the guard must not overreach: at 02:00 the same night's window runs to
        // 03:25, so it is current and must still be evaluated.
        AuroraForecastRunService preDawn = serviceAt("2027-02-11T02:00:00Z");
        LocalDate nightInProgress = LocalDate.of(2027, 2, 10);

        when(noaaClient.fetchAll()).thenReturn(
                new SpaceWeatherData(List.of(), List.of(), null, List.of(), List.of()));

        AuroraForecastRunResponse response =
                preDawn.runForecast(new AuroraForecastRunRequest(List.of(nightInProgress)));

        assertThat(response.nights().get(0).status()).isNotEqualTo("window_closed");
    }

    // -------------------------------------------------------------------------
    // computeWindowForDate
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("computeWindowForDate returns dusk + 35 min and dawn - 35 min")
    void computeWindowForDate_appliesNauticalBuffer() {
        LocalDate date = TODAY;
        TonightWindow window = service.computeWindowForDate(date);
        // dusk = 20:00 + 35 min = 20:35; dawn = 04:00 - 35 min = 03:25 (next day)
        assertThat(window.dusk().getHour()).isEqualTo(20);
        assertThat(window.dusk().getMinute()).isEqualTo(35);
        assertThat(window.dawn().getHour()).isEqualTo(3);
        assertThat(window.dawn().getMinute()).isEqualTo(25);
    }

    // -------------------------------------------------------------------------
    // getResultsForDate — night window on the DTO (map-tab-v2 plan §3 P5)
    // -------------------------------------------------------------------------

    /**
     * A stored result for a night well before {@link #TODAY} must carry <em>that night's own</em>
     * window — never the clock's current night. This is the exact night-vs-date trap
     * {@code docs/engineering/aurora-night-selection.md} records:
     * {@code AuroraPollingJob.calculateTonightWindow(now)} takes an instant rather than a date, so
     * reusing it here with the current instant would silently pin tonight's window onto a
     * historical row. Fixing the clock to {@link #CLOCK} (2027-02-10) and scoring a January date
     * is what makes that mistake visible — a wall-clock-based implementation would return
     * {@link #TODAY}'s window (20:35/03:25) regardless of which date was asked for.
     */
    @Test
    @DisplayName("getResultsForDate serves a PAST night's own window, not tonight's")
    void getResultsForDate_pastNight_usesThatNightsOwnWindow() {
        LocalDate pastNight = LocalDate.of(2027, 1, 15);
        LocationEntity loc = LocationEntity.builder()
                .id(1L).name("Kielder").lat(55.2).lon(-2.5).bortleClass(2).build();
        AuroraForecastResultEntity entity = AuroraForecastResultEntity.builder()
                .location(loc)
                .forecastDate(pastNight)
                .runTimestamp(Instant.parse("2027-01-15T18:00:00Z"))
                .stars(3)
                .summary("Possible aurora")
                .factors("✓ Geomagnetic: MINOR")
                .triaged(false)
                .triageReason(null)
                .source("claude")
                .alertLevel("MINOR")
                .maxKp(4.0)
                .build();
        when(resultRepository.findByForecastDateAndSimulatedFalse(pastNight)).thenReturn(List.of(entity));

        List<AuroraForecastResultDto> dtos = service.getResultsForDate(pastNight);

        assertThat(dtos).hasSize(1);
        AuroraForecastResultDto dto = dtos.get(0);
        // computeWindowForDate(pastNight) per the class-level stub: dusk 20:35 on pastNight,
        // dawn 03:25 the following morning — NOT TODAY's 2027-02-10T20:35/2027-02-11T03:25.
        assertThat(dto.nightStart()).isEqualTo(LocalDateTime.of(2027, 1, 15, 20, 35));
        assertThat(dto.nightEnd()).isEqualTo(LocalDateTime.of(2027, 1, 16, 3, 25));
    }

    @Test
    @DisplayName("getAvailableDates asks the repository for nights at the MIN_OFFERED_NIGHT_STARS threshold")
    void getAvailableDates_passesMinStarsConstant() {
        when(resultRepository.findForecastDatesWithMinStarsExcludingSimulated(
                AuroraForecastRunService.MIN_OFFERED_NIGHT_STARS))
                .thenReturn(List.of(TODAY));

        assertThat(service.getAvailableDates()).containsExactly(TODAY.toString());
        assertThat(AuroraForecastRunService.MIN_OFFERED_NIGHT_STARS).isEqualTo(3);
    }

    @Test
    @DisplayName("getResultsForDate's window matches computeWindowForDate for that same date")
    void getResultsForDate_windowMatchesComputeWindowForDate() {
        LocationEntity loc = LocationEntity.builder()
                .id(2L).name("Embleton Bay").lat(55.5).lon(-1.6).bortleClass(3).build();
        AuroraForecastResultEntity entity = AuroraForecastResultEntity.builder()
                .location(loc)
                .forecastDate(TODAY)
                .runTimestamp(Instant.parse("2027-02-10T18:00:00Z"))
                .stars(4)
                .summary("Great conditions")
                .factors("✓ Geomagnetic: MODERATE")
                .triaged(false)
                .triageReason(null)
                .source("claude")
                .alertLevel("MODERATE")
                .maxKp(6.0)
                .build();
        when(resultRepository.findByForecastDateAndSimulatedFalse(TODAY)).thenReturn(List.of(entity));

        TonightWindow expected = service.computeWindowForDate(TODAY);
        List<AuroraForecastResultDto> dtos = service.getResultsForDate(TODAY);

        assertThat(dtos.get(0).nightStart()).isEqualTo(expected.dusk().toLocalDateTime());
        assertThat(dtos.get(0).nightEnd()).isEqualTo(expected.dawn().toLocalDateTime());
    }

    // -------------------------------------------------------------------------
    // gScaleFromKp
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("gScaleFromKp returns null below Kp 5")
    void gScale_nullBelowG1() {
        assertThat(service.gScaleFromKp(4.9)).isNull();
        assertThat(service.gScaleFromKp(0.0)).isNull();
    }

    @Test
    @DisplayName("gScaleFromKp maps Kp 5–9 to G1–G5")
    void gScale_correctLabels() {
        assertThat(service.gScaleFromKp(5.0)).isEqualTo("G1");
        assertThat(service.gScaleFromKp(5.9)).isEqualTo("G1");
        assertThat(service.gScaleFromKp(6.0)).isEqualTo("G2");
        assertThat(service.gScaleFromKp(7.0)).isEqualTo("G3");
        assertThat(service.gScaleFromKp(8.0)).isEqualTo("G4");
        assertThat(service.gScaleFromKp(9.0)).isEqualTo("G5");
    }

    // -------------------------------------------------------------------------
    // buildDateLabel
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("buildDateLabel returns Tonight, Tomorrow, or day name")
    void buildDateLabel_correctLabels() {
        LocalDate date = LocalDate.of(2026, 3, 21);
        assertThat(service.buildDateLabel(date, 0)).startsWith("Tonight — ");
        assertThat(service.buildDateLabel(date, 1)).startsWith("Tomorrow — ");
        assertThat(service.buildDateLabel(date, 2)).doesNotContain("Tonight").doesNotContain("Tomorrow");
    }

    // -------------------------------------------------------------------------
    // maxKpInWindow
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("maxKpInWindow returns max Kp from overlapping forecast windows")
    void maxKpInWindow_returnsMax() {
        ZonedDateTime dusk = ZonedDateTime.parse("2026-03-21T20:35:00Z");
        ZonedDateTime dawn = ZonedDateTime.parse("2026-03-22T03:25:00Z");
        TonightWindow window = new TonightWindow(dusk, dawn);

        KpForecast inWindow = new KpForecast(
                ZonedDateTime.parse("2026-03-21T21:00:00Z"),
                ZonedDateTime.parse("2026-03-22T00:00:00Z"), 6.0);
        KpForecast outOfWindow = new KpForecast(
                ZonedDateTime.parse("2026-03-22T06:00:00Z"),
                ZonedDateTime.parse("2026-03-22T09:00:00Z"), 9.0);

        double max = service.maxKpInWindow(List.of(inWindow, outOfWindow), window);
        assertThat(max).isEqualTo(6.0);
    }

    @Test
    @DisplayName("maxKpInWindow returns 0.0 when no windows overlap")
    void maxKpInWindow_returnsZeroWhenNoOverlap() {
        ZonedDateTime dusk = ZonedDateTime.parse("2026-03-21T20:35:00Z");
        ZonedDateTime dawn = ZonedDateTime.parse("2026-03-22T03:25:00Z");
        TonightWindow window = new TonightWindow(dusk, dawn);

        KpForecast futureWindow = new KpForecast(
                ZonedDateTime.parse("2026-03-22T12:00:00Z"),
                ZonedDateTime.parse("2026-03-22T15:00:00Z"), 7.0);

        double max = service.maxKpInWindow(List.of(futureWindow), window);
        assertThat(max).isEqualTo(0.0);
    }

    // -------------------------------------------------------------------------
    // getPreview
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("getPreview returns 3 nights")
    void getPreview_returnsThreeNights() {
        when(noaaClient.fetchKpForecast()).thenReturn(List.of());
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of());

        AuroraForecastPreview preview = service.getPreview();

        assertThat(preview.nights()).hasSize(3);
    }

    @Test
    @DisplayName("getPreview marks Kp >= 5 nights as recommended")
    void getPreview_recommendedWhenKpAtThreshold() {
        ZoneId utc = ZoneId.of("UTC");
        LocalDate today = TODAY;
        ZonedDateTime dusk = today.atTime(20, 35).atZone(utc);
        ZonedDateTime dawn = today.plusDays(1).atTime(3, 25).atZone(utc);

        KpForecast highKp = new KpForecast(dusk, dawn, 5.0);
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(highKp));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of());

        AuroraForecastPreview preview = service.getPreview();

        // Tonight should be recommended (Kp >= 5)
        assertThat(preview.nights().get(0).recommended()).isTrue();
    }

    @Test
    @DisplayName("getPreview marks quiet nights as not recommended")
    void getPreview_notRecommendedWhenKpLow() {
        when(noaaClient.fetchKpForecast()).thenReturn(List.of());
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of());

        AuroraForecastPreview preview = service.getPreview();

        // No forecast windows → all quiet → none recommended
        assertThat(preview.nights()).allMatch(n -> !n.recommended());
    }

    // -------------------------------------------------------------------------
    // runForecast
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("runForecast returns no_activity when Kp is near zero")
    void runForecast_noActivity_whenKpLow() {
        when(noaaClient.fetchAll()).thenReturn(quietSpaceWeather());


        LocalDate date = TODAY;
        AuroraForecastRunResponse response = service.runForecast(
                new AuroraForecastRunRequest(List.of(date)));

        assertThat(response.nights()).hasSize(1);
        assertThat(response.nights().get(0).status()).isEqualTo("no_activity");
        assertThat(response.totalClaudeCalls()).isZero();
        verify(claudeInterpreter, never()).interpret(any(), any(), any(), any(), any(), any());
    }

    @Test
    @DisplayName("runForecast calls Claude once per viable night")
    void runForecast_oneClaudeCallPerNight() {
        LocalDate tonight = TODAY;
        ZoneId utc = ZoneId.of("UTC");
        ZonedDateTime dusk = tonight.atTime(20, 35).atZone(utc);
        ZonedDateTime dawn = tonight.plusDays(1).atTime(3, 25).atZone(utc);

        SpaceWeatherData data = new SpaceWeatherData(
                List.of(),
                List.of(new KpForecast(dusk, dawn, 6.0)),
                null, List.of(), List.of());

        LocationEntity loc = LocationEntity.builder()
                .id(1L).name("Test Location").lat(55.0).lon(-1.5).bortleClass(3).build();

        when(noaaClient.fetchAll()).thenReturn(data);

        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of(loc));
        when(weatherTriage.triage(List.of(loc), TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(loc), List.of(), Map.of(loc, 30)));
        when(claudeInterpreter.interpret(any(), any(), any(), any(), any(), any()))
                .thenReturn(List.of(new AuroraForecastScore(loc, 4, AlertLevel.MODERATE, 30,
                        "Excellent conditions", "✓ Geomagnetic: MODERATE\n✓ Cloud: 30%")));

        AuroraForecastRunResponse response = service.runForecast(
                new AuroraForecastRunRequest(List.of(tonight)));

        assertThat(response.totalClaudeCalls()).isEqualTo(1);
        assertThat(response.nights().get(0).status()).isEqualTo("scored");
        assertThat(response.nights().get(0).locationsScored()).isEqualTo(1);
    }

    @Test
    @DisplayName("runForecast persists triaged locations as 1-star with triage_template source")
    void runForecast_persistsTriagedLocations() {
        LocalDate tonight = TODAY;
        ZoneId utc = ZoneId.of("UTC");
        ZonedDateTime dusk = tonight.atTime(20, 35).atZone(utc);
        ZonedDateTime dawn = tonight.plusDays(1).atTime(3, 25).atZone(utc);

        SpaceWeatherData data = new SpaceWeatherData(
                List.of(),
                List.of(new KpForecast(dusk, dawn, 5.5)),
                null, List.of(), List.of());

        LocationEntity viableLoc = LocationEntity.builder()
                .id(1L).name("Clear Sky").lat(55.0).lon(-1.5).bortleClass(3).build();
        LocationEntity triageLoc = LocationEntity.builder()
                .id(2L).name("Overcast Bay").lat(54.0).lon(-2.0).bortleClass(2).build();

        when(noaaClient.fetchAll()).thenReturn(data);

        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of(viableLoc, triageLoc));
        when(weatherTriage.triage(List.of(viableLoc, triageLoc), TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(
                        List.of(viableLoc), List.of(triageLoc),
                        Map.of(viableLoc, 20, triageLoc, 95)));
        when(claudeInterpreter.interpret(any(), any(), any(), any(), any(), any()))
                .thenReturn(List.of(new AuroraForecastScore(viableLoc, 3, AlertLevel.MODERATE, 20,
                        "Good conditions", "✓ Cloud: 20%")));

        service.runForecast(new AuroraForecastRunRequest(List.of(tonight)));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> savedCaptor =
                ArgumentCaptor.forClass(List.class);
        verify(resultWriter).replaceNightResults(eq(tonight), savedCaptor.capture(), eq(false));
        List<AuroraForecastResultEntity> saved = savedCaptor.getValue();
        assertThat(saved).hasSize(2);

        AuroraForecastResultEntity triaged = saved.stream()
                .filter(AuroraForecastResultEntity::isTriaged).findFirst().orElseThrow();
        assertThat(triaged.getStars()).isEqualTo(1);
        assertThat(triaged.getSource()).isEqualTo("triage_template");
        assertThat(triaged.getLocation().getName()).isEqualTo("Overcast Bay");

        AuroraForecastResultEntity claude = saved.stream()
                .filter(e -> !e.isTriaged()).findFirst().orElseThrow();
        assertThat(claude.getSource()).isEqualTo("claude");
        assertThat(claude.getStars()).isEqualTo(3);

        // A real (non-simulated) run must never mark its rows simulated — stateCache.
        // getSimulatedData() is unstubbed here, defaulting to null, matching every other
        // non-simulation test in this class.
        assertThat(saved).allMatch(e -> !e.isSimulated());
    }

    @Test
    @DisplayName("runForecast clears stored results for a quiet night via the writer")
    void runForecast_quietNight_clearsStoredResults() {
        LocalDate tonight = TODAY;
        when(noaaClient.fetchAll()).thenReturn(quietSpaceWeather());

        service.runForecast(new AuroraForecastRunRequest(List.of(tonight)));

        verify(resultWriter).replaceNightResults(tonight, List.of(), false);
    }

    @Test
    @DisplayName("runForecast skips Claude when all locations are triaged")
    void runForecast_skipsClaudeWhenAllTriaged() {
        LocalDate tonight = TODAY;
        ZoneId utc = ZoneId.of("UTC");
        ZonedDateTime dusk = tonight.atTime(20, 35).atZone(utc);
        ZonedDateTime dawn = tonight.plusDays(1).atTime(3, 25).atZone(utc);

        SpaceWeatherData data = new SpaceWeatherData(
                List.of(),
                List.of(new KpForecast(dusk, dawn, 6.0)),
                null, List.of(), List.of());

        LocationEntity overcastLoc = LocationEntity.builder()
                .id(1L).name("Overcast").lat(55.0).lon(-1.5).bortleClass(2).build();

        when(noaaClient.fetchAll()).thenReturn(data);

        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of(overcastLoc));
        when(weatherTriage.triage(List.of(overcastLoc), TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(
                        List.of(), List.of(overcastLoc), Map.of(overcastLoc, 90)));

        AuroraForecastRunResponse response = service.runForecast(
                new AuroraForecastRunRequest(List.of(tonight)));

        verify(claudeInterpreter, never()).interpret(any(), any(), any(), any(), any(), any());
        assertThat(response.nights().get(0).status()).isEqualTo("all_triaged");
        assertThat(response.totalClaudeCalls()).isZero();

        // The triage-template row must still replace the night's stored results
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> writtenCaptor =
                ArgumentCaptor.forClass(List.class);
        verify(resultWriter).replaceNightResults(eq(tonight), writtenCaptor.capture(), eq(false));
        assertThat(writtenCaptor.getValue()).hasSize(1);
        assertThat(writtenCaptor.getValue().get(0).isTriaged()).isTrue();
    }

    @Test
    @DisplayName("every candidate unsampled → status unassessed, not all_triaged")
    void runForecast_skipsClaudeWhenAllTriaged_unsampledIsUnassessed() {
        LocalDate tonight = TODAY;
        ZoneId utc = ZoneId.of("UTC");
        ZonedDateTime dusk = tonight.atTime(20, 35).atZone(utc);
        ZonedDateTime dawn = tonight.plusDays(1).atTime(3, 25).atZone(utc);

        SpaceWeatherData data = new SpaceWeatherData(
                List.of(),
                List.of(new KpForecast(dusk, dawn, 6.0)),
                null, List.of(), List.of());

        LocationEntity overcastLoc = LocationEntity.builder()
                .id(1L).name("Overcast").lat(55.0).lon(-1.5).bortleClass(2).build();

        when(noaaClient.fetchAll()).thenReturn(data);

        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of(overcastLoc));
        when(weatherTriage.triage(List.of(overcastLoc), TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(
                        List.of(), List.of(), Map.of(), List.of(overcastLoc)));

        AuroraForecastRunResponse response = service.runForecast(
                new AuroraForecastRunRequest(List.of(tonight)));

        verify(claudeInterpreter, never()).interpret(any(), any(), any(), any(), any(), any());
        assertThat(response.nights().get(0).status()).isEqualTo("unassessed");
        assertThat(response.totalClaudeCalls()).isZero();

        // The night's stored results are replaced, with no row for the unassessed place
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> writtenCaptor =
                ArgumentCaptor.forClass(List.class);
        verify(resultWriter).replaceNightResults(eq(tonight), writtenCaptor.capture(), eq(false));
        assertThat(writtenCaptor.getValue()).isEmpty();
    }

    @Test
    @DisplayName("runForecast clears stored results when no Bortle-eligible locations exist")
    void runForecast_noEligibleLocations_clearsStoredResults() {
        LocalDate tonight = TODAY;
        ZoneId utc = ZoneId.of("UTC");
        ZonedDateTime dusk = tonight.atTime(20, 35).atZone(utc);
        ZonedDateTime dawn = tonight.plusDays(1).atTime(3, 25).atZone(utc);

        SpaceWeatherData data = new SpaceWeatherData(
                List.of(),
                List.of(new KpForecast(dusk, dawn, 6.0)),
                null, List.of(), List.of());
        when(noaaClient.fetchAll()).thenReturn(data);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of());

        AuroraForecastRunResponse response = service.runForecast(
                new AuroraForecastRunRequest(List.of(tonight)));

        assertThat(response.nights().get(0).status()).isEqualTo("no_eligible_locations");
        verify(resultWriter).replaceNightResults(tonight, List.of(), false);
    }

    @Test
    @DisplayName("a Claude failure on night 2 leaves night 1 committed and night 2's stored rows untouched")
    void runForecast_laterNightFailure_preservesEarlierNightWrites() {
        ZoneId utc = ZoneId.of("UTC");
        LocalDate night1 = TODAY;
        LocalDate night2 = night1.plusDays(1);
        // One Kp entry per night, because the two nights now have distinct dark windows. They
        // shared one only while the solar stub returned a fixed pair for every date.
        ZonedDateTime dusk = night1.atTime(20, 35).atZone(utc);
        ZonedDateTime dawn = night1.plusDays(1).atTime(3, 25).atZone(utc);
        ZonedDateTime dusk2 = night2.atTime(20, 35).atZone(utc);
        ZonedDateTime dawn2 = night2.plusDays(1).atTime(3, 25).atZone(utc);

        SpaceWeatherData data = new SpaceWeatherData(
                List.of(),
                List.of(new KpForecast(dusk, dawn, 6.0), new KpForecast(dusk2, dawn2, 6.0)),
                null, List.of(), List.of());
        when(noaaClient.fetchAll()).thenReturn(data);

        LocationEntity loc = LocationEntity.builder()
                .id(1L).name("Test Location").lat(55.0).lon(-1.5).bortleClass(3).build();
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of(loc));
        when(weatherTriage.triage(List.of(loc), TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(loc), List.of(), Map.of(loc, 30)));
        when(claudeInterpreter.interpret(any(), any(), any(), any(), any(), any()))
                .thenReturn(List.of(new AuroraForecastScore(loc, 4, AlertLevel.MODERATE, 30,
                        "Good conditions", "✓ Cloud: 30%")))
                .thenThrow(new RuntimeException("Claude 529 overloaded"));

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> service.runForecast(
                new AuroraForecastRunRequest(List.of(night1, night2))))
                .hasMessageContaining("529");

        // Night 1's results were written before the failure; night 2 was never touched,
        // so its previously stored rows survive the failed re-run
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> writtenCaptor =
                ArgumentCaptor.forClass(List.class);
        verify(resultWriter).replaceNightResults(eq(night1), writtenCaptor.capture(), eq(false));
        assertThat(writtenCaptor.getValue()).hasSize(1);
        verify(resultWriter, never()).replaceNightResults(eq(night2), any(), anyBoolean());
    }

    @Test
    @DisplayName("runForecast returns empty response for empty request")
    void runForecast_emptyRequest_returnsEmpty() {
        AuroraForecastRunResponse response = service.runForecast(
                new AuroraForecastRunRequest(List.of()));
        assertThat(response.nights()).isEmpty();
        assertThat(response.totalClaudeCalls()).isZero();
    }

    @Test
    @DisplayName("runForecast uses future-night triage (no real triage) for T+1")
    void runForecast_futureDateSkipsWeatherTriage() {
        LocalDate tomorrow = TODAY.plusDays(1);
        ZoneId utc = ZoneId.of("UTC");
        // Tomorrow's dark window is tomorrow 20:35 → the day after at 03:25, and the Kp forecast
        // has to overlap *that*. It used to be built against today's window instead, which worked
        // only because the solar stub returned one fixed pair whatever date it was asked for.
        ZonedDateTime dusk = tomorrow.atTime(20, 35).atZone(utc);
        ZonedDateTime dawn = tomorrow.plusDays(1).atTime(3, 25).atZone(utc);

        SpaceWeatherData data = new SpaceWeatherData(
                List.of(),
                List.of(new KpForecast(dusk, dawn, 5.0)),
                null, List.of(), List.of());

        LocationEntity loc = LocationEntity.builder()
                .id(1L).name("Future Location").lat(55.0).lon(-1.5).bortleClass(3).build();

        when(noaaClient.fetchAll()).thenReturn(data);

        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of(loc));
        when(claudeInterpreter.interpret(any(), any(), any(), any(), any(), any()))
                .thenReturn(List.of(new AuroraForecastScore(loc, 3, AlertLevel.MODERATE, 50,
                        "Possible aurora", "✓ Geomagnetic: MODERATE")));

        service.runForecast(new AuroraForecastRunRequest(List.of(tomorrow)));

        // weatherTriage.triage() should NOT be called for a future date
        verify(weatherTriage, never()).triage(any(), any());
        verify(claudeInterpreter, times(1)).interpret(any(), any(), any(), any(), any(), any());
    }

    // -------------------------------------------------------------------------
    // Simulation mode
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("getPreview uses simulated Kp when stateCache.getSimulatedData() is non-null")
    void getPreview_simulated_usesSimulatedKp() {
        AuroraStateCache.SimulatedNoaaData simData =
                new AuroraStateCache.SimulatedNoaaData(7.0, 45.0, -12.0, "G3");
        when(stateCache.getSimulatedData()).thenReturn(simData);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate())).thenReturn(List.of());

        AuroraForecastPreview preview = service.getPreview();

        assertThat(preview.simulated()).isTrue();
        // All nights should have Kp 7 from simulation
        assertThat(preview.nights()).allMatch(n -> n.maxKp() == 7.0);
        assertThat(preview.nights()).allMatch(n -> n.recommended());
    }

    @Test
    @DisplayName("getPreview returns simulated=false in normal mode")
    void getPreview_notSimulated_returnsSimulatedFalse() {
        when(noaaClient.fetchKpForecast()).thenReturn(List.of());
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of());

        AuroraForecastPreview preview = service.getPreview();

        assertThat(preview.simulated()).isFalse();
    }

    @Test
    @DisplayName("runForecast uses simulated SpaceWeatherData when getSimulatedData() is non-null")
    void runForecast_simulated_usesSimulatedSpaceWeather() {
        AuroraStateCache.SimulatedNoaaData simData =
                new AuroraStateCache.SimulatedNoaaData(7.0, 45.0, -12.0, "G3");
        when(stateCache.getSimulatedData()).thenReturn(simData);

        LocationEntity loc = LocationEntity.builder()
                .id(1L).name("Sim Location").lat(55.0).lon(-1.5).bortleClass(3).build();

        // Kp 7 is STRONG, so the run asks for the STRONG Bortle roster.
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getStrong())).thenReturn(List.of(loc));

        LocalDate tonight = TODAY;
        when(weatherTriage.triage(List.of(loc), TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(loc), List.of(), Map.of(loc, 30)));
        when(claudeInterpreter.interpret(any(), any(), any(), any(), any(), any()))
                .thenReturn(List.of(new AuroraForecastScore(loc, 4, AlertLevel.STRONG, 30,
                        "Strong conditions", "✓ Geomagnetic: STRONG")));

        AuroraForecastRunResponse response = service.runForecast(
                new AuroraForecastRunRequest(List.of(tonight)));

        // Should have called Claude (Kp 7 = STRONG — above threshold)
        assertThat(response.totalClaudeCalls()).isEqualTo(1);
        assertThat(response.nights().get(0).status()).isEqualTo("scored");
        // Should NOT have called noaaClient.fetchAll() — uses simulated data instead
        verify(noaaClient, never()).fetchAll();
    }

    @Test
    @DisplayName("runForecast marks every persisted row simulated when a REAL AuroraStateCache "
            + "is mid-simulation")
    void runForecast_simulated_marksPersistedResultsAsSimulated() {
        // A real cache driven through activateSimulation(), not a mocked isSimulated() — proves the
        // marker is set from the state activateSimulation actually puts the machine in, not from an
        // answer a mock could give independently of it. Without this marker, a Claude call made
        // against fake Kp/storm data would persist identically to a real run and be served to every
        // PRO/ADMIN user on the map as if it were real.
        AuroraStateCache realCache = new AuroraStateCache();
        realCache.activateSimulation(AlertLevel.STRONG,
                new AuroraStateCache.SimulatedNoaaData(7.0, 45.0, -12.0, "G3"));
        AuroraForecastRunService simService = new AuroraForecastRunService(noaaClient, weatherTriage,
                claudeInterpreter, locationRepository, resultRepository, properties,
                TestNightWindows.over(solarCalculator),
                realCache, resultWriter, CLOCK);

        LocationEntity viableLoc = LocationEntity.builder()
                .id(1L).name("Clear Sky").lat(55.0).lon(-1.5).bortleClass(3).build();
        LocationEntity triageLoc = LocationEntity.builder()
                .id(2L).name("Overcast Bay").lat(54.0).lon(-2.0).bortleClass(2).build();
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of(viableLoc, triageLoc));
        when(weatherTriage.triage(List.of(viableLoc, triageLoc), TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(
                        List.of(viableLoc), List.of(triageLoc),
                        Map.of(viableLoc, 20, triageLoc, 95)));
        when(claudeInterpreter.interpret(any(), any(), any(), any(), any(), any()))
                .thenReturn(List.of(new AuroraForecastScore(viableLoc, 4, AlertLevel.STRONG, 20,
                        "Strong conditions", "✓ Geomagnetic: STRONG")));

        simService.runForecast(new AuroraForecastRunRequest(List.of(TODAY)));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> savedCaptor =
                ArgumentCaptor.forClass(List.class);
        verify(resultWriter).replaceNightResults(eq(TODAY), savedCaptor.capture(), eq(true));
        List<AuroraForecastResultEntity> saved = savedCaptor.getValue();
        // One triage-template row (Overcast Bay) and one Claude-scored row (Clear Sky) — both
        // branches of the entity-building code must carry the marker, not just one.
        assertThat(saved).hasSize(2);
        assertThat(saved).allMatch(AuroraForecastResultEntity::isSimulated);
    }

    /**
     * The simulation is read once. Both admin paths below used to read it twice — a flag, then the
     * data — and an admin's Clear landing between the reads made the second one null: a
     * {@code NullPointerException} out of the endpoint. The stub answers a first read with the
     * simulation and any later read with nothing, as that Clear would.
     */
    @Test
    @DisplayName("getPreview answers from its one read of the simulation")
    void getPreview_simulationClearedAfterItsRead_answersFromTheRead() {
        when(stateCache.getSimulatedData()).thenReturn(
                new AuroraStateCache.SimulatedNoaaData(7.0, 45.0, -12.0, "G3"),
                (AuroraStateCache.SimulatedNoaaData) null);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate())).thenReturn(List.of());

        AuroraForecastPreview preview = service.getPreview();

        assertThat(preview.simulated()).isTrue();
        assertThat(preview.nights()).extracting(AuroraForecastPreview.NightPreview::maxKp)
                .containsExactly(7.0, 7.0, 7.0);
    }

    /** As above, for the run — see {@link #getPreview_simulationClearedAfterItsRead_answersFromTheRead}. */
    @Test
    @DisplayName("runForecast answers from its one read of the simulation")
    void runForecast_simulationClearedAfterItsRead_answersFromTheRead() {
        when(stateCache.getSimulatedData()).thenReturn(
                new AuroraStateCache.SimulatedNoaaData(7.0, 45.0, -12.0, "G3"),
                (AuroraStateCache.SimulatedNoaaData) null);

        AuroraForecastRunResponse response =
                service.runForecast(new AuroraForecastRunRequest(List.of(TODAY)));

        // The simulated Kp 7 reached the night; with no dark-sky locations stubbed it stops there.
        assertThat(response.nights()).singleElement().satisfies(night -> {
            assertThat(night.maxForecastKp()).isEqualTo(7.0);
            assertThat(night.status()).isEqualTo("no_eligible_locations");
        });
        verify(noaaClient, never()).fetchAll();
    }

    @Test
    @DisplayName("a simulation a real CLEAR has ended leaves the preview on NOAA's own forecast")
    void getPreview_simulationEndedByARealClear_readsNoaasForecast() {
        AuroraStateCache machine = new AuroraStateCache();
        machine.activateSimulation(AlertLevel.STRONG,
                new AuroraStateCache.SimulatedNoaaData(7.0, 45.0, -12.0, "G3"));
        machine.evaluate(AlertLevel.QUIET); // the first night-time real-time poll
        AuroraForecastRunService previewing = new AuroraForecastRunService(noaaClient, weatherTriage,
                claudeInterpreter, locationRepository, resultRepository, properties,
                TestNightWindows.over(solarCalculator),
                machine, resultWriter, CLOCK);
        // A real Kp 4.3 block tonight (dusk 20:35, dawn 03:25), and nothing on the two nights after.
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(new KpForecast(
                ZonedDateTime.of(2027, 2, 10, 21, 0, 0, 0, ZoneOffset.UTC),
                ZonedDateTime.of(2027, 2, 11, 0, 0, 0, 0, ZoneOffset.UTC), 4.3)));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate())).thenReturn(List.of());

        AuroraForecastPreview preview = previewing.getPreview();

        // Broken: simulated, and the admin's Kp 7 offered for all three nights.
        assertThat(preview.simulated()).isFalse();
        assertThat(preview.nights()).extracting(AuroraForecastPreview.NightPreview::maxKp)
                .containsExactly(4.3, 0.0, 0.0);
    }

    // -------------------------------------------------------------------------
    // Helper to build a quiet SpaceWeatherData (Kp near zero)
    // -------------------------------------------------------------------------

    private SpaceWeatherData quietSpaceWeather() {
        return new SpaceWeatherData(List.of(), List.of(), null, List.of(), List.of());
    }
}
