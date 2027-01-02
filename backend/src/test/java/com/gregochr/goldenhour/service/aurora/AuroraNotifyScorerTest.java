package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.AuroraForecastScore;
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
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link AuroraNotifyScorer}: what a NOTIFY's scoring asks of each collaborator,
 * in order, branch by branch. Every collaborator is a mock; nothing here reaches Claude.
 */
@ExtendWith(MockitoExtension.class)
class AuroraNotifyScorerTest {

    private static final ZoneId UTC = ZoneId.of("UTC");
    private static final TonightWindow TONIGHT = new TonightWindow(
            ZonedDateTime.of(2027, 1, 14, 17, 30, 0, 0, UTC),
            ZonedDateTime.of(2027, 1, 15, 7, 0, 0, 0, UTC));
    private static final Instant NOW = Instant.parse("2027-01-14T22:00:00Z");
    private static final AuroraNotifyScorer.PollNight NIGHT = new AuroraNotifyScorer.PollNight(TONIGHT, NOW);
    /** A real-time alert at 22:00: the running hour and the next six, so up to 05:00. */
    private static final TriagePeriod REALTIME_HOURS =
            TriagePeriod.fromNow(NOW, Instant.parse("2027-01-15T05:00:00Z"));
    /** A forecast alert at 22:00: the rest of the night, to dawn. */
    private static final TriagePeriod FORECAST_HOURS =
            TriagePeriod.fromNow(NOW, Instant.parse("2027-01-15T07:00:00Z"));

    @Mock
    private AuroraStateCache stateCache;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private WeatherTriageService weatherTriage;
    @Mock
    private EvaluationService evaluationService;
    @Mock
    private ModelSelectionService modelSelectionService;

    private AuroraNotifyScorer scorer;
    private SpaceWeatherData spaceWeather;

    private final LocationEntity kielder = LocationEntity.builder()
            .id(1L).name("Kielder").lat(55.23).lon(-2.58).bortleClass(2).build();
    private final LocationEntity bamburgh = LocationEntity.builder()
            .id(2L).name("Bamburgh").lat(55.61).lon(-1.71).bortleClass(3).build();
    private final LocationEntity whitby = LocationEntity.builder()
            .id(3L).name("Whitby").lat(54.49).lon(-0.61).bortleClass(4).build();

    @BeforeEach
    void setUp() {
        // 22:00 on 14 January 2027, London time is UTC in winter, so the task is dated 14 January.
        Clock clock = Clock.fixed(Instant.parse("2027-01-14T22:00:00Z"), UTC);
        scorer = new AuroraNotifyScorer(stateCache, locationRepository, weatherTriage,
                evaluationService, modelSelectionService, new AuroraProperties(), clock);
        spaceWeather = new SpaceWeatherData(List.of(), List.of(), null, List.of(), List.of());
    }

    @Test
    @DisplayName("a STRONG NOTIFY reads the Bortle class 5 roster; MODERATE reads class 4")
    void scoreAndCache_bortleThreshold_strongIsFiveAndModerateIsFour() {
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(5)).thenReturn(List.of());
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(List.of());

