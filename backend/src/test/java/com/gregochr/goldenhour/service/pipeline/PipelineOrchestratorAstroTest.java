package com.gregochr.goldenhour.service.pipeline;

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

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The afternoon cycle's astro step through the real orchestrator, job, scorer and forecast cache: after the
 * briefing and the run's end, before the Ask precompute, with no Open-Meteo request on a normal day.
 */
@ExtendWith(MockitoExtension.class)
class PipelineOrchestratorAstroTest {

    private static final Instant T0 = Instant.parse("2026-12-29T13:00:00Z");
    private static final LocalDate TONIGHT = LocalDate.of(2026, 12, 29);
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
        lenient().when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(place));
        for (LocalDate date : List.of(TONIGHT, TONIGHT.plusDays(1))) {
            lenient().when(solarService.nauticalDuskUtc(anyDouble(), anyDouble(), eq(date)))
                    .thenReturn(date.atTime(17, 20));
            lenient().when(solarService.nauticalDawnUtc(anyDouble(), anyDouble(), eq(date.plusDays(1))))
                    .thenReturn(date.plusDays(1).atTime(7, 10));
        }
        lenient().when(lunarCalculator.calculate(any(), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(-10, 180.0, 20, LunarPhase.WAXING_CRESCENT, 384400));
        lenient().when(nightSelector.currentNightDate()).thenReturn(TONIGHT);
        lenient().when(jobRunService.startRun(eq(RunType.WEATHER), eq(false), any(), any(), eq(RUN_ID)))
                .thenReturn(JobRunEntity.builder().id(9L).build());

        PipelineRunEntity run = run(CycleType.INTRADAY);
        lenient().when(pipelineRunService.startRun(CycleType.INTRADAY)).thenReturn(run);
        lenient().when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(run));
        lenient().when(forecastBatchRepository.findByPipelineRunId(RUN_ID)).thenReturn(List.of());
        lenient().when(batchRetryService.selectFailures(any())).thenReturn(RetrySelection.none(5));
        lenient().when(scheduledBatchEvaluationService.submitForecastBatchForPipelineRun(
                any(), any(), any(), anyBoolean(), any()))
                .thenReturn(ForecastBatchSubmissionOutcome.ran(new BatchSubmissionSummary(0, 0, List.of())));

        AstroConditionsService scorer = new AstroConditionsService(openMeteoClient, solarService, lunarCalculator,
                locationRepository, astroRepository, cache);
        AstroCycleCoverage coverage = new AstroCycleCoverage(pipelineRunRepository, astroRepository,
                locationRepository, clock);
        nightAnswer = new AfternoonNightAnswer(coverage);
        job = new AstroConditionsRefreshJob(scorer, nightSelector, jobRunService, mock(DynamicSchedulerService.class),
                askReadyPrecompute, clock, coverage, nightAnswer);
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
        orchestrator.finisher().setAfternoonStep(new CycleAstro(job, nightAnswer, Runnable::run, CycleAstro.LIMIT));
        return orchestrator;
    }

    @Test
    @DisplayName("a normal day: no astro forecast request, one Ask precompute, and the fallback stands down")
    void normalDay() {
        orchestrator().runIntradayCycle();

        InOrder order = inOrder(briefingService, pipelineRunService, astroRepository, askReadyPrecompute);
        order.verify(briefingService).refreshBriefing(RUN_ID);
        order.verify(pipelineRunService).completeRun(RUN_ID);
        order.verify(astroRepository).saveAll(org.mockito.ArgumentMatchers.<List<AstroConditionsEntity>>any());
        order.verify(askReadyPrecompute).precompute(RUN_ID);

        when(pipelineRunRepository.findLatestTriggerTime(eq(CycleType.INTRADAY), any()))
                .thenReturn(Optional.of(T0));
        when(astroRepository.countFresh(any(), eq(T0))).thenReturn(2L);
        SchedulerFireOutcome.capture(() -> job.run(false));

        verifyNoInteractions(openMeteoClient);
        verify(askReadyPrecompute, times(1)).precompute(any());
        verify(askReadyPrecompute, never()).precompute(any(), any());
        verify(askReadyPrecompute, never()).precomputeOnDemand(any());
    }

    @Test
    @DisplayName("a failed briefing scores nothing in the cycle; the fallback then fetches, scores and asks")
    void failedCycleIsCoveredByTheFallback() {
        doThrow(new IllegalStateException("briefing down")).when(briefingService).refreshBriefing(RUN_ID);

        orchestrator().runIntradayCycle();

        verifyNoInteractions(astroRepository, askReadyPrecompute);
        verify(pipelineRunService).failPhase(RUN_ID, PipelinePhase.BRIEFING, "briefing down");

        when(pipelineRunRepository.findLatestTriggerTime(eq(CycleType.INTRADAY), any()))
                .thenReturn(Optional.of(T0));
        when(openMeteoClient.fetchForecastBatch(any())).thenReturn(List.of(forecast()));
        when(jobRunService.startRun(RunType.WEATHER, false, null)).thenReturn(JobRunEntity.builder().id(10L).build());

        job.run(false);

        verify(openMeteoClient).fetchForecastBatch(any());
        verify(astroRepository).saveAll(org.mockito.ArgumentMatchers.<List<AstroConditionsEntity>>any());
    }

    @Test
    @DisplayName("the overnight cycle does not run astro conditions")
    void overnightCycleRunsNoAstro() {
        PipelineRunEntity nightly = run(CycleType.NIGHTLY);
        when(pipelineRunService.startRun(CycleType.NIGHTLY)).thenReturn(nightly);
        when(pipelineRunService.findById(RUN_ID)).thenReturn(Optional.of(nightly));

        orchestrator().runNightlyCycle();

        verifyNoInteractions(astroRepository, jobRunService);
        verify(askReadyPrecompute).precompute(RUN_ID);
    }
}
