package com.gregochr.goldenhour.service.pipeline;

import java.util.Arrays;
import org.mockito.ArgumentCaptor;
import com.gregochr.goldenhour.service.batch.IntradayEligibilityPolicy;
import com.gregochr.goldenhour.service.batch.NightlyEligibilityPolicy;
import com.gregochr.goldenhour.service.batch.IntradayCandidateCollectionStrategy;
import com.gregochr.goldenhour.service.batch.NightlyCandidateCollectionStrategy;
import com.gregochr.goldenhour.service.batch.EligibilityPolicy;
import com.gregochr.goldenhour.service.batch.EveningCandidateCollectionStrategy;
import com.gregochr.goldenhour.service.batch.EveningEligibilityPolicy;
import com.gregochr.goldenhour.service.batch.CandidateCollectionStrategy;
import com.gregochr.goldenhour.entity.AstroConditionsEntity;
import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.PipelinePhase;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.AstroConditionsRepository;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.AfternoonNightAnswer;
import com.gregochr.goldenhour.service.AstroConditionsRefreshJob;
import com.gregochr.goldenhour.service.AstroConditionsService;
import com.gregochr.goldenhour.service.AstroCycleCoverage;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.LocationFailureService;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.OpenMeteoSource;
import com.gregochr.goldenhour.service.RecentForecastCache;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.service.ask.AskReadyPrecompute;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.batch.BatchRetryService;
import com.gregochr.goldenhour.service.batch.BatchSubmissionSummary;
import com.gregochr.goldenhour.service.batch.ForecastBatchSubmissionOutcome;
import com.gregochr.goldenhour.service.batch.RetrySelection;
import com.gregochr.goldenhour.service.batch.ScheduledBatchEvaluationService;
import com.gregochr.goldenhour.service.notification.AdminAlertService;
import com.gregochr.solarutils.LunarCalculator;
import com.gregochr.solarutils.LunarPhase;
import com.gregochr.solarutils.LunarPosition;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.ArgumentMatchers.isA;
import static org.mockito.ArgumentMatchers.argThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The afternoon and evening cycles' astro step through the real orchestrator, job, scorer and forecast cache: after the
 * briefing and the run's end, before the Ask precompute, with no Open-Meteo request on a normal day.
 */
@ExtendWith(MockitoExtension.class)
class PipelineOrchestratorAstroTest {

    private static final Instant T0 = Instant.parse("2025-12-29T13:00:00Z");
    private static final LocalDate TONIGHT = LocalDate.of(2025, 12, 29);
    private static final List<LocalDate> NIGHTS =
            List.of(TONIGHT, TONIGHT.plusDays(1), TONIGHT.plusDays(2), TONIGHT.plusDays(3));
    private static final Instant DAY_START = Instant.parse("2025-12-29T00:00:00Z");
    private static final Long RUN_ID = 42L;

    @Mock
    private PipelineRunService pipelineRunService;
    @Mock
    private ScheduledBatchEvaluationService scheduledBatchEvaluationService;
    @Mock
    private BriefingService briefingService;
    @Mock
    private ForecastBatchRepository forecastBatchRepository;
    @Mock
    private BatchRetryService batchRetryService;
    @Mock
    private AdminAlertService adminAlertService;
    @Mock
    private LocationFailureService locationFailureService;
    @Mock
    private AskReadyPrecompute askReadyPrecompute;
    @Mock
    private OpenMeteoClient openMeteoClient;
    @Mock
    private SolarService solarService;
    @Mock
    private LunarCalculator lunarCalculator;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private AstroConditionsRepository astroRepository;
    @Mock
    private PipelineRunRepository pipelineRunRepository;
    @Mock
    private JobRunService jobRunService;
    @Mock
    private AuroraForecastRunService nightSelector;

    private final Clock clock = Clock.fixed(T0, ZoneOffset.UTC);
    private final RecentForecastCache cache = new RecentForecastCache();
    private final LocationEntity place = LocationEntity.builder().id(1L).name("Dark").lat(54.7).lon(-2.1)
            .bortleClass(3).enabled(true).build();
    private AstroConditionsRefreshJob job;
    private AfternoonNightAnswer nightAnswer;

    @BeforeEach
    void setUp() {
        cache.put(RecentForecastCache.cellKey(place), forecast());
        AstroConditionsService scorer = new AstroConditionsService(openMeteoClient, solarService, lunarCalculator,
                locationRepository, astroRepository, cache);
        AstroCycleCoverage coverage = new AstroCycleCoverage(pipelineRunRepository, astroRepository,
                locationRepository, clock);
        nightAnswer = new AfternoonNightAnswer(coverage);
        job = new AstroConditionsRefreshJob(scorer, nightSelector, jobRunService, mock(DynamicSchedulerService.class),
                askReadyPrecompute, clock, coverage, nightAnswer);
    }