        scorer.scoreAndCache(AlertLevel.STRONG, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 7.0);
        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 5.0);
        scorer.scoreAndCache(AlertLevel.MINOR, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 4.0);

        verify(locationRepository).findByBortleClassLessThanEqualAndEnabledTrue(5);
        verify(locationRepository, times(2))
                .findByBortleClassLessThanEqualAndEnabledTrue(4);
    }

    @Test
    @DisplayName("no Bortle-eligible locations caches an empty score list and goes no further")
    void scoreAndCache_noCandidates_cachesEmptyScoresAndStops() {
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(List.of());

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.FORECAST_LOOKAHEAD,
                TONIGHT,
                NIGHT, 5.33);

        InOrder order = inOrder(stateCache, locationRepository);
        order.verify(stateCache).updateTrigger(TriggerType.FORECAST_LOOKAHEAD, 5.33);
        order.verify(locationRepository).findByBortleClassLessThanEqualAndEnabledTrue(4);
        order.verify(stateCache).updateScores(List.of());
        verifyNoMoreInteractions(stateCache, locationRepository);
        verifyNoInteractions(weatherTriage, evaluationService, modelSelectionService);
    }

    @Test
    @DisplayName("an empty triage (nothing viable, rejected or unsampled) caches empty scores, "
            + "records the counts, and never calls Claude")
    void scoreAndCache_triageEmpty_cachesEmptyScoresWithoutClaude() {
        List<LocationEntity> candidates = List.of(kielder);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, REALTIME_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(), List.of(), Map.of(), List.of()));

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 5.0);

        InOrder order = inOrder(stateCache);
        order.verify(stateCache).updateTrigger(TriggerType.REALTIME, 5.0);
        order.verify(stateCache).updateLocationCounts(1, 0);
        order.verify(stateCache).updateScores(List.of());
        verifyNoInteractions(evaluationService, modelSelectionService);
    }

    @Test
    @DisplayName("overcast-rejected locations get 1 star, their own cloud figure, and the level's wording")
    void scoreAndCache_rejected_getOneStarWithTheirCloudFigure() {
        List<LocationEntity> candidates = List.of(kielder, bamburgh);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(5)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, REALTIME_HOURS)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(), List.of(kielder, bamburgh), Map.of(kielder, 93, bamburgh, 88), List.of()));

        scorer.scoreAndCache(AlertLevel.STRONG, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 7.67);

        String detail = "✗ Cloud cover: Overcast every hour of the aurora window\n"
                + "– Geomagnetic activity: Strong storm — aurora likely across the UK";
        verify(stateCache).updateLocationCounts(2, 0);
        verify(stateCache).updateScores(List.of(
                new AuroraForecastScore(kielder, 1, AlertLevel.STRONG, 93, AuroraForecastScore.OVERCAST_SUMMARY,
                        detail),
                new AuroraForecastScore(bamburgh, 1, AlertLevel.STRONG, 88, AuroraForecastScore.OVERCAST_SUMMARY,
                        detail)));
        verifyNoInteractions(evaluationService, modelSelectionService);
    }

    @Test
    @DisplayName("a rejected location with no cloud figure is scored at 100 percent cloud")
    void scoreAndCache_rejectedWithoutCloudFigure_defaultsToOneHundred() {
        List<LocationEntity> candidates = List.of(kielder);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, REALTIME_HOURS)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(), List.of(kielder), Map.of(), List.of()));

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 5.0);

        verify(stateCache).updateScores(List.of(new AuroraForecastScore(kielder, 1,
                AlertLevel.MODERATE, 100, AuroraForecastScore.OVERCAST_SUMMARY,
                "✗ Cloud cover: Overcast every hour of the aurora window\n"
                        + "– Geomagnetic activity: Moderate storm — aurora possible from northern England")));
    }

    @Test
    @DisplayName("unsampled locations are neither scored nor sent to Claude; they only show in the counts")
    void scoreAndCache_unsampledOnly_scoresNothing() {
        List<LocationEntity> candidates = List.of(kielder, whitby);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, REALTIME_HOURS)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(), List.of(), Map.of(), List.of(kielder, whitby)));

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 5.0);

        verify(stateCache).updateLocationCounts(2, 0);
        verify(stateCache).updateScores(List.of());
        verifyNoInteractions(evaluationService, modelSelectionService);
    }

    @Test
    @DisplayName("viable locations go to Claude in one task with the poll's inputs; its scores follow the 1-star ones")
    void scoreAndCache_viableAndRejected_claudeScoresFollowOvercastOnes() {
        List<LocationEntity> candidates = List.of(kielder, bamburgh);
        Map<LocationEntity, Integer> cloud = Map.of(kielder, 12, bamburgh, 97);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, FORECAST_HOURS)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(kielder), List.of(bamburgh), cloud, List.of()));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
        AuroraForecastScore claude = new AuroraForecastScore(kielder, 4, AlertLevel.MODERATE, 12,
                "Clear to the north", "detail");
        when(evaluationService.evaluateNow(taskFor(AlertLevel.MODERATE, EvaluationModel.HAIKU,
                List.of(kielder), cloud, TriggerType.FORECAST_LOOKAHEAD), BatchTriggerSource.SCHEDULED))
                .thenReturn(new EvaluationResult.Scored(List.of(claude)));

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.FORECAST_LOOKAHEAD,
                TONIGHT,
                NIGHT, 5.33);

        InOrder order = inOrder(stateCache, modelSelectionService, evaluationService);
        order.verify(stateCache).updateLocationCounts(2, 1);
        order.verify(modelSelectionService).getActiveModel(RunType.AURORA_EVALUATION);
        order.verify(evaluationService).evaluateNow(
                eq(taskFor(AlertLevel.MODERATE, EvaluationModel.HAIKU, List.of(kielder), cloud,
                        TriggerType.FORECAST_LOOKAHEAD)),
                eq(BatchTriggerSource.SCHEDULED));
        order.verify(stateCache).updateScores(List.of(
                new AuroraForecastScore(bamburgh, 1, AlertLevel.MODERATE, 97, AuroraForecastScore.OVERCAST_SUMMARY,
                        "✗ Cloud cover: Overcast every hour of the aurora window\n"
                                + "– Geomagnetic activity: "
                                + "Moderate storm — aurora possible from northern England"),
                claude));
    }

    @Test
    @DisplayName("a real-time scoring submits a task with no tonight window")
    void scoreAndCache_realtime_taskCarriesNoTonightWindow() {
        List<LocationEntity> candidates = List.of(kielder);
        Map<LocationEntity, Integer> cloud = Map.of(kielder, 5);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(5)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, REALTIME_HOURS)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(kielder), List.of(), cloud, List.of()));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.SONNET);
        when(evaluationService.evaluateNow(new EvaluationTask.Aurora(AlertLevel.STRONG,
                LocalDate.of(2027, 1, 14), EvaluationModel.SONNET, List.of(kielder), cloud,
                spaceWeather, TriggerType.REALTIME, null), BatchTriggerSource.SCHEDULED))
                .thenReturn(new EvaluationResult.Scored(List.of()));

        scorer.scoreAndCache(AlertLevel.STRONG, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 7.0);

        verify(stateCache).updateTrigger(TriggerType.REALTIME, 7.0);
        verify(stateCache).updateScores(List.of());
    }

    @Test
    @DisplayName("an errored Claude evaluation leaves only the 1-star scores to cache")
    void scoreAndCache_claudeErrored_cachesOnlyOvercastScores() {
        List<LocationEntity> candidates = List.of(kielder, bamburgh);
        Map<LocationEntity, Integer> cloud = Map.of(kielder, 10, bamburgh, 95);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, REALTIME_HOURS)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(kielder), List.of(bamburgh), cloud, List.of()));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.evaluateNow(taskFor(AlertLevel.MODERATE, EvaluationModel.HAIKU,
                List.of(kielder), cloud, TriggerType.REALTIME), BatchTriggerSource.SCHEDULED))
                .thenReturn(new EvaluationResult.Errored("RATE_LIMIT", "slow down"));

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 5.0);

        verify(stateCache).updateScores(List.of(new AuroraForecastScore(bamburgh, 1,
                AlertLevel.MODERATE, 95, AuroraForecastScore.OVERCAST_SUMMARY,
                "✗ Cloud cover: Overcast every hour of the aurora window\n"
                        + "– Geomagnetic activity: Moderate storm — aurora possible from northern England")));
    }

    @Test
    @DisplayName("a scored result whose payload is not a list adds nothing")
    void scoreAndCache_scoredWithNonListPayload_addsNothing() {
        List<LocationEntity> candidates = List.of(kielder);
        Map<LocationEntity, Integer> cloud = Map.of(kielder, 10);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, REALTIME_HOURS)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(kielder), List.of(), cloud, List.of()));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.evaluateNow(taskFor(AlertLevel.MODERATE, EvaluationModel.HAIKU,
                List.of(kielder), cloud, TriggerType.REALTIME), BatchTriggerSource.SCHEDULED))
                .thenReturn(new EvaluationResult.Scored("not a list"));

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 5.0);

        verify(stateCache).updateScores(List.of());
    }

    @Test
    @DisplayName("a null evaluation result adds nothing")
    void scoreAndCache_nullResult_addsNothing() {
        List<LocationEntity> candidates = List.of(kielder);
        Map<LocationEntity, Integer> cloud = Map.of(kielder, 10);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, REALTIME_HOURS)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(kielder), List.of(), cloud, List.of()));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.evaluateNow(taskFor(AlertLevel.MODERATE, EvaluationModel.HAIKU,
                List.of(kielder), cloud, TriggerType.REALTIME), BatchTriggerSource.SCHEDULED))
                .thenReturn(null);

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 5.0);

        verify(stateCache).updateScores(List.of());
    }

    @Test
    @DisplayName("an exception from Claude's evaluation propagates and nothing is cached")
    void scoreAndCache_evaluationThrows_propagatesWithoutCaching() {
        List<LocationEntity> candidates = List.of(kielder);
        Map<LocationEntity, Integer> cloud = Map.of(kielder, 10);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, REALTIME_HOURS)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(kielder), List.of(), cloud, List.of()));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.evaluateNow(taskFor(AlertLevel.MODERATE, EvaluationModel.HAIKU,
                List.of(kielder), cloud, TriggerType.REALTIME), BatchTriggerSource.SCHEDULED))
                .thenThrow(new IllegalStateException("claude down"));

        assertThatThrownBy(() -> scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather,
                TriggerType.REALTIME, null,
                NIGHT, 5.0))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("claude down");

        verify(stateCache).updateTrigger(TriggerType.REALTIME, 5.0);
        verify(stateCache).updateLocationCounts(1, 1);
        verifyNoMoreInteractions(stateCache);
    }

    @Test
    @DisplayName("the task handed to Claude is dated in London, not the JVM's zone")
    void scoreAndCache_taskDate_isTheLondonCivilDate() {
        Clock lateUtcInSummer = Clock.fixed(Instant.parse("2027-06-14T23:30:00Z"), UTC);
        AuroraNotifyScorer summerScorer = new AuroraNotifyScorer(stateCache, locationRepository,
                weatherTriage, evaluationService, modelSelectionService, new AuroraProperties(),
                lateUtcInSummer);
        List<LocationEntity> candidates = List.of(kielder);
        Map<LocationEntity, Integer> cloud = Map.of(kielder, 10);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(candidates);
        when(weatherTriage.triage(candidates, REALTIME_HOURS)).thenReturn(new WeatherTriageService.TriageResult(
                List.of(kielder), List.of(), cloud, List.of()));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.evaluateNow(new EvaluationTask.Aurora(AlertLevel.MODERATE,
                LocalDate.of(2027, 6, 15), EvaluationModel.HAIKU, List.of(kielder), cloud,
                spaceWeather, TriggerType.REALTIME, null), BatchTriggerSource.SCHEDULED))
                .thenReturn(new EvaluationResult.Scored(List.of()));

        summerScorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.REALTIME, null,
                NIGHT, 5.0);

        ArgumentCaptor<EvaluationTask.Aurora> captor =
                ArgumentCaptor.forClass(EvaluationTask.Aurora.class);
        verify(evaluationService).evaluateNow(captor.capture(), eq(BatchTriggerSource.SCHEDULED));
        assertThat(captor.getValue().date()).isEqualTo(LocalDate.of(2027, 6, 15));
    }

    private EvaluationTask.Aurora taskFor(AlertLevel level, EvaluationModel model,
            List<LocationEntity> viable, Map<LocationEntity, Integer> cloud, TriggerType trigger) {
        TonightWindow window = trigger == TriggerType.FORECAST_LOOKAHEAD ? TONIGHT : null;
        return new EvaluationTask.Aurora(level, LocalDate.of(2027, 1, 14), model, viable, cloud,
                spaceWeather, trigger, window);
    }
}
