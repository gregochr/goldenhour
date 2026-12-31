package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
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
import java.util.List;
import java.util.Optional;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for the named steps of {@link AuroraOrchestrator#runForecastLookahead}: the deferred
 * CLEAR a held night leaves for the first daylight poll, the action the one evaluation drives, and
 * the NOTIFY's snapshot fetch and standing-alert save. Reached through the poll, since each step is
 * private; every collaborator is a mock.
 */
@ExtendWith(MockitoExtension.class)
class AuroraOrchestratorForecastStepsTest {

    private static final ZoneId UTC = ZoneId.of("UTC");
    private static final TonightWindow TONIGHT =
            new TonightWindow(utc("2027-01-14T17:30"), utc("2027-01-15T07:00"));
    private static final LocalDate NIGHT = LocalDate.of(2027, 1, 14);
    private static final ZonedDateTime DAYLIGHT = utc("2027-01-14T12:00");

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

    private final LocationEntity kielder = LocationEntity.builder()
            .id(1L).name("Kielder").lat(55.23).lon(-2.58).bortleClass(2).build();
    private final SpaceWeatherData noaaSnapshot =
            new SpaceWeatherData(List.of(), List.of(), null, List.of(), List.of());

    @BeforeEach
    void setUp() {
        orchestrator = new AuroraOrchestrator(noaaClient, weatherTriage, stateCache,
                locationRepository, new AuroraProperties(), evaluationService, modelSelectionService,
                snapshotStore, new AuroraNightWindows(new SolarService()),
                Clock.fixed(Instant.parse("2027-01-14T12:00:00Z"), UTC));
    }

    // -------------------------------------------------------------------------
    // clearDeferredHold
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a held night's first daylight poll evaluates the held level, clears the store on CLEAR, "
            + "and reads nothing from NOAA")
    void runForecastLookahead_deferredHoldCleared_clearsStoreAndReadsNothing() {
        holdAnAlertThroughANightPoll();
        when(stateCache.evaluate(AlertLevel.QUIET)).thenReturn(
                new AuroraStateCache.Evaluation(AuroraStateCache.Action.CLEAR, AlertLevel.QUIET,
                        AlertLevel.MODERATE));

        AuroraPollOutcome outcome = orchestrator.runForecastLookahead(
                new TonightWindow(utc("2027-01-15T17:30"), utc("2027-01-16T06:30")),
                utc("2027-01-15T07:30"));

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(false, AlertLevel.QUIET,
                AuroraStateCache.Action.CLEAR, TriggerType.FORECAST_LOOKAHEAD));
        verify(snapshotStore).clear();
        verify(noaaClient, never()).fetchKpForecast();
    }

    @Test
    @DisplayName("a deferred evaluation that does not CLEAR leaves the store alone and keeps the hold's trigger")
    void runForecastLookahead_deferredHoldNotCleared_leavesStoreAlone() {
        holdAnAlertThroughANightPoll();
        when(stateCache.evaluate(AlertLevel.QUIET)).thenReturn(
                new AuroraStateCache.Evaluation(AuroraStateCache.Action.SUPPRESS, AlertLevel.MODERATE,
                        AlertLevel.MODERATE));

        AuroraPollOutcome outcome = orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-15T07:30"));

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(false, AlertLevel.QUIET,
                AuroraStateCache.Action.SUPPRESS, TriggerType.FORECAST_LOOKAHEAD));
        verify(snapshotStore, never()).clear();
    }

    @Test
    @DisplayName("the deferred evaluation is one-shot: the next daylight poll reads the forecast again")
    void runForecastLookahead_afterDeferredHold_nextPollReadsTheForecast() {
        holdAnAlertThroughANightPoll();
        when(stateCache.evaluate(AlertLevel.QUIET)).thenReturn(
                new AuroraStateCache.Evaluation(AuroraStateCache.Action.CLEAR, AlertLevel.QUIET,
                        AlertLevel.MODERATE));
        when(noaaClient.fetchKpForecast()).thenReturn(List.of());
        orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-15T07:30"));

        AuroraPollOutcome next = orchestrator.runForecastLookahead(TONIGHT, utc("2027-01-15T08:30"));

        assertThat(next).isEqualTo(new AuroraPollOutcome(false, AlertLevel.QUIET,
                AuroraStateCache.Action.NONE, TriggerType.FORECAST_LOOKAHEAD));
        verify(noaaClient).fetchKpForecast();
        verify(stateCache, times(1)).evaluate(AlertLevel.QUIET);
    }

    // -------------------------------------------------------------------------
    // actOnForecastEvaluation
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a SUPPRESS confirms the standing alert for tonight's night and scores nothing")
    void runForecastLookahead_suppress_confirmsTheAlert() {
        alertWorthyForecast();
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE)).thenReturn(evaluation(AuroraStateCache.Action.SUPPRESS));
        AuroraStateCache.RealAlertView view = aView();
        when(stateCache.realAlertView()).thenReturn(Optional.of(view));

        AuroraPollOutcome outcome = orchestrator.runForecastLookahead(TONIGHT, DAYLIGHT);

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(false, AlertLevel.MODERATE,
                AuroraStateCache.Action.SUPPRESS, TriggerType.FORECAST_LOOKAHEAD));
        ArgumentCaptor<Supplier<Optional<AuroraStateCache.RealAlertView>>> viewer =
                ArgumentCaptor.forClass(Supplier.class);
        verify(snapshotStore).confirm(eq(NIGHT), viewer.capture());
        assertThat(viewer.getValue().get()).contains(view);
        verifyNoInteractions(locationRepository, evaluationService);
        verify(noaaClient, never()).fetchAll();
    }

    @Test
    @DisplayName("an evaluation that is neither NOTIFY nor SUPPRESS touches no store and scores nothing")
    void runForecastLookahead_clear_touchesNoStore() {
        alertWorthyForecast();
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE)).thenReturn(evaluation(AuroraStateCache.Action.CLEAR));

        AuroraPollOutcome outcome = orchestrator.runForecastLookahead(TONIGHT, DAYLIGHT);

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(false, AlertLevel.MODERATE,
                AuroraStateCache.Action.CLEAR, TriggerType.FORECAST_LOOKAHEAD));
        verifyNoInteractions(snapshotStore, locationRepository, evaluationService);
    }

    // -------------------------------------------------------------------------
    // scoreForecastNotify
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("a NOTIFY with the snapshot fetched beforehand scores once with it and saves the alert after")
    void runForecastLookahead_notifyWithSnapshot_scoresThenSaves() {
        alertWorthyForecast();
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(true);
        when(noaaClient.fetchAll()).thenReturn(noaaSnapshot);
        when(stateCache.evaluate(AlertLevel.MODERATE)).thenReturn(evaluation(AuroraStateCache.Action.NOTIFY));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(List.of());
        AuroraStateCache.RealAlertView view = aView();
        when(stateCache.realAlertView()).thenReturn(Optional.of(view));

        AuroraPollOutcome outcome = orchestrator.runForecastLookahead(TONIGHT, DAYLIGHT);

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(false, AlertLevel.MODERATE,
                AuroraStateCache.Action.NOTIFY, TriggerType.FORECAST_LOOKAHEAD));
        InOrder order = inOrder(noaaClient, stateCache, locationRepository, snapshotStore);
        order.verify(stateCache).wouldNotify(AlertLevel.MODERATE);
        order.verify(noaaClient).fetchAll();
        order.verify(stateCache).evaluate(AlertLevel.MODERATE);
        order.verify(stateCache).updateTrigger(TriggerType.FORECAST_LOOKAHEAD, 5.33);
        order.verify(locationRepository).findByBortleClassLessThanEqualAndEnabledTrue(4);
        order.verify(stateCache).updateScores(List.of());
        order.verify(snapshotStore).save(view, NIGHT);
        verify(noaaClient, times(1)).fetchAll();
    }

    @Test
    @DisplayName("a NOTIFY the pre-check missed fetches the snapshot after the evaluation, then scores and saves")
    void runForecastLookahead_notifyWithoutSnapshot_fetchesAfterTheEvaluation() {
        alertWorthyForecast();
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE)).thenReturn(evaluation(AuroraStateCache.Action.NOTIFY));
        when(noaaClient.fetchAll()).thenReturn(noaaSnapshot);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(List.of());
        AuroraStateCache.RealAlertView view = aView();
        when(stateCache.realAlertView()).thenReturn(Optional.of(view));

        orchestrator.runForecastLookahead(TONIGHT, DAYLIGHT);

        InOrder order = inOrder(noaaClient, stateCache, snapshotStore);
        order.verify(stateCache).evaluate(AlertLevel.MODERATE);
        order.verify(noaaClient).fetchAll();
        order.verify(stateCache).updateTrigger(TriggerType.FORECAST_LOOKAHEAD, 5.33);
        order.verify(stateCache).updateScores(List.of());
        order.verify(snapshotStore).save(view, NIGHT);
    }

    @Test
    @DisplayName("a NOTIFY whose late fetch fails scores nothing, saves the unscored alert, and still reports NOTIFY")
    void runForecastLookahead_lateFetchFails_savesUnscoredAlert() {
        alertWorthyForecast();
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(false);
        when(stateCache.evaluate(AlertLevel.MODERATE)).thenReturn(evaluation(AuroraStateCache.Action.NOTIFY));
        when(noaaClient.fetchAll()).thenThrow(new IllegalStateException("noaa down"));
        AuroraStateCache.RealAlertView view = aView();
        when(stateCache.realAlertView()).thenReturn(Optional.of(view));

        AuroraPollOutcome outcome = orchestrator.runForecastLookahead(TONIGHT, DAYLIGHT);

        assertThat(outcome).isEqualTo(new AuroraPollOutcome(false, AlertLevel.MODERATE,
                AuroraStateCache.Action.NOTIFY, TriggerType.FORECAST_LOOKAHEAD));
        verify(snapshotStore).save(view, NIGHT);
        verifyNoInteractions(locationRepository, evaluationService);
        verify(stateCache, never()).updateTrigger(TriggerType.FORECAST_LOOKAHEAD, 5.33);
    }

    @Test
    @DisplayName("a scoring that throws still saves the standing alert, and the exception reaches the caller")
    void runForecastLookahead_scoringThrows_stillSavesTheAlert() {
        alertWorthyForecast();
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(true);
        when(noaaClient.fetchAll()).thenReturn(noaaSnapshot);
        when(stateCache.evaluate(AlertLevel.MODERATE)).thenReturn(evaluation(AuroraStateCache.Action.NOTIFY));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4))
                .thenThrow(new IllegalStateException("db down"));
        AuroraStateCache.RealAlertView view = aView();
        when(stateCache.realAlertView()).thenReturn(Optional.of(view));

        assertThatThrownBy(() -> orchestrator.runForecastLookahead(TONIGHT, DAYLIGHT))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("db down");

        verify(snapshotStore).save(view, NIGHT);
        verify(stateCache, never()).updateScores(List.of());
    }

    @Test
    @DisplayName("a NOTIFY with no standing real alert to save (a simulation or reset) saves nothing")
    void runForecastLookahead_notifyWithNoRealAlert_savesNothing() {
        alertWorthyForecast();
        when(stateCache.wouldNotify(AlertLevel.MODERATE)).thenReturn(true);
        when(noaaClient.fetchAll()).thenReturn(noaaSnapshot);
        when(stateCache.evaluate(AlertLevel.MODERATE)).thenReturn(evaluation(AuroraStateCache.Action.NOTIFY));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(List.of());
        when(stateCache.realAlertView()).thenReturn(Optional.empty());

        orchestrator.runForecastLookahead(TONIGHT, DAYLIGHT);

        verifyNoInteractions(snapshotStore);
        verify(stateCache).updateScores(List.of());
        verify(noaaClient, times(1)).fetchAll();
    }

    // -------------------------------------------------------------------------
    // Fixtures
    // -------------------------------------------------------------------------

    /** NOAA forecasts Kp 5.33 for 21:00 to midnight: MODERATE, alert-worthy. */
    private void alertWorthyForecast() {
        when(noaaClient.fetchKpForecast()).thenReturn(List.of(block("2027-01-14T21:00", 5.33)));
    }

    /**
     * A night poll at 21:20 with 18:00-21:00's reading still due and a CLEAR pending: it holds at
     * QUIET, which leaves {@code pendingHold} for the first daylight poll.
     */
    private void holdAnAlertThroughANightPoll() {
        SpaceWeatherData data = new SpaceWeatherData(List.of(),
                List.of(block("2027-01-14T18:00", 2.0), block("2027-01-14T21:00", 2.0)), null,
                List.of(), List.of());
        when(noaaClient.fetchAll()).thenReturn(data);
        when(stateCache.wouldClear(AlertLevel.QUIET)).thenReturn(true);

        AuroraPollOutcome held = orchestrator.runNightPoll(TONIGHT, utc("2027-01-14T21:20"));

        assertThat(held).isEqualTo(AuroraPollOutcome.held(AlertLevel.QUIET, TriggerType.FORECAST_LOOKAHEAD));
        verify(snapshotStore).hold(AlertLevel.QUIET, TriggerType.FORECAST_LOOKAHEAD);
    }

    private static AuroraStateCache.Evaluation evaluation(AuroraStateCache.Action action) {
        return new AuroraStateCache.Evaluation(action, AlertLevel.MODERATE, null);
    }

    private AuroraStateCache.RealAlertView aView() {
        return new AuroraStateCache.RealAlertView(AlertLevel.MODERATE, Instant.parse("2027-01-14T19:30:00Z"),
                TriggerType.FORECAST_LOOKAHEAD, 5.33, 1, 1,
                List.of(new AuroraForecastScore(kielder, 4, AlertLevel.MODERATE, 10, "s", "d")));
    }

    private static ZonedDateTime utc(String localDateTime) {
        return LocalDateTime.parse(localDateTime).atZone(UTC);
    }

    private static KpForecast block(String fromUtc, double kp) {
        ZonedDateTime from = utc(fromUtc);
        return new KpForecast(from, from.plusHours(3), kp);
    }
}
