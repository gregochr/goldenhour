package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.AuroraForecastResultEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastRunRequest;
import com.gregochr.goldenhour.model.AuroraForecastRunResponse;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.AuroraForecastResultRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.solarutils.SolarCalculator;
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
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for the named steps {@link AuroraForecastRunService#runForecast} is split into:
 * one case per branch, with the order of every collaborator call pinned. Complements
 * {@link AuroraForecastRunServiceTest}, which it does not replace.
 */
@ExtendWith(MockitoExtension.class)
class AuroraForecastRunServiceStepsTest {

    private static final ZoneId UTC = ZoneId.of("UTC");

    /** 22:00 UTC on 10 Feb 2027: the night of the 10th is in progress. */
    private static final Clock CLOCK = Clock.fixed(Instant.parse("2027-02-10T22:00:00Z"), ZoneOffset.UTC);

    private static final LocalDate FEB_9 = LocalDate.of(2027, 2, 9);
    private static final LocalDate FEB_10 = LocalDate.of(2027, 2, 10);
    private static final LocalDate FEB_11 = LocalDate.of(2027, 2, 11);

    /** The night of the 11th, same shape as {@link #WINDOW_10}. */
    private static final TonightWindow WINDOW_11 = new TonightWindow(
            ZonedDateTime.of(2027, 2, 11, 20, 35, 0, 0, UTC), ZonedDateTime.of(2027, 2, 12, 3, 25, 0, 0, UTC));

    /** The night of the 10th: civil dusk 20:00 + 35 min to civil dawn 04:00 - 35 min next morning. */
    private static final TonightWindow WINDOW_10 = new TonightWindow(
            ZonedDateTime.of(2027, 2, 10, 20, 35, 0, 0, UTC), ZonedDateTime.of(2027, 2, 11, 3, 25, 0, 0, UTC));

    /** What is left of the night of the 10th at {@link #CLOCK}. */
    private static final TriagePeriod TONIGHT_HOURS =
            TriagePeriod.fromNow(Instant.parse("2027-02-10T22:00:00Z"), Instant.parse("2027-02-11T03:25:00Z"));

    @Mock private NoaaSwpcClient noaaClient;
    @Mock private WeatherTriageService weatherTriage;
    @Mock private ClaudeAuroraInterpreter claudeInterpreter;
    @Mock private LocationRepository locationRepository;
    @Mock private AuroraForecastResultRepository resultRepository;
    @Mock private SolarCalculator solarCalculator;
    @Mock private AuroraStateCache stateCache;
    @Mock private AuroraForecastResultWriter resultWriter;

    private AuroraForecastRunService service;

    @BeforeEach
    void setUp() {
        service = new AuroraForecastRunService(noaaClient, weatherTriage, claudeInterpreter,
                locationRepository, resultRepository, new AuroraProperties(), TestNightWindows.over(solarCalculator),
                stateCache, resultWriter, CLOCK);
    }

    private void stubDusk(LocalDate... dates) {
        for (LocalDate d : dates) {
            when(solarCalculator.civilDusk(AuroraForecastRunService.DURHAM_LAT,
                    AuroraForecastRunService.DURHAM_LON, d, UTC)).thenReturn(LocalDateTime.of(d, LocalTime.of(20, 0)));
        }
    }

    private void stubDawn(LocalDate... dates) {
        for (LocalDate d : dates) {
            when(solarCalculator.civilDawn(AuroraForecastRunService.DURHAM_LAT,
                    AuroraForecastRunService.DURHAM_LON, d, UTC)).thenReturn(LocalDateTime.of(d, LocalTime.of(4, 0)));
        }
    }

    private static LocationEntity place(String name) {
        return LocationEntity.builder().name(name).build();
    }

    private static KpForecast block(String from, String to, double kp) {
        return new KpForecast(ZonedDateTime.parse(from), ZonedDateTime.parse(to), kp);
    }

    private static SpaceWeatherData weather(KpForecast... forecast) {
        return new SpaceWeatherData(List.of(), List.of(forecast),
                new OvationReading(ZonedDateTime.parse("2027-02-10T22:00:00Z"), 10.0, 55.0), List.of(), List.of());
    }

    private static AuroraForecastRunRequest request(LocalDate... nights) {
        return new AuroraForecastRunRequest(List.of(nights));
    }

    @Test
    @DisplayName("a null night list returns the empty response without touching any collaborator")
    void runForecast_nullNights_returnsEmptyResponse() {
        AuroraForecastRunResponse response = service.runForecast(new AuroraForecastRunRequest(null));

        assertThat(response.nights()).isEmpty();
        assertThat(response.totalClaudeCalls()).isZero();
        assertThat(response.estimatedCost()).isEqualTo("~$0.00");
        verifyNoInteractions(noaaClient, stateCache, locationRepository, claudeInterpreter, resultWriter);
    }

    @Test
    @DisplayName("an empty night list returns the empty response without touching any collaborator")
    void runForecast_emptyNights_returnsEmptyResponse() {
        AuroraForecastRunResponse response = service.runForecast(new AuroraForecastRunRequest(List.of()));

        assertThat(response.nights()).isEmpty();
        assertThat(response.estimatedCost()).isEqualTo("~$0.00");
        verifyNoInteractions(noaaClient, stateCache, locationRepository, claudeInterpreter, resultWriter);
    }

    @Test
    @DisplayName("a night whose window has ended is skipped with nothing queried and nothing written")
    void runForecast_closedNight_isSkippedUntouched() {
        stubDusk(FEB_9);
        stubDawn(FEB_10, FEB_11);
        when(noaaClient.fetchAll()).thenReturn(weather());

        AuroraForecastRunResponse response = service.runForecast(request(FEB_9));

        assertThat(response.nights()).containsExactly(new AuroraForecastRunResponse.NightResult(
                FEB_9, "window_closed", 0, 0, 0.0,
                "That night has already ended — its stored results were left untouched"));
        assertThat(response.totalClaudeCalls()).isZero();
        verifyNoInteractions(locationRepository, claudeInterpreter, resultWriter, weatherTriage);
    }

    @Test
    @DisplayName("a night with Kp below 1 clears the night and reports no_activity at the window's Kp")
    void runForecast_quietNight_clearsNight() {
        stubDusk(FEB_10);
        stubDawn(FEB_10, FEB_11);
        when(noaaClient.fetchAll()).thenReturn(weather(block("2027-02-10T21:00:00Z", "2027-02-11T00:00:00Z", 0.67)));

        AuroraForecastRunResponse response = service.runForecast(request(FEB_10));

        assertThat(response.nights()).containsExactly(new AuroraForecastRunResponse.NightResult(
                FEB_10, "no_activity", 0, 0, 0.67, "No significant geomagnetic activity"));
        verify(resultWriter).replaceNightResults(FEB_10, List.of(), false);
        verifyNoInteractions(locationRepository, claudeInterpreter, weatherTriage);
    }

    @Test
    @DisplayName("a MODERATE night with no location within Bortle 4 clears the night and names the threshold")
    void runForecast_noCandidatesModerate_namesModerateThreshold() {
        stubDusk(FEB_10);
        stubDawn(FEB_10, FEB_11);
        when(noaaClient.fetchAll()).thenReturn(weather(block("2027-02-10T21:00:00Z", "2027-02-11T00:00:00Z", 5.0)));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(List.of());

        AuroraForecastRunResponse response = service.runForecast(request(FEB_10));

        assertThat(response.nights()).containsExactly(new AuroraForecastRunResponse.NightResult(
                FEB_10, "no_eligible_locations", 0, 0, 5.0,
                "No dark-sky locations available (Bortle threshold = 4)"));
        verify(resultWriter).replaceNightResults(FEB_10, List.of(), false);
        verifyNoInteractions(claudeInterpreter, weatherTriage);
    }

    @Test
    @DisplayName("a STRONG night looks up Bortle 5 and names that threshold when nothing matches")
    void runForecast_noCandidatesStrong_namesStrongThreshold() {
        stubDusk(FEB_10);
        stubDawn(FEB_10, FEB_11);
        when(noaaClient.fetchAll()).thenReturn(weather(block("2027-02-10T21:00:00Z", "2027-02-11T00:00:00Z", 8.0)));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(5)).thenReturn(List.of());

        AuroraForecastRunResponse response = service.runForecast(request(FEB_10));

        assertThat(response.nights()).containsExactly(new AuroraForecastRunResponse.NightResult(
                FEB_10, "no_eligible_locations", 0, 0, 8.0,
                "No dark-sky locations available (Bortle threshold = 5)"));
        verify(resultWriter).replaceNightResults(FEB_10, List.of(), false);
        verify(locationRepository, never()).findByBortleClassLessThanEqualAndEnabledTrue(4);
    }

    @Test
    @DisplayName("the current night is triaged for real, the rejected place templated and the viable one scored")
    void runForecast_currentNight_triagesTemplatesAndScoresInOrder() {
        stubDusk(FEB_10);
        stubDawn(FEB_10, FEB_11);
        SpaceWeatherData spaceWeather = weather(block("2027-02-10T21:00:00Z", "2027-02-11T00:00:00Z", 5.0));
        when(noaaClient.fetchAll()).thenReturn(spaceWeather);
        LocationEntity good = place("Good");
        LocationEntity bad = place("Bad");
        List<LocationEntity> candidates = List.of(good, bad);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        Map<LocationEntity, Integer> cloud = Map.of(good, 10, bad, 95);
        when(weatherTriage.triage(candidates, TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(good), List.of(bad), cloud, List.of()));
        when(claudeInterpreter.interpret(AlertLevel.MODERATE, List.of(good), cloud, spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_10)).thenReturn(List.of(
                    new AuroraForecastScore(good, 4, AlertLevel.MODERATE, 10, "Strong chance", "Clear north")));

        AuroraForecastRunResponse response = service.runForecast(request(FEB_10));

        assertThat(response.nights()).containsExactly(new AuroraForecastRunResponse.NightResult(
                FEB_10, "scored", 1, 1, 5.0, "Good, Worth it"));
        assertThat(response.totalClaudeCalls()).isEqualTo(1);
        assertThat(response.estimatedCost()).isEqualTo("~$0.01");

        InOrder order = inOrder(locationRepository, weatherTriage, claudeInterpreter, resultWriter);
        order.verify(locationRepository).findByBortleClassLessThanEqualAndEnabledTrue(4);
        order.verify(weatherTriage).triage(candidates, TONIGHT_HOURS);
        order.verify(claudeInterpreter).interpret(AlertLevel.MODERATE, List.of(good), cloud, spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_10);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> rows = ArgumentCaptor.forClass(List.class);
        order.verify(resultWriter).replaceNightResults(eq(FEB_10), rows.capture(), eq(false));
        assertThat(rows.getValue()).hasSize(2);
        AuroraForecastResultEntity template = rows.getValue().get(0);
        assertThat(template.getLocation()).isSameAs(bad);
        assertThat(template.getTriageReason()).isEqualTo("Cloud cover 95% — no clear window in the aurora hours");
        assertThat(template.getSource()).isEqualTo("triage_template");
        AuroraForecastResultEntity scored = rows.getValue().get(1);
        assertThat(scored.getLocation()).isSameAs(good);
        assertThat(scored.getStars()).isEqualTo(4);
        assertThat(scored.getSource()).isEqualTo("claude");
        assertThat(scored.getAlertLevel()).isEqualTo("MODERATE");
        assertThat(scored.getMaxKp()).isEqualTo(5.0);
    }

    @Test
    @DisplayName("a later night gets the optimistic 50% triage, never the real one, and still spends a Claude call")
    void runForecast_futureNight_usesOptimisticTriage() {
        stubDusk(FEB_11);
        stubDawn(FEB_10, FEB_11, LocalDate.of(2027, 2, 12));
        SpaceWeatherData spaceWeather = weather(block("2027-02-11T21:00:00Z", "2027-02-12T00:00:00Z", 7.0));
        when(noaaClient.fetchAll()).thenReturn(spaceWeather);
        LocationEntity loc = place("Loc");
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(5)).thenReturn(List.of(loc));
        when(claudeInterpreter.interpret(AlertLevel.STRONG, List.of(loc), Map.of(loc, 50), spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_11)).thenReturn(List.of());

        AuroraForecastRunResponse response = service.runForecast(request(FEB_11));

        assertThat(response.nights()).containsExactly(new AuroraForecastRunResponse.NightResult(
                FEB_11, "scored", 0, 0, 7.0, "0 location(s) overcast — no clear skies"));
        assertThat(response.totalClaudeCalls()).isEqualTo(1);
        verifyNoInteractions(weatherTriage);
        verify(resultWriter).replaceNightResults(FEB_11, List.of(), false);
    }

    @Test
    @DisplayName("a night where every cloud fetch failed writes nothing, makes no Claude call and is unassessed")
    void runForecast_allUnsampled_isUnassessed() {
        stubDusk(FEB_10);
        stubDawn(FEB_10, FEB_11);
        when(noaaClient.fetchAll()).thenReturn(weather(block("2027-02-10T21:00:00Z", "2027-02-11T00:00:00Z", 5.0)));
        LocationEntity a = place("A");
        LocationEntity b = place("B");
        List<LocationEntity> candidates = List.of(a, b);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(), List.of(), Map.of(), candidates));

        AuroraForecastRunResponse response = service.runForecast(request(FEB_10));

        assertThat(response.nights()).containsExactly(new AuroraForecastRunResponse.NightResult(
                FEB_10, "unassessed", 0, 0, 5.0, "Cloud forecast unavailable — 2 location(s) not assessed"));
        assertThat(response.totalClaudeCalls()).isZero();
        assertThat(response.estimatedCost()).isEqualTo("~$0.00");
        verify(resultWriter).replaceNightResults(FEB_10, List.of(), false);
        verifyNoInteractions(claudeInterpreter);
    }

    @Test
    @DisplayName("a night where triage rejected everything is all_triaged with a 100% default reason")
    void runForecast_allRejected_isAllTriaged() {
        stubDusk(FEB_10);
        stubDawn(FEB_10, FEB_11);
        when(noaaClient.fetchAll()).thenReturn(weather(block("2027-02-10T21:00:00Z", "2027-02-11T00:00:00Z", 5.0)));
        LocationEntity bad = place("Bad");
        List<LocationEntity> candidates = List.of(bad);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(), List.of(bad), Map.of()));

        AuroraForecastRunResponse response = service.runForecast(request(FEB_10));

        assertThat(response.nights()).containsExactly(new AuroraForecastRunResponse.NightResult(
                FEB_10, "all_triaged", 0, 1, 5.0, "1 location(s) overcast — no clear skies"));
        assertThat(response.totalClaudeCalls()).isZero();
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> rows = ArgumentCaptor.forClass(List.class);
        verify(resultWriter).replaceNightResults(eq(FEB_10), rows.capture(), eq(false));
        assertThat(rows.getValue()).extracting(AuroraForecastResultEntity::getTriageReason)
                .containsExactly("Cloud cover 100% — no clear window in the aurora hours");
        verifyNoInteractions(claudeInterpreter);
    }

    @Test
    @DisplayName("a simulated run skips NOAA, hands Claude synthetic weather and marks every row simulated")
    void runForecast_simulated_skipsNoaaAndMarksWritesSimulated() {
        stubDusk(FEB_10);
        stubDawn(FEB_10, FEB_11);
        when(stateCache.getSimulatedData())
                .thenReturn(new AuroraStateCache.SimulatedNoaaData(5.0, 60.0, -6.0, "G1"));
        LocationEntity loc = place("Loc");
        LocationEntity bad = place("Bad");
        List<LocationEntity> candidates = List.of(loc, bad);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(loc), List.of(bad), Map.of(loc, 20, bad, 99)));
        // The synthetic reading is built inside the run, so it cannot be named here: pin its shape.
        when(claudeInterpreter.interpret(eq(AlertLevel.MODERATE), eq(List.of(loc)), eq(Map.of(loc, 20, bad, 99)),
                argThat(d -> d.kpForecast().size() == 24 && d.activeAlerts().size() == 1
                        && d.activeAlerts().get(0).message().equals(
                                "SIMULATION: Geomagnetic Storm G1 Alert Issued")),
                eq(TriggerType.FORECAST_LOOKAHEAD), eq(WINDOW_10)))
                .thenReturn(List.of(new AuroraForecastScore(loc, 3, AlertLevel.MODERATE, 20, "ok", "fine")));

        AuroraForecastRunResponse response = service.runForecast(request(FEB_10));

        assertThat(response.nights()).containsExactly(new AuroraForecastRunResponse.NightResult(
                FEB_10, "scored", 1, 1, 5.0, "Loc, Maybe"));
        verifyNoInteractions(noaaClient);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> rows = ArgumentCaptor.forClass(List.class);
        verify(resultWriter).replaceNightResults(eq(FEB_10), rows.capture(), eq(true));
        assertThat(rows.getValue()).extracting(AuroraForecastResultEntity::getSource)
                .containsExactly("triage_template", "claude");
        assertThat(rows.getValue()).extracting(AuroraForecastResultEntity::isSimulated).containsExactly(true, true);
    }

    @Test
    @DisplayName("several nights keep request order, sum their Claude calls and write in order")
    void runForecast_severalNights_keepOrderAndSumCalls() {
        stubDusk(FEB_9, FEB_10, FEB_11);
        stubDawn(FEB_10, FEB_11, LocalDate.of(2027, 2, 12));
        SpaceWeatherData spaceWeather = weather(
                block("2027-02-10T21:00:00Z", "2027-02-11T00:00:00Z", 5.0),
                block("2027-02-11T21:00:00Z", "2027-02-12T00:00:00Z", 5.0));
        when(noaaClient.fetchAll()).thenReturn(spaceWeather);
        LocationEntity loc = place("Loc");
        List<LocationEntity> candidates = List.of(loc);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(candidates, List.of(), Map.of(loc, 30)));
        when(claudeInterpreter.interpret(AlertLevel.MODERATE, candidates, Map.of(loc, 30), spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_10)).thenReturn(List.of(
                    new AuroraForecastScore(loc, 2, AlertLevel.MODERATE, 30, "meh", "cloudy")));
        when(claudeInterpreter.interpret(AlertLevel.MODERATE, candidates, Map.of(loc, 50), spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_11)).thenReturn(List.of());

        AuroraForecastRunResponse response = service.runForecast(request(FEB_9, FEB_10, FEB_11));

        assertThat(response.nights()).containsExactly(
                new AuroraForecastRunResponse.NightResult(FEB_9, "window_closed", 0, 0, 0.0,
                        "That night has already ended — its stored results were left untouched"),
                new AuroraForecastRunResponse.NightResult(FEB_10, "scored", 1, 0, 5.0, "Loc, Poor"),
                new AuroraForecastRunResponse.NightResult(FEB_11, "scored", 0, 0, 5.0,
                        "0 location(s) overcast — no clear skies"));
        assertThat(response.totalClaudeCalls()).isEqualTo(2);
        assertThat(response.estimatedCost()).isEqualTo("~$0.02");

        InOrder order = inOrder(claudeInterpreter, resultWriter);
        order.verify(claudeInterpreter).interpret(AlertLevel.MODERATE, candidates, Map.of(loc, 30), spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_10);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> night10 = ArgumentCaptor.forClass(List.class);
        order.verify(resultWriter).replaceNightResults(eq(FEB_10), night10.capture(), eq(false));
        order.verify(claudeInterpreter).interpret(AlertLevel.MODERATE, candidates, Map.of(loc, 50), spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_11);
        order.verify(resultWriter).replaceNightResults(FEB_11, List.of(), false);
        assertThat(night10.getValue()).extracting(AuroraForecastResultEntity::getStars).containsExactly(2);
        verifyNoMoreInteractions(resultWriter);
    }

    @Test
    @DisplayName("every row of every night carries the one instant the run started at")
    void runForecast_everyRowOfEveryNight_sharesOneRunTimestamp() {
        stubDusk(FEB_10, FEB_11);
        stubDawn(FEB_10, FEB_11, LocalDate.of(2027, 2, 12));
        SpaceWeatherData spaceWeather = weather(
                block("2027-02-10T21:00:00Z", "2027-02-11T00:00:00Z", 5.0),
                block("2027-02-11T21:00:00Z", "2027-02-12T00:00:00Z", 5.0));
        when(noaaClient.fetchAll()).thenReturn(spaceWeather);
        LocationEntity good = place("Good");
        LocationEntity bad = place("Bad");
        List<LocationEntity> candidates = List.of(good, bad);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        Map<LocationEntity, Integer> cloud = Map.of(good, 10, bad, 95);
        when(weatherTriage.triage(candidates, TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(good), List.of(bad), cloud, List.of()));
        when(claudeInterpreter.interpret(AlertLevel.MODERATE, List.of(good), cloud, spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_10)).thenReturn(List.of(
                    new AuroraForecastScore(good, 4, AlertLevel.MODERATE, 10, "a", "b")));
        when(claudeInterpreter.interpret(AlertLevel.MODERATE, candidates, Map.of(good, 50, bad, 50), spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_11)).thenReturn(List.of(
                    new AuroraForecastScore(bad, 3, AlertLevel.MODERATE, 50, "c", "d")));

        Instant before = Instant.now();
        service.runForecast(request(FEB_10, FEB_11));
        Instant after = Instant.now();

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> night10 = ArgumentCaptor.forClass(List.class);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> night11 = ArgumentCaptor.forClass(List.class);
        verify(resultWriter).replaceNightResults(eq(FEB_10), night10.capture(), eq(false));
        verify(resultWriter).replaceNightResults(eq(FEB_11), night11.capture(), eq(false));
        assertThat(night10.getValue()).extracting(AuroraForecastResultEntity::getSource)
                .containsExactly("triage_template", "claude");
        assertThat(night11.getValue()).extracting(AuroraForecastResultEntity::getSource).containsExactly("claude");
        Instant stamp = night10.getValue().get(0).getRunTimestamp();
        assertThat(stamp).isBetween(before, after);
        assertThat(night10.getValue().get(1).getRunTimestamp()).isEqualTo(stamp);
        assertThat(night11.getValue().get(0).getRunTimestamp()).isEqualTo(stamp);
    }

    @Test
    @DisplayName("a Claude failure on night 2 propagates after night 1 was written and before night 2 writes")
    void runForecast_claudeFailsOnSecondNight_propagatesAfterFirstNightWritten() {
        stubDusk(FEB_10, FEB_11);
        stubDawn(FEB_10, FEB_11, LocalDate.of(2027, 2, 12));
        SpaceWeatherData spaceWeather = weather(
                block("2027-02-10T21:00:00Z", "2027-02-11T00:00:00Z", 5.0),
                block("2027-02-11T21:00:00Z", "2027-02-12T00:00:00Z", 5.0));
        when(noaaClient.fetchAll()).thenReturn(spaceWeather);
        LocationEntity loc = place("Loc");
        List<LocationEntity> candidates = List.of(loc);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, TONIGHT_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(candidates, List.of(), Map.of(loc, 30)));
        when(claudeInterpreter.interpret(AlertLevel.MODERATE, candidates, Map.of(loc, 30), spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_10)).thenReturn(List.of(
                    new AuroraForecastScore(loc, 5, AlertLevel.MODERATE, 30, "great", "clear")));
        when(claudeInterpreter.interpret(AlertLevel.MODERATE, candidates, Map.of(loc, 50), spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_11)).thenThrow(new IllegalStateException("claude failed"));

        assertThatThrownBy(() -> service.runForecast(request(FEB_10, FEB_11)))
                .isExactlyInstanceOf(IllegalStateException.class)
                .hasMessage("claude failed");

        InOrder order = inOrder(claudeInterpreter, resultWriter);
        order.verify(claudeInterpreter).interpret(AlertLevel.MODERATE, candidates, Map.of(loc, 30), spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_10);
        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<AuroraForecastResultEntity>> night10 = ArgumentCaptor.forClass(List.class);
        order.verify(resultWriter).replaceNightResults(eq(FEB_10), night10.capture(), eq(false));
        order.verify(claudeInterpreter).interpret(AlertLevel.MODERATE, candidates, Map.of(loc, 50), spaceWeather,
                TriggerType.FORECAST_LOOKAHEAD, WINDOW_11);
        assertThat(night10.getValue()).hasSize(1);
        assertThat(night10.getValue().get(0).getLocation()).isSameAs(loc);
        assertThat(night10.getValue().get(0).getStars()).isEqualTo(5);
        assertThat(night10.getValue().get(0).getSource()).isEqualTo("claude");
        verifyNoMoreInteractions(resultWriter);
    }
}
