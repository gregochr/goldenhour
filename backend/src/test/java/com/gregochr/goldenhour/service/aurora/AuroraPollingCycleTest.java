package com.gregochr.goldenhour.service.aurora;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AuroraAlertSnapshotEntity;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.repository.AuroraAlertSnapshotRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.batch.BatchTriggerSource;
import com.gregochr.goldenhour.service.evaluation.EvaluationResult;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.quality.Strictness;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.withSettings;

/**
 * Consecutive {@link AuroraPollingJob} polls driven through the REAL {@link AuroraOrchestrator}, the
 * REAL {@link AuroraStateCache} and the REAL solar-utils twilight for Durham.
 *
 * <p>{@code AuroraPollingJobTest} mocks the orchestrator and {@code AuroraOrchestratorTest} mocks the
 * state machine, so neither can see what one poll does to the next. That is where the flap lived.
 * A night poll used to evaluate the state machine twice: a forecast lookahead that kept 3-hour blocks
 * already over, then a real-time path that looked only six hours ahead. When the lookahead reached
 * an alert level and the real-time path did not, a poll NOTIFIED (triage, then a synchronous Claude
 * call), then CLEARED the scores it had just paid for, and the next poll started from IDLE and paid
 * again. Now every poll evaluates once, and these tests replay whole nights to show it.
 *
 * <p>Only the edges are faked: NOAA, weather triage, the location roster and the Claude call. The
 * fake NOAA serves what the real client does: the Kp product with every block in it, observed,
 * estimated and predicted alike, and the published readings — a block's reading only
 * {@link #READING_LAG} after the block ends, the way the live feed and the client's 15-minute
 * cache deliver it. A test can publish a reading that revises NOAA's estimate, or stop the readings
 * feed, which the client then serves from its cache.
 *
 * <p>Most tests replay the night of 14 January 2027, on a clock the test moves by hand. solar-utils
 * puts Durham's nautical dusk (as the job derives it) at 17:25:42 UTC and nautical dawn at 07:03:38
 * UTC on the 15th. One replays 13-14 February 2027 (dusk 18:20:07, dawn 06:18:54), whose dawn comes
 * before the 03:00-06:00 block's reading.
 */
@ExtendWith(MockitoExtension.class)
class AuroraPollingCycleTest {

    private static final ZoneId UTC = ZoneId.of("UTC");

    /**
     * A block's reading appears this long after the block ends here: a representative lag. NOAA takes
     * about twenty minutes, the client's cache can add up to fifteen, and
     * {@link AuroraOrchestrator#READING_EXPECTED_WITHIN} allows an hour.
     */
    private static final Duration READING_LAG = Duration.ofMinutes(20);

    /** The polling job's fixed delay. */
    private static final Duration POLL_INTERVAL = Duration.ofMinutes(5);

    /** OVATION probability (%) at 55°N; the MODERATE trigger is 20. */
    private static final double OVATION_QUIET = 5.0;
    private static final double OVATION_SUBSTORM = 35.0;

    @Mock
    private WeatherTriageService weatherTriage;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private EvaluationService evaluationService;
    @Mock
    private ModelSelectionService modelSelectionService;
    @Mock
    private DynamicSchedulerService dynamicSchedulerService;

    private static final AuroraNightWindows NIGHTS = new AuroraNightWindows(new SolarService());

    private final MovableClock clock = new MovableClock();
    private final FakeNoaa noaa = new FakeNoaa();
    private final List<EvaluationTask.Aurora> claudeCalls = new ArrayList<>();
    private final LocationEntity kielder = LocationEntity.builder()
            .id(1L).name("Kielder").lat(55.23).lon(-2.58).bortleClass(2).build();

    private final AtomicReference<AuroraAlertSnapshotEntity> snapshotRow = new AtomicReference<>();
    /** When set, the fake's next {@code save} throws once, as a database outage would. */
    private final AtomicBoolean failNextSave = new AtomicBoolean(false);
    private final AuroraAlertSnapshotRepository snapshotRepository = fakeSnapshotRepository();

    private AuroraProperties properties;
    private AuroraStateCache stateCache;
    private AuroraPollingJob job;

