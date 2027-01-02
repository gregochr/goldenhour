package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.batch.BatchTriggerSource;
import com.gregochr.goldenhour.service.evaluation.EvaluationResult;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Random;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link AuroraOrchestrator}: how each poll reads tonight, the one level it evaluates,
 * who the alert is attributed to, and the pipeline a NOTIFY drives.
 *
 * <p>The state machine is a mock here, so these tests pin what each poll asks of it — above all,
 * that it is asked once — except in the few tests whose subject is the state a poll leaves it in,
 * which use a real one. What polls do over whole nights against the real one is
 * {@code AuroraPollingCycleTest}'s job.
 *
 * <p>All instants are in January 2027, and the clock is pinned there, so nothing depends on the day
 * the suite runs.
 */
@ExtendWith(MockitoExtension.class)
class AuroraOrchestratorTest {

    private static final ZoneId UTC = ZoneId.of("UTC");

    /** Tonight's dark window in these tests: 17:30 on 14 January 2027 to 07:00 on the 15th. */
    private static final TonightWindow TONIGHT =
            new TonightWindow(utc("2027-01-14T17:30"), utc("2027-01-15T07:00"));

    /** A forecast alert at 17:45, inside the night: the running hour to dawn. */
    private static final TriagePeriod FORECAST_1745 = hoursFrom("2027-01-14T17:45", "2027-01-15T07:00");
    /** A daylight forecast alert: from dusk to dawn. */
    private static final TriagePeriod DAYLIGHT = TriagePeriod.fromDusk(
            utc("2027-01-14T17:30").toInstant(), utc("2027-01-15T07:00").toInstant());
    /** A real-time alert at 22:00: the running hour and the next six. */
    private static final TriagePeriod REALTIME_2200 = hoursFrom("2027-01-14T22:00", "2027-01-15T05:00");
    /** Real-time alerts just after midnight: cut off at dawn. */
    private static final TriagePeriod REALTIME_0005 = hoursFrom("2027-01-15T00:05", "2027-01-15T07:00");
    private static final TriagePeriod REALTIME_0010 = hoursFrom("2027-01-15T00:10", "2027-01-15T07:00");

    /** The orchestrator's own clock: {@code deriveAlertLevel} reads it, and a scoring dates its task. */
    private static final Instant BATCH_NOW = Instant.parse("2027-01-14T22:00:00Z");

    @Mock
    private NoaaSwpcClient noaaClient;
    @Mock
    private WeatherTriageService weatherTriage;
    @Mock
    private AuroraStateCache stateCache;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private EvaluationService evaluationService;
    @Mock
    private ModelSelectionService modelSelectionService;
    @Mock
    private AuroraAlertSnapshotStore snapshotStore;

    private AuroraOrchestrator orchestrator;
    private AuroraProperties properties;

    private final LocationEntity kielder = LocationEntity.builder()
            .id(1L).name("Kielder").lat(55.23).lon(-2.58).bortleClass(2).build();

    @BeforeEach
    void setUp() {
        properties = new AuroraProperties(); // Kp 5, OVATION 20%, 6 h batch horizon, Bortle 4/5
        orchestrator = orchestratorWithClockAt(BATCH_NOW);
    }

    // -------------------------------------------------------------------------
    // maxKpRestOfTonight — the forecast term every poll reads tonight through
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a block that is over does not count, even though it overlapped tonight's darkness")
    void maxKpRestOfTonight_blockAlreadyOver_doesNotCount() {
        List<KpForecast> blocks = List.of(
                block("2027-01-14T15:00", 6.00),   // overlapped 17:30-18:00, over at 18:00
                block("2027-01-14T21:00", 3.67));  // running at 22:00

        assertThat(AuroraOrchestrator.maxKpRestOfTonight(blocks, TONIGHT, utc("2027-01-14T22:00")))
                .isEqualTo(3.67);
    }

    @Test
    @DisplayName("a block ending exactly now is over; one starting exactly now is running")
    void maxKpRestOfTonight_blockBoundaryAtNow_countsOnlyTheBlockStarting() {
        List<KpForecast> blocks = List.of(
                block("2027-01-14T18:00", 6.00),   // ends 21:00
                block("2027-01-14T21:00", 3.00));  // starts 21:00

        assertThat(AuroraOrchestrator.maxKpRestOfTonight(blocks, TONIGHT, utc("2027-01-14T21:00")))
                .isEqualTo(3.00);
        assertThat(AuroraOrchestrator.maxKpRestOfTonight(blocks, TONIGHT,
                utc("2027-01-14T20:59")))
                .as("a minute earlier the Kp 6 block is still running")
                .isEqualTo(6.00);
    }

    @Test
    @DisplayName("the running block and every block still to come before dawn count")
    void maxKpRestOfTonight_countsRunningAndFutureBlocksBeforeDawn() {
        List<KpForecast> blocks = List.of(
                block("2027-01-14T21:00", 3.33),
                block("2027-01-15T03:00", 5.67),   // ten hours ahead of 17:45 — still tonight
                block("2027-01-15T06:00", 4.67));

        assertThat(AuroraOrchestrator.maxKpRestOfTonight(blocks, TONIGHT, utc("2027-01-14T17:45")))
                .isEqualTo(5.67);
    }

    @Test
    @DisplayName("in daylight, tonight starts at dusk: a block running now but over by dusk does not count")
    void maxKpRestOfTonight_beforeDusk_countsFromDusk() {
        List<KpForecast> blocks = List.of(
                block("2027-01-14T12:00", 7.00),   // running at 13:00, over at 15:00
                block("2027-01-14T15:00", 5.33));  // runs on into darkness until 18:00

        assertThat(AuroraOrchestrator.maxKpRestOfTonight(blocks, TONIGHT, utc("2027-01-14T13:00")))
                .isEqualTo(5.33);
    }

    @Test
    @DisplayName("in daylight, a block ending exactly at dusk has no darkness in it")
    void maxKpRestOfTonight_blockEndingAtDusk_doesNotCount() {
        TonightWindow duskOnABlockEdge =
                new TonightWindow(utc("2027-01-14T18:00"), utc("2027-01-15T07:00"));
        List<KpForecast> blocks = List.of(
                block("2027-01-14T15:00", 8.00),   // ends exactly at dusk
                block("2027-01-14T18:00", 3.33));

        assertThat(AuroraOrchestrator.maxKpRestOfTonight(blocks, duskOnABlockEdge,
                utc("2027-01-14T13:00")))
                .isEqualTo(3.33);
    }

    @Test
    @DisplayName("a block starting at or after dawn is not tonight's")
    void maxKpRestOfTonight_blockStartingAtDawn_doesNotCount() {
        TonightWindow dawnOnABlockEdge =
                new TonightWindow(utc("2027-01-14T17:30"), utc("2027-01-15T06:00"));
        List<KpForecast> blocks = List.of(
                block("2027-01-15T03:00", 4.33),
                block("2027-01-15T06:00", 8.00));  // starts exactly at dawn

        assertThat(AuroraOrchestrator.maxKpRestOfTonight(blocks, dawnOnABlockEdge,
                utc("2027-01-14T22:00")))
                .isEqualTo(4.33);
    }

    @Test
    @DisplayName("once dawn has come nothing of tonight is left, even a block still running")
    void maxKpRestOfTonight_atDawn_isZero() {
        List<KpForecast> blocks = List.of(block("2027-01-15T06:00", 6.00)); // 06:00-09:00

        assertThat(AuroraOrchestrator.maxKpRestOfTonight(blocks, TONIGHT, TONIGHT.dawn()))
                .isEqualTo(0.0);
        assertThat(AuroraOrchestrator.maxKpRestOfTonight(blocks, TONIGHT,
                TONIGHT.dawn().minusMinutes(1)))
                .as("a minute before dawn the block still has a minute of darkness")
                .isEqualTo(6.00);
    }

    @Test
    @DisplayName("an empty forecast leaves nothing for the rest of tonight")
    void maxKpRestOfTonight_noBlocks_isZero() {
        assertThat(AuroraOrchestrator.maxKpRestOfTonight(List.of(), TONIGHT, utc("2027-01-14T22:00")))
                .isEqualTo(0.0);
    }

