package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.AuroraStatusResponse;
import com.gregochr.goldenhour.model.CurrentNight;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.aurora.TriggerType;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.Collections;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for the named steps behind {@code AuroraController.getStatus()}: the up-front
 * state read and its order, the simulated and live NOAA signals, the trigger name, the G-scale rule
 * and the response assembly. Every case goes through the public endpoint method with mocked
 * collaborators, so each branch of each private step is pinned by its visible result.
 */
@ExtendWith(MockitoExtension.class)
class AuroraControllerStatusStepsTest {

    private static final ZonedDateTime READING_TIME =
            ZonedDateTime.of(2026, 9, 14, 13, 0, 0, 0, ZoneOffset.UTC);
    private static final ZonedDateTime EARLIER_READING =
            ZonedDateTime.of(2026, 9, 14, 12, 55, 0, 0, ZoneOffset.UTC);

    @Mock
    private AuroraStateCache stateCache;

    @Mock
    private NoaaSwpcClient noaaClient;

    @Mock
    private AuroraForecastRunService forecastRunService;

    private AuroraController controller;

    @BeforeEach
    void setUp() {
        controller = new AuroraController(stateCache, noaaClient, forecastRunService);
    }

    private void stubQuietState() {
        when(stateCache.getSimulatedData()).thenReturn(null);
        when(stateCache.getCurrentLevel()).thenReturn(AlertLevel.QUIET);
        when(stateCache.isActive()).thenReturn(false);
        when(stateCache.getCachedScores()).thenReturn(List.of());
        when(stateCache.getDarkSkyLocationCount()).thenReturn(0);
        when(stateCache.getClearLocationCount()).thenReturn(null);
        when(stateCache.getLastTriggerType()).thenReturn(null);
        when(stateCache.getLastTriggerKp()).thenReturn(null);
        when(stateCache.getActiveSince()).thenReturn(null);
        when(forecastRunService.currentNight()).thenReturn(null);
    }

    private void stubEmptyNoaa() {
        when(noaaClient.getOrRefreshAsyncKp()).thenReturn(List.of());
        when(noaaClient.getOrRefreshAsyncOvation()).thenReturn(null);
        when(noaaClient.getOrRefreshAsyncSolarWind()).thenReturn(List.of());
    }

    private void assertNowInUtc(ZonedDateTime stamp) {
        assertThat(stamp).isNotNull();
        assertThat(stamp.getOffset()).isEqualTo(ZoneOffset.UTC);
        assertThat(Duration.between(stamp, ZonedDateTime.now(ZoneOffset.UTC)).abs())
                .isLessThan(Duration.ofSeconds(5));
    }

    @Test
    @DisplayName("state is read once, simulation first, the night before any NOAA call")
    void getStatus_readsStateInOrderBeforeNoaa() {
        stubQuietState();
        stubEmptyNoaa();

        controller.getStatus();

        InOrder order = inOrder(stateCache, forecastRunService, noaaClient);
        order.verify(stateCache).getSimulatedData();
        order.verify(stateCache).getCurrentLevel();
        order.verify(stateCache).isActive();
        order.verify(stateCache).getCachedScores();
        order.verify(stateCache).getDarkSkyLocationCount();
        order.verify(stateCache).getClearLocationCount();
        order.verify(stateCache).getLastTriggerType();
        order.verify(stateCache).getLastTriggerKp();
        order.verify(stateCache).getActiveSince();
        order.verify(forecastRunService).currentNight();
        order.verify(noaaClient).getOrRefreshAsyncKp();
        order.verify(noaaClient).getOrRefreshAsyncOvation();
        order.verify(noaaClient).getOrRefreshAsyncSolarWind();
        order.verifyNoMoreInteractions();
    }