    @BeforeEach
    void setUp() {
        properties = new AuroraProperties(); // Kp 5, OVATION 20%
        stateCache = new AuroraStateCache(clock);
        job = newJob(stateCache);

        // What the edges answer IF they are asked. Whether a poll asks is the behaviour under test;
        // every test here reaches at least one NOTIFY that asks, so no stub goes unused. The Bortle
        // roster is stubbed per test, at the level that test scores at.
        when(weatherTriage.triage(eq(List.of(kielder)), argThat(this::isWithinOneDarkNight))).thenReturn(
                new WeatherTriageService.TriageResult(List.of(kielder), List.of(), Map.of(kielder, 10)));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.evaluateNow(any(EvaluationTask.Aurora.class), eq(BatchTriggerSource.SCHEDULED)))
                .thenAnswer(invocation -> {
                    EvaluationTask.Aurora task = invocation.getArgument(0);
                    claudeCalls.add(task);
                    return new EvaluationResult.Scored(List.of(new AuroraForecastScore(kielder, 4,
                            task.alertLevel(), 10, "Clear to the north", "✓ Clear northern horizon")));
                });
    }

    // -------------------------------------------------------------------------
    // The two nights the flap was traced on
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a storm that ended earlier tonight is not re-scored on every poll")
    void stormThatEndedEarlierTonight_isNotRescoredOnEveryPoll() {
        // The storm was 15:00-18:00 (Kp 6), overlapping the first half-hour of darkness. It has been
        // quiet since: 18:00-21:00 read Kp 4, and nothing still to come tonight reaches 4.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        clock.set("2027-01-14T22:00");
        noaa.blocks = kpProduct(2.67, Map.of(
                "2027-01-14T15:00", 6.00,
                "2027-01-14T18:00", 4.00,
                "2027-01-14T21:00", 3.67,
                "2027-01-15T00:00", 3.33,
                "2027-01-15T03:00", 3.00));

        List<AfterPoll> polls = List.of(poll(), poll());

        // Nothing has happened since the storm ended, so there is nothing to score or to show.
        assertThat(polls).containsExactly(new AfterPoll(0, false, 0), new AfterPoll(0, false, 0));

        // Positive control: a fresh substorm in the OVATION nowcast is still caught, once, and worded
        // as a real-time alert. Without it, a change that stopped the pipeline scoring anything at all
        // would pass the assertion above.
        noaa.ovation = OVATION_SUBSTORM;
        assertThat(poll()).isEqualTo(new AfterPoll(1, true, 1));
        assertThat(claudeCalls).singleElement().satisfies(task -> {
            assertThat(task.triggerType()).isEqualTo(TriggerType.REALTIME);
            assertThat(task.alertLevel()).isEqualTo(AlertLevel.MODERATE);
            assertThat(task.viableLocations()).containsExactly(kielder);
        });
        // Exactly one triage across all three polls: the quiet ones cost no Open-Meteo call either.
        verify(weatherTriage).triage(List.of(kielder), TriagePeriod.fromNow(
                utc("2027-01-14T22:00").toInstant(), utc("2027-01-15T05:00").toInstant()));
    }

    @Test
    @DisplayName("a forecast peak ten hours after dusk keeps its heads-up, scored once, through the evening")
    void peakBeyondTheSixHourHorizon_keepsItsHeadsUp() {
        // 17:45, twenty minutes into the dark. Kp 5.67 is predicted for 03:00-06:00 — inside tonight,
        // but beyond the six hours the real-time path used to look. Everything that path read, the
        // blocks starting by 23:45, is under Kp 4.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        clock.set("2027-01-14T17:45");
        noaa.blocks = kpProduct(2.33, Map.of(
                "2027-01-14T15:00", 3.00,
                "2027-01-14T18:00", 3.33,
                "2027-01-14T21:00", 3.67,
                "2027-01-15T00:00", 4.33,
                "2027-01-15T03:00", 5.67,
                "2027-01-15T06:00", 4.67));

        List<AfterPoll> polls = List.of(poll(), poll());

        // The heads-up is raised and paid for once, and the second poll changes nothing.
        assertThat(polls).containsExactly(new AfterPoll(1, true, 1), new AfterPoll(1, true, 1));
        assertThat(claudeCalls).singleElement().satisfies(task -> {
            assertThat(task.triggerType()).isEqualTo(TriggerType.FORECAST_LOOKAHEAD);
            assertThat(task.alertLevel()).isEqualTo(AlertLevel.MODERATE);
            assertThat(task.tonightWindow().dusk()).isEqualTo(utc("2027-01-14T17:25:42"));
            assertThat(task.tonightWindow().dawn()).isEqualTo(utc("2027-01-15T07:03:38"));
        });
        assertThat(stateCache.getLastTriggerKp()).isEqualTo(5.67);
    }

    @Test
    @DisplayName("Kp now above everything left tonight is one STRONG real-time alert — one Claude call, not two")
    void kpNowAboveTheForecast_paysOnce() {
        // 22:00, the state machine IDLE (after a restart, say). 18:00-21:00 read Kp 7.33 and its
        // reading is out; the rest of tonight is forecast Kp 5.33 at most. A poll that evaluated the
        // rest-of-tonight forecast and the conditions now separately would NOTIFY at MODERATE, score,
        // then NOTIFY again at STRONG and score again.
        clock.set("2027-01-14T22:00");
        noaa.blocks = kpProduct(2.33, Map.of(
                "2027-01-14T18:00", 7.33,
                "2027-01-14T21:00", 5.33,
                "2027-01-15T00:00", 5.00));
        kielderIsEligibleAt(properties.getBortleThreshold().getStrong());

        assertThat(poll()).isEqualTo(new AfterPoll(1, true, 1));

        assertThat(claudeCalls).singleElement().satisfies(task -> {
            assertThat(task.alertLevel()).isEqualTo(AlertLevel.STRONG);
            assertThat(task.triggerType()).isEqualTo(TriggerType.REALTIME);
        });
        assertThat(stateCache.getLastTriggerKp()).isEqualTo(7.33);
        // A second poll over the same data changes nothing, and no MODERATE scoring ever happened.
        assertThat(poll()).isEqualTo(new AfterPoll(1, true, 1));
        verify(locationRepository, never()).findByBortleClassLessThanEqualAndEnabledTrue(
                properties.getBortleThreshold().getModerate());
    }

    // -------------------------------------------------------------------------
    // Whole nights, a poll every five minutes
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a forecast storm: one heads-up in the morning, held all evening, cleared once after it")
    void wholeNight_forecastStorm_scoredOnceAndClearedOnce() {
        // Kp 6.33 predicted all day for 21:00-24:00; everything else Kp 2.33.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T21:00", 6.33));

        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T09:00", "2027-01-15T11:00");

        // The morning's heads-up, held through dusk at 17:25:42 and through the storm; then one CLEAR
        // at 03:20, when the quiet 00:00-03:00 block's reading is out. From 03:00 the level is quiet
        // on NOAA's estimate for that block, and while its reading is due that estimate does not end
        // the alert. Nothing after, dawn included.
        assertThat(transitions).containsExactly(
                new Transition("2027-01-14T09:00", "day", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-01-15T03:20", "night", AuroraStateCache.Action.CLEAR));
        assertThat(claudeCalls).singleElement()
                .satisfies(task -> assertThat(task.triggerType())
                        .isEqualTo(TriggerType.FORECAST_LOOKAHEAD));
    }

    @Test
    @DisplayName("two peaks with a quiet gap are one alert: no clear in the gap, one Claude call")
    void wholeNight_twoPeaksWithAQuietGap_areOneAlert() {
        // Kp 5.67 at 18:00-21:00, Kp 3 at 21:00-24:00, Kp 5.33 at 00:00-03:00. While the second peak
        // is still ahead, tonight is still worth an alert, so the gap must not clear it.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of(
                "2027-01-14T18:00", 5.67,
                "2027-01-14T21:00", 3.00,
                "2027-01-15T00:00", 5.33));

        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T09:00", "2027-01-15T11:00");

        // One CLEAR, at 06:20 when the quiet 03:00-06:00 block's reading is out — before dawn. From
        // 06:00 the quiet estimate is held.
        assertThat(transitions).containsExactly(
                new Transition("2027-01-14T09:00", "day", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-01-15T06:20", "night", AuroraStateCache.Action.CLEAR));
        assertThat(claudeCalls).hasSize(1);
    }

    @Test
    @DisplayName("a block NOAA under-estimated holds the alert until its reading is out — one Claude call")
    void wholeNight_underEstimatedBlock_holdsUntilItsReadingIsOut() {
        // Kp 5.33 predicted for 18:00-21:00 raises the morning's heads-up. NOAA has 21:00-24:00 at
        // Kp 4, but the storm carried on and that block is published at Kp 5.67. From midnight until
        // the reading lands at 00:20, NOAA's figure for the block is its estimate, which reads MINOR.
        // Ending the alert on it would CLEAR at midnight and NOTIFY again, and pay again, at 00:20.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of(
                "2027-01-14T18:00", 5.33,
                "2027-01-14T21:00", 4.00));
        noaa.published = Map.of("2027-01-14T21:00", 5.67);

        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T09:00", "2027-01-15T11:00");

        // One CLEAR, at 03:20 when the quiet 00:00-03:00 block's reading is out.
        assertThat(transitions).containsExactly(
                new Transition("2027-01-14T09:00", "day", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-01-15T03:20", "night", AuroraStateCache.Action.CLEAR));
        assertThat(claudeCalls).hasSize(1);
    }

    @Test
    @DisplayName("an alert OVATION raised is held, not cleared and re-bought, while a low estimate's reading is due")
    void ovationAlert_underEstimatedBlock_isHeldUntilItsReadingIsOut() {
        // IDLE at 23:00, when an OVATION substorm (35%) raises MODERATE on its own: 18:00-21:00 read
        // Kp 3, and NOAA estimates the running 21:00-24:00 block at 4.67. At midnight OVATION falls
        // quiet just as 21:00-24:00 ends, and its reading, due at 00:20, will be 5.33. On the estimate
        // alone the level is MINOR: a CLEAR at midnight, and a second NOTIFY, paid, at 00:20.
        // Whatever raised the alert, the just-ended block's estimate does not end it while its
        // reading is due.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of(
                "2027-01-14T18:00", 3.00,
                "2027-01-14T21:00", 4.67));
        noaa.published = Map.of("2027-01-14T21:00", 5.33);
        noaa.ovation = OVATION_SUBSTORM;

        List<Transition> substorm = pollEveryFiveMinutes("2027-01-14T23:00", "2027-01-15T00:00");
        noaa.ovation = OVATION_QUIET;
        List<Transition> afterIt = pollEveryFiveMinutes("2027-01-15T00:00", "2027-01-15T11:00");

        assertThat(substorm).containsExactly(
                new Transition("2027-01-14T23:00", "night", AuroraStateCache.Action.NOTIFY));
        // One CLEAR, at 03:20 when the quiet 00:00-03:00 block's reading is out.
        assertThat(afterIt).containsExactly(
                new Transition("2027-01-15T03:20", "night", AuroraStateCache.Action.CLEAR));
        assertThat(claudeCalls).singleElement()
                .satisfies(task -> assertThat(task.triggerType()).isEqualTo(TriggerType.REALTIME));
    }

    @Test
    @DisplayName("the hold's limit: an alert falling mid-block on the running block's low estimate is bought twice")
    void ovationAlertFallingMidBlock_isClearedAndBoughtAgain() {
        // The OVATION alert above, but OVATION falls quiet at 23:30, mid-block. 18:00-21:00's reading
        // is out, so nothing is due, and the level — Kp 3 now, and 21:00-24:00's estimate of 4.67 for
        // the rest of tonight — is MINOR: a CLEAR. When 21:00-24:00 is published at 5.33 the alert is
        // bought again. The hold covers the block that has ended, not the one still running; this
        // pins that limit, so that lifting it is a decision.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of(
                "2027-01-14T18:00", 3.00,
                "2027-01-14T21:00", 4.67));
        noaa.published = Map.of("2027-01-14T21:00", 5.33);
        noaa.ovation = OVATION_SUBSTORM;

        List<Transition> substorm = pollEveryFiveMinutes("2027-01-14T23:00", "2027-01-14T23:30");
        noaa.ovation = OVATION_QUIET;
        List<Transition> afterIt = pollEveryFiveMinutes("2027-01-14T23:30", "2027-01-15T11:00");

        assertThat(substorm).containsExactly(
                new Transition("2027-01-14T23:00", "night", AuroraStateCache.Action.NOTIFY));
        assertThat(afterIt).containsExactly(
                new Transition("2027-01-14T23:30", "night", AuroraStateCache.Action.CLEAR),
                new Transition("2027-01-15T00:20", "night", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-01-15T03:20", "night", AuroraStateCache.Action.CLEAR));
        assertThat(claudeCalls).hasSize(2);
    }

    @Test
    @DisplayName("an escalation is not held back while the block just ended still has its reading due")
    void escalationWhileAReadingIsDue_notifiesAtOnce() {
        // The morning's heads-up is MODERATE (21:00-24:00 predicted at Kp 5.33). At midnight NOAA
        // revises the product: 21:00-24:00 is now estimated at Kp 3, and 00:00-03:00, just starting,
        // at 7.33. The level is STRONG on the forecast, and the escalation must not wait for
        // 21:00-24:00's reading at 00:20 — only a CLEAR is held.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        kielderIsEligibleAt(properties.getBortleThreshold().getStrong());
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T21:00", 5.33));

        List<Transition> evening = pollEveryFiveMinutes("2027-01-14T09:00", "2027-01-15T00:00");
        noaa.blocks = kpProduct(2.33, Map.of(
                "2027-01-14T21:00", 3.00,
                "2027-01-15T00:00", 7.33));
        List<Transition> overnight = pollEveryFiveMinutes("2027-01-15T00:00", "2027-01-15T11:00");

        assertThat(evening).containsExactly(
                new Transition("2027-01-14T09:00", "day", AuroraStateCache.Action.NOTIFY));
        // The CLEAR comes at 06:20, when the quiet 03:00-06:00 block's reading is out.
        assertThat(overnight).containsExactly(
                new Transition("2027-01-15T00:00", "night", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-01-15T06:20", "night", AuroraStateCache.Action.CLEAR));
        assertThat(claudeCalls).extracting(EvaluationTask.Aurora::alertLevel)
                .containsExactly(AlertLevel.MODERATE, AlertLevel.STRONG);
    }

    @Test
    @DisplayName("an alert held when dawn comes is ended by the first daylight poll, not left to the next dusk")
    void alertHeldAtDawn_isEndedByTheFirstDaylightPoll() {
        // 13-14 February 2027: dusk 18:20:07, dawn 06:18:54. Kp 5.67 at 00:00-03:00 raises the
        // morning's heads-up; 03:00-06:00 is estimated quiet, and its reading is due at 06:20, after
        // dawn. The 06:00-06:15 polls hold for it. After dawn no poll acts on the Kp for now and no
        // daylight poll ends an alert on its own, so the first daylight poll, at 06:20, makes the
        // CLEAR the night deferred. Left alone, last night's alert and scores would stand until the
        // next dusk.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProductFrom("2027-02-13", 2.33, Map.of(
                "2027-02-14T00:00", 5.67,
                "2027-02-14T03:00", 3.00));

        List<Transition> transitions = pollEveryFiveMinutes("2027-02-13T09:00", "2027-02-14T11:00");

        assertThat(transitions).containsExactly(
                new Transition("2027-02-13T09:00", "day", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-02-14T06:20", "day", AuroraStateCache.Action.CLEAR));
        assertThat(stateCache.isActive()).isFalse();
        // The premise: the job's dark window for this night, as the heads-up was scored with it.
        assertThat(claudeCalls).singleElement().satisfies(task -> {
            assertThat(task.tonightWindow().dusk()).isEqualTo(utc("2027-02-13T18:20:07"));
            assertThat(task.tonightWindow().dawn()).isEqualTo(utc("2027-02-14T06:18:54"));
        });
    }

    @Test
    @DisplayName("a reading that lands after dawn decides nothing: the held alert is still ended at dawn")
    void readingLandingAfterDawn_decidesNothing() {
        // The February night, but 03:00-06:00 is published at Kp 5.33 — at 06:20, after dawn
        // (06:18:54). The night is over, and no daylight poll acts on the Kp for now, so the settle
        // makes the CLEAR the night deferred without reading NOAA. Compare the January night where
        // the higher reading lands before dawn and keeps the alert.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProductFrom("2027-02-13", 2.33, Map.of(
                "2027-02-14T00:00", 5.67,
                "2027-02-14T03:00", 3.00));
        noaa.published = Map.of("2027-02-14T03:00", 5.33);

        List<Transition> transitions = pollEveryFiveMinutes("2027-02-13T09:00", "2027-02-14T11:00");

        assertThat(transitions).containsExactly(
                new Transition("2027-02-13T09:00", "day", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-02-14T06:20", "day", AuroraStateCache.Action.CLEAR));
        assertThat(claudeCalls).hasSize(1);
    }

    @Test
    @DisplayName("the dawn settle takes one poll, then the next night's heads-up is raised and paid for")
    void dawnSettle_thenTheNextNightsHeadsUp() {
        // The February night again, with the next night (14-15 February) forecast at Kp 5.33 for
        // 21:00-24:00. The 06:20 daylight poll spends its one evaluation on the deferred CLEAR; the
        // 06:25 poll reads tonight's forecast and raises its heads-up, scored for that night.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProductFrom("2027-02-13", 2.33, Map.of(
                "2027-02-14T00:00", 5.67,
                "2027-02-14T03:00", 3.00,
                "2027-02-14T21:00", 5.33));

        List<Transition> transitions = pollEveryFiveMinutes("2027-02-13T09:00", "2027-02-14T11:00");

        assertThat(transitions).containsExactly(
                new Transition("2027-02-13T09:00", "day", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-02-14T06:20", "day", AuroraStateCache.Action.CLEAR),
                new Transition("2027-02-14T06:25", "day", AuroraStateCache.Action.NOTIFY));
        assertThat(claudeCalls).hasSize(2);
        assertThat(claudeCalls.get(1).tonightWindow().dusk()).isAfter(utc("2027-02-14T18:00"));
    }

    @Test
    @DisplayName("off the boundary grid, a hold that meets dawn is still ended by the first daylight poll")
    void holdAtDawnOffTheBoundaryGrid_isEndedByTheFirstDaylightPoll() {
        // The two-peaks night, polled at :04, :09 and so on, since a production poll's phase is
        // arbitrary, with the readings feed stopped once 00:00-03:00's reading is out at 03:20. From
        // 06:04 the quiet 03:00-06:00 estimate is held for a reading that never comes, until the
        // hold's hour runs out at 07:00. The 06:59 poll still holds, and the next, at 07:04, is after
        // dawn (07:03:38). A hold bounded only by its own hour would leave the alert standing all day.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of(
                "2027-01-14T18:00", 5.67,
                "2027-01-14T21:00", 3.00,
                "2027-01-15T00:00", 5.33));
        noaa.readingsStopAt = utc("2027-01-15T03:25").toInstant();

        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T09:04", "2027-01-15T11:00");

        assertThat(transitions).containsExactly(
                new Transition("2027-01-14T09:04", "day", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-01-15T07:04", "day", AuroraStateCache.Action.CLEAR));
        assertThat(stateCache.isActive()).isFalse();
    }

    @Test
    @DisplayName("a block published higher just before dawn keeps the alert it held, paid for once")
    void blockPublishedHigherBeforeDawn_keepsTheHeldAlert() {
        // The two-peaks night, but 03:00-06:00, estimated quiet, is published at Kp 5.33 at 06:20,
        // before dawn. The 06:00-06:15 polls hold; the reading keeps the alert, and nothing is paid
        // twice. The alert then stands through the day, as any alert standing at dawn does.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of(
                "2027-01-14T18:00", 5.67,
                "2027-01-14T21:00", 3.00,
                "2027-01-15T00:00", 5.33));
        noaa.published = Map.of("2027-01-15T03:00", 5.33);

        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T09:00", "2027-01-15T11:00");

        assertThat(transitions).containsExactly(
                new Transition("2027-01-14T09:00", "day", AuroraStateCache.Action.NOTIFY));
        assertThat(claudeCalls).hasSize(1);
        assertThat(stateCache.isActive()).isTrue();
    }

    @Test
    @DisplayName("the price of reading the estimate: after a restart, one too high is paid for, then ended")
    void restartAfterAnOverEstimatedBlock_paysOnceForTheEstimate() {
        // Back up at 18:05, IDLE. NOAA estimates 15:00-18:00 at Kp 5.33, but its reading, landing at
        // 18:20, is 4.33. Until then the estimate is NOAA's figure for "now", so the alert is raised
        // and paid for, and the reading ends it — the documented price of reading the estimate.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T15:00", 5.33));
        noaa.published = Map.of("2027-01-14T15:00", 4.33);

        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T18:05", "2027-01-14T21:00");

        assertThat(transitions).containsExactly(
                new Transition("2027-01-14T18:05", "night", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-01-14T18:20", "night", AuroraStateCache.Action.CLEAR));
        assertThat(claudeCalls).hasSize(1);
    }

    @Test
    @DisplayName("a restart just after a block boundary does not pay for the block before's storm")
    void restartJustAfterABoundary_doesNotPayForTheBlockBefore() {
        // Back up at 18:05, IDLE. 12:00-15:00 read Kp 5.67. 15:00-18:00 ended five minutes ago; NOAA
        // estimates it at 3.33, and its reading, 3.33 too, lands at 18:20. A reading three hours old
        // is not "now": raising an alert on it would pay for a scoring that 15:00-18:00's own reading
        // clears a quarter of an hour later.
        noaa.blocks = kpProduct(2.33, Map.of(
                "2027-01-14T12:00", 5.67,
                "2027-01-14T15:00", 3.33));

        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T18:05", "2027-01-14T21:00");

        assertThat(transitions).isEmpty();
        assertThat(claudeCalls).isEmpty();

        // Positive control: a fresh substorm at 21:00 is still caught, once.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.ovation = OVATION_SUBSTORM;
        assertThat(poll()).isEqualTo(new AfterPoll(1, true, 1));
    }

    // -------------------------------------------------------------------------
    // A readings feed that stops — the client keeps serving what it last fetched
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a readings feed that stops after a daytime storm raises nothing that night")
    void readingsFeedStopsAfterAStorm_raisesNothing() {
        // 09:00-12:00 read Kp 6.33, published at 12:20, and then the readings feed stopped. The Kp
        // product carries on, quiet. Holding that last reading as "now" would raise an alert at dusk
        // on a storm that ended at noon, and hold it all night.
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T09:00", 6.33));
        noaa.readingsStopAt = utc("2027-01-14T12:30").toInstant();

        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T09:00", "2027-01-15T11:00");

        assertThat(transitions).isEmpty();
        assertThat(claudeCalls).isEmpty();

        // Positive control: the next night, an OVATION substorm is caught.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.ovation = OVATION_SUBSTORM;
        clock.set("2027-01-15T22:00");
        assertThat(poll()).isEqualTo(new AfterPoll(1, true, 1));
    }

    @Test
    @DisplayName("a readings feed that stops during an alert holds it at most an hour past the boundary")
    void readingsFeedStopsDuringAnAlert_holdsAtMostAnHour() {
        // Kp 6.33 predicted for 21:00-24:00 raises the morning's heads-up; the readings feed stops
        // after 18:00-21:00's lands at 21:20. From 03:00 the level is quiet on NOAA's estimate for
        // 00:00-03:00, and the hold waits for a reading that never comes. At 04:00 it is an hour
        // overdue, the feed is taken as stale, and the estimate ends the alert.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T21:00", 6.33));
        noaa.readingsStopAt = utc("2027-01-14T21:30").toInstant();

        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T09:00", "2027-01-15T11:00");

        assertThat(transitions).containsExactly(
                new Transition("2027-01-14T09:00", "day", AuroraStateCache.Action.NOTIFY),
                new Transition("2027-01-15T04:00", "night", AuroraStateCache.Action.CLEAR));
        assertThat(claudeCalls).hasSize(1);
    }

    // -------------------------------------------------------------------------
    // The daylight poll's snapshot
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a heads-up held all day reads the full snapshot once, for its one scoring")
    void daylightHeadsUp_readsTheSnapshotOnce() {
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T21:00", 6.33));

        // The opening point of the refresh before dark is 16:25:42, an hour before dusk.
        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T09:00", "2027-01-14T16:25");
        assertThat(transitions).containsExactly(
                new Transition("2027-01-14T09:00", "day", AuroraStateCache.Action.NOTIFY));
        assertThat(noaa.fetchAllCalls).isEqualTo(1);

        // From there the refresh reads one more snapshot for its free check; the cloud has not moved, so
        // it is not read again.
        assertThat(pollEveryFiveMinutes("2027-01-14T16:25", "2027-01-14T17:30")).isEmpty();
        assertThat(noaa.fetchAllCalls).isEqualTo(2);
        assertThat(claudeCalls).hasSize(1);
    }

    @Test
    @DisplayName("a storm after dawn is never raised — nothing reads past tonight's dark window")
    void wholeNight_stormAfterDawn_isNeverRaised() {
        // Kp 7.33 at 09:00-12:00 on the 15th: two hours after dawn, and over before the next dusk.
        // Anything reading tonight to a horizon of its own would raise it, and pay for it.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-15T09:00", 7.33));

        List<Transition> transitions = pollEveryFiveMinutes("2027-01-14T09:00", "2027-01-15T12:00");

        assertThat(transitions).isEmpty();
        assertThat(claudeCalls).isEmpty();

        // Positive control: the next night, an OVATION substorm is caught.
        noaa.ovation = OVATION_SUBSTORM;
        clock.set("2027-01-15T22:00");
        assertThat(poll()).isEqualTo(new AfterPoll(1, true, 1));
    }

    // -------------------------------------------------------------------------
    // A restart during a standing alert
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a restart during a standing alert does not re-buy its scoring: the next poll SUPPRESSes")
    void restart_duringAStandingAlert_isNotRescored() {
        when(locationRepository.findAllById(List.of(1L))).thenReturn(List.of(kielder));
        // 30 Oct 2026 in production: v2.35.2 started, and its first poll, at the same MODERATE the
        // old JVM had been SUPPRESSing, NOTIFIED and paid for triage and a Claude call.
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        clock.set("2027-01-14T12:00");
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T21:00", 5.33));
        assertThat(poll()).isEqualTo(new AfterPoll(1, true, 1));
        List<AuroraForecastScore> scored = stateCache.getCachedScores();
        Instant since = stateCache.getActiveSince();

        restart();
        assertThat(stateCache.isActive()).as("a new JVM starts IDLE").isFalse();
        clock.advance(POLL_INTERVAL);
        AuroraPollOutcome outcome = job.executePoll();

        assertThat(outcome.action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        assertThat(claudeCalls).as("no further Claude call").hasSize(1);
        TonightWindow night = NIGHTS.forDate(LocalDate.of(2027, 1, 14));
        verify(weatherTriage, times(1)).triage(List.of(kielder),
                TriagePeriod.fromDusk(night.dusk().toInstant(), night.dawn().toInstant()));
        verify(locationRepository).findAllById(List.of(1L));
        assertThat(stateCache.isActive()).isTrue();
        assertThat(stateCache.getCachedScores()).isEqualTo(scored);
        assertThat(stateCache.getActiveSince()).as("restored, not restamped").isEqualTo(since);
        assertThat(stateCache.getLastTriggerType()).isEqualTo(TriggerType.FORECAST_LOOKAHEAD);
        assertThat(stateCache.getLastTriggerKp()).isEqualTo(5.33);
        assertThat(snapshotRow.get()).isNotNull();
    }

    @Test
    @DisplayName("a restart followed by a STRONG forecast still escalates: NOTIFY, one more Claude call")
    void restart_thenEscalation_stillPays() {
        when(locationRepository.findAllById(List.of(1L))).thenReturn(List.of(kielder));
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        kielderIsEligibleAt(properties.getBortleThreshold().getStrong());
        clock.set("2027-01-14T12:00");
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T21:00", 5.33));
        assertThat(poll()).isEqualTo(new AfterPoll(1, true, 1));

        restart();
        clock.advance(POLL_INTERVAL);
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T21:00", 7.33));
        AuroraPollOutcome outcome = job.executePoll();

        assertThat(outcome.action()).isEqualTo(AuroraStateCache.Action.NOTIFY);
        assertThat(claudeCalls).extracting(EvaluationTask.Aurora::alertLevel)
                .containsExactly(AlertLevel.MODERATE, AlertLevel.STRONG);
        assertThat(snapshotRow.get().getAlertLevel()).as("the escalation is saved too").isEqualTo("STRONG");
    }

    @Test
    @DisplayName("an alert held when dawn comes survives a restart: the first daylight poll still CLEARs it")
    void restart_whileAnAlertIsHeldAtDawn_stillClearsAtDawn() {
        when(locationRepository.findAllById(List.of(1L))).thenReturn(List.of(kielder));
        // The February night of alertHeldAtDawn_isEndedByTheFirstDaylightPoll, with the JVM restarted
        // after the last hold (06:15) and before the first daylight poll (06:20).
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProductFrom("2027-02-13", 2.33, Map.of(
                "2027-02-14T00:00", 5.67,
                "2027-02-14T03:00", 3.00));
        pollEveryFiveMinutes("2027-02-13T09:00", "2027-02-14T06:20");
        assertThat(stateCache.isActive()).isTrue();
        assertThat(snapshotRow.get().getHeldLevel()).as("the 06:15 poll held the alert").isNotNull();

        restart();
        AuroraPollOutcome outcome = job.executePoll();

        assertThat(outcome.action()).isEqualTo(AuroraStateCache.Action.CLEAR);
        assertThat(stateCache.isActive()).isFalse();
        assertThat(snapshotRow.get()).as("the snapshot goes with the alert").isNull();
        assertThat(claudeCalls).hasSize(1);
    }

    @Test
    @DisplayName("a NOTIFY whose snapshot save failed is repaired by the next SUPPRESS, and survives a restart")
    void failedSave_isRebuiltBySuppress_thenRestored() {
        when(locationRepository.findAllById(List.of(1L))).thenReturn(List.of(kielder));
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        clock.set("2027-01-14T12:00");
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T21:00", 5.33));
        failNextSave.set(true);

        assertThat(poll()).isEqualTo(new AfterPoll(1, true, 1));
        assertThat(snapshotRow.get()).as("the save failed, so no row").isNull();

        clock.advance(POLL_INTERVAL);
        assertThat(job.executePoll().action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        assertThat(snapshotRow.get()).as("confirm rebuilt the row from the cache").isNotNull();
        assertThat(snapshotRow.get().getAlertLevel()).isEqualTo("MODERATE");

        restart();
        clock.advance(POLL_INTERVAL);
        assertThat(job.executePoll().action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        assertThat(claudeCalls).as("no further Claude call").hasSize(1);
        assertThat(stateCache.getCachedScores()).hasSize(1);
    }

    @Test
    @DisplayName("a CLEAR deletes the snapshot, so a later restart starts IDLE")
    void clear_deletesTheSnapshot() {
        kielderIsEligibleAt(properties.getBortleThreshold().getModerate());
        noaa.blocks = kpProduct(2.33, Map.of("2027-01-14T18:00", 5.67, "2027-01-14T21:00", 3.00,
                "2027-01-15T00:00", 5.33));
        pollEveryFiveMinutes("2027-01-14T09:00", "2027-01-15T11:00");
        assertThat(stateCache.isActive()).isFalse();
        assertThat(snapshotRow.get()).isNull();

        restart();
        clock.set("2027-01-15T11:05");
        job.executePoll();

        assertThat(stateCache.isActive()).isFalse();
    }

    // -------------------------------------------------------------------------
    // Fixture
    // -------------------------------------------------------------------------

    /**
     * What one poll leaves behind: what it has cost so far, and what {@code GET /api/aurora/status}
     * (polled by the frontend every five minutes) reads from the state machine until the next poll.
     *
     * @param claudeCallsSoFar synchronous Claude calls since the test began
     * @param active           whether the state machine is ACTIVE
     * @param cachedScores     number of location scores the state machine holds
     */
    private record AfterPoll(int claudeCallsSoFar, boolean active, int cachedScores) {
    }

    /**
     * A NOTIFY or a CLEAR, and the poll that made it.
     *
     * @param at     the poll's instant, as a UTC local date-time
     * @param kind   "day" or "night"
     * @param action NOTIFY or CLEAR
     */
    private record Transition(String at, String kind, AuroraStateCache.Action action) {
    }

    /** Kielder is the one location on the Bortle roster a NOTIFY at {@code bortleThreshold} reads. */
    private void kielderIsEligibleAt(int bortleThreshold) {
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(bortleThreshold))
                .thenReturn(List.of(kielder));
    }

    /**
     * A polling job over {@code machine}, with a snapshot store of its own (as a new JVM has) over the
     * one fake repository: what an earlier job wrote, a later one reads.
     */
    private AuroraPollingJob newJob(AuroraStateCache machine) {
        AuroraAlertSnapshotStore store = new AuroraAlertSnapshotStore(snapshotRepository, locationRepository,
                new ObjectMapper(), clock);
        AuroraOrchestrator orchestrator = new AuroraOrchestrator(noaa, weatherTriage, machine,
                locationRepository, properties, evaluationService, modelSelectionService, store, NIGHTS, clock);
        return new AuroraPollingJob(orchestrator, properties, NIGHTS,
                dynamicSchedulerService, clock);
    }

    /** A backend restart: a fresh state machine, orchestrator and store over the same database. */
    private void restart() {
        stateCache = new AuroraStateCache(clock);
        job = newJob(stateCache);
    }

    /**
     * A stateful fake of the one-row table: the row lives in {@link #snapshotRow}, and the repository's
     * queries act on it as the real ones do.
     */
    private AuroraAlertSnapshotRepository fakeSnapshotRepository() {
        AuroraAlertSnapshotRepository repository = mock(AuroraAlertSnapshotRepository.class,
                withSettings().strictness(Strictness.LENIENT));
        when(repository.save(any())).thenAnswer(invocation -> {
            if (failNextSave.getAndSet(false)) {
                throw new IllegalStateException("db down");
            }
            AuroraAlertSnapshotEntity row = invocation.getArgument(0);
            snapshotRow.set(row);
            return row;
        });
        // Any other id falls through to the mock's defaults (empty, false, no delete): a store that
        // addressed the wrong singleton would find nothing.
        when(repository.findById(AuroraAlertSnapshotEntity.ONLY_ID))
                .thenAnswer(invocation -> Optional.ofNullable(snapshotRow.get()));
        when(repository.existsById(AuroraAlertSnapshotEntity.ONLY_ID))
                .thenAnswer(invocation -> snapshotRow.get() != null);
        doAnswer(invocation -> {
            snapshotRow.set(null);
            return null;
        }).when(repository).deleteById(AuroraAlertSnapshotEntity.ONLY_ID);
        when(repository.confirmNight(any())).thenAnswer(invocation -> {
            LocalDate night = invocation.getArgument(0);
            AuroraAlertSnapshotEntity row = snapshotRow.get();
            if (row == null || !(row.getNightDate().isBefore(night) || row.getHeldLevel() != null)) {
                return 0;
            }
            row.setNightDate(night);
            row.setHeldLevel(null);
            row.setHeldTrigger(null);
            return 1;
        });
        when(repository.setHold(any(), any())).thenAnswer(invocation -> {
            AuroraAlertSnapshotEntity row = snapshotRow.get();
            if (row == null) {
                return 0;
            }
            row.setHeldLevel(invocation.getArgument(0));
            row.setHeldTrigger(invocation.getArgument(1));
            return 1;
        });
        return repository;
    }

    private AfterPoll poll() {
        job.executePoll();
        return new AfterPoll(claudeCalls.size(), stateCache.isActive(),
                stateCache.getCachedScores().size());
    }

    /**
     * Polls every five minutes from {@code from} until {@code until} and returns every NOTIFY and
     * CLEAR in order. At every poll it also checks the two properties the flap broke: no poll pays
     * for more than one Claude call, and the status shows ACTIVE exactly when it has scores.
     */
    private List<Transition> pollEveryFiveMinutes(String from, String until) {
        List<Transition> transitions = new ArrayList<>();
        clock.set(from);
        while (clock.instant().isBefore(utc(until).toInstant())) {
            int callsBefore = claudeCalls.size();
            AuroraPollOutcome outcome = job.executePoll();
            String at = LocalDateTime.ofInstant(clock.instant(), UTC).toString();
            assertThat(claudeCalls.size() - callsBefore)
                    .as("Claude calls paid for by the poll at %s", at)
                    .isLessThanOrEqualTo(1);
            assertThat(stateCache.getCachedScores().isEmpty())
                    .as("at %s the state is %s", at, stateCache.isActive() ? "ACTIVE" : "IDLE")
                    .isEqualTo(!stateCache.isActive());
            if (outcome.action() == AuroraStateCache.Action.NOTIFY
                    || outcome.action() == AuroraStateCache.Action.CLEAR) {
                transitions.add(new Transition(at, outcome.dark() ? "night" : "day", outcome.action()));
            }
            clock.advance(POLL_INTERVAL);
        }
        return transitions;
    }

    private static ZonedDateTime utc(String localDateTime) {
        return LocalDateTime.parse(localDateTime).atZone(UTC);
    }

    /**
     * NOAA's Kp product from midnight on 14 January to midnight on the 16th: Kp {@code background} in
     * every 3-hour block except the ones named, by start time, in {@code named}.
     */
    private static List<KpForecast> kpProduct(double background, Map<String, Double> named) {
        return kpProductFrom("2027-01-14", background, named);
    }

    /** The same, over the two days from midnight on {@code firstDay}. */
    private static List<KpForecast> kpProductFrom(String firstDay, double background,
            Map<String, Double> named) {
        ZonedDateTime from = utc(firstDay + "T00:00");
        List<KpForecast> blocks = new ArrayList<>();
        for (ZonedDateTime start = from; start.isBefore(from.plusDays(2)); start = start.plusHours(3)) {
            double kp = named.getOrDefault(start.toLocalDateTime().toString(), background);
            blocks.add(new KpForecast(start, start.plusHours(3), kp));
        }
        return blocks;
    }

    /** Whether the hours asked about lie inside one night's darkness, which every poll's must. */
    private boolean isWithinOneDarkNight(TriagePeriod period) {
        TonightWindow night = NIGHTS.currentOrNext(period.from());
        return !period.from().isBefore(night.dusk().toInstant()) && period.to().isAfter(period.from())
                && !period.to().isAfter(night.dawn().toInstant());
    }

    /** A clock the test moves by hand. */
    private static final class MovableClock extends Clock {

        private Instant instant = Instant.EPOCH;

        void set(String utcLocalDateTime) {
            instant = utc(utcLocalDateTime).toInstant();
        }

        void advance(Duration by) {
            instant = instant.plus(by);
        }

        @Override
        public ZoneId getZone() {
            return UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return Clock.fixed(instant, zone);
        }

        @Override
        public Instant instant() {
            return instant;
        }
    }

    /**
     * NOAA as the client serves it, on the test's clock: the whole Kp product, and the readings that
     * would be published by now — each block's, once {@link #READING_LAG} has passed since it ended.
     * A block's reading is its product value unless {@link #published} gives it another, as when NOAA
     * revises an estimate. From {@link #readingsStopAt} the readings feed stops, and the client keeps
     * serving what it had fetched by then, as it does through an outage.
     */
    private final class FakeNoaa extends NoaaSwpcClient {

        private List<KpForecast> blocks = List.of();
        /** Published readings that differ from the product, by block start (UTC local date-time). */
        private Map<String, Double> published = Map.of();
        /** When the readings feed stops, or {@code null} while it keeps publishing. */
        private Instant readingsStopAt;
        private double ovation = OVATION_QUIET;
        /** How many full snapshots have been read. */
        private int fetchAllCalls;

        FakeNoaa() {
            super(null, new AuroraProperties(), null, Clock.systemUTC());
        }

        @Override
        public List<KpForecast> fetchKpForecast() {
            return blocks;
        }

        @Override
        public SpaceWeatherData fetchAll() {
            fetchAllCalls++;
            Instant now = clock.instant();
            Instant readingsAsOf = readingsStopAt != null && readingsStopAt.isBefore(now)
                    ? readingsStopAt : now;
            List<KpReading> readings = blocks.stream()
                    .filter(block -> !block.to().plus(READING_LAG).toInstant().isAfter(readingsAsOf))
                    .map(block -> new KpReading(block.from(), published.getOrDefault(
                            block.from().toLocalDateTime().toString(), block.kp())))
                    .toList();
            return new SpaceWeatherData(readings, blocks,
                    new OvationReading(now.atZone(UTC), ovation, 55.0), List.of(), List.of());
        }
    }
}