    // -------------------------------------------------------------------------
    // currentKp — NOAA's value for the most recently completed block
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("once the last completed block's reading is published, the reading is the Kp for now")
    void currentKp_readingPublished_isTheReading() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 4.00)),
                List.of(block("2027-01-14T18:00", 4.33), block("2027-01-14T21:00", 6.00)), 0.0);

        // 18:00-21:00 completed; its published 4.00 wins over the product's 4.33 for it.
        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-14T22:00"))).isEqualTo(4.00);
    }

    @Test
    @DisplayName("until the last completed block's reading lands, NOAA's estimate for it is the Kp for now")
    void currentKp_readingNotYetPublished_isTheEstimate() {
        // 00:10: 21:00-24:00 ended ten minutes ago; the latest reading is still 18:00-21:00's.
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 3.00)),
                List.of(block("2027-01-14T18:00", 3.00), block("2027-01-14T21:00", 6.33),
                        block("2027-01-15T00:00", 3.00)),
                0.0);

        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-15T00:10"))).isEqualTo(6.33);
    }

    @Test
    @DisplayName("the running block is not the Kp for now — its value is a forecast")
    void currentKp_runningBlock_isNotNow() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 3.00)),
                List.of(block("2027-01-14T18:00", 3.00), block("2027-01-14T21:00", 7.00)), 0.0);

        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-14T22:00"))).isEqualTo(3.00);
    }

    @Test
    @DisplayName("an estimate below the last reading is still the Kp for now — the block before is not a floor")
    void currentKp_estimateBelowTheLastReading_isStillTheEstimate() {
        // Midnight. 18:00-21:00 read Kp 7; 21:00-24:00 has just ended, NOAA's estimate for it is 3,
        // and its reading is not out. After a restart the state machine never saw 18:00-21:00, so
        // holding at its reading would raise an alert that 21:00-24:00's reading ends minutes later.
        // Keeping an alert up across the boundary is runNightPoll's job, not this figure's.
        List<KpForecast> blocks = List.of(block("2027-01-14T18:00", 7.00),
                block("2027-01-14T21:00", 3.00), block("2027-01-15T00:00", 3.00));
        SpaceWeatherData readingNotOut = snapshot(List.of(reading("2027-01-14T18:00", 7.00)), blocks, 0.0);
        SpaceWeatherData readingOut = snapshot(List.of(reading("2027-01-14T18:00", 7.00),
                reading("2027-01-14T21:00", 3.33)), blocks, 0.0);

        assertThat(AuroraOrchestrator.currentKp(readingNotOut, utc("2027-01-15T00:00"))).isEqualTo(3.00);
        assertThat(AuroraOrchestrator.currentKp(readingOut, utc("2027-01-15T00:20")))
                .as("once 21:00-24:00's own reading is out, it rules")
                .isEqualTo(3.33);
    }

    @Test
    @DisplayName("the Kp for now moves to the block just ended at the boundary, not a moment before")
    void currentKp_atABlockBoundary_movesToTheBlockJustEnded() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 3.00)),
                List.of(block("2027-01-14T18:00", 3.00), block("2027-01-14T21:00", 6.33),
                        block("2027-01-15T00:00", 3.00)),
                0.0);

        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-14T23:59"))).isEqualTo(3.00);
        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-15T00:00"))).isEqualTo(6.33);
    }

    @Test
    @DisplayName("an estimate stays the Kp for now until the next block ends, however late its reading")
    void currentKp_readingStillMissingNearTheNextBoundary_isTheEstimate() {
        // 02:59: 21:00-24:00 is still the last completed block, and its reading never came.
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 3.00)),
                List.of(block("2027-01-14T18:00", 3.00), block("2027-01-14T21:00", 5.33),
                        block("2027-01-15T00:00", 3.00)),
                0.0);

        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-15T02:59"))).isEqualTo(5.33);
    }

    @Test
    @DisplayName("a readings feed gone stale after a storm does not hold its last reading as the Kp for now")
    void currentKp_readingsFeedStale_isTheEstimateNotAnOldReading() {
        // The readings stopped at 09:00-12:00 (Kp 6.33); the product carries on. At 17:30 the last
        // completed block is 12:00-15:00, which NOAA estimates at Kp 3.
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T09:00", 6.33)),
                List.of(block("2027-01-14T09:00", 6.33), block("2027-01-14T12:00", 3.00),
                        block("2027-01-14T15:00", 2.67), block("2027-01-14T18:00", 2.33)),
                0.0);

        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-14T17:30"))).isEqualTo(3.00);
    }

    @Test
    @DisplayName("a reading for the block still running is not the Kp for now")
    void currentKp_readingForTheRunningBlock_isIgnored() {
        // 22:00. Were NOAA to list a row for the running 21:00-24:00 block, it would still not be the
        // most recently completed block's figure: 18:00-21:00's reading is not out, so its estimate is.
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T21:00", 7.00)),
                List.of(block("2027-01-14T18:00", 3.00), block("2027-01-14T21:00", 4.00)), 0.0);

        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-14T22:00"))).isEqualTo(3.00);
    }

    @Test
    @DisplayName("should NOAA list a block's reading twice, the later row is the Kp for now")
    void currentKp_duplicateReadings_theLaterRowWins() {
        SpaceWeatherData data = snapshot(
                List.of(reading("2027-01-14T18:00", 4.00), reading("2027-01-14T18:00", 4.33)),
                List.of(block("2027-01-14T18:00", 3.67), block("2027-01-14T21:00", 3.00)), 0.0);

        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-14T22:00"))).isEqualTo(4.33);
    }

    @Test
    @DisplayName("with no row for the block just ended, the Kp for now falls back to the latest reading")
    void currentKp_productGapForTheBlockJustEnded_isTheLatestReading() {
        // 22:00. The product has no row for 18:00-21:00, the block that has just ended. 15:00-18:00
        // ended four hours ago, too long ago to stand for "now", so the latest reading does — the
        // latest, not the highest.
        SpaceWeatherData data = snapshot(
                List.of(reading("2027-01-14T15:00", 5.00), reading("2027-01-14T18:00", 4.33)),
                List.of(block("2027-01-14T15:00", 3.00), block("2027-01-14T21:00", 3.67)), 0.0);

        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-14T22:00"))).isEqualTo(4.33);
    }

    @Test
    @DisplayName("with no completed block in the product, the latest published reading is the Kp for now")
    void currentKp_noCompletedBlock_isTheLatestReading() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T15:00", 4.67)),
                List.of(block("2027-01-15T03:00", 6.00)), 0.0);

        assertThat(AuroraOrchestrator.currentKp(data, utc("2027-01-14T22:00"))).isEqualTo(4.67);
    }

    @Test
    @DisplayName("no readings and no blocks give Kp 0")
    void currentKp_nothing_isZero() {
        assertThat(AuroraOrchestrator.currentKp(snapshot(List.of(), List.of(), 0.0),
                utc("2027-01-14T22:00")))
                .isEqualTo(0.0);
    }

    // -------------------------------------------------------------------------
    // readingDue — while the Kp for now is still an estimate
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("the reading for the block that has just ended is due until it is published")
    void readingDue_untilTheReadingIsPublished() {
        List<KpForecast> blocks = List.of(block("2027-01-14T18:00", 3.00),
                block("2027-01-14T21:00", 4.67), block("2027-01-15T00:00", 3.00));
        SpaceWeatherData notOut = snapshot(List.of(reading("2027-01-14T18:00", 3.00)), blocks, 0.0);
        SpaceWeatherData out = snapshot(List.of(reading("2027-01-14T18:00", 3.00),
                reading("2027-01-14T21:00", 5.33)), blocks, 0.0);

        assertThat(AuroraOrchestrator.readingDue(notOut, utc("2027-01-15T00:05"))).isTrue();
        assertThat(AuroraOrchestrator.readingDue(out, utc("2027-01-15T00:05")))
                .as("at the same instant, a published reading is no longer due")
                .isFalse();
        assertThat(AuroraOrchestrator.readingDue(out, utc("2027-01-15T00:20"))).isFalse();
    }

    @Test
    @DisplayName("a reading more than an hour late is no longer due — the feed is late or stale")
    void readingDue_forAnHourAfterTheBlockEnds() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 3.00)),
                List.of(block("2027-01-14T18:00", 3.00), block("2027-01-14T21:00", 4.67),
                        block("2027-01-15T00:00", 3.00)),
                0.0);

        assertThat(AuroraOrchestrator.readingDue(data, utc("2027-01-15T00:00"))).isTrue();
        assertThat(AuroraOrchestrator.readingDue(data, utc("2027-01-15T00:59:59"))).isTrue();
        assertThat(AuroraOrchestrator.readingDue(data, utc("2027-01-15T01:00"))).isFalse();
    }

    @Test
    @DisplayName("with no completed block in the product, no reading is due")
    void readingDue_noCompletedBlock_isNotDue() {
        SpaceWeatherData data = snapshot(List.of(), List.of(block("2027-01-15T00:00", 6.00)), 0.0);

        assertThat(AuroraOrchestrator.readingDue(data, utc("2027-01-14T22:00"))).isFalse();
    }

    // -------------------------------------------------------------------------
    // The night level is never below the forecast for the rest of tonight
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a night level is never below the rest-of-tonight forecast, for any product, instant or threshold")
    void nightLevel_isNeverBelowTheRestOfTonightForecast() {
        // This is what holds a heads-up through the evening: if the night level could drop below
        // what is forecast for the rest of tonight, dusk would CLEAR an alert the forecast still
        // supports. The sweep keeps anyone from quietly giving the night level a shorter horizon.
        Random random = new Random(20_270_114L);
        List<ZonedDateTime> instants = sweepInstants();
        for (double threshold : new double[] {3.5, 4.5, 5.0, 6.0}) {
            properties.getTriggers().setKpThreshold(threshold);
            for (int product = 0; product < 150; product++) {
                SpaceWeatherData data = randomProduct(random);
                for (ZonedDateTime now : instants) {
                    AlertLevel forecast = orchestrator.levelForKp(
                            AuroraOrchestrator.maxKpRestOfTonight(data.kpForecast(), TONIGHT, now));
                    AlertLevel night = orchestrator.nightLevel(data, TONIGHT, now);
                    assertThat(night.severity())
                            .as("threshold %s, product %d, %s: night %s against forecast %s",
                                    threshold, product, now, night, forecast)
                            .isGreaterThanOrEqualTo(forecast.severity());
                }
            }
        }
    }

    // -------------------------------------------------------------------------
    // runNightPoll — one snapshot, one level, one evaluation
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a night poll reads NOAA once and scores with that same snapshot")
    void runNightPoll_readsOneSnapshot() {
        SpaceWeatherData data = peakInTheSmallHours(3.0);
        SpaceWeatherData aSecondFetch = peakInTheSmallHours(3.0);
        when(noaaClient.fetchAll()).thenReturn(data, aSecondFetch);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        scoringReturns(properties.getBortleThreshold().getModerate(), AlertLevel.MODERATE, FORECAST_1745);

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T17:45"));

        verify(noaaClient).fetchAll();
        verify(noaaClient, never()).fetchKpForecast();
        assertThat(theClaudeTask().spaceWeather()).isSameAs(data);
    }

    @Test
    @DisplayName("a night poll after a storm has ended evaluates once, at MINOR, from the Kp for now")
    void runNightPoll_stormAlreadyOver_evaluatesOnceAtMinor() {
        when(noaaClient.fetchAll()).thenReturn(afterTheStorm(5.0));
        when(stateCache.evaluate(AlertLevel.MINOR))
                .thenReturn(evaluation(AuroraStateCache.Action.NONE, null));

        AuroraPollOutcome outcome = orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T22:00"));

        // The storm block no longer counts as forecast; 18:00-21:00's published Kp 4 is the Kp for
        // now, above everything left tonight, so the level is MINOR and it is not the forecast's.
        assertThat(outcome).isEqualTo(new AuroraPollOutcome(true, AlertLevel.MINOR,
                AuroraStateCache.Action.NONE, TriggerType.REALTIME));
        verify(stateCache).evaluate(AlertLevel.MINOR);
        verifyNoMoreInteractions(stateCache);
        verifyNoInteractions(evaluationService, weatherTriage);
    }

    @Test
    @DisplayName("a peak ten hours away is a forecast alert: planning wording, tonight's window, its Kp")
    void runNightPoll_peakBeyondSixHours_isAForecastAlert() {
        when(noaaClient.fetchAll()).thenReturn(peakInTheSmallHours(3.0));
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        scoringReturns(properties.getBortleThreshold().getModerate(), AlertLevel.MODERATE, FORECAST_1745);

        AuroraPollOutcome outcome = orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T17:45"));

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(true, AlertLevel.MODERATE,
                AuroraStateCache.Action.NOTIFY, TriggerType.FORECAST_LOOKAHEAD));
        verify(stateCache).updateTrigger(TriggerType.FORECAST_LOOKAHEAD, 5.67);
        EvaluationTask.Aurora task = theClaudeTask();
        assertThat(task.triggerType()).isEqualTo(TriggerType.FORECAST_LOOKAHEAD);
        assertThat(task.tonightWindow()).isEqualTo(TONIGHT);
        assertThat(task.alertLevel()).isEqualTo(AlertLevel.MODERATE);
    }

    @Test
    @DisplayName("Kp now above the forecast is one STRONG real-time alert, not a MODERATE one then another")
    void runNightPoll_kpNowAboveTheForecast_notifiesOnceInRealtime() {
        // IDLE at 22:00 — after a restart, say. 18:00-21:00 read Kp 7.33; the rest of tonight is
        // forecast Kp 5.33 at most. A poll that evaluated the forecast and the conditions now
        // separately would NOTIFY at MODERATE, score, then NOTIFY again at STRONG and score again,
        // throwing the first scoring away. One evaluation NOTIFIES once.
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 7.33)),
                List.of(block("2027-01-14T18:00", 7.33), block("2027-01-14T21:00", 5.33),
                        block("2027-01-15T00:00", 5.00)),
                3.0);
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.evaluate(AlertLevel.STRONG))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.STRONG));
        scoringReturns(properties.getBortleThreshold().getStrong(), AlertLevel.STRONG, REALTIME_2200);

        AuroraPollOutcome outcome = orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T22:00"));

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(true, AlertLevel.STRONG,
                AuroraStateCache.Action.NOTIFY, TriggerType.REALTIME));
        verify(stateCache).evaluate(AlertLevel.STRONG);
        verify(stateCache, never()).evaluate(AlertLevel.MODERATE);
        verify(stateCache).updateTrigger(TriggerType.REALTIME, 7.33);
        EvaluationTask.Aurora task = theClaudeTask();   // exactly one Claude call
        assertThat(task.triggerType()).isEqualTo(TriggerType.REALTIME);
        assertThat(task.tonightWindow()).isNull();
        assertThat(task.alertLevel()).isEqualTo(AlertLevel.STRONG);
    }

    @Test
    @DisplayName("a real-time alert carries the Kp for now — the just-ended block's estimate, not the older reading")
    void runNightPoll_realtimeTriggerKp_isTheKpForNow() {
        // 00:10: 21:00-24:00 (Kp 4.67) has just ended and its reading is not out; the latest
        // published reading is 18:00-21:00's Kp 3. An OVATION substorm makes it MODERATE. The hold
        // asks the state machine about the poll's level, MODERATE — never about the Kp for now's,
        // which here is MINOR.
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 3.00)),
                List.of(block("2027-01-14T18:00", 3.00), block("2027-01-14T21:00", 4.67),
                        block("2027-01-15T00:00", 3.00), block("2027-01-15T03:00", 2.67)),
                35.0);
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.wouldClear(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        scoringReturns(properties.getBortleThreshold().getModerate(), AlertLevel.MODERATE, REALTIME_0010);

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-15T00:10"));

        verify(stateCache).wouldClear(AlertLevel.MODERATE);
        verify(stateCache).updateTrigger(TriggerType.REALTIME, 4.67);
        assertThat(theClaudeTask().triggerType()).isEqualTo(TriggerType.REALTIME);
    }

    @Test
    @DisplayName("a real-time alert never reports the running block's forecast as the Kp for now")
    void runNightPoll_realtimeTriggerKp_ignoresTheRunningBlock() {
        // 22:00: the running 21:00-24:00 block is forecast Kp 4.67; what was measured last is 3.
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 3.00)),
                List.of(block("2027-01-14T18:00", 3.00), block("2027-01-14T21:00", 4.67),
                        block("2027-01-15T00:00", 3.00)),
                35.0);
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        scoringReturns(properties.getBortleThreshold().getModerate(), AlertLevel.MODERATE, REALTIME_2200);

        AuroraPollOutcome outcome = orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T22:00"));

        assertThat(outcome.trigger()).isEqualTo(TriggerType.REALTIME);
        verify(stateCache).updateTrigger(TriggerType.REALTIME, 3.00);
    }

    @Test
    @DisplayName("just after a storm block ends its estimate keeps the level up, instead of dipping to a CLEAR")
    void runNightPoll_stormBlockJustEnded_keepsTheLevel() {
        // 00:10. NOAA estimates 21:00-24:00, which ended ten minutes ago, at Kp 6.33; its reading is
        // not out yet, and nothing still to come reaches 4.
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 3.00)),
                List.of(block("2027-01-14T21:00", 6.33), block("2027-01-15T00:00", 3.00),
                        block("2027-01-15T03:00", 2.67), block("2027-01-15T06:00", 2.33)),
                5.0);
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.SUPPRESS, AlertLevel.MODERATE));

        AuroraPollOutcome outcome = orchestrator.runNightPoll(TONIGHT, utc("2027-01-15T00:10"));

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(true, AlertLevel.MODERATE,
                AuroraStateCache.Action.SUPPRESS, TriggerType.REALTIME));
        verify(stateCache).wouldClear(AlertLevel.MODERATE);
        verify(stateCache).evaluate(AlertLevel.MODERATE);
        // The night SUPPRESS also asks whether there is a standing alert to refresh before dark.
        verify(stateCache).realAlertView();
        verifyNoMoreInteractions(stateCache);
    }

    @Test
    @DisplayName("an alert is held, not cleared, while the reading for the block just ended is still due")
    void runNightPoll_wouldClearOnAnEstimate_holdsTheAlert() {
        // ACTIVE at MODERATE, 00:05. 21:00-24:00 has just ended; NOAA estimates it at 4.67 and its
        // reading is not out. Nothing still to come reaches 4, and OVATION is quiet, so the level is
        // MINOR. Clearing on the estimate would CLEAR now, then NOTIFY and pay again if the reading
        // lands higher. The poll leaves the state machine alone until the reading decides.
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 5.67)),
                List.of(block("2027-01-14T18:00", 5.67), block("2027-01-14T21:00", 4.67),
                        block("2027-01-15T00:00", 3.67), block("2027-01-15T03:00", 3.00)),
                12.0);
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.wouldClear(AlertLevel.MINOR)).thenReturn(true);

        AuroraPollOutcome outcome = orchestrator.runNightPoll(TONIGHT, utc("2027-01-15T00:05"));

        assertThat(outcome).isEqualTo(AuroraPollOutcome.held(AlertLevel.MINOR, TriggerType.REALTIME));
        verify(stateCache).wouldClear(AlertLevel.MINOR);
        verifyNoMoreInteractions(stateCache);
        verifyNoInteractions(locationRepository, weatherTriage, evaluationService);
    }

    @Test
    @DisplayName("with no alert to end, a poll NOTIFIES as usual while the reading is due")
    void runNightPoll_readingDueWithNothingToClear_notifies() {
        // IDLE at 00:05, 21:00-24:00's reading not out. An OVATION substorm raises MODERATE, and
        // a poll that held whenever a reading was due would never raise it.
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 3.00)),
                List.of(block("2027-01-14T18:00", 3.00), block("2027-01-14T21:00", 4.67),
                        block("2027-01-15T00:00", 3.67), block("2027-01-15T03:00", 3.00)),
                35.0);
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.wouldClear(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        scoringReturns(properties.getBortleThreshold().getModerate(), AlertLevel.MODERATE, REALTIME_0005);

        AuroraPollOutcome outcome = orchestrator.runNightPoll(TONIGHT, utc("2027-01-15T00:05"));

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(true, AlertLevel.MODERATE,
                AuroraStateCache.Action.NOTIFY, TriggerType.REALTIME));
        assertThat(theClaudeTask().alertLevel()).isEqualTo(AlertLevel.MODERATE);
    }

    @Test
    @DisplayName("the hold lasts until the reading is an hour late, then the estimate ends the alert")
    void runNightPoll_readingAnHourLate_endsTheHold() {
        // A real state machine, ACTIVE at MODERATE. 21:00-24:00's reading never comes; NOAA's
        // estimate for it is MINOR. At 00:59 the reading is still due and the alert is held; at
        // 01:00 it is an hour late, the feed is taken as late or stale, and the estimate ends it.
        AuroraStateCache machine = new AuroraStateCache();
        machine.evaluate(AlertLevel.MODERATE);
        AuroraOrchestrator withMachine = orchestratorOver(machine);
        when(noaaClient.fetchAll()).thenReturn(snapshot(List.of(reading("2027-01-14T18:00", 5.67)),
                List.of(block("2027-01-14T18:00", 5.67), block("2027-01-14T21:00", 4.67),
                        block("2027-01-15T00:00", 3.67), block("2027-01-15T03:00", 3.00)),
                12.0));

        AuroraPollOutcome at0059 = withMachine.runNightPoll(TONIGHT, utc("2027-01-15T00:59"));
        assertThat(at0059.held()).isTrue();
        assertThat(machine.isActive()).isTrue();

        AuroraPollOutcome at0100 = withMachine.runNightPoll(TONIGHT, utc("2027-01-15T01:00"));
        assertThat(at0100.action()).isEqualTo(AuroraStateCache.Action.CLEAR);
        assertThat(machine.isActive()).isFalse();
    }

    @Test
    @DisplayName("a hold the night leaves pending is ended by the first daylight poll, which reads nothing")
    void aHoldPendingAtDawn_isEndedByTheFirstDaylightPoll() {
        // A real state machine, ACTIVE at MODERATE. At 06:25 the quiet 03:00-06:00 estimate is held,
        // its reading due. Dawn is 06:30; after it no poll acts on the Kp for now, so the reading
        // could decide nothing, and no other poll would end the alert before the next dusk. The first
        // daylight poll makes the CLEAR the night deferred, as its one evaluation, without reading NOAA.
        when(noaaClient.fetchAll()).thenReturn(snapshot(List.of(reading("2027-01-15T00:00", 5.33)),
                List.of(block("2027-01-15T00:00", 5.33), block("2027-01-15T03:00", 2.67),
                        block("2027-01-15T06:00", 2.33)),
                5.0));
        AuroraStateCache machine = new AuroraStateCache();
        machine.evaluate(AlertLevel.MODERATE);
        AuroraOrchestrator withMachine = orchestratorOver(machine);
        TonightWindow tonight = new TonightWindow(utc("2027-01-14T17:30"), utc("2027-01-15T06:30"));
        TonightWindow nextNight = new TonightWindow(utc("2027-01-15T17:30"), utc("2027-01-16T06:30"));

        AuroraPollOutcome atNight = withMachine.runNightPoll(tonight, utc("2027-01-15T06:25"));
        AuroraPollOutcome atDawn = withMachine.runForecastLookahead(nextNight, utc("2027-01-15T06:35"));

        assertThat(atNight).isEqualTo(
                AuroraPollOutcome.held(AlertLevel.QUIET, TriggerType.FORECAST_LOOKAHEAD));
        assertThat(atDawn).isEqualTo(new AuroraPollOutcome(false, AlertLevel.QUIET,
                AuroraStateCache.Action.CLEAR, TriggerType.FORECAST_LOOKAHEAD));
        assertThat(machine.isActive()).isFalse();
        // The only NOAA read is the night poll's snapshot: the settle reads nothing.
        verify(noaaClient).fetchAll();
        verifyNoMoreInteractions(noaaClient);

        // Settled once: the next daylight poll reads tonight's forecast as usual.
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(block("2027-01-15T21:00", 2.33)));
        withMachine.runForecastLookahead(nextNight, utc("2027-01-15T06:40"));
        verify(noaaClient).fetchKpForecast();
    }

    @Test
    @DisplayName("a pending hold over a machine an admin reset settles to NONE, clearing nothing")
    void aHoldPendingOverAReset_settlesToNone() {
        // The hold is the orchestrator's, not the state machine's, so an admin reset between the
        // hold and dawn does not drop it. The settle then finds the machine IDLE and NONE is all it
        // reports — though it still spends that poll's one evaluation (a named follow-up).
        when(noaaClient.fetchAll()).thenReturn(snapshot(List.of(reading("2027-01-15T00:00", 5.33)),
                List.of(block("2027-01-15T00:00", 5.33), block("2027-01-15T03:00", 2.67),
                        block("2027-01-15T06:00", 2.33)),
                5.0));
        AuroraStateCache machine = new AuroraStateCache();
        machine.evaluate(AlertLevel.MODERATE);
        AuroraOrchestrator withMachine = orchestratorOver(machine);
        TonightWindow tonight = new TonightWindow(utc("2027-01-14T17:30"), utc("2027-01-15T06:30"));

        assertThat(withMachine.runNightPoll(tonight, utc("2027-01-15T06:25")).held()).isTrue();
        machine.reset();
        AuroraPollOutcome atDawn = withMachine.runForecastLookahead(
                new TonightWindow(utc("2027-01-15T17:30"), utc("2027-01-16T06:30")), utc("2027-01-15T06:35"));

        assertThat(atDawn).isEqualTo(new AuroraPollOutcome(false, AlertLevel.QUIET,
                AuroraStateCache.Action.NONE, TriggerType.FORECAST_LOOKAHEAD));
        assertThat(machine.isActive()).isFalse();
    }

    @Test
    @DisplayName("a night poll that cannot read NOAA leaves a pending hold pending")
    void aNightReadThatThrows_keepsThePendingHold() {
        // A real state machine, ACTIVE at MODERATE. The 06:20 poll holds; the 06:25 poll's NOAA read
        // throws, so it decides nothing — the hold stays pending, and the first daylight poll ends it.
        when(noaaClient.fetchAll())
                .thenReturn(snapshot(List.of(reading("2027-01-15T00:00", 5.33)),
                        List.of(block("2027-01-15T00:00", 5.33), block("2027-01-15T03:00", 2.67),
                                block("2027-01-15T06:00", 2.33)),
                        5.0))
                .thenThrow(new RuntimeException("unexpected"));
        AuroraStateCache machine = new AuroraStateCache();
        machine.evaluate(AlertLevel.MODERATE);
        AuroraOrchestrator withMachine = orchestratorOver(machine);
        TonightWindow tonight = new TonightWindow(utc("2027-01-14T17:30"), utc("2027-01-15T06:30"));

        assertThat(withMachine.runNightPoll(tonight, utc("2027-01-15T06:20")).held()).isTrue();
        assertThat(withMachine.runNightPoll(tonight, utc("2027-01-15T06:25")))
                .isEqualTo(AuroraPollOutcome.noaaReadFailed(true));
        AuroraPollOutcome atDawn = withMachine.runForecastLookahead(
                new TonightWindow(utc("2027-01-15T17:30"), utc("2027-01-16T06:30")), utc("2027-01-15T06:35"));

        assertThat(atDawn.action()).isEqualTo(AuroraStateCache.Action.CLEAR);
        assertThat(machine.isActive()).isFalse();
    }

    @Test
    @DisplayName("a hold that a later night poll settles leaves the daylight poll nothing to end")
    void aHoldSettledBeforeDawn_leavesTheDaylightPollItsOwnWork() {
        // A real state machine, ACTIVE at MODERATE. At 00:05 the quiet estimate is held; at 00:20
        // 21:00-24:00's reading lands at Kp 5.33 and the alert stands. By morning nothing is pending,
        // so the daylight poll reads tonight's forecast as usual — and, being daylight, ends nothing.
        List<KpForecast> blocks = List.of(block("2027-01-14T18:00", 5.67),
                block("2027-01-14T21:00", 4.67), block("2027-01-15T00:00", 3.67),
                block("2027-01-15T03:00", 3.00));
        when(noaaClient.fetchAll()).thenReturn(
                snapshot(List.of(reading("2027-01-14T18:00", 5.67)), blocks, 12.0),
                snapshot(List.of(reading("2027-01-14T18:00", 5.67), reading("2027-01-14T21:00", 5.33)),
                        blocks, 12.0));
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(block("2027-01-15T21:00", 2.33)));
        AuroraStateCache machine = new AuroraStateCache();
        machine.evaluate(AlertLevel.MODERATE);
        AuroraOrchestrator withMachine = orchestratorOver(machine);

        assertThat(withMachine.runNightPoll(TONIGHT, utc("2027-01-15T00:05")).held()).isTrue();
        assertThat(withMachine.runNightPoll(TONIGHT, utc("2027-01-15T00:20")).action())
                .isEqualTo(AuroraStateCache.Action.SUPPRESS);
        AuroraPollOutcome morning = withMachine.runForecastLookahead(
                new TonightWindow(utc("2027-01-15T17:30"), utc("2027-01-16T07:00")), utc("2027-01-15T08:00"));

        assertThat(morning.action()).isEqualTo(AuroraStateCache.Action.NONE);
        assertThat(machine.isActive()).isTrue();
        verify(noaaClient).fetchKpForecast();
    }

    @Test
    @DisplayName("a night poll that CLEARs scores nothing")
    void runNightPoll_clear_scoresNothing() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-15T00:00", 2.00)),
                List.of(block("2027-01-15T00:00", 2.00), block("2027-01-15T03:00", 2.33),
                        block("2027-01-15T06:00", 2.00)),
                3.0);
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.evaluate(AlertLevel.QUIET))
                .thenReturn(evaluation(AuroraStateCache.Action.CLEAR, null));

        AuroraPollOutcome outcome = orchestrator.runNightPoll(TONIGHT, utc("2027-01-15T04:00"));

        assertThat(outcome.action()).isEqualTo(AuroraStateCache.Action.CLEAR);
        verifyNoInteractions(locationRepository, weatherTriage, evaluationService);
    }

    @Test
    @DisplayName("a NOTIFY gives overcast-rejected locations 1★ without asking Claude")
    void runNightPoll_notifyAllOvercast_cachesOneStarWithoutClaude() {
        when(noaaClient.fetchAll()).thenReturn(afterTheStorm(35.0));
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate()))
                .thenReturn(List.of(kielder));
        when(weatherTriage.triage(List.of(kielder), REALTIME_2200)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(), List.of(kielder), Map.of(kielder, 95)));

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T22:00"));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastScore>> scores = ArgumentCaptor.forClass(List.class);
        verify(stateCache).updateScores(scores.capture());
        assertThat(scores.getValue()).singleElement().satisfies(score -> {
            assertThat(score.location()).isSameAs(kielder);
            assertThat(score.stars()).isEqualTo(1);
            assertThat(score.cloudPercent()).isEqualTo(95);
        });
        verify(stateCache).updateLocationCounts(1, 0);
        verifyNoInteractions(evaluationService);
    }

    @Test
    @DisplayName("a NOTIFY caches no score at all for an unsampled location — not a measured 1★")
    void runNightPoll_notifyUnsampled_cachesNoScoreForIt() {
        when(noaaClient.fetchAll()).thenReturn(afterTheStorm(35.0));
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate()))
                .thenReturn(List.of(kielder));
        when(weatherTriage.triage(List.of(kielder), REALTIME_2200)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(), List.of(), Map.of(), List.of(kielder)));

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T22:00"));

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastScore>> scores = ArgumentCaptor.forClass(List.class);
        verify(stateCache).updateScores(scores.capture());
        assertThat(scores.getValue()).isEmpty();
        verifyNoInteractions(evaluationService);
    }

    @Test
    @DisplayName("a failed Claude call still caches the overcast 1★ scores and the NOTIFY stands")
    void runNightPoll_claudeErrored_cachesOnlyTheRejected() {
        LocationEntity cloudy = LocationEntity.builder()
                .id(2L).name("Cloudy").lat(55.0).lon(-2.0).bortleClass(3).build();
        when(noaaClient.fetchAll()).thenReturn(afterTheStorm(35.0));
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate()))
                .thenReturn(List.of(kielder, cloudy));
        when(weatherTriage.triage(List.of(kielder, cloudy), REALTIME_2200))
                .thenReturn(new WeatherTriageService.TriageResult(
                        List.of(kielder), List.of(cloudy), Map.of(kielder, 10, cloudy, 100)));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.evaluateNow(any(EvaluationTask.Aurora.class),
                eq(BatchTriggerSource.SCHEDULED)))
                .thenReturn(new EvaluationResult.Errored("anthropic_529", "overloaded"));

        AuroraPollOutcome outcome = orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T22:00"));

        assertThat(outcome.action()).isEqualTo(AuroraStateCache.Action.NOTIFY);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastScore>> scores = ArgumentCaptor.forClass(List.class);
        verify(stateCache).updateScores(scores.capture());
        assertThat(scores.getValue()).singleElement()
                .satisfies(score -> assertThat(score.location()).isSameAs(cloudy));
    }

    @Test
    @DisplayName("no Bortle-eligible locations: the NOTIFY caches an empty score list and asks nobody")
    void runNightPoll_noCandidates_cachesEmptyScores() {
        when(noaaClient.fetchAll()).thenReturn(afterTheStorm(35.0));
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate()))
                .thenReturn(List.of());

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T22:00"));

        verify(stateCache).updateScores(List.of());
        verifyNoInteractions(weatherTriage, evaluationService);
    }

    @Test
    @DisplayName("a NOAA read that throws skips the night poll and leaves the state machine alone")
    void runNightPoll_snapshotReadThrows_derivesNothing() {
        // The client fails open, so an outage never reaches here as an exception; this is the guard
        // against the unexpected.
        when(noaaClient.fetchAll()).thenThrow(new RuntimeException("unexpected"));

        AuroraPollOutcome outcome = orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T22:00"));

        assertThat(outcome).isEqualTo(AuroraPollOutcome.noaaReadFailed(true));
        verifyNoInteractions(stateCache);
        verify(noaaClient, never()).fetchKpForecast();
    }

    // -------------------------------------------------------------------------
    // runForecastLookahead — the daylight poll
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("daylight: nothing tonight reaches MODERATE, so NOAA is read no further and nothing is evaluated")
    void runForecastLookahead_belowThreshold_consultsNothing() {
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(
                block("2027-01-14T18:00", 4.67), block("2027-01-15T00:00", 3.33)));

        AuroraPollOutcome outcome =
                orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(false, AlertLevel.MINOR,
                AuroraStateCache.Action.NONE, TriggerType.FORECAST_LOOKAHEAD));
        verifyNoInteractions(stateCache);
        verify(noaaClient, never()).fetchAll();
    }

    @Test
    @DisplayName("daylight: Kp 5.67 tonight fetches the snapshot, then NOTIFIES and scores for planning")
    void runForecastLookahead_moderateTonight_fetchesThenNotifiesAndScores() {
        SpaceWeatherData scoringData = peakInTheSmallHours(3.0);
        when(noaaClient.fetchKpForecast()).thenReturn(scoringData.kpForecast());
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(true);
        when(noaaClient.fetchAll()).thenReturn(scoringData);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        scoringReturns(properties.getBortleThreshold().getModerate(), AlertLevel.MODERATE, DAYLIGHT);

        AuroraPollOutcome outcome =
                orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(false, AlertLevel.MODERATE,
                AuroraStateCache.Action.NOTIFY, TriggerType.FORECAST_LOOKAHEAD));
        InOrder order = inOrder(noaaClient, stateCache);
        order.verify(stateCache).wouldNotify(AlertLevel.MODERATE);
        order.verify(noaaClient).fetchAll();
        order.verify(stateCache).evaluate(AlertLevel.MODERATE);
        verify(noaaClient).fetchAll();
        verify(stateCache).updateTrigger(TriggerType.FORECAST_LOOKAHEAD, 5.67);
        EvaluationTask.Aurora task = theClaudeTask();
        assertThat(task.triggerType()).isEqualTo(TriggerType.FORECAST_LOOKAHEAD);
        assertThat(task.tonightWindow()).isEqualTo(TONIGHT);
        assertThat(task.spaceWeather()).isSameAs(scoringData);
        assertThat(task.viableLocations()).containsExactly(kielder);
    }

    @Test
    @DisplayName("daylight: a snapshot fetch that throws before a NOTIFY leaves the state machine alone")
    void runForecastLookahead_snapshotFetchThrows_leavesTheStateMachineAlone() {
        // It used to evaluate first: a NOTIFY moved the machine to ACTIVE, and had the fetch then
        // thrown, nothing would be scored and every later poll would SUPPRESS.
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(block("2027-01-14T21:00", 5.33)));
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(true);
        when(noaaClient.fetchAll()).thenThrow(new RuntimeException("unexpected"));

        AuroraPollOutcome outcome =
                orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        assertThat(outcome).isEqualTo(AuroraPollOutcome.noaaReadFailed(false));
        verify(stateCache).wouldNotify(AlertLevel.MODERATE);
        verifyNoMoreInteractions(stateCache);
        verify(noaaClient).fetchAll();
        verifyNoInteractions(locationRepository, evaluationService);
    }

    @Test
    @DisplayName("daylight: a snapshot fetch that throws after a NOTIFY the check missed leaves it unscored")
    void runForecastLookahead_fetchAfterAMissedNotifyThrows_leavesTheAlertUnscored() {
        // Reachable only if an admin reset or simulation lands between the check and the evaluation,
        // and a fail-open client still throws. The state has moved, so the poll reports the NOTIFY,
        // scores nothing, and the alert stays unscored until it escalates or clears.
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(block("2027-01-14T21:00", 5.33)));
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        when(noaaClient.fetchAll()).thenThrow(new RuntimeException("unexpected"));

        AuroraPollOutcome outcome =
                orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(false, AlertLevel.MODERATE,
                AuroraStateCache.Action.NOTIFY, TriggerType.FORECAST_LOOKAHEAD));
        verify(stateCache).wouldNotify(AlertLevel.MODERATE);
        verify(stateCache).evaluate(AlertLevel.MODERATE);
        verify(stateCache).realAlertView(); // the unscored alert is saved still
        verifyNoMoreInteractions(stateCache);
        verifyNoInteractions(locationRepository, weatherTriage, evaluationService);
    }

    @Test
    @DisplayName("daylight: an alert already active at this level is SUPPRESSED without fetching or re-scoring")
    void runForecastLookahead_alreadyActive_suppressesWithoutFetchingOrScoring() {
        // A SUPPRESS needs no snapshot, and fetching one may download the ~900 KB OVATION grid.
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(block("2027-01-14T21:00", 5.33)));
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.SUPPRESS, AlertLevel.MODERATE));

        AuroraPollOutcome outcome =
                orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        assertThat(outcome.action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        verify(noaaClient, never()).fetchAll();
        verify(stateCache, never()).updateTrigger(any(), anyDouble());
        verifyNoInteractions(locationRepository, evaluationService);
    }

    @Test
    @DisplayName("daylight: a NOTIFY the check did not foresee still fetches its snapshot and scores")
    void runForecastLookahead_notifyTheCheckMissed_stillScores() {
        // Only a write outside the polling cycle (the admin reset or simulate endpoints) can move the
        // state between the check and the evaluation. The scoring must not go without its data.
        SpaceWeatherData scoringData = peakInTheSmallHours(3.0);
        when(noaaClient.fetchKpForecast()).thenReturn(scoringData.kpForecast());
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        when(noaaClient.fetchAll()).thenReturn(scoringData);
        scoringReturns(properties.getBortleThreshold().getModerate(), AlertLevel.MODERATE, DAYLIGHT);

        orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        InOrder order = inOrder(noaaClient, stateCache);
        order.verify(stateCache).evaluate(AlertLevel.MODERATE);
        order.verify(noaaClient).fetchAll();
        assertThat(theClaudeTask().spaceWeather()).isSameAs(scoringData);
    }

    @Test
    @DisplayName("daylight: a Kp 7 block running now but over by dusk raises nothing")
    void runForecastLookahead_stormOverBeforeDusk_raisesNothing() {
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(
                block("2027-01-14T12:00", 7.00), block("2027-01-14T18:00", 3.00)));

        AuroraPollOutcome outcome =
                orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T13:00"));

        assertThat(outcome.level()).isEqualTo(AlertLevel.QUIET);
        assertThat(outcome.action()).isEqualTo(AuroraStateCache.Action.NONE);
        verifyNoInteractions(stateCache);
    }

    @Test
    @DisplayName("daylight: Kp 8 tonight is STRONG and draws on the STRONG Bortle roster")
    void runForecastLookahead_kp8Tonight_notifiesStrong() {
        SpaceWeatherData scoringData = snapshot(List.of(reading("2027-01-14T09:00", 2.00)),
                List.of(block("2027-01-15T00:00", 8.00)), 0.0);
        when(noaaClient.fetchKpForecast()).thenReturn(scoringData.kpForecast());
        when(stateCache.wouldNotify(AlertLevel.STRONG)).thenReturn(true);
        when(noaaClient.fetchAll()).thenReturn(scoringData);
        when(stateCache.evaluate(AlertLevel.STRONG))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.STRONG));
        scoringReturns(properties.getBortleThreshold().getStrong(), AlertLevel.STRONG, DAYLIGHT);

        AuroraPollOutcome outcome =
                orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        assertThat(outcome.level()).isEqualTo(AlertLevel.STRONG);
        assertThat(theClaudeTask().alertLevel()).isEqualTo(AlertLevel.STRONG);
    }

    @Test
    @DisplayName("daylight: a lowered Kp threshold makes Kp 4.67 MODERATE, the same as after dark")
    void runForecastLookahead_loweredThreshold_mapsLikeTheNightPoll() {
        // The lookahead used to map through a fixed Kp 5 while the real-time path used the setting,
        // so at 4.5 the lookahead evaluated MINOR — a CLEAR — where the real-time path evaluated
        // MODERATE: the same flap, reversed.
        properties.getTriggers().setKpThreshold(4.5);
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(block("2027-01-14T21:00", 4.67)));
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.SUPPRESS, AlertLevel.MODERATE));

        orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        verify(stateCache).wouldNotify(AlertLevel.MODERATE);
        verify(stateCache).evaluate(AlertLevel.MODERATE);
        verifyNoMoreInteractions(stateCache);
    }

    @Test
    @DisplayName("daylight: a forecast read that throws skips the poll")
    void runForecastLookahead_forecastReadThrows_derivesNothing() {
        when(noaaClient.fetchKpForecast()).thenThrow(new RuntimeException("unexpected"));

        AuroraPollOutcome outcome =
                orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        assertThat(outcome).isEqualTo(AuroraPollOutcome.noaaReadFailed(false));
        verifyNoInteractions(stateCache);
    }

    // -------------------------------------------------------------------------
    // deriveAlertLevel — the aurora batch job's rule (fixed horizon, orchestrator's clock)
    // -------------------------------------------------------------------------

    @ParameterizedTest(name = "Kp={0} → {1}")
    @CsvSource({
            "2.0,  QUIET",
            "3.9,  QUIET",
            "4.0,  MINOR",
            "4.9,  MINOR",
            "5.0,  MODERATE",
            "6.9,  MODERATE",
            "7.0,  STRONG",
            "9.0,  STRONG",
    })
    @DisplayName("deriveAlertLevel maps the latest reading to a level (OVATION 0, no forecast)")
    void deriveAlertLevel_kpMappings(double kp, AlertLevel expected) {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", kp)), List.of(), 0.0);
        assertThat(orchestrator.deriveAlertLevel(data)).isEqualTo(expected);
    }

    @ParameterizedTest(name = "OVATION {0}% with Kp 3 → {1}")
    @CsvSource({
            "19.9, QUIET",
            "20.0, MODERATE",
            "25.0, MODERATE",
    })
    @DisplayName("deriveAlertLevel raises quiet Kp to MODERATE from the OVATION threshold")
    void deriveAlertLevel_ovationThreshold(double ovation, AlertLevel expected) {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 3.0)), List.of(), ovation);
        assertThat(orchestrator.deriveAlertLevel(data)).isEqualTo(expected);
    }

    @Test
    @DisplayName("deriveAlertLevel counts a forecast block starting within six hours of its clock")
    void deriveAlertLevel_forecastWithinHorizon_counts() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 2.0)),
                List.of(block("2027-01-15T03:00", 7.5)), 0.0);   // starts 5 h after 22:00
        assertThat(orchestrator.deriveAlertLevel(data)).isEqualTo(AlertLevel.STRONG);
    }

    @Test
    @DisplayName("deriveAlertLevel ignores a forecast block starting beyond six hours of its clock")
    void deriveAlertLevel_forecastBeyondHorizon_ignored() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 2.0)),
                List.of(block("2027-01-15T06:00", 8.0)), 0.0);   // starts 8 h after 22:00
        assertThat(orchestrator.deriveAlertLevel(data)).isEqualTo(AlertLevel.QUIET);
    }

    @Test
    @DisplayName("deriveAlertLevel counts a block ending exactly at its clock, and one starting exactly six hours on")
    void deriveAlertLevel_horizonEdges_areInclusive() {
        AuroraOrchestrator at2100 = orchestratorWithClockAt(Instant.parse("2027-01-14T21:00:00Z"));
        SpaceWeatherData endingNow = snapshot(List.of(reading("2027-01-14T15:00", 2.0)),
                List.of(block("2027-01-14T18:00", 7.33)), 0.0);   // ends exactly at 21:00
        SpaceWeatherData startingAtCutoff = snapshot(List.of(reading("2027-01-14T15:00", 2.0)),
                List.of(block("2027-01-15T03:00", 7.33)), 0.0);   // starts exactly at 03:00

        assertThat(at2100.deriveAlertLevel(endingNow)).isEqualTo(AlertLevel.STRONG);
        assertThat(at2100.deriveAlertLevel(startingAtCutoff)).isEqualTo(AlertLevel.STRONG);
    }

    @Test
    @DisplayName("deriveAlertLevel uses the configured Kp threshold, like both polling paths")
    void deriveAlertLevel_loweredThreshold_mapsKp467ToModerate() {
        properties.getTriggers().setKpThreshold(4.5);
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 4.67)), List.of(), 0.0);
        assertThat(orchestrator.deriveAlertLevel(data)).isEqualTo(AlertLevel.MODERATE);
    }

    @Test
    @DisplayName("deriveAlertLevel returns QUIET with no readings, no forecast and no OVATION")
    void deriveAlertLevel_noData_returnsQuiet() {
        SpaceWeatherData data = new SpaceWeatherData(List.of(), List.of(), null, List.of(), List.of());
        assertThat(orchestrator.deriveAlertLevel(data)).isEqualTo(AlertLevel.QUIET);
    }

    // -------------------------------------------------------------------------
    // The standing alert's snapshot — saved at NOTIFY, confirmed, held, cleared, restored
    // -------------------------------------------------------------------------

    private static final LocalDate NIGHT = LocalDate.of(2027, 1, 14);

    private AuroraStateCache.RealAlertView aView() {
        return new AuroraStateCache.RealAlertView(AlertLevel.MODERATE, Instant.parse("2027-01-14T19:30:00Z"),
                TriggerType.FORECAST_LOOKAHEAD, 5.67, 1, 1,
                List.of(new AuroraForecastScore(kielder, 4, AlertLevel.MODERATE, 10, "s", "d")));
    }

    @Test
    @DisplayName("a night NOTIFY saves the standing alert for tonight's night, after scoring")
    void runNightPoll_notify_savesTheAlert() {
        when(noaaClient.fetchAll()).thenReturn(peakInTheSmallHours(3.0));
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        scoringReturns(properties.getBortleThreshold().getModerate(), AlertLevel.MODERATE, FORECAST_1745);
        when(stateCache.realAlertView()).thenReturn(Optional.of(aView()));

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T17:45"));

        InOrder order = inOrder(stateCache, snapshotStore);
        order.verify(stateCache).updateScores(any());
        order.verify(snapshotStore).save(aView(), NIGHT);
    }

    @Test
    @DisplayName("a night NOTIFY whose scoring throws still saves the alert, which is ACTIVE in memory")
    void runNightPoll_notifyScoringThrows_stillSaves() {
        when(noaaClient.fetchAll()).thenReturn(peakInTheSmallHours(3.0));
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate())).thenReturn(List.of(kielder));
        when(weatherTriage.triage(List.of(kielder), FORECAST_1745)).thenThrow(new IllegalStateException("triage down"));
        when(stateCache.realAlertView()).thenReturn(Optional.of(aView()));

        assertThatThrownBy(() -> orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T17:45")))
                .isInstanceOf(IllegalStateException.class);

        verify(snapshotStore).save(aView(), NIGHT);
    }

    @Test
    @DisplayName("a NOTIFY that lands while a simulation runs saves nothing: there is no real alert to save")
    void runNightPoll_notifyDuringSimulation_savesNothing() {
        when(noaaClient.fetchAll()).thenReturn(afterTheStorm(35.0));
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate())).thenReturn(List.of());
        when(stateCache.realAlertView()).thenReturn(Optional.empty());

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T22:00"));

        verify(snapshotStore, never()).save(any(), any());
    }

    @Test
    @DisplayName("a night SUPPRESS confirms the night and touches the cache only through the supplier")
    void runNightPoll_suppress_confirmsTheNight() {
        when(noaaClient.fetchAll()).thenReturn(afterTheStorm(35.0));
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.SUPPRESS, AlertLevel.MODERATE));

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T22:00"));

        // The refresh before dark reads the standing alert once, after the confirm; here there is none.
        verifyConfirmSuppliesTheCachesAlert(1);
        verify(snapshotStore, never()).save(any(), any());
    }

    /**
     * The orchestrator handed {@code confirm} a supplier that reads the state machine's real alert, and
     * did not evaluate it itself: a wrong callback would break the repair of a missing snapshot.
     */
    private void verifyConfirmSuppliesTheCachesAlert(int readsByTheRefresh) {
        @SuppressWarnings("unchecked")
        ArgumentCaptor<Supplier<Optional<AuroraStateCache.RealAlertView>>> supplier =
                ArgumentCaptor.forClass(Supplier.class);
        verify(snapshotStore).confirm(eq(NIGHT), supplier.capture());
        verify(stateCache, times(readsByTheRefresh)).realAlertView();

        Optional<AuroraStateCache.RealAlertView> standing = Optional.of(aView());
        when(stateCache.realAlertView()).thenReturn(standing);

        assertThat(supplier.getValue().get()).isSameAs(standing);
    }

    @Test
    @DisplayName("a night poll that holds the alert records the hold")
    void runNightPoll_hold_recordsTheHold() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-14T18:00", 5.67)),
                List.of(block("2027-01-14T18:00", 5.67), block("2027-01-14T21:00", 4.67),
                        block("2027-01-15T00:00", 3.67), block("2027-01-15T03:00", 3.00)),
                12.0);
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.wouldClear(AlertLevel.MINOR)).thenReturn(true);

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-15T00:05"));

        verify(snapshotStore).hold(AlertLevel.MINOR, TriggerType.REALTIME);
    }

    @Test
    @DisplayName("a night CLEAR deletes the snapshot")
    void runNightPoll_clear_clearsTheSnapshot() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-15T00:00", 2.00)),
                List.of(block("2027-01-15T00:00", 2.00), block("2027-01-15T03:00", 2.33),
                        block("2027-01-15T06:00", 2.00)),
                3.0);
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.evaluate(AlertLevel.QUIET))
                .thenReturn(evaluation(AuroraStateCache.Action.CLEAR, null));

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-15T04:00"));

        verify(snapshotStore).clear();
    }

    @Test
    @DisplayName("a night poll that evaluates NONE touches the snapshot not at all")
    void runNightPoll_none_leavesTheSnapshotAlone() {
        SpaceWeatherData data = snapshot(List.of(reading("2027-01-15T00:00", 2.00)),
                List.of(block("2027-01-15T00:00", 2.00), block("2027-01-15T03:00", 2.33),
                        block("2027-01-15T06:00", 2.00)),
                3.0);
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.evaluate(AlertLevel.QUIET))
                .thenReturn(evaluation(AuroraStateCache.Action.NONE, null));

        orchestrator.runNightPoll(TONIGHT, utc("2027-01-15T04:00"));

        verifyNoInteractions(snapshotStore);
    }

    @Test
    @DisplayName("daylight: a NOTIFY saves the standing alert after scoring")
    void runForecastLookahead_notify_savesTheAlert() {
        SpaceWeatherData scoringData = peakInTheSmallHours(3.0);
        when(noaaClient.fetchKpForecast()).thenReturn(scoringData.kpForecast());
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(true);
        when(noaaClient.fetchAll()).thenReturn(scoringData);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        scoringReturns(properties.getBortleThreshold().getModerate(), AlertLevel.MODERATE, DAYLIGHT);
        when(stateCache.realAlertView()).thenReturn(Optional.of(aView()));

        orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        verify(snapshotStore).save(aView(), NIGHT);
    }

    @Test
    @DisplayName("daylight: a NOTIFY whose scoring throws still saves the alert")
    void runForecastLookahead_notifyScoringThrows_stillSaves() {
        SpaceWeatherData scoringData = peakInTheSmallHours(3.0);
        when(noaaClient.fetchKpForecast()).thenReturn(scoringData.kpForecast());
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(true);
        when(noaaClient.fetchAll()).thenReturn(scoringData);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate())).thenThrow(new IllegalStateException("db"));
        when(stateCache.realAlertView()).thenReturn(Optional.of(aView()));

        assertThatThrownBy(() -> orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00")))
                .isInstanceOf(IllegalStateException.class);

        verify(snapshotStore).save(aView(), NIGHT);
    }

    @Test
    @DisplayName("daylight: a NOTIFY left unscored by a failed NOAA fetch still saves the (unscored) alert")
    void runForecastLookahead_notifyUnscored_stillSaves() {
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(block("2027-01-14T21:00", 5.33)));
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.NOTIFY, AlertLevel.MODERATE));
        when(noaaClient.fetchAll()).thenThrow(new RuntimeException("unexpected"));
        when(stateCache.realAlertView()).thenReturn(Optional.of(aView()));

        orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        verify(snapshotStore).save(aView(), NIGHT);
    }

    @Test
    @DisplayName("daylight: a SUPPRESS confirms the night")
    void runForecastLookahead_suppress_confirmsTheNight() {
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(block("2027-01-14T21:00", 5.33)));
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE))
                .thenReturn(evaluation(AuroraStateCache.Action.SUPPRESS, AlertLevel.MODERATE));

        orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-14T12:00"));

        verifyConfirmSuppliesTheCachesAlert(0);
        verify(snapshotStore, never()).save(any(), any());
    }

    @Test
    @DisplayName("the deferred-hold CLEAR at dawn deletes the snapshot")
    void runForecastLookahead_deferredHoldClear_clearsTheSnapshot() {
        when(noaaClient.fetchAll()).thenReturn(snapshot(List.of(reading("2027-01-15T00:00", 5.33)),
                List.of(block("2027-01-15T00:00", 5.33), block("2027-01-15T03:00", 2.67),
                        block("2027-01-15T06:00", 2.33)),
                5.0));
        AuroraStateCache machine = new AuroraStateCache();
        machine.evaluate(AlertLevel.MODERATE);
        AuroraOrchestrator withMachine = orchestratorOver(machine);
        TonightWindow tonight = new TonightWindow(utc("2027-01-14T17:30"), utc("2027-01-15T06:30"));
        TonightWindow nextNight = new TonightWindow(utc("2027-01-15T17:30"), utc("2027-01-16T06:30"));

        withMachine.runNightPoll(tonight, utc("2027-01-15T06:25"));
        verify(snapshotStore).hold(AlertLevel.QUIET, TriggerType.FORECAST_LOOKAHEAD);
        verify(snapshotStore, never()).clear();

        withMachine.runForecastLookahead(nextNight, utc("2027-01-15T06:35"));

        verify(snapshotStore).clear();
    }

    private static AuroraAlertSnapshotStore.Snapshot snapshotOf(AuroraStateCache.RealAlertView view,
            LocalDate night, AlertLevel heldLevel, TriggerType heldTrigger) {
        return new AuroraAlertSnapshotStore.Snapshot(view, night, heldLevel, heldTrigger);
    }

    @Test
    @DisplayName("restoreOnce restores a snapshot of tonight's night, with its scores and trigger")
    void restoreOnce_tonightsNight_restores() {
        AuroraStateCache machine = new AuroraStateCache();
        when(snapshotStore.load()).thenReturn(Optional.of(snapshotOf(aView(), NIGHT, null, null)));

        orchestratorOver(machine).restoreOnce(TONIGHT);

        assertThat(machine.realAlertView()).contains(aView());
        verify(snapshotStore, never()).clear();
    }

    @Test
    @DisplayName("restoreOnce restores a snapshot of last night: a daytime alert is not re-evaluated until dusk")
    void restoreOnce_lastNight_restores() {
        AuroraStateCache machine = new AuroraStateCache();
        when(snapshotStore.load())
                .thenReturn(Optional.of(snapshotOf(aView(), NIGHT.minusDays(1), null, null)));

        orchestratorOver(machine).restoreOnce(TONIGHT);

        assertThat(machine.isActive()).isTrue();
    }

    @Test
    @DisplayName("restoreOnce discards and clears a snapshot two nights old")
    void restoreOnce_twoNightsOld_isDiscarded() {
        AuroraStateCache machine = new AuroraStateCache();
        when(snapshotStore.load())
                .thenReturn(Optional.of(snapshotOf(aView(), NIGHT.minusDays(2), null, null)));

        orchestratorOver(machine).restoreOnce(TONIGHT);

        assertThat(machine.isActive()).isFalse();
        verify(snapshotStore).clear();
    }

    @Test
    @DisplayName("restoreOnce does nothing when there is no snapshot")
    void restoreOnce_noSnapshot_doesNothing() {
        AuroraStateCache machine = new AuroraStateCache();
        when(snapshotStore.load()).thenReturn(Optional.empty());

        orchestratorOver(machine).restoreOnce(TONIGHT);

        assertThat(machine.isActive()).isFalse();
        verify(snapshotStore, never()).clear();
    }

    @Test
    @DisplayName("restoreOnce reads the snapshot once per JVM, not once per cycle")
    void restoreOnce_runsOnce() {
        AuroraStateCache machine = new AuroraStateCache();
        when(snapshotStore.load()).thenReturn(Optional.empty());
        AuroraOrchestrator withMachine = orchestratorOver(machine);

        withMachine.restoreOnce(TONIGHT);
        withMachine.restoreOnce(TONIGHT);

        verify(snapshotStore, times(1)).load();
    }

    @Test
    @DisplayName("restoreOnce leaves a running simulation alone, and re-arms no hold")
    void restoreOnce_simulationRunning_restoresNothing() {
        AuroraStateCache machine = new AuroraStateCache();
        machine.activateSimulation(AlertLevel.STRONG, new AuroraStateCache.SimulatedNoaaData(7, 40, -10, "G3"));
        when(snapshotStore.load()).thenReturn(Optional.of(
                snapshotOf(aView(), NIGHT, AlertLevel.QUIET, TriggerType.REALTIME)));
        AuroraOrchestrator withMachine = orchestratorOver(machine);

        withMachine.restoreOnce(TONIGHT);

        assertThat(machine.getSimulatedData()).isNotNull();
        assertThat(machine.getCurrentLevel()).isEqualTo(AlertLevel.STRONG);
        // No hold was re-armed: the first daylight poll reads the forecast as usual.
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(block("2027-01-15T21:00", 2.33)));
        withMachine.runForecastLookahead(new TonightWindow(utc("2027-01-15T17:30"), utc("2027-01-16T06:30")),
                utc("2027-01-15T12:00"));
        verify(noaaClient).fetchKpForecast();
    }

    @Test
    @DisplayName("restoreOnce leaves an alert that is already ACTIVE as it is")
    void restoreOnce_alreadyActive_restoresNothing() {
        AuroraStateCache machine = new AuroraStateCache();
        machine.evaluate(AlertLevel.STRONG);
        when(snapshotStore.load()).thenReturn(Optional.of(snapshotOf(aView(), NIGHT, null, null)));

        orchestratorOver(machine).restoreOnce(TONIGHT);

        assertThat(machine.getCurrentLevel()).isEqualTo(AlertLevel.STRONG);
        assertThat(machine.getCachedScores()).isEmpty();
    }

    @Test
    @DisplayName("a restored hold re-arms pendingHold, so the first daylight poll makes the deferred CLEAR")
    void restoreOnce_withAHold_rearmsTheDeferredClear() {
        AuroraStateCache machine = new AuroraStateCache();
        when(snapshotStore.load()).thenReturn(Optional.of(
                snapshotOf(aView(), NIGHT, AlertLevel.QUIET, TriggerType.FORECAST_LOOKAHEAD)));
        AuroraOrchestrator withMachine = orchestratorOver(machine);
        TonightWindow nextNight = new TonightWindow(utc("2027-01-15T17:30"), utc("2027-01-16T06:30"));

        withMachine.restoreOnce(TONIGHT);
        AuroraPollOutcome atDawn = withMachine.runForecastLookahead(nextNight, utc("2027-01-15T06:35"));

        assertThat(atDawn).isEqualTo(new AuroraPollOutcome(false, AlertLevel.QUIET,
                AuroraStateCache.Action.CLEAR, TriggerType.FORECAST_LOOKAHEAD));
        assertThat(machine.isActive()).isFalse();
        verify(snapshotStore).clear();
        verifyNoInteractions(noaaClient);
    }

    // -------------------------------------------------------------------------
    // Fixtures
    // -------------------------------------------------------------------------

    private AuroraOrchestrator orchestratorWithClockAt(Instant instant) {
        return new AuroraOrchestrator(noaaClient, weatherTriage, stateCache, locationRepository,
                properties, evaluationService, modelSelectionService, snapshotStore,
                new AuroraNightWindows(new SolarService()), Clock.fixed(instant, UTC));
    }

    /** An orchestrator over a real state machine, for the tests whose subject is what it is left in. */
    private AuroraOrchestrator orchestratorOver(AuroraStateCache machine) {
        return new AuroraOrchestrator(noaaClient, weatherTriage, machine, locationRepository,
                properties, evaluationService, modelSelectionService, snapshotStore,
                new AuroraNightWindows(new SolarService()), Clock.fixed(BATCH_NOW, UTC));
    }

    private static TriagePeriod hoursFrom(String now, String end) {
        return TriagePeriod.fromNow(utc(now).toInstant(), utc(end).toInstant());
    }

    private static ZonedDateTime utc(String localDateTime) {
        return LocalDateTime.parse(localDateTime).atZone(UTC);
    }

    /** A 3-hour block of NOAA's Kp product, starting at {@code fromUtc}. */
    private static KpForecast block(String fromUtc, double kp) {
        ZonedDateTime from = utc(fromUtc);
        return new KpForecast(from, from.plusHours(3), kp);
    }

    /** A published Kp reading, stamped (as NOAA stamps it) with its block's start. */
    private static KpReading reading(String blockStartUtc, double kp) {
        return new KpReading(utc(blockStartUtc), kp);
    }

    private static SpaceWeatherData snapshot(List<KpReading> readings, List<KpForecast> blocks,
            double ovationPercent) {
        return new SpaceWeatherData(readings, blocks,
                new OvationReading(utc("2027-01-14T22:00"), ovationPercent, 55.0),
                List.of(), List.of());
    }

    /**
     * 22:00, after a storm: 15:00-18:00 read Kp 6 and is over, 18:00-21:00 read Kp 4 (published),
     * and nothing still to come tonight reaches 4.
     */
    private static SpaceWeatherData afterTheStorm(double ovationPercent) {
        return snapshot(
                List.of(reading("2027-01-14T15:00", 6.00), reading("2027-01-14T18:00", 4.00)),
                List.of(block("2027-01-14T15:00", 6.00), block("2027-01-14T18:00", 4.00),
                        block("2027-01-14T21:00", 3.67), block("2027-01-15T00:00", 3.33),
                        block("2027-01-15T03:00", 3.00), block("2027-01-15T06:00", 2.67)),
                ovationPercent);
    }

    /**
     * 17:45: Kp 5.67 is predicted for 03:00-06:00, inside tonight but ten hours away. Everything
     * nearer stays under Kp 4; 12:00-15:00 (Kp 2.67) is the last block completed and published.
     */
    private static SpaceWeatherData peakInTheSmallHours(double ovationPercent) {
        return snapshot(
                List.of(reading("2027-01-14T09:00", 2.33), reading("2027-01-14T12:00", 2.67)),
                List.of(block("2027-01-14T12:00", 2.67), block("2027-01-14T15:00", 3.00),
                        block("2027-01-14T18:00", 3.33), block("2027-01-14T21:00", 3.67),
                        block("2027-01-15T00:00", 4.33), block("2027-01-15T03:00", 5.67),
                        block("2027-01-15T06:00", 4.67)),
                ovationPercent);
    }

    /**
     * A random NOAA product: every 3-hour block from midnight on the 14th to midnight on the 16th,
     * mostly quiet with storms scattered through, a random latest reading and a random OVATION.
     */
    private static SpaceWeatherData randomProduct(Random random) {
        List<KpForecast> blocks = new ArrayList<>();
        ZonedDateTime from = utc("2027-01-14T00:00");
        for (int i = 0; i < 16; i++) {
            blocks.add(new KpForecast(from, from.plusHours(3), randomKp(random)));
            from = from.plusHours(3);
        }
        List<KpReading> readings = List.of(reading("2027-01-14T18:00", randomKp(random)));
        return snapshot(readings, blocks, random.nextInt(41));
    }

    /** Kp in thirds, 0 to 9, with about one block in three alert-worthy. */
    private static double randomKp(Random random) {
        return random.nextInt(3) == 0 ? (15 + random.nextInt(13)) / 3.0 : random.nextInt(15) / 3.0;
    }

    /**
     * Every seven minutes from 15:30 to 08:00, which lands off every block edge, plus every block
     * edge, dusk and dawn exactly.
     */
    private static List<ZonedDateTime> sweepInstants() {
        List<ZonedDateTime> instants = new ArrayList<>();
        for (ZonedDateTime t = utc("2027-01-14T15:30"); t.isBefore(utc("2027-01-15T08:00"));
                t = t.plusMinutes(7)) {
            instants.add(t);
        }
        for (ZonedDateTime edge = utc("2027-01-14T15:00"); !edge.isAfter(utc("2027-01-15T09:00"));
                edge = edge.plusHours(3)) {
            instants.add(edge);
        }
        instants.add(TONIGHT.dusk());
        instants.add(TONIGHT.dawn());
        return instants;
    }

    private static AuroraStateCache.Evaluation evaluation(AuroraStateCache.Action action,
            AlertLevel level) {
        return new AuroraStateCache.Evaluation(action, level, null);
    }

    /** Kielder is eligible, clear, and Claude scores it 4★ at {@code scoredAt}. */
    private void scoringReturns(int bortleThreshold, AlertLevel scoredAt, TriagePeriod hours) {
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(bortleThreshold))
                .thenReturn(List.of(kielder));
        when(weatherTriage.triage(List.of(kielder), hours)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(kielder), List.of(), Map.of(kielder, 10)));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.evaluateNow(any(EvaluationTask.Aurora.class),
                eq(BatchTriggerSource.SCHEDULED)))
                .thenReturn(new EvaluationResult.Scored(List.of(
                        new AuroraForecastScore(kielder, 4, scoredAt, 10, "Clear to the north", ""))));
    }

    /** The one synchronous Claude task this test's poll submitted. */
    private EvaluationTask.Aurora theClaudeTask() {
        ArgumentCaptor<EvaluationTask.Aurora> captor =
                ArgumentCaptor.forClass(EvaluationTask.Aurora.class);
        verify(evaluationService).evaluateNow(captor.capture(), eq(BatchTriggerSource.SCHEDULED));
        return captor.getValue();
    }
}
