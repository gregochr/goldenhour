package com.gregochr.goldenhour.service.aurora;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.ObjectMapper;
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
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.AuroraAlertSnapshotRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.service.batch.BatchTriggerSource;
import com.gregochr.goldenhour.service.evaluation.EvaluationResult;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.evaluation.AnthropicApiClient;
import com.gregochr.goldenhour.service.evaluation.AuroraResultHandler;
import com.gregochr.goldenhour.service.evaluation.ClaudeSyncOutcome;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.solarutils.LunarCalculator;
import java.util.stream.Collectors;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * The refresh before dark ({@link AuroraDuskRefresher}), replayed through the real polling job,
 * orchestrator, state machine and snapshot store with the real Durham twilight, on a clock the test moves.
 * Only the edges are faked: NOAA, the cloud triage, the roster, the snapshot table and Claude.
 *
 * <p>The night is 14 January 2027: nautical dusk 17:25:42 UTC, dawn 07:03:38 on the 15th. The roster is 100
 * places, so a count of changed places is also their percentage.
 */
@ExtendWith(MockitoExtension.class)
class AuroraDuskRefreshCycleTest {

    private static final ZoneId UTC = ZoneId.of("UTC");
    private static final AuroraNightWindows NIGHTS = new AuroraNightWindows(new SolarService());
    private static final LocalDate JAN_14 = LocalDate.of(2027, 1, 14);
    private static final TonightWindow NIGHT = NIGHTS.forDate(JAN_14);
    private static final Instant DUSK = NIGHT.dusk().toInstant();
    private static final Instant DAWN = NIGHT.dawn().toInstant();
    /** One hour before dusk. */
    private static final Instant OPENING = DUSK.minus(Duration.ofHours(1));
    private static final double MODERATE_KP = 5.33;
    private static final double STRONG_KP = 7.33;
    private static final double QUIET_KP = 2.33;

    private final MovableClock clock = new MovableClock();
    private final FakeNoaa noaa = new FakeNoaa();
    private final FakeSky sky = new FakeSky();
    private final FakeClaude claude = new FakeClaude();
    private final FakeTable table = new FakeTable();
    private final List<LocationEntity> places = IntStream.rangeClosed(1, 100)
            .mapToObj(i -> LocationEntity.builder().id((long) i).name("Place " + i).lat(55.2).lon(-2.5)
                    .bortleClass(3).build())
            .toList();

    private final LocationRepository locationRepository = mock(LocationRepository.class, invocation -> {
        return switch (invocation.getMethod().getName()) {
            case "findByBortleClassLessThanEqualAndEnabledTrue" -> roster(invocation.getArgument(0));
            case "findAllById" -> placesWithIds(invocation.getArgument(0));
            default -> throw new AssertionError("unexpected " + invocation.getMethod().getName());
        };
    });
    private final List<Integer> rosterThresholds = new ArrayList<>();

    private final Logger logger = (Logger) LoggerFactory.getLogger(AuroraOrchestrator.class);
    private final ListAppender<ILoggingEvent> log = new ListAppender<>();

    private AuroraStateCache stateCache;
    private AuroraPollingJob job;

    @BeforeEach
    void setUp() {
        log.start();
        logger.addAppender(log);
        restart();
    }

    @AfterEach
    void detach() {
        logger.detachAppender(log);
    }

    private List<LocationEntity> placesWithIds(Iterable<Long> ids) {
        List<LocationEntity> found = new ArrayList<>();
        ids.forEach(id -> places.stream().filter(p -> p.getId().equals(id)).forEach(found::add));
        return found;
    }

    private List<LocationEntity> roster(int threshold) {
        rosterThresholds.add(threshold);
        return places;
    }

    // -------------------------------------------------------------------------
    // Timing
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("an alert raised in the morning refreshes at the opening point, once, and not again all night")
    void morningAlert_refreshesAtTheOpeningPointOnce() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(90);

        clock.set(OPENING.minusSeconds(1));
        assertThat(job.executePoll().refreshed()).isFalse();
        assertThat(claude.calls).hasSize(1);
        assertThat(sky.periods).hasSize(1);

        clock.set(OPENING);
        AuroraPollOutcome outcome = job.executePoll();

        assertThat(outcome.refreshed()).isTrue();
        assertThat(outcome.action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        assertThat(sky.periods.get(1)).isEqualTo(TriagePeriod.fromDusk(DUSK, DAWN));
        assertThat(stateCache.getCachedScores()).hasSize(100).allSatisfy(s -> {
            assertThat(s.stars()).isEqualTo(1);
            assertThat(s.cloudPercent()).isEqualTo(90);
        });

        sky.all(10);
        pollEveryFiveMinutes(OPENING.plusSeconds(60), DAWN.plusSeconds(3600));
        assertThat(sky.periods).as("no further free check tonight").hasSize(2);
        assertThat(claude.calls).hasSize(1);
    }