    @Test
    @DisplayName("a simulation answers with its own values, its own G-scale, a fresh UTC stamp and no NOAA call")
    void getStatus_simulated_usesSimulationAndSkipsNoaa() {
        stubQuietState();
        when(stateCache.getSimulatedData())
                .thenReturn(new AuroraStateCache.SimulatedNoaaData(7.0, 55.5, -12.25, "G3"));
        when(stateCache.getLastTriggerKp()).thenReturn(5.0);

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.simulated()).isTrue();
        assertThat(status.kp()).isEqualTo(7.0);
        assertThat(status.ovationProbability()).isEqualTo(55.5);
        assertThat(status.bzNanoTesla()).isEqualTo(-12.25);
        assertThat(status.gScale()).isEqualTo("G3");
        assertThat(status.forecastKp()).isEqualTo(5.0);
        assertNowInUtc(status.updatedAt());
        verifyNoInteractions(noaaClient);
    }

    @Test
    @DisplayName("a simulation with no G-scale answers null, even when the trigger Kp would give one")
    void getStatus_simulatedWithNullGScale_staysNull() {
        stubQuietState();
        when(stateCache.getSimulatedData())
                .thenReturn(new AuroraStateCache.SimulatedNoaaData(8.0, 1.0, 2.0, null));
        when(stateCache.getLastTriggerKp()).thenReturn(8.0);

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.simulated()).isTrue();
        assertThat(status.gScale()).isNull();
    }

    @Test
    @DisplayName("live: the last Kp, the OVATION probability and the last Bz are served, stamped at the Kp reading")
    void getStatus_live_servesLatestOfEach() {
        stubQuietState();
        when(noaaClient.getOrRefreshAsyncKp()).thenReturn(List.of(
                new KpReading(EARLIER_READING, 2.0), new KpReading(READING_TIME, 3.33)));
        when(noaaClient.getOrRefreshAsyncOvation())
                .thenReturn(new OvationReading(READING_TIME, 42.5, 54.0));
        when(noaaClient.getOrRefreshAsyncSolarWind()).thenReturn(List.of(
                new SolarWindReading(EARLIER_READING, 1.0, 400.0, 5.0),
                new SolarWindReading(READING_TIME, -6.5, 450.0, 6.0)));

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.simulated()).isFalse();
        assertThat(status.kp()).isEqualTo(3.33);
        assertThat(status.updatedAt()).isEqualTo(READING_TIME);
        assertThat(status.ovationProbability()).isEqualTo(42.5);
        assertThat(status.bzNanoTesla()).isEqualTo(-6.5);
        assertThat(status.gScale()).isNull();
    }

    @Test
    @DisplayName("live: an empty Kp list leaves Kp null and updatedAt at now, and the other reads still run")
    void getStatus_liveEmptyKp_kpNullUpdatedAtNow() {
        stubQuietState();
        when(noaaClient.getOrRefreshAsyncKp()).thenReturn(List.of());
        when(noaaClient.getOrRefreshAsyncOvation())
                .thenReturn(new OvationReading(READING_TIME, 10.0, 54.0));
        when(noaaClient.getOrRefreshAsyncSolarWind())
                .thenReturn(List.of(new SolarWindReading(READING_TIME, -3.0, 400.0, 5.0)));

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.kp()).isNull();
        assertNowInUtc(status.updatedAt());
        assertThat(status.ovationProbability()).isEqualTo(10.0);
        assertThat(status.bzNanoTesla()).isEqualTo(-3.0);
    }

    @Test
    @DisplayName("live: a null OVATION reading leaves the probability null and the rest served")
    void getStatus_liveNullOvation_probabilityNull() {
        stubQuietState();
        when(noaaClient.getOrRefreshAsyncKp()).thenReturn(List.of(new KpReading(READING_TIME, 4.0)));
        when(noaaClient.getOrRefreshAsyncOvation()).thenReturn(null);
        when(noaaClient.getOrRefreshAsyncSolarWind())
                .thenReturn(List.of(new SolarWindReading(READING_TIME, 2.5, 400.0, 5.0)));

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.ovationProbability()).isNull();
        assertThat(status.kp()).isEqualTo(4.0);
        assertThat(status.bzNanoTesla()).isEqualTo(2.5);
    }

    @Test
    @DisplayName("live: an empty solar wind list leaves Bz null and the rest served")
    void getStatus_liveEmptySolarWind_bzNull() {
        stubQuietState();
        when(noaaClient.getOrRefreshAsyncKp()).thenReturn(List.of(new KpReading(READING_TIME, 4.0)));
        when(noaaClient.getOrRefreshAsyncOvation())
                .thenReturn(new OvationReading(READING_TIME, 20.0, 54.0));
        when(noaaClient.getOrRefreshAsyncSolarWind()).thenReturn(List.of());

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.bzNanoTesla()).isNull();
        assertThat(status.kp()).isEqualTo(4.0);
        assertThat(status.ovationProbability()).isEqualTo(20.0);
    }

    @Test
    @DisplayName("a throw from the Kp read stops the NOAA reads: nothing but a fresh stamp is served")
    void getStatus_kpThrows_skipsOvationAndSolarWind() {
        stubQuietState();
        when(noaaClient.getOrRefreshAsyncKp()).thenThrow(new IllegalStateException("noaa down"));

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.kp()).isNull();
        assertThat(status.ovationProbability()).isNull();
        assertThat(status.bzNanoTesla()).isNull();
        assertNowInUtc(status.updatedAt());
        verify(noaaClient).getOrRefreshAsyncKp();
        verifyNoMoreInteractions(noaaClient);
    }

    @Test
    @DisplayName("a throw from the OVATION read keeps Kp and its stamp and skips the solar wind")
    void getStatus_ovationThrows_keepsKpSkipsSolarWind() {
        stubQuietState();
        when(noaaClient.getOrRefreshAsyncKp()).thenReturn(List.of(new KpReading(READING_TIME, 5.5)));
        when(noaaClient.getOrRefreshAsyncOvation()).thenAnswer(invocation -> {
            throw new IOException("checked failure");
        });

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.kp()).isEqualTo(5.5);
        assertThat(status.updatedAt()).isEqualTo(READING_TIME);
        assertThat(status.ovationProbability()).isNull();
        assertThat(status.bzNanoTesla()).isNull();
        assertThat(status.gScale()).isEqualTo("G1");
        verify(noaaClient).getOrRefreshAsyncKp();
        verify(noaaClient).getOrRefreshAsyncOvation();
        verifyNoMoreInteractions(noaaClient);
    }

    @Test
    @DisplayName("a throw from the solar wind read keeps Kp and the OVATION probability")
    void getStatus_solarWindThrows_keepsKpAndOvation() {
        stubQuietState();
        when(noaaClient.getOrRefreshAsyncKp()).thenReturn(List.of(new KpReading(READING_TIME, 2.0)));
        when(noaaClient.getOrRefreshAsyncOvation())
                .thenReturn(new OvationReading(READING_TIME, 33.0, 54.0));
        when(noaaClient.getOrRefreshAsyncSolarWind()).thenThrow(new IllegalStateException("late"));

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.kp()).isEqualTo(2.0);
        assertThat(status.ovationProbability()).isEqualTo(33.0);
        assertThat(status.bzNanoTesla()).isNull();
    }

    @ParameterizedTest(name = "trigger Kp {0} gives G-scale {1}")
    @CsvSource(nullValues = "null", value = {
        "0.0,null", "4.99,null", "5.0,G1", "5.99,G1", "6.0,G2", "6.99,G2", "7.0,G3",
        "7.99,G3", "8.0,G4", "8.99,G4", "9.0,G5"})
    @DisplayName("live: the G-scale follows the trigger Kp when there is one, over the live Kp")
    void getStatus_liveGScale_followsTriggerKp(Double triggerKp, String expected) {
        stubQuietState();
        when(stateCache.getLastTriggerKp()).thenReturn(triggerKp);
        when(noaaClient.getOrRefreshAsyncKp()).thenReturn(List.of(new KpReading(READING_TIME, 9.0)));
        when(noaaClient.getOrRefreshAsyncOvation()).thenReturn(null);
        when(noaaClient.getOrRefreshAsyncSolarWind()).thenReturn(List.of());

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.gScale()).isEqualTo(expected);
    }

    @Test
    @DisplayName("live: with no trigger Kp the G-scale falls back to the live Kp")
    void getStatus_liveGScale_nullTriggerKpUsesLiveKp() {
        stubQuietState();
        when(noaaClient.getOrRefreshAsyncKp()).thenReturn(List.of(new KpReading(READING_TIME, 6.5)));
        when(noaaClient.getOrRefreshAsyncOvation()).thenReturn(null);
        when(noaaClient.getOrRefreshAsyncSolarWind()).thenReturn(List.of());

        assertThat(controller.getStatus().getBody().gScale()).isEqualTo("G2");
    }

    @Test
    @DisplayName("live: with no trigger Kp and no live Kp the G-scale is null")
    void getStatus_liveGScale_nothingToDeriveFromIsNull() {
        stubQuietState();
        stubEmptyNoaa();

        assertThat(controller.getStatus().getBody().gScale()).isNull();
    }

    @Test
    @DisplayName("trigger name: none is null, the look-ahead is forecast, a real-time trigger is realtime")
    void getStatus_triggerTypeNames() {
        stubQuietState();
        when(stateCache.getLastTriggerType())
                .thenReturn(null, TriggerType.FORECAST_LOOKAHEAD, TriggerType.REALTIME);
        stubEmptyNoaa();

        assertThat(controller.getStatus().getBody().triggerType()).isNull();
        assertThat(controller.getStatus().getBody().triggerType()).isEqualTo("forecast");
        assertThat(controller.getStatus().getBody().triggerType()).isEqualTo("realtime");
    }

    @Test
    @DisplayName("a missing level reads as QUIET with QUIET's colour and description")
    void getStatus_nullLevel_defaultsToQuiet() {
        stubQuietState();
        when(stateCache.getCurrentLevel()).thenReturn(null);
        stubEmptyNoaa();

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.level()).isEqualTo(AlertLevel.QUIET);
        assertThat(status.hexColour()).isEqualTo("#33ff33");
        assertThat(status.description()).isEqualTo("No significant activity");
    }

    @Test
    @DisplayName("a STRONG level carries its own colour and description")
    void getStatus_strongLevel_carriesItsOwnColour() {
        stubQuietState();
        when(stateCache.getCurrentLevel()).thenReturn(AlertLevel.STRONG);
        stubEmptyNoaa();

        AuroraStatusResponse status = controller.getStatus().getBody();

        assertThat(status.level()).isEqualTo(AlertLevel.STRONG);
        assertThat(status.hexColour()).isEqualTo("#ff0000");
        assertThat(status.description()).isEqualTo("Strong storm — aurora likely across the UK");
    }

    @Test
    @DisplayName("the state fields and the night are relayed exactly; a null night gives two nulls")
    void getStatus_relaysStateAndNight() {
        stubQuietState();
        Instant since = Instant.parse("2026-09-14T20:00:00Z");
        Instant endsAt = Instant.parse("2026-09-15T05:00:00Z");
        when(stateCache.isActive()).thenReturn(true);
        when(stateCache.getCachedScores())
                .thenReturn(Collections.nCopies(3, mock(AuroraForecastScore.class)));
        when(stateCache.getDarkSkyLocationCount()).thenReturn(12);
        when(stateCache.getClearLocationCount()).thenReturn(7, (Integer) null);
        when(stateCache.getActiveSince()).thenReturn(since);
        when(forecastRunService.currentNight())
                .thenReturn(new CurrentNight(LocalDate.of(2026, 9, 14), endsAt), null);
        stubEmptyNoaa();

        AuroraStatusResponse first = controller.getStatus().getBody();
        AuroraStatusResponse second = controller.getStatus().getBody();

        assertThat(first.active()).isTrue();
        assertThat(first.eligibleLocations()).isEqualTo(3);
        assertThat(first.darkSkyLocationCount()).isEqualTo(12);
        assertThat(first.clearLocationCount()).isEqualTo(7);
        assertThat(first.detectedAt()).isEqualTo(since);
        assertThat(first.currentNightDate()).isEqualTo(LocalDate.of(2026, 9, 14));
        assertThat(first.currentNightEndsAt()).isEqualTo(endsAt);
        assertThat(second.clearLocationCount()).isNull();
        assertThat(second.currentNightDate()).isNull();
        assertThat(second.currentNightEndsAt()).isNull();
    }
}