    /** A cycle of a type that submits nothing and whose briefing and run writes are the mocks'. */
    private void stubCycle(CycleType type, Class<? extends CandidateCollectionStrategy> strategy,
            EligibilityPolicy policy) {
        PipelineRunEntity run = run(type);
        when(pipelineRunService.startRun(type)).thenReturn(run);
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run));
        // The last argument is the orchestrator's own between-steps hook, which a test cannot name.
        when(scheduledBatchEvaluationService.submitForecastBatchForPipelineRun(
                eq(RUN_ID), isA(strategy), eq(policy), eq(type != CycleType.NIGHTLY), any()))
                .thenReturn(ForecastBatchSubmissionOutcome.ran(new BatchSubmissionSummary(0, 0, List.of())));
        when(batchRetryService.selectFailures(RUN_ID)).thenReturn(RetrySelection.none(5));
    }

    private void stubIntradayCycle() {
        stubCycle(CycleType.INTRADAY, IntradayCandidateCollectionStrategy.class, IntradayEligibilityPolicy.INSTANCE);
    }

    /** What scoring the four nights for the one place reads. */
    private void stubScoring() {
        when(nightSelector.currentNightDate()).thenReturn(TONIGHT);
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(place));
        for (LocalDate date : NIGHTS) {
            when(solarService.nauticalDuskUtc(54.776, -1.575, date)).thenReturn(date.atTime(17, 20));
            when(solarService.nauticalDawnUtc(54.776, -1.575, date.plusDays(1)))
                    .thenReturn(date.plusDays(1).atTime(7, 10));
            when(lunarCalculator.calculate(date.plusDays(1).atTime(0, 15).atZone(ZoneOffset.UTC), 54.7, -2.1))
                    .thenReturn(new LunarPosition(-10, 180.0, 20, LunarPhase.WAXING_CRESCENT, 384400));
        }
    }

    /** One row for each of the four nights, for the one place. */
    private void verifyAllNightsSaved(InOrder order) {
        ArgumentCaptor<List<AstroConditionsEntity>> rows = ArgumentCaptor.captor();
        order.verify(astroRepository).saveAll(rows.capture());
        assertThat(rows.getValue())
                .extracting(row -> row.getLocation().getId(), AstroConditionsEntity::getForecastDate)
                .containsExactlyInAnyOrder(NIGHTS.stream().map(night -> tuple(1L, night))
                        .toArray(org.assertj.core.groups.Tuple[]::new));
    }

    private static PipelineRunEntity run(CycleType type) {
        PipelineRunEntity run = new PipelineRunEntity(type, T0);
        run.setId(RUN_ID);
        return run;
    }

    private static OpenMeteoForecastResponse forecast() {
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        List<String> times = new ArrayList<>();
        LocalDateTime start = TONIGHT.atStartOfDay();
        for (int i = 0; i < 7 * 24; i++) {
            times.add(start.plusHours(i).toString());
        }
        hourly.setTime(times);
        hourly.setCloudCoverLow(Collections.nCopies(times.size(), 10));
        hourly.setCloudCoverMid(Collections.nCopies(times.size(), 0));
        hourly.setCloudCoverHigh(Collections.nCopies(times.size(), 0));
        hourly.setVisibility(Collections.nCopies(times.size(), 25000.0));
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setHourly(hourly);
        return response;
    }

    private PipelineOrchestrator orchestrator() {
        PipelineOrchestrator orchestrator = new PipelineOrchestrator(pipelineRunService,
                scheduledBatchEvaluationService, briefingService, forecastBatchRepository, clock, Runnable::run,
                Duration.ofMillis(1), Duration.ofSeconds(10), null, batchRetryService, adminAlertService,
                locationFailureService, askReadyPrecompute);
        orchestrator.finisher().setCycleStep(new CycleAstro(job, nightAnswer, Runnable::run, CycleAstro.LIMIT));
        return orchestrator;
    }

    @Test
    @DisplayName("a normal day: no astro forecast request, one Ask precompute, and the fallback stands down")
    void normalDay() {
        stubIntradayCycle();
        stubScoring();
        when(jobRunService.startRun(eq(RunType.WEATHER), eq(false), isNull(), isNull(), eq(RUN_ID)))
                .thenReturn(JobRunEntity.builder().id(9L).build());

        orchestrator().runIntradayCycle();

        InOrder order = inOrder(briefingService, pipelineRunService, astroRepository, askReadyPrecompute);
        order.verify(briefingService).refreshBriefing(RUN_ID);
        order.verify(pipelineRunService).completeRun(RUN_ID);
        verifyAllNightsSaved(order);
        order.verify(askReadyPrecompute).precompute(RUN_ID);

        when(pipelineRunRepository.findLatestTriggerTime(CycleType.INTRADAY, DAY_START))
                .thenReturn(Optional.of(T0));
        when(astroRepository.countFresh(NIGHTS, T0)).thenReturn(4L);
        SchedulerFireOutcome.capture(() -> job.run(false));

        verifyNoInteractions(openMeteoClient);
        // The one precompute verified above is all Ask was asked, on any route.
        verifyNoMoreInteractions(askReadyPrecompute);
    }

    @Test
    @DisplayName("a failed briefing scores nothing in the cycle; the fallback then fetches, scores and asks")
    void failedCycleIsCoveredByTheFallback() {
        stubIntradayCycle();
        doThrow(new IllegalStateException("briefing down")).when(briefingService).refreshBriefing(RUN_ID);

        orchestrator().runIntradayCycle();

        verifyNoInteractions(astroRepository, askReadyPrecompute);
        verify(pipelineRunService).failPhase(RUN_ID, PipelinePhase.BRIEFING, "briefing down");

        when(pipelineRunRepository.findLatestTriggerTime(CycleType.INTRADAY, DAY_START))
                .thenReturn(Optional.of(T0));
        stubScoring();
        when(openMeteoClient.fetchForecastBatch(argThat(asked -> asked != null
                && Arrays.deepEquals(asked.toArray(), new double[][] {{54.7, -2.1}}))))
                .thenReturn(List.of(forecast()));
        when(jobRunService.startRun(RunType.WEATHER, false, null)).thenReturn(JobRunEntity.builder().id(10L).build());

        job.run(false);

        verifyAllNightsSaved(inOrder(astroRepository));
    }

    private void stubEveningCycle() {
        stubCycle(CycleType.EVENING, EveningCandidateCollectionStrategy.class, EveningEligibilityPolicy.INSTANCE);
    }

    private void stubJobRun() {
        when(jobRunService.startRun(eq(RunType.WEATHER), eq(false), isNull(), isNull(), eq(RUN_ID)))
                .thenReturn(JobRunEntity.builder().id(9L).build());
    }

    @Test
    @DisplayName("the evening cycle scores after its briefing and run, then precomputes once, counted to evening")
    void eveningScoresThenPrecomputes() {
        stubEveningCycle();
        stubScoring();
        stubJobRun();
        List<OpenMeteoSource> seen = new ArrayList<>();
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenAnswer(call -> {
            seen.add(OpenMeteoSource.current());
            return List.of(place);
        });

        orchestrator().runEveningCycle();

        InOrder order = inOrder(briefingService, pipelineRunService, astroRepository, askReadyPrecompute);
        order.verify(briefingService).refreshBriefing(RUN_ID);
        order.verify(pipelineRunService).completeRun(RUN_ID);
        verifyAllNightsSaved(order);
        order.verify(askReadyPrecompute).precompute(RUN_ID);
        verifyNoMoreInteractions(askReadyPrecompute);
        verifyNoInteractions(openMeteoClient);
        assertThat(seen).containsExactly(OpenMeteoSource.EVENING);
    }

    @Test
    @DisplayName("a failed evening scoring leaves the run complete and the one precompute in place")
    void failedEveningScoringLeavesTheRest() {
        stubEveningCycle();
        stubScoring();
        stubJobRun();
        when(astroRepository.saveAll(argThat(rows -> rows != null)))
                .thenThrow(new IllegalStateException("database unavailable"));

        orchestrator().runEveningCycle();

        verify(pipelineRunService).completeRun(RUN_ID);
        verify(pipelineRunService, never()).failRun(eq(RUN_ID), argThat(reason -> reason != null));
        verify(askReadyPrecompute).precompute(RUN_ID);
        verifyNoMoreInteractions(askReadyPrecompute);
    }

    @Test
    @DisplayName("the overnight cycle does not run astro conditions")
    void overnightCycleRunsNoAstro() {
        stubCycle(CycleType.NIGHTLY, NightlyCandidateCollectionStrategy.class, NightlyEligibilityPolicy.INSTANCE);

        orchestrator().runNightlyCycle();

        verifyNoInteractions(astroRepository, jobRunService);
        verify(askReadyPrecompute).precompute(RUN_ID);
    }
}