    @ParameterizedTest(name = "raised {0} seconds before the opening point: refreshed={1}")
    @CsvSource({"7200, false", "10800, false", "10801, true"})
    @DisplayName("scores made within three hours of the opening point are fresh enough")
    void threeHourRule(long secondsBefore, boolean refreshed) {
        raiseAt(OPENING.minusSeconds(secondsBefore), 10);
        sky.all(50);

        clock.set(OPENING);

        assertThat(job.executePoll().refreshed()).isEqualTo(refreshed);
        assertThat(claude.calls).hasSize(refreshed ? 2 : 1);
    }

    @ParameterizedTest(name = "{0} seconds before dawn: refreshed={1}")
    @CsvSource({"7200, false", "7201, true"})
    @DisplayName("nothing is started within two hours of dawn")
    void twoHoursBeforeDawn(long secondsBeforeDawn, boolean refreshed) {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);

        clock.set(DAWN.minusSeconds(secondsBeforeDawn));

        assertThat(job.executePoll().refreshed()).isEqualTo(refreshed);
        assertThat(claude.calls).hasSize(refreshed ? 2 : 1);
    }

    // -------------------------------------------------------------------------
    // The free check
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("9% of places changed pays nothing, is not checked again, and says so")
    void ninePercentChanged_paysNothing() {
        raiseAt("2027-01-14T08:00", 10);
        sky.first(9, 50);

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isFalse();
        pollEveryFiveMinutes(OPENING.plusSeconds(300), DUSK.plusSeconds(3600));

        assertThat(claude.calls).hasSize(1);
        assertThat(sky.periods).hasSize(2);
        assertThat(table.row.getRefreshNight()).isNull();
        assertThat(checkLines()).containsExactly(
                "Aurora refresh before dark: 9 of 100 places changed; paid: no — cloud unchanged");
    }

    @Test
    @DisplayName("10% of places changed pays once")
    void tenPercentChanged_paysOnce() {
        raiseAt("2027-01-14T08:00", 10);
        sky.first(10, 50);

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isTrue();

        assertThat(claude.calls).hasSize(2);
        assertThat(checkLines()).containsExactly(
                "Aurora refresh before dark: 10 of 100 places changed; paid: yes — cloud moved, refreshed");
    }

    @ParameterizedTest(name = "cloud {0}% to {1}%: paid={2}")
    @CsvSource({
        "29, 30, true", "30, 60, false", "60, 61, true", "61, 80, false",
        "74, 81, true", "70, 85, true", "85, 70, true", "78, 85, false", "75, 81, false", "10, 10, false"})
    @DisplayName("a place changes only by crossing a prompt band with cloud under 75% on one side")
    void bands(int before, int after, boolean paid) {
        raiseAt("2027-01-14T08:00", before);
        int scoringsBefore = claude.calls.size();
        sky.all(after);

        clock.set(OPENING);

        assertThat(job.executePoll().refreshed()).isEqualTo(paid);
        assertThat(table.row.getRefreshNight()).isEqualTo(paid ? JAN_14 : null);
        assertThat(claude.calls.size() - scoringsBefore).isLessThanOrEqualTo(1);
    }

    @Test
    @DisplayName("places with no real score count as changed, missing or standing in, whatever the cloud did")
    void placesWithNoRealScore_countAsChanged() {
        claude.omitted = 5;
        claude.standIns = 5;
        raiseAt("2027-01-14T08:00", 10);
        claude.omitted = 0;
        claude.standIns = 0;

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isTrue();

        assertThat(checkLines()).containsExactly(
                "Aurora refresh before dark: 10 of 100 places changed; paid: yes — cloud moved, refreshed");
        assertThat(stateCache.getCachedScores()).hasSize(100)
                .noneMatch(ClaudeAuroraInterpreter::isNotAssessed);
    }

    @Test
    @DisplayName("scores from an earlier night are refreshed even with the cloud unchanged, and saved for tonight")
    void earlierNight_refreshesUnchangedCloud() {
        raiseAt("2027-01-13T22:00", 10);

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isTrue();

        assertThat(claude.calls).hasSize(2);
        assertThat(table.row.getNightDate()).isEqualTo(JAN_14);
        assertThat(table.row.getRefreshNight()).isEqualTo(JAN_14);
        assertThat(table.row.getScores()).contains("Scoring 2");
        assertThat(checkLines()).containsExactly("Aurora refresh before dark: 0 of 100 places changed; "
                + "paid: yes — scores were from an earlier night, refreshed");
    }

    @Test
    @DisplayName("with every place overcast there is no Claude call, and every place is stood down")
    void noViablePlaces_standsAllDown() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(100);

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isTrue();

        assertThat(claude.calls).hasSize(1);
        assertThat(stateCache.getCachedScores()).hasSize(100).allSatisfy(s -> {
            assertThat(s.stars()).isEqualTo(1);
            assertThat(s.summary()).isEqualTo(AuroraForecastScore.OVERCAST_SUMMARY);
        });
        assertThat(stateCache.getClearLocationCount()).isZero();
        assertThat(checkLines()).containsExactly(
                "Aurora refresh before dark: 100 of 100 places changed; paid: no — cloud moved, refreshed");
    }

    // -------------------------------------------------------------------------
    // Real-time conditions, and the level
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("conditions beating the forecast wait while the scores are tonight's")
    void realTime_tonightsScores_waits() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        noaa.kp = QUIET_KP;
        noaa.ovation = 35.0;

        clock.set(DUSK.plusSeconds(3600));
        AuroraPollOutcome outcome = job.executePoll();

        assertThat(outcome.trigger()).isEqualTo(TriggerType.REALTIME);
        assertThat(outcome.action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        assertThat(sky.periods).hasSize(1);
        assertThat(claude.calls).hasSize(1);

        // Not a try: the forecast reaching the level again refreshes at once.
        noaa.kp = MODERATE_KP;
        clock.set(DUSK.plusSeconds(3660));
        assertThat(job.executePoll().refreshed()).isTrue();
    }

    @Test
    @DisplayName("conditions beating the forecast refresh last night's scores, as a real-time scoring")
    void realTime_earlierNight_refreshesAsRealTime() {
        raiseAt("2027-01-13T22:00", 10);
        noaa.kp = QUIET_KP;
        noaa.nowKp = MODERATE_KP;
        Instant now = DUSK.plusSeconds(3600);

        clock.set(now);
        assertThat(job.executePoll().refreshed()).isTrue();

        EvaluationTask.Aurora task = claude.calls.get(1);
        assertThat(task.triggerType()).isEqualTo(TriggerType.REALTIME);
        assertThat(task.tonightWindow()).isNull();
        assertThat(sky.periods.get(1)).isEqualTo(TriagePeriod.comingHours(now, DAWN));
        assertThat(stateCache.getLastTriggerType()).isEqualTo(TriggerType.REALTIME);
        assertThat(stateCache.getLastTriggerKp()).isEqualTo(MODERATE_KP);
    }

    @Test
    @DisplayName("a STRONG alert whose forecast eased scores as STRONG, keeps its Kp, and STRONG returning is free")
    void strongEasedToModerate_scoresAsStrong() {
        noaa.kp = STRONG_KP;
        raiseAt("2027-01-14T08:00", 10);
        Instant since = stateCache.getActiveSince();
        noaa.kp = MODERATE_KP;
        sky.all(50);

        clock.set(OPENING);
        AuroraPollOutcome outcome = job.executePoll();

        assertThat(outcome.level()).isEqualTo(AlertLevel.MODERATE);
        assertThat(outcome.refreshed()).isTrue();
        assertThat(claude.calls.get(1).alertLevel()).isEqualTo(AlertLevel.STRONG);
        assertThat(rosterThresholds).containsExactly(5, 5);
        assertThat(stateCache.getCurrentLevel()).isEqualTo(AlertLevel.STRONG);
        assertThat(stateCache.getActiveSince()).isEqualTo(since);
        assertThat(stateCache.getLastTriggerKp()).isEqualTo(STRONG_KP);
        assertThat(table.row.getTriggerKp()).isEqualTo(STRONG_KP);

        noaa.kp = STRONG_KP;
        clock.set(OPENING.plusSeconds(300));
        assertThat(job.executePoll().action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        assertThat(claude.calls).hasSize(2);
    }

    @Test
    @DisplayName("a refresh at the standing level takes the poll's Kp")
    void sameLevel_takesThePollsKp() {
        raiseAt("2027-01-14T08:00", 10);
        noaa.kp = 6.0;
        sky.all(50);

        clock.set(OPENING);
        job.executePoll();

        assertThat(stateCache.getLastTriggerKp()).isEqualTo(6.0);
        assertThat(table.row.getTriggerKp()).isEqualTo(6.0);
    }

    // -------------------------------------------------------------------------
    // Polls that never refresh
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a simulation is never refreshed")
    void simulation_neverRefreshes() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        noaa.kp = QUIET_KP;
        stateCache.activateSimulation(AlertLevel.MODERATE,
                new AuroraStateCache.SimulatedNoaaData(6.0, 30.0, -10.0, "G2"));

        clock.set(OPENING);
        job.executePoll();

        assertThat(sky.periods).hasSize(1);
        assertThat(claude.calls).hasSize(1);
    }

    @Test
    @DisplayName("a forecast below MODERATE by day refreshes nothing, and one that recovers does")
    void quietByDay_thenRecovered() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        noaa.kp = QUIET_KP;

        clock.set(OPENING);
        assertThat(job.executePoll().action()).isEqualTo(AuroraStateCache.Action.NONE);
        assertThat(sky.periods).hasSize(1);

        noaa.kp = MODERATE_KP;
        clock.set(OPENING.plusSeconds(300));
        assertThat(job.executePoll().refreshed()).isTrue();
    }

    @Test
    @DisplayName("a poll that CLEARs, and one that holds, never refresh")
    void clearAndHold_neverRefresh() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        noaa.kp = QUIET_KP;
        noaa.withholdReadingsAfter = Instant.parse("2027-01-14T17:30:00Z");

        clock.set(Instant.parse("2027-01-14T18:05:00Z"));
        assertThat(job.executePoll().held()).isTrue();
        clock.set(Instant.parse("2027-01-14T20:00:00Z"));
        assertThat(job.executePoll().action()).isEqualTo(AuroraStateCache.Action.CLEAR);

        assertThat(sky.periods).hasSize(1);
        assertThat(claude.calls).hasSize(1);
    }

    // -------------------------------------------------------------------------
    // NOAA and unread cloud
    // -------------------------------------------------------------------------

    @ParameterizedTest(name = "NOAA answers {0}")
    @CsvSource({"no-readings", "no-forecast", "throws"})
    @DisplayName("NOAA with nothing to give costs nothing and is not a try: the next poll may proceed")
    void noaaEmpty_isNotATry(String fault) {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        noaa.fault = fault;

        for (int i = 0; i < 4; i++) {
            clock.set(OPENING.plusSeconds(300L * i));
            assertThat(job.executePoll().refreshed()).isFalse();
        }
        assertThat(sky.periods).hasSize(1);
        assertThat(claude.calls).hasSize(1);

        noaa.fault = null;
        clock.set(OPENING.plusSeconds(1200));
        assertThat(job.executePoll().refreshed()).isTrue();
    }

    @Test
    @DisplayName("exactly 10% of places with no cloud reading proceeds; they keep tonight's scores")
    void tenPercentUnread_proceeds() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        sky.unreadFirst(10);

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isTrue();

        assertThat(scoreOf(1).summary()).isEqualTo("Scoring 1");
        assertThat(scoreOf(11).summary()).isEqualTo("Scoring 2");
        assertThat(stateCache.getCachedScores()).hasSize(100);
    }

    @Test
    @DisplayName("over 10% unread is tried again 30 minutes later, three times at most")
    void overTenPercentUnread_triesThreeTimesThirtyMinutesApart() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        sky.unreadFirst(11);

        pollAt(OPENING);
        pollAt(OPENING.plusSeconds(1799));
        assertThat(sky.periods).as("not within 30 minutes").hasSize(2);
        pollAt(OPENING.plusSeconds(1800));
        pollAt(OPENING.plusSeconds(3600));
        assertThat(sky.periods).hasSize(4);

        sky.unreadFirst(0);
        pollEveryFiveMinutes(OPENING.plusSeconds(3900), DAWN);
        assertThat(sky.periods).as("the third try was the last").hasSize(4);
        assertThat(claude.calls).hasSize(1);
        assertThat(checkLines()).hasSize(3).last().asString().isEqualTo("Aurora refresh before dark: 0 of 89 "
                + "places changed; paid: no — 11 of 100 places have no cloud reading (try 3 of 3)");
    }

    @Test
    @DisplayName("a new night gets its own three tries")
    void triesAreCountedByNight() {
        raiseAt("2027-01-14T08:00", 10);
        sky.unreadFirst(11);
        pollAt(OPENING);
        pollAt(OPENING.plusSeconds(1800));
        pollAt(OPENING.plusSeconds(3600));
        assertThat(sky.periods).hasSize(4);

        sky.unreadFirst(0);
        pollAt(OPENING.plus(Duration.ofDays(1)).plusSeconds(120));

        assertThat(claude.calls).as("last night's scores are refreshed").hasSize(2);
    }

    @Test
    @DisplayName("a triage that throws is a try, and does not fail the poll")
    void triageThrows_isATry() {
        raiseAt("2027-01-14T08:00", 10);
        sky.fail = true;

        clock.set(OPENING);
        assertThat(job.executePoll().action()).isEqualTo(AuroraStateCache.Action.SUPPRESS);
        sky.fail = false;
        sky.all(50);
        pollAt(OPENING.plusSeconds(300));
        assertThat(claude.calls).hasSize(1);
        pollAt(OPENING.plusSeconds(1800));
        assertThat(claude.calls).hasSize(2);
        assertThat(checkLines()).first().asString().isEqualTo("Aurora refresh before dark: 0 of 0 places "
                + "changed; paid: no — cloud triage failed: Open-Meteo down (try 1 of 3)");
    }

    @ParameterizedTest(name = "the record update {0}")
    @CsvSource({"matches-no-row", "throws"})
    @DisplayName("nothing is paid unless the attempt was recorded first")
    void recordFails_paysNothing(String fault) {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        table.recordFault = fault;

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isFalse();
        assertThat(claude.calls).hasSize(1);
        assertThat(stateCache.getCachedScores()).allMatch(s -> s.summary().equals("Scoring 1"));

        table.recordFault = null;
        pollAt(OPENING.plusSeconds(300));
        assertThat(claude.calls).as("the failure was a try").hasSize(1);
        pollAt(OPENING.plusSeconds(1800));
        assertThat(claude.calls).hasSize(2);
    }

    // -------------------------------------------------------------------------
    // Claude
    // -------------------------------------------------------------------------

    @ParameterizedTest(name = "Claude {0}")
    @CsvSource({"errors", "throws"})
    @DisplayName("a Claude failure keeps every old score and is not paid for again")
    void claudeFails_keepsOldScores(String fault) {
        raiseAt("2027-01-14T08:00", 10);
        List<AuroraForecastScore> before = stateCache.getCachedScores();
        sky.all(50);
        claude.fault = fault;

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isFalse();
        claude.fault = null;
        pollEveryFiveMinutes(OPENING.plusSeconds(300), DUSK.plusSeconds(7200));

        assertThat(claude.calls).hasSize(2);
        assertThat(stateCache.getCachedScores()).isEqualTo(before);
        assertThat(stateCache.getClearLocationCount()).isEqualTo(100);
        assertThat(checkLines()).hasSize(1).first().asString().contains("paid: yes").contains("old scores");
    }

    @Test
    @DisplayName("over 10% of places left unscored keeps every old score")
    void overTenPercentMissing_keepsOldScores() {
        raiseAt("2027-01-14T08:00", 10);
        List<AuroraForecastScore> before = stateCache.getCachedScores();
        sky.all(50);
        claude.omitted = 6;
        claude.standIns = 5;

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isFalse();

        assertThat(stateCache.getCachedScores()).isEqualTo(before);
        assertThat(checkLines()).containsExactly("Aurora refresh before dark: 100 of 100 places changed; "
                + "paid: yes — Claude left 11 of 100 places unscored, old scores kept");
    }

    @Test
    @DisplayName("exactly 10% left unscored applies, and those places keep tonight's scores")
    void tenPercentMissing_keepsTheirScores() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        claude.omitted = 5;
        claude.standIns = 5;

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isTrue();

        assertThat(stateCache.getCachedScores()).hasSize(100)
                .noneMatch(ClaudeAuroraInterpreter::isNotAssessed);
        assertThat(scoreOf(1).summary()).isEqualTo("Scoring 1");
        assertThat(scoreOf(100).summary()).isEqualTo("Scoring 1");
        assertThat(scoreOf(50).summary()).isEqualTo("Scoring 2");
    }

    @Test
    @DisplayName("left unscored or unsampled with last night's scores, a place is left out")
    void earlierNight_missingPlacesAreLeftOut() {
        raiseAt("2027-01-13T22:00", 10);
        sky.unreadFirst(3);
        claude.omitted = 2;

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isTrue();

        assertThat(stateCache.getCachedScores()).hasSize(95).allMatch(s -> s.summary().equals("Scoring 2"));
        assertThat(stateCache.getDarkSkyLocationCount()).isEqualTo(100);
        assertThat(stateCache.getClearLocationCount()).isEqualTo(97);
    }

    @Test
    @DisplayName("an old stand-in is not kept for a place left unscored")
    void oldStandIn_isNotKept() {
        claude.standIns = 1;
        raiseAt("2027-01-14T08:00", 10);
        claude.standIns = 0;
        sky.all(50);
        claude.omitted = 1;
        claude.omitFromStart = true;

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isTrue();

        assertThat(stateCache.getCachedScores()).hasSize(99)
                .noneMatch(s -> s.location().getId() == 1L);
    }

    @ParameterizedTest(name = "while Claude answers, the alert is {0}")
    @CsvSource({"reset", "escalated", "simulated", "rescored"})
    @DisplayName("a result for an alert that moved while Claude answered is dropped whole")
    void movedWhileScoring_isDropped(String move) {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        AtomicHolder<List<Object>> moved = new AtomicHolder<>();
        claude.duringCall = () -> {
            switch (move) {
                case "reset" -> stateCache.reset();
                case "escalated" -> stateCache.evaluate(AlertLevel.STRONG);
                case "simulated" -> stateCache.activateSimulation(AlertLevel.MODERATE,
                        new AuroraStateCache.SimulatedNoaaData(6.0, 30.0, -10.0, "G2"));
                default -> stateCache.updateScores(List.of());
            }
            moved.value = fields();
        };
        AuroraAlertSnapshotEntity rowBefore = table.row;

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isFalse();

        assertThat(fields()).isEqualTo(moved.value);
        assertThat(table.row).as("nothing saved").isSameAs(rowBefore);
        assertThat(checkLines()).containsExactly("Aurora refresh before dark: 100 of 100 places changed; "
                + "paid: yes — the alert moved while scoring, result dropped");
    }

    private List<Object> fields() {
        return java.util.Arrays.asList(stateCache.getCurrentLevel(), stateCache.getActiveSince(),
                stateCache.getCachedScores(), stateCache.getLastTriggerType(), stateCache.getLastTriggerKp(),
                stateCache.getDarkSkyLocationCount(), stateCache.getClearLocationCount(),
                stateCache.getSimulatedData());
    }

    // -------------------------------------------------------------------------
    // A raw reply with places missing from the middle
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a place missing from the middle of the raw reply is unscored and keeps tonight's score")
    void rawReply_middleOmission_isUnscored() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        claude.rawOmits = Set.of("Place 51");

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isTrue();

        assertThat(scoreOf(50).summary()).isEqualTo("Raw Place 50");
        assertThat(scoreOf(51).summary()).isEqualTo("Scoring 1");
        assertThat(scoreOf(52).summary()).isEqualTo("Raw Place 52");
        assertThat(scoreOf(100).summary()).isEqualTo("Raw Place 100");
    }

    @Test
    @DisplayName("eleven places missing from the middle of the raw reply trip the ten percent rule")
    void rawReply_elevenMiddleOmissions_keepTheOldScores() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        claude.rawOmits = IntStream.rangeClosed(41, 51).mapToObj(i -> "Place " + i)
                .collect(Collectors.toSet());

        clock.set(OPENING);
        assertThat(job.executePoll().refreshed()).isFalse();

        assertThat(checkLines()).containsExactly("Aurora refresh before dark: 100 of 100 places changed; "
                + "paid: yes — Claude left 11 of 100 places unscored, old scores kept");
        assertThat(stateCache.getCachedScores()).allMatch(s -> s.summary().equals("Scoring 1"));
    }

    // -------------------------------------------------------------------------
    // Restarts
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a restart before the check still refreshes once, and one after success never pays again")
    void restarts_beforeAndAfter() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        restart();

        pollAt(OPENING);
        assertThat(claude.calls).hasSize(2);
        assertThat(table.row.getRefreshNight()).isEqualTo(JAN_14);

        restart();
        sky.all(10);
        pollEveryFiveMinutes(OPENING.plusSeconds(300), DUSK.plusSeconds(7200));
        assertThat(claude.calls).hasSize(2);
        assertThat(table.row.getRefreshNight()).isEqualTo(JAN_14);
    }

    @Test
    @DisplayName("a restart during the call restores the old scores and does not pay again")
    void restart_duringTheCall() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        AtomicHolder<AuroraAlertSnapshotEntity> atCall = new AtomicHolder<>();
        claude.duringCall = () -> atCall.value = table.copy();
        clock.set(OPENING);
        job.executePoll();
        claude.duringCall = null;
        assertThat(atCall.value.getRefreshNight()).as("recorded before the call").isEqualTo(JAN_14);
        assertThat(atCall.value.getScores()).contains("Scoring 1").doesNotContain("Scoring 2");

        table.row = atCall.value;
        restart();
        pollEveryFiveMinutes(OPENING.plusSeconds(300), DUSK.plusSeconds(7200));

        assertThat(claude.calls).hasSize(2);
        assertThat(stateCache.getCachedScores()).allMatch(s -> s.summary().equals("Scoring 1"));
    }

    @Test
    @DisplayName("a restart after a failed call does not pay again, and the next night may")
    void restart_afterAFailure() {
        raiseAt("2027-01-14T08:00", 10);
        sky.all(50);
        claude.fault = "errors";
        pollAt(OPENING);
        claude.fault = null;

        restart();
        pollEveryFiveMinutes(OPENING.plusSeconds(300), DUSK.plusSeconds(7200));
        assertThat(claude.calls).hasSize(2);

        pollAt(OPENING.plus(Duration.ofDays(1)).plusSeconds(120));
        assertThat(claude.calls).hasSize(3);
    }

    // -------------------------------------------------------------------------
    // Fixture
    // -------------------------------------------------------------------------

    /** Raises an alert with a poll at {@code at}, the whole roster under {@code cloud}% cloud. */
    private void raiseAt(String at, int cloud) {
        raiseAt(LocalDateTime.parse(at).toInstant(ZoneOffset.UTC), cloud);
    }

    private void raiseAt(Instant at, int cloud) {
        sky.all(cloud);
        clock.set(at);
        assertThat(job.executePoll().action()).isEqualTo(AuroraStateCache.Action.NOTIFY);
        log.list.clear();
    }

    private void pollAt(Instant at) {
        clock.set(at);
        job.executePoll();
    }

    private void pollEveryFiveMinutes(Instant from, Instant until) {
        for (Instant at = from; at.isBefore(until); at = at.plusSeconds(300)) {
            pollAt(at);
        }
    }

    private AuroraForecastScore scoreOf(long id) {
        return stateCache.getCachedScores().stream().filter(s -> s.location().getId() == id)
                .findFirst().orElseThrow();
    }

    private List<String> checkLines() {
        return log.list.stream()
                .filter(e -> e.getLevel() == Level.INFO)
                .map(ILoggingEvent::getFormattedMessage)
                .filter(m -> m.startsWith("Aurora refresh before dark"))
                .toList();
    }

    /** A new JVM over the same table. */
    private void restart() {
        stateCache = new AuroraStateCache(clock);
        AuroraAlertSnapshotStore store = new AuroraAlertSnapshotStore(table.repository, locationRepository,
                new ObjectMapper(), clock);
        ModelSelectionService models = mock(ModelSelectionService.class, invocation -> {
            assertThat((RunType) invocation.getArgument(0)).isEqualTo(RunType.AURORA_EVALUATION);
            return EvaluationModel.HAIKU;
        });
        AuroraProperties properties = new AuroraProperties();
        AuroraOrchestrator orchestrator = new AuroraOrchestrator(noaa, sky, stateCache, locationRepository,
                properties, claude.service, models, store, NIGHTS, clock);
        job = new AuroraPollingJob(orchestrator, properties, NIGHTS, mock(DynamicSchedulerService.class), clock);
    }

    private static final class AtomicHolder<T> {
        private T value;
    }

    /** The one-row table, answering the store's queries as the real repository does. */
    private static final class FakeTable {
        private AuroraAlertSnapshotEntity row;
        private String recordFault;

        private final AuroraAlertSnapshotRepository repository =
                mock(AuroraAlertSnapshotRepository.class, invocation -> {
                    switch (invocation.getMethod().getName()) {
                        case "save" -> {
                            row = invocation.getArgument(0);
                            return row;
                        }
                        case "findById" -> {
                            return Optional.ofNullable(row);
                        }
                        case "existsById" -> {
                            return row != null;
                        }
                        case "deleteById" -> {
                            row = null;
                            return null;
                        }
                        case "confirmNight" -> {
                            LocalDate night = invocation.getArgument(0);
                            if (row == null || !(row.getNightDate().isBefore(night)
                                    || row.getHeldLevel() != null)) {
                                return 0;
                            }
                            row.setNightDate(night);
                            row.setHeldLevel(null);
                            row.setHeldTrigger(null);
                            return 1;
                        }
                        case "setHold" -> {
                            row.setHeldLevel(invocation.getArgument(0));
                            row.setHeldTrigger(invocation.getArgument(1));
                            return 1;
                        }
                        case "recordRefresh" -> {
                            if ("throws".equals(recordFault)) {
                                throw new IllegalStateException("db down");
                            }
                            if (recordFault != null || row == null) {
                                return 0;
                            }
                            row.setRefreshNight(invocation.getArgument(0));
                            return 1;
                        }
                        default -> throw new AssertionError("unexpected " + invocation.getMethod().getName());
                    }
                });

        private AuroraAlertSnapshotEntity copy() {
            AuroraAlertSnapshotEntity copy = new AuroraAlertSnapshotEntity();
            copy.setNightDate(row.getNightDate());
            copy.setAlertLevel(row.getAlertLevel());
            copy.setActiveSince(row.getActiveSince());
            copy.setTriggerType(row.getTriggerType());
            copy.setTriggerKp(row.getTriggerKp());
            copy.setDarkSkyCount(row.getDarkSkyCount());
            copy.setClearCount(row.getClearCount());
            copy.setScores(row.getScores());
            copy.setSavedAt(row.getSavedAt());
            copy.setRefreshNight(row.getRefreshNight());
            return copy;
        }
    }

    /**
     * Claude: scores every place sent, 4 stars, summary naming the call. It can leave places out (from the
     * end unless {@link #omitFromStart}), answer stand-ins, fail, or run something while "answering".
     */
    private final class FakeClaude {
        private final List<EvaluationTask.Aurora> calls = new ArrayList<>();
        private int omitted;
        private boolean omitFromStart;
        private int standIns;
        private String fault;
        private Runnable duringCall;
        /** When set, Claude answers in raw JSON omitting these places, read by the real parser. */
        private Set<String> rawOmits;

        private final EvaluationService service = mock(EvaluationService.class, invocation -> {
            assertThat(invocation.getMethod().getName()).isEqualTo("evaluateNow");
            assertThat((BatchTriggerSource) invocation.getArgument(1)).isEqualTo(BatchTriggerSource.SCHEDULED);
            EvaluationTask.Aurora task = invocation.getArgument(0);
            return answer(task);
        });

        private EvaluationResult answer(EvaluationTask.Aurora task) {
            calls.add(task);
            if (duringCall != null) {
                duringCall.run();
            }
            if ("throws".equals(fault)) {
                throw new IllegalStateException("timeout");
            }
            if (fault != null) {
                return new EvaluationResult.Errored("overloaded_error", "busy");
            }
            if (rawOmits != null) {
                return readRawReply(task);
            }
            List<LocationEntity> sent = task.viableLocations();
            List<AuroraForecastScore> scores = new ArrayList<>();
            for (int i = 0; i < sent.size(); i++) {
                boolean leftOut = omitFromStart ? i < omitted : i >= sent.size() - omitted;
                if (leftOut) {
                    continue;
                }
                LocationEntity place = sent.get(i);
                int cloud = task.cloudByLocation().get(place);
                if (i < standIns) {
                    scores.add(new AuroraForecastScore(place, 1, task.alertLevel(), cloud,
                            "Moderate geomagnetic activity — conditions could not be assessed", "–"));
                } else {
                    scores.add(new AuroraForecastScore(place, 4, task.alertLevel(), cloud,
                            "Scoring " + calls.size(), "✓"));
                }
            }
            return new EvaluationResult.Scored(scores);
        }

        private EvaluationResult readRawReply(EvaluationTask.Aurora task) {
            String raw = task.viableLocations().stream()
                    .filter(place -> !rawOmits.contains(place.getName()))
                    .map(place -> "{\"name\":\"" + place.getName() + "\",\"stars\":4,\"summary\":\"Raw "
                            + place.getName() + "\"}")
                    .collect(Collectors.joining(",", "[", "]"));
            ClaudeAuroraInterpreter parser = new ClaudeAuroraInterpreter(mock(AnthropicApiClient.class),
                    new tools.jackson.databind.ObjectMapper(), mock(ModelSelectionService.class),
                    mock(LunarCalculator.class));
            AuroraResultHandler handler = new AuroraResultHandler(parser, mock(AuroraStateCache.class),
                    sky, locationRepository, new AuroraProperties(), mock(JobRunService.class), NIGHTS, clock);
            return handler.handleSyncResult(task, ClaudeSyncOutcome.success(
                    raw, TokenUsage.EMPTY, EvaluationModel.HAIKU, 1), null);
        }
    }

    /** The cloud triage: a figure per place, or no reading, and a record of the periods asked about. */
    private final class FakeSky extends WeatherTriageService {
        private final Map<Long, Integer> cloud = new HashMap<>();
        private final Set<Long> unread = new HashSet<>();
        private final List<TriagePeriod> periods = new ArrayList<>();
        private boolean fail;

        FakeSky() {
            super(null);
        }

        void all(int percent) {
            places.forEach(p -> cloud.put(p.getId(), percent));
        }

        void first(int count, int percent) {
            places.subList(0, count).forEach(p -> cloud.put(p.getId(), percent));
        }

        void unreadFirst(int count) {
            unread.clear();
            places.subList(0, count).forEach(p -> unread.add(p.getId()));
        }

        @Override
        public TriageResult triage(List<LocationEntity> candidates, TriagePeriod period) {
            periods.add(period);
            if (fail) {
                throw new IllegalStateException("Open-Meteo down");
            }
            List<LocationEntity> viable = new ArrayList<>();
            List<LocationEntity> rejected = new ArrayList<>();
            List<LocationEntity> unsampled = new ArrayList<>();
            Map<LocationEntity, Integer> read = new HashMap<>();
            for (LocationEntity place : candidates) {
                if (unread.contains(place.getId())) {
                    unsampled.add(place);
                    continue;
                }
                int percent = cloud.get(place.getId());
                read.put(place, percent);
                (percent < 75 ? viable : rejected).add(place);
            }
            return new TriageResult(viable, rejected, read, unsampled);
        }
    }

    /** NOAA on the test's clock: one Kp for every block, and readings for the blocks that have ended. */
    private final class FakeNoaa extends NoaaSwpcClient {
        private double kp = MODERATE_KP;
        private Double nowKp;
        private double ovation = 5.0;
        private String fault;
        private Instant withholdReadingsAfter;

        FakeNoaa() {
            super(null, new AuroraProperties(), null, Clock.systemUTC());
        }

        private List<KpForecast> blocks() {
            ZonedDateTime from = ZonedDateTime.of(2027, 1, 12, 0, 0, 0, 0, UTC);
            List<KpForecast> blocks = new ArrayList<>();
            for (int i = 0; i < 48; i++) {
                ZonedDateTime start = from.plusHours(3L * i);
                blocks.add(new KpForecast(start, start.plusHours(3), kp));
            }
            return blocks;
        }

        @Override
        public List<KpForecast> fetchKpForecast() {
            return blocks();
        }

        @Override
        public SpaceWeatherData fetchAll() {
            if ("throws".equals(fault)) {
                throw new IllegalStateException("NOAA down");
            }
            Instant now = clock.instant();
            List<KpReading> readings = blocks().stream()
                    .filter(b -> !b.to().toInstant().isAfter(now))
                    .filter(b -> withholdReadingsAfter == null
                            || !b.to().toInstant().isAfter(withholdReadingsAfter))
                    .map(b -> new KpReading(b.from(), nowKp != null ? nowKp : b.kp()))
                    .toList();
            return new SpaceWeatherData("no-readings".equals(fault) ? List.of() : readings,
                    "no-forecast".equals(fault) ? List.of() : blocks(),
                    new OvationReading(now.atZone(UTC), ovation, 55.0), List.of(), List.of());
        }
    }

    /** A clock the test moves by hand. */
    private static final class MovableClock extends Clock {
        private Instant instant = Instant.EPOCH;

        void set(Instant to) {
            instant = to;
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
}
