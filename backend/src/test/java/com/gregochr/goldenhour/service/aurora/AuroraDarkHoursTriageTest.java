package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.NorthwardTransectSampler;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.batch.BatchTriggerSource;
import com.gregochr.goldenhour.service.evaluation.EvaluationResult;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;

import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * A scoring judges cloud over the night's dark hours, whatever the time it runs at. The scorer, the
 * triage and the transect sampler are real; Open-Meteo is faked with a forecast whose hours inside and
 * outside the period disagree, so reading the wrong hours flips the result.
 */
@ExtendWith(MockitoExtension.class)
class AuroraDarkHoursTriageTest {

    private static final TonightWindow TONIGHT = new TonightWindow(
            ZonedDateTime.parse("2027-01-14T17:07:00Z[UTC]"), ZonedDateTime.parse("2027-01-15T06:25:00Z[UTC]"));

    /** Cloud per layer: 0 is clear; 100 is overcast. */
    private static final int CLEAR = 0;
    private static final int OVERCAST = 100;

    @Mock
    private OpenMeteoClient openMeteoClient;
    @Mock
    private AuroraStateCache stateCache;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private EvaluationService evaluationService;
    @Mock
    private ModelSelectionService modelSelectionService;

    private AuroraNotifyScorer scorer;
    private final SpaceWeatherData spaceWeather =
            new SpaceWeatherData(List.of(), List.of(), null, List.of(), List.of());
    private final LocationEntity kielder = LocationEntity.builder()
            .id(1L).name("Kielder").lat(55.23).lon(-2.58).bortleClass(2).build();

    @BeforeEach
    void setUp() {
        WeatherTriageService triage = new WeatherTriageService(new NorthwardTransectSampler(openMeteoClient));
        scorer = new AuroraNotifyScorer(stateCache, locationRepository, triage, evaluationService,
                modelSelectionService, new AuroraProperties(),
                Clock.fixed(Instant.parse("2027-01-14T12:00:00Z"), ZoneOffset.UTC));
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(List.of(kielder));
    }

    @ParameterizedTest(name = "a heads-up at {0} is judged on the night, not the day")
    @ValueSource(strings = {"2027-01-14T06:00:00Z", "2027-01-14T13:35:00Z"})
    void forecastByDay_overcastDayClearNight_passes(String now) {
        stubCloud(hour -> !hour.isBefore(LocalDateTime.parse("2027-01-14T18:00")));
        stubClaude(TriggerType.FORECAST_LOOKAHEAD, TONIGHT);

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.FORECAST_LOOKAHEAD, TONIGHT,
                poll(now), 5.33);

        verify(stateCache).updateLocationCounts(1, 1);
    }

    @ParameterizedTest(name = "a heads-up at {0} stands a place down when only the day is clear")
    @ValueSource(strings = {"2027-01-14T06:00:00Z", "2027-01-14T13:35:00Z"})
    void forecastByDay_clearDayOvercastNight_standsDown(String now) {
        stubCloud(hour -> hour.isBefore(LocalDateTime.parse("2027-01-14T18:00")));

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.FORECAST_LOOKAHEAD, TONIGHT,
                poll(now), 5.33);

        verify(stateCache).updateLocationCounts(1, 0);
        verifyNoInteractions(evaluationService);
    }

    @Test
    @DisplayName("at 23:20 a gap that has already passed does not count")
    void forecastAtNight_hoursPast_doNotCount() {
        stubCloud(hour -> hour.isBefore(LocalDateTime.parse("2027-01-14T23:00")));

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.FORECAST_LOOKAHEAD, TONIGHT,
                poll("2027-01-14T23:20:00Z"), 5.33);

        verify(stateCache).updateLocationCounts(1, 0);
    }

    @Test
    @DisplayName("a real-time alert at 02:00 does not count a gap after dawn")
    void realtime_gapAfterDawn_doesNotCount() {
        stubCloud(hour -> !hour.isBefore(LocalDateTime.parse("2027-01-15T07:00")));

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.REALTIME, null,
                poll("2027-01-15T02:00:00Z"), 5.0);

        verify(stateCache).updateLocationCounts(1, 0);
    }

    @Test
    @DisplayName("a real-time alert reads the coming hours only, not the whole night")
    void realtime_gapBeyondSixHours_doesNotCount() {
        stubCloud(hour -> !hour.isBefore(LocalDateTime.parse("2027-01-15T01:00")));

        scorer.scoreAndCache(AlertLevel.MODERATE, spaceWeather, TriggerType.REALTIME, null,
                poll("2027-01-14T18:00:00Z"), 5.0);

        verify(stateCache).updateLocationCounts(1, 0);
    }

    private AuroraNotifyScorer.PollNight poll(String now) {
        return new AuroraNotifyScorer.PollNight(TONIGHT, Instant.parse(now));
    }

    private void stubClaude(TriggerType trigger, TonightWindow window) {
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION)).thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.evaluateNow(new EvaluationTask.Aurora(AlertLevel.MODERATE,
                LocalDate.of(2027, 1, 14), EvaluationModel.HAIKU, List.of(kielder), Map.of(kielder, CLEAR),
                spaceWeather, trigger, window), BatchTriggerSource.SCHEDULED))
                .thenReturn(new EvaluationResult.Scored(List.<AuroraForecastScore>of()));
    }

    /** A two-day hourly forecast for the three transect points, clear where {@code clear} says so. */
    private void stubCloud(Predicate<LocalDateTime> clear) {
        List<String> times = new ArrayList<>();
        List<Integer> cloud = new ArrayList<>();
        DateTimeFormatter format = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm");
        for (LocalDateTime hour = LocalDateTime.parse("2027-01-14T00:00");
                hour.isBefore(LocalDateTime.parse("2027-01-16T00:00")); hour = hour.plusHours(1)) {
            times.add(hour.format(format));
            cloud.add(clear.test(hour) ? CLEAR : OVERCAST);
        }
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(times);
        hourly.setCloudCoverLow(cloud);
        hourly.setCloudCoverMid(cloud);
        hourly.setCloudCoverHigh(cloud);
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(hourly);
        when(openMeteoClient.fetchCloudOnlyBatch(argThat(points -> points.size() == 3)))
                .thenReturn(List.of(response, response, response));
    }
}
