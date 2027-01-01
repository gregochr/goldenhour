package com.gregochr.goldenhour.service.batch;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.service.aurora.TriagePeriod;
import com.gregochr.goldenhour.service.aurora.AuroraNightWindows;
import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.aurora.AuroraOrchestrator;
import com.gregochr.goldenhour.service.aurora.WeatherTriageService;
import com.gregochr.goldenhour.service.evaluation.EvaluationHandle;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.stubbing.OngoingStubbing;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.time.Instant;
import java.lang.reflect.Field;
import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;

import static java.time.LocalDate.now;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link ScheduledBatchEvaluationService} after Pass 3.2.
 *
 * <p>The service no longer builds Anthropic batch requests directly — it collects
 * tasks (briefing → triage → stability) and hands them to
 * {@link EvaluationService#submit}. These tests verify:
 * <ul>
 *   <li>Pre-collection short-circuits (no briefing, all STANDDOWN, past dates)</li>
 *   <li>The triage / stability gates still skip the right tasks</li>
 *   <li>Successful task lists reach {@code evaluationService.submit} with the right
 *       trigger source</li>
 *   <li>Concurrency guards (forecastBatchRunning / auroraBatchRunning)</li>
 * </ul>
 *
 * <p>Customid format, prompt building, and batch submission mechanics live in their
 * own (much smaller) test classes ({@code CustomIdFactoryTest}, {@code
 * BatchRequestFactoryTest}, {@code BatchSubmissionServiceTest}, {@code
 * EvaluationServiceImplTest}). The end-to-end byte-identical contract is held by the
 * integration test pyramid.
 */
@ExtendWith(MockitoExtension.class)
class ScheduledBatchEvaluationServiceTest {

    private static final Long PIPELINE_RUN_ID = 1L;
    private static final LocalDate TEST_DATE = now();
    private static final LocalDateTime TEST_EVENT_TIME = TEST_DATE.atTime(5, 30);

    /**
     * The real production detail string {@code ForecastTaskCollector#includeDisposition} writes
     * for every FORCE_EVALUATED disposition — never null, unlike a plain EVALUATED row's. Fixtures
     * use this rather than {@code null} so a rewrite test can prove the force-eval reason is
     * preserved (both-failed: kept as-is inside the SUBMISSION_FAILED detail; partial: appended
     * to, never replacing it).
     */
    private static final String FORCE_EVAL_DETAIL = "Force-evaluated best-bet headline candidate";

    @Mock
    private ModelSelectionService modelSelectionService;
    @Mock
    private NoaaSwpcClient noaaSwpcClient;
    @Mock
    private WeatherTriageService weatherTriageService;
    @Mock
    private AuroraOrchestrator auroraOrchestrator;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private AuroraProperties auroraProperties;
    @Mock
    private DynamicSchedulerService dynamicSchedulerService;
    @Mock
    private EvaluationService evaluationService;
    @Mock
    private ForecastTaskCollector forecastTaskCollector;
    @Mock
    private ForecastDispositionService dispositionService;
    @Mock
    private com.gregochr.goldenhour.service.JobRunService jobRunService;
    @Mock
    private BatchCachePrimer batchCachePrimer;
    @Mock
    private PipelineRunRepository pipelineRunRepository;
    @Mock
    private AuroraNightWindows nightWindows;

    /** The hours the night windows answer for the fixed clock. */
    private static final TriagePeriod DARK_HOURS = TriagePeriod.fromDusk(
            Instant.parse("2026-04-14T20:40:00Z"), Instant.parse("2026-04-15T03:30:00Z"));

    /** Fixed so the batch-breakdown log line never depends on wall-clock time. */
    private static final Clock CLOCK = Clock.fixed(
            java.time.Instant.parse("2026-04-14T12:00:00Z"), java.time.ZoneOffset.UTC);

    private ScheduledBatchEvaluationService service;
    private ListAppender<ILoggingEvent> logAppender;
    private Logger serviceLogger;

    @BeforeEach
    void setUp() {
        // The aurora batch self-gates on this flag; these tests exercise the enabled path.
        // The disabled path is pinned by submitAuroraBatch_auroraDisabled_* below.
        lenient().when(auroraProperties.isEnabled()).thenReturn(true);
        service = new ScheduledBatchEvaluationService(
                modelSelectionService, noaaSwpcClient,
                weatherTriageService, auroraOrchestrator,
                locationRepository, auroraProperties, dynamicSchedulerService,
                evaluationService, forecastTaskCollector, dispositionService,
                jobRunService, CLOCK, batchCachePrimer, pipelineRunRepository,
                nightWindows);

        serviceLogger = (Logger) LoggerFactory.getLogger(ScheduledBatchEvaluationService.class);
        logAppender = new ListAppender<>();
        logAppender.start();
        serviceLogger.addAppender(logAppender);
    }

    @AfterEach
    void detachLogAppender() {
        serviceLogger.detachAppender(logAppender);
    }

    // ── registerJobTargets ───────────────────────────────────────────────────

    @Test
    @DisplayName("registerJobTargets registers aurora_batch_evaluation only "
            + "(near_term_batch_evaluation moved to PipelineOrchestrator in V102)")
    void registerJobTargets_registersExpectedKeys() {
        service.registerJobTargets();

        verify(dynamicSchedulerService).registerJobTarget(
                eq("aurora_batch_evaluation"), any(Runnable.class));
        // Near-term is now owned by PipelineOrchestrator — verify the legacy
        // self-registration was removed.
        verify(dynamicSchedulerService, org.mockito.Mockito.never()).registerJobTarget(
                eq("near_term_batch_evaluation"), any(Runnable.class));
    }

    // ── Forecast: routes through ForecastTaskCollector ───────────────────────

    @Test
    @DisplayName("submitForecastBatch: empty collector result → no submission")
    void submitForecastBatch_collectorReturnsEmpty_noSubmission() {
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(ScheduledBatchTasks.empty());

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verifyNoInteractions(evaluationService);
    }

    @Test
    @DisplayName("submitForecastBatch: collector returns near-inland tasks → one submit per bucket")
    void submitForecastBatch_collectorReturnsTasks_submitsEachNonEmptyBucket() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast nearCoastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(nearCoastalTask),
                        List.of(), List.of(), List.of(), List.of()));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(null, "msgbatch_x", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        // One submit per non-empty bucket — exactly two here
        verify(evaluationService, org.mockito.Mockito.times(2))
                .submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                        eq(PIPELINE_RUN_ID));
    }

    @Test
    @DisplayName("submitForecastBatch: the primer is handed the four SKY buckets, never the woodland "
            + "one, and runs before the first bucket is submitted")
    void submitForecastBatch_primerSeesOnlySkyBucketsBeforeSubmission() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast woodlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric(),
                EvaluationTask.Forecast.PromptKind.WOODLAND);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(), List.of(), List.of(woodlandTask), List.of()));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(null, "msgbatch_x", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        org.mockito.InOrder order = org.mockito.Mockito.inOrder(batchCachePrimer, evaluationService);
        order.verify(batchCachePrimer).prime(
                List.of(List.of(nearInlandTask), List.of(), List.of(), List.of()));
        order.verify(evaluationService).submit(List.of(nearInlandTask),
                BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID);
        order.verify(evaluationService).submit(List.of(woodlandTask),
                BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID);
        order.verifyNoMoreInteractions();
    }

    @Test
    @DisplayName("submitForecastBatch: a primer that throws does not stop any bucket being submitted")
    void submitForecastBatch_primerThrows_bucketsStillSubmittedInOrder() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast farInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNSET,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(farInlandTask), List.of(), List.of(), List.of()));
        org.mockito.Mockito.doThrow(new IllegalStateException("boom"))
                .when(batchCachePrimer).prime(any());
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(null, "msgbatch_x", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verify(batchCachePrimer).prime(
                List.of(List.of(nearInlandTask), List.of(), List.of(farInlandTask), List.of()));
        org.mockito.InOrder order = org.mockito.Mockito.inOrder(evaluationService);
        order.verify(evaluationService).submit(List.of(nearInlandTask),
                BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID);
        order.verify(evaluationService).submit(List.of(farInlandTask),
                BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID);
    }

    @Test
    @DisplayName("submitForecastBatch: a primer-warmed prefix reaches the SKY buckets via submitWarmed, "
            + "woodland stays on the plain submit")
    void submitForecastBatch_warmedPrefixes_reachOnlyTheSkyBuckets() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast woodlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric(),
                EvaluationTask.Forecast.PromptKind.WOODLAND);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(), List.of(), List.of(woodlandTask), List.of()));
        when(batchCachePrimer.prime(List.of(List.of(nearInlandTask), List.of(), List.of(), List.of())))
                .thenReturn(new BatchCachePrimer.PrimeResult(java.util.Set.of("haiku|inland"),
                        java.util.Map.of("haiku|inland", BatchCachePrimer.Outcome.ENDED), 0));
        when(evaluationService.submitWarmed(List.of(nearInlandTask), BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID,
                java.util.Set.of("haiku|inland")))
                .thenReturn(new EvaluationHandle(null, "msgbatch_x", 1));
        when(evaluationService.submit(List.of(woodlandTask), BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID))
                .thenReturn(new EvaluationHandle(null, "msgbatch_y", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        org.mockito.InOrder order = org.mockito.Mockito.inOrder(evaluationService);
        order.verify(evaluationService).submitWarmed(List.of(nearInlandTask),
                BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID, java.util.Set.of("haiku|inland"));
        order.verify(evaluationService).submit(List.of(woodlandTask), BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID);
        order.verifyNoMoreInteractions();
    }

    @Test
    @DisplayName("submitForecastBatch: nothing warmed (failed, timed out, flag off) → plain submit, "
            + "never submitWarmed")
    void submitForecastBatch_nothingWarmed_usesThePlainSubmit() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(), List.of(), List.of(), List.of()));
        when(batchCachePrimer.prime(List.of(List.of(nearInlandTask), List.of(), List.of(), List.of())))
                .thenReturn(new BatchCachePrimer.PrimeResult(java.util.Set.of(),
                        java.util.Map.of("haiku|inland", BatchCachePrimer.Outcome.TIMED_OUT), 0));
        when(evaluationService.submit(List.of(nearInlandTask), BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID))
                .thenReturn(new EvaluationHandle(null, "msgbatch_x", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verify(evaluationService).submit(List.of(nearInlandTask), BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID);
        verify(evaluationService, org.mockito.Mockito.never()).submitWarmed(
                List.of(nearInlandTask), BatchTriggerSource.SCHEDULED, PIPELINE_RUN_ID, java.util.Set.of());
    }

    @Test
    @DisplayName("submitForecastBatch: non-empty woodland bucket → submitted as its own batch")
    void submitForecastBatch_woodlandBucket_submitted() {
        LocationEntity location = buildLocation("Hamsterley Wood");
        EvaluationTask.Forecast woodlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric(),
                EvaluationTask.Forecast.PromptKind.WOODLAND);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(),
                        List.of(),
                        List.of(woodlandTask), List.of()));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(null, "msgbatch_wd", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        // The woodland bucket is the only non-empty bucket → exactly one submit, carrying it.
        ArgumentCaptor<List<EvaluationTask.Forecast>> captor =
                ArgumentCaptor.forClass(List.class);
        verify(evaluationService).submit(captor.capture(), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID));
        assertThat(captor.getValue()).containsExactly(woodlandTask);
    }

    @Test
    @DisplayName("submitForecastBatch: persists dispositions tied to the cycle's "
            + "first non-null jobRunId")
    void submitForecastBatch_persistsDispositionsAgainstFirstJobRunId() {
        // Two buckets submitted; the FIRST handle returned has jobRunId 100, the
        // second has 101. Dispositions must be persisted against 100 — the cycle's
        // representative job_run — and persist must be invoked exactly once with
        // the full dispositions list from the collector.
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast nearCoastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition evaluatedDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        CandidateDisposition triagedDispo = new CandidateDisposition(
                43L, "Newcastle", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.SKIPPED_TRIAGED, "cloud");
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(nearCoastalTask),
                        List.of(), List.of(), List.of(),
                        List.of(evaluatedDispo, triagedDispo)));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(100L, "msgbatch_1", 1))
                .thenReturn(new EvaluationHandle(101L, "msgbatch_2", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(100L),
                eq(List.of(evaluatedDispo, triagedDispo)));
    }

    @Test
    @DisplayName("submitForecastBatch: empty buckets AND empty dispositions → "
            + "no persist, no anchor run")
    void submitForecastBatch_emptyBucketsEmptyDispositions_noPersist() {
        // ScheduledBatchTasks.empty() has empty dispositions too (e.g. no cached
        // briefing). Nothing to account for, so neither persist nor anchor fire.
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(ScheduledBatchTasks.empty());

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verifyNoInteractions(dispositionService);
        verifyNoInteractions(jobRunService);
    }

    @Test
    @DisplayName("submitForecastBatch: empty buckets but NON-empty dispositions "
            + "(all-cached cycle) → anchor run created + dispositions persisted")
    void submitForecastBatch_emptyBucketsWithDispositions_persistsAgainstAnchorRun() {
        // This is the live bug the [DISPOSITION] log never firing pointed to: a
        // cycle where every candidate is cached/skipped submits no bucket, so the
        // old `if (tasks.isEmpty()) return;` dropped the dispositions. Now an
        // anchor run is created and the dispositions persist against it.
        CandidateDisposition cached1 = new CandidateDisposition(
                null, "Cached A", TEST_DATE, TargetType.SUNRISE, 1,
                DispositionCategory.SKIPPED_CACHED, "Fresh cached evaluation");
        CandidateDisposition cached2 = new CandidateDisposition(
                null, "Cached B", TEST_DATE, TargetType.SUNSET, 1,
                DispositionCategory.SKIPPED_CACHED, "Fresh cached evaluation");
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(),
                        List.of(), List.of(),
                        List.of(cached1, cached2)));
        when(jobRunService.startDispositionAnchorRun(2)).thenReturn(555L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        // No batch submitted...
        verifyNoInteractions(evaluationService);
        // ...but the anchor run was created and dispositions persisted against it.
        verify(jobRunService).startDispositionAnchorRun(2);
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(555L), eq(List.of(cached1, cached2)));
    }

    @Test
    @DisplayName("a pipeline cycle that submits no batch persists its dispositions AND the link to "
            + "its anchor job run in one call (one transaction), so the location auto-disable "
            + "settle can find them even after a restart")
    void pipelineCycle_noBatch_recordsAnchorRunAgainstPipelineRun() {
        CandidateDisposition triaged = new CandidateDisposition(
                7L, "Triaged A", TEST_DATE, TargetType.SUNRISE, 1,
                DispositionCategory.SKIPPED_TRIAGED, "heavy cloud");
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(),
                        List.of(), List.of(),
                        List.of(triaged)));
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(555L);

        service.submitForecastBatchForPipelineRun(
                99L, NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE,
                false, summary -> { });

        verify(dispositionService).persist(eq(99L), eq(555L), eq(List.of(triaged)));
        verifyNoMoreInteractions(dispositionService);
    }

    @Test
    @DisplayName("a failed atomic persist of dispositions and link is NOT swallowed: it propagates "
            + "so the cycle is not left with dispositions and no link")
    void pipelineCycle_linkWriteFails_propagates() {
        CandidateDisposition triaged = new CandidateDisposition(
                7L, "Triaged A", TEST_DATE, TargetType.SUNRISE, 1,
                DispositionCategory.SKIPPED_TRIAGED, "heavy cloud");
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(),
                        List.of(), List.of(),
                        List.of(triaged)));
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(555L);
        org.mockito.Mockito.doThrow(new IllegalStateException("link write failed"))
                .when(dispositionService).persist(99L, 555L, List.of(triaged));

        assertThatThrownBy(() -> service.submitForecastBatchForPipelineRun(
                99L, NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE,
                false, summary -> { }))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("link write failed");
    }

    // ── Weather pre-fetch rows (batch-weather-prefetch-logging-plan.md) ─────────────────

    private static final PrefetchCall PREFETCH_OK = new PrefetchCall(
            ServiceName.OPEN_METEO_FORECAST, "batch-prefetch forecast chunk 1/2", 20, 20,
            LocalDateTime.of(2026, 10, 31, 21, 5), 800L, 200, true, null, 1);
    private static final PrefetchCall PREFETCH_429 = new PrefetchCall(
            ServiceName.OPEN_METEO_FORECAST, "batch-prefetch forecast chunk 2/2", 20, 0,
            LocalDateTime.of(2026, 10, 31, 21, 5, 4), 300L, 429, false, "429 Too Many Requests", 1);

    private static WeatherPrefetchReport reportWithCalls() {
        return new WeatherPrefetchReport(List.of(PREFETCH_OK, PREFETCH_429), 40, 20, null);
    }

    private static WeatherPrefetchReport abortedReport() {
        return new WeatherPrefetchReport(List.of(PREFETCH_429), 42, 3,
                "3/42 locations returned, ratio 0.07 below threshold 0.50");
    }

    private static final String ABORT_NOTE = "Weather pre-fetch aborted — 3/42 locations returned, "
            + "ratio 0.07 below threshold 0.50 (Open-Meteo); no batch submitted";

    @Test
    @DisplayName("weather pre-fetch rows go to the first submitted bucket's run only, never copied "
            + "to the cycle's other bucket runs")
    void prefetchRows_writtenToFirstBucketRunOnly() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast coastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNSET, EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(inlandTask), List.of(coastalTask), List.of(), List.of(), List.of(), List.of(dispo),
                                reportWithCalls()));
        when(evaluationService.submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID))).thenReturn(new EvaluationHandle(21L, "msgbatch_a", 1));
        when(evaluationService.submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID))).thenReturn(new EvaluationHandle(22L, "msgbatch_b", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verify(jobRunService).logPrefetchCalls(21L, List.of(PREFETCH_OK, PREFETCH_429));
        verify(jobRunService, never()).logPrefetchCalls(eq(22L), any());
        verify(jobRunService, never()).startDispositionAnchorRun(anyInt());
        verify(jobRunService, never()).startDispositionAnchorRun(anyInt(), anyString());
    }

    @Test
    @DisplayName("an aborted pre-fetch with first-pass skips puts the rows and the abort note on the "
            + "disposition anchor")
    void prefetchAborted_withDispositions_rowsAndNoteOnTheAnchor() {
        CandidateDisposition cached = new CandidateDisposition(
                null, "Cached A", TEST_DATE, TargetType.SUNRISE, 1,
                DispositionCategory.SKIPPED_CACHED, "Fresh cached evaluation");
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(), List.of(), List.of(),
                        List.of(cached), abortedReport()));
        when(jobRunService.startDispositionAnchorRun(1, ABORT_NOTE)).thenReturn(555L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(555L), eq(List.of(cached)));
        verify(jobRunService).logPrefetchCalls(555L, List.of(PREFETCH_429));
        // One anchor only: the rows ride on the disposition anchor, not a second one.
        verify(jobRunService, times(1)).startDispositionAnchorRun(anyInt(), anyString());
        verify(jobRunService, never()).startDispositionAnchorRun(anyInt());
        verify(pipelineRunRepository, never()).recordDispositionJobRun(any(), any());
    }

    @Test
    @DisplayName("an aborted pre-fetch with NO dispositions still creates an anchor run carrying the "
            + "rows, and links it to the pipeline cycle")
    void prefetchAborted_noDispositions_createsLinkedAnchorWithRows() {
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(), List.of(), List.of(),
                        List.of(), abortedReport()));
        when(jobRunService.startDispositionAnchorRun(0, ABORT_NOTE)).thenReturn(556L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verifyNoInteractions(dispositionService);
        verify(pipelineRunRepository).recordDispositionJobRun(PIPELINE_RUN_ID, 556L);
        verify(jobRunService).logPrefetchCalls(556L, List.of(PREFETCH_429));
    }

    @Test
    @DisplayName("an aborted pre-fetch is handed back on the outcome so the orchestrator can tell")
    void prefetchAborted_outcomeCarriesTheAbortedReport() {
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(), List.of(), List.of(),
                        List.of(), abortedReport()));

        ForecastBatchSubmissionOutcome outcome = service.submitForecastBatchForPipelineRun(
                PIPELINE_RUN_ID, NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false, summary -> { });

        assertThat(outcome.submitted()).isTrue();
        assertThat(outcome.prefetchAbort()).isEqualTo(abortedReport());
    }

    @Test
    @DisplayName("a pre-fetch that did not abort leaves the outcome's abort null")
    void prefetchNotAborted_outcomeCarriesNoAbort() {
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(), List.of(), List.of(),
                        List.of(), reportWithCalls()));

        ForecastBatchSubmissionOutcome outcome = service.submitForecastBatchForPipelineRun(
                PIPELINE_RUN_ID, NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false, summary -> { });

        assertThat(outcome.prefetchAbort()).isNull();
    }

    @Test
    @DisplayName("currentOpenMeteoCoolOff reads the cool-off through the task collector")
    void currentOpenMeteoCoolOff_delegates() {
        OpenMeteoClient.CoolOffState coolOff = new OpenMeteoClient.CoolOffState(
                OpenMeteoClient.CoolOffReason.CONCURRENT, java.time.Instant.parse("2026-11-30T21:14:00Z"));
        when(forecastTaskCollector.currentOpenMeteoCoolOff()).thenReturn(java.util.Optional.of(coolOff));

        assertThat(service.currentOpenMeteoCoolOff()).contains(coolOff);
    }

    @Test
    @DisplayName("a cycle whose pre-fetch never ran writes no pre-fetch rows and creates no extra anchor")
    void noPrefetchReport_writesNothing() {
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(ScheduledBatchTasks.empty());

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verify(jobRunService, never()).logPrefetchCalls(any(), any());
        verifyNoInteractions(jobRunService);
    }

    @Test
    @DisplayName("a throwing logPrefetchCalls leaves dispositions and the summary unchanged")
    void prefetchRowWriteFails_cycleUnaffected() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(inlandTask), List.of(), List.of(), List.of(), List.of(),
                        List.of(dispo), reportWithCalls()));
        when(evaluationService.submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID))).thenReturn(new EvaluationHandle(21L, "msgbatch_a", 1));
        org.mockito.Mockito.doThrow(new IllegalStateException("db down"))
                .when(jobRunService).logPrefetchCalls(21L, List.of(PREFETCH_OK, PREFETCH_429));

        ForecastBatchSubmissionOutcome outcome = service.submitForecastBatchForPipelineRun(
                PIPELINE_RUN_ID, NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false, summary -> { });

        assertThat(outcome.submitted()).isTrue();
        assertThat(outcome.summary()).isEqualTo(new BatchSubmissionSummary(1, 1, List.of()));
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(21L), eq(List.of(dispo)));
        assertThat(logAppender.list).anySatisfy(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.WARN);
            assertThat(event.getFormattedMessage())
                    .contains("Could not record the weather pre-fetch calls").contains("db down");
        });
    }

    @Test
    @DisplayName("the rows are still written when the disposition persist throws (its own finally)")
    void prefetchRows_writtenEvenWhenDispositionPersistThrows() {
        CandidateDisposition triaged = new CandidateDisposition(
                7L, "Triaged A", TEST_DATE, TargetType.SUNRISE, 1,
                DispositionCategory.SKIPPED_TRIAGED, "heavy cloud");
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(), List.of(), List.of(),
                        List.of(triaged), reportWithCalls()));
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(555L);
        org.mockito.Mockito.doThrow(new IllegalStateException("link write failed"))
                .when(dispositionService).persist(99L, 555L, List.of(triaged));

        assertThatThrownBy(() -> service.submitForecastBatchForPipelineRun(
                99L, NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE,
                false, summary -> { }))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("link write failed");

        verify(jobRunService).logPrefetchCalls(555L, List.of(PREFETCH_OK, PREFETCH_429));
    }

    @Test
    @DisplayName("the orphan path attaches the pre-fetch rows to the earlier bucket's run before rethrowing")
    void prefetchRows_orphanPathAttachesRows() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast coastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNSET, EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(inlandTask), List.of(coastalTask), List.of(), List.of(), List.of(), List.of(dispo),
                                reportWithCalls()));
        when(evaluationService.submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID))).thenReturn(new EvaluationHandle(21L, "msgbatch_a", 1));
        OrphanedBatchException orphaned = new OrphanedBatchException(
                "msgbatch_b", new RuntimeException("row persist failed"));
        when(evaluationService.submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID))).thenThrow(orphaned);

        assertThatThrownBy(() -> service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID))
                .isSameAs(orphaned);

        verify(jobRunService).logPrefetchCalls(21L, List.of(PREFETCH_OK, PREFETCH_429));
    }

    @Test
    @DisplayName("the orphan path with no earlier run creates an anchor for the rows and links it")
    void prefetchRows_orphanFirstBucket_anchorCreatedAndLinked() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(inlandTask), List.of(), List.of(), List.of(), List.of(),
                        List.of(dispo), reportWithCalls()));
        OrphanedBatchException orphaned = new OrphanedBatchException(
                "msgbatch_a", new RuntimeException("row persist failed"));
        when(evaluationService.submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID))).thenThrow(orphaned);
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(778L);

        assertThatThrownBy(() -> service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID))
                .isSameAs(orphaned);

        verify(jobRunService).logPrefetchCalls(778L, List.of(PREFETCH_OK, PREFETCH_429));
    }

    @Test
    @DisplayName("admin region path writes the pre-fetch rows to the inland run when it has one")
    void adminRegionPath_rowsOnFirstNonNullRun() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast coastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNSET, EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(List.of(1L)))
                .thenReturn(new RegionFilteredBatchTasks(
                        List.of(inlandTask), List.of(coastalTask), reportWithCalls()));
        when(evaluationService.submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(new EvaluationHandle(31L, "msgbatch_in", 1));
        when(evaluationService.submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(new EvaluationHandle(32L, "msgbatch_co", 1));

        service.submitScheduledBatchForRegions(List.of(1L));

        verify(jobRunService).logPrefetchCalls(31L, List.of(PREFETCH_OK, PREFETCH_429));
        verify(jobRunService, never()).logPrefetchCalls(eq(32L), any());
    }

    @Test
    @DisplayName("admin region path falls back to the coastal run when the inland handle has no run id")
    void adminRegionPath_rowsFallBackToCoastalRun() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast coastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNSET, EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(List.of(1L)))
                .thenReturn(new RegionFilteredBatchTasks(
                        List.of(inlandTask), List.of(coastalTask), reportWithCalls()));
        when(evaluationService.submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(EvaluationHandle.empty());
        when(evaluationService.submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(new EvaluationHandle(32L, "msgbatch_co", 1));

        service.submitScheduledBatchForRegions(List.of(1L));

        verify(jobRunService).logPrefetchCalls(32L, List.of(PREFETCH_OK, PREFETCH_429));
    }

    @Test
    @DisplayName("admin region path: an aborted pre-fetch is logged only, no anchor run is created")
    void adminRegionPath_abort_loggedOnly() {
        when(forecastTaskCollector.collectRegionFilteredBatches(List.of(1L)))
                .thenReturn(RegionFilteredBatchTasks.aborted(
                        new WeatherPrefetchReport(List.of(PREFETCH_429), 5, 0,
                                "0/5 locations returned")));

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result).isNull();
        verifyNoInteractions(jobRunService);
        assertThat(logAppender.list).anySatisfy(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.WARN);
            assertThat(event.getFormattedMessage()).contains("0/5 locations returned");
        });
    }

    @Test
    @DisplayName("submitForecastBatch: buckets submitted but all handles return null "
            + "jobRunId → anchor run created so dispositions still land, rewritten "
            + "SUBMISSION_FAILED since the one bucket carrying them failed")
    void submitForecastBatch_bucketsSubmittedButNullJobRunIds_anchorsDispositions() {
        // Defensive: if every bucket's submit() returns EvaluationHandle.empty()
        // (Anthropic submission failed after the collector produced work), there
        // is no batch job_run to anchor to — but the dispositions are still real
        // and must not be dropped. An anchor run catches them. And because the
        // ONLY bucket carrying this candidate's task failed, its EVALUATED
        // disposition is rewritten to SUBMISSION_FAILED before persistence — see
        // applySubmissionFailures_* below for the full rewrite-rule coverage.
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(),
                        List.of(), List.of(),
                        List.of(dispo)));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(999L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verify(jobRunService).startDispositionAnchorRun(1);
        CandidateDisposition expected = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.SUBMISSION_FAILED,
                "near-term inland batch submission failed");
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(999L), eq(List.of(expected)));
    }

    @Test
    @DisplayName("submitForecastBatch: a rewritten disposition keeps what the low-cloud blend said")
    void submitForecastBatch_rewrittenDisposition_keepsTheBlendRecord() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast task = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        LowCloudBlendRecord blend = new LowCloudBlendRecord(85, 40, 30, true);
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null, 85, 20, 5, blend);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(task), List.of(), List.of(), List.of(), List.of(),
                        List.of(dispo)));
        when(evaluationService.submit(eq(List.of(task)), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(999L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        CandidateDisposition expected = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.SUBMISSION_FAILED,
                "near-term inland batch submission failed", 85, 20, 5, blend);
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(999L), eq(List.of(expected)));
    }

    @Test
    @DisplayName("submitForecastBatch: a two-bucket candidate whose sky AND woodland buckets "
            + "BOTH fail is rewritten to SUBMISSION_FAILED naming both buckets — no request of "
            + "either kind reached Claude for it")
    void submitForecastBatch_pairedCandidateBothBucketsFail_rewritesSubmissionFailed() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast skyTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast woodlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric(),
                EvaluationTask.Forecast.PromptKind.WOODLAND);
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(skyTask), List.of(), List.of(), List.of(), List.of(woodlandTask),
                        List.of(dispo)));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(EvaluationHandle.empty())
                .thenReturn(EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(999L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        CandidateDisposition expected = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.SUBMISSION_FAILED,
                "near-term inland+woodland batch submission failed");
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(999L), eq(List.of(expected)));
    }

    @Test
    @DisplayName("submitForecastBatch: a two-bucket candidate whose sky bucket succeeds but "
            + "woodland bucket fails stays EVALUATED (a real request DID reach Claude) with the "
            + "partial loss annotated in detail")
    void submitForecastBatch_pairedCandidatePartialFailure_staysEvaluatedWithAnnotation() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast skyTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast woodlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric(),
                EvaluationTask.Forecast.PromptKind.WOODLAND);
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(skyTask), List.of(), List.of(), List.of(), List.of(woodlandTask),
                        List.of(dispo)));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(7L, "msgbatch_sky_ok", 1))
                .thenReturn(EvaluationHandle.empty());

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        CandidateDisposition expected = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED,
                "woodland batch submission failed for part of this candidate's pairing — "
                        + "the rest was evaluated normally");
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(7L), eq(List.of(expected)));
    }

    @Test
    @DisplayName("submitForecastBatch: a FORCE_EVALUATED two-bucket candidate with a partial "
            + "pairing failure APPENDS the partial-loss note to the existing force-eval detail — "
            + "never replacing ForecastTaskCollector's own reason")
    void submitForecastBatch_forceEvaluatedPairedCandidatePartialFailure_appendsToExistingDetail() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast skyTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast woodlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric(),
                EvaluationTask.Forecast.PromptKind.WOODLAND);
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 5,
                DispositionCategory.FORCE_EVALUATED, FORCE_EVAL_DETAIL, 41, 33, 9);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(skyTask), List.of(), List.of(), List.of(), List.of(woodlandTask),
                        List.of(dispo)));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(7L, "msgbatch_sky_ok", 1))
                .thenReturn(EvaluationHandle.empty());

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        CandidateDisposition expected = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 5,
                DispositionCategory.FORCE_EVALUATED,
                FORCE_EVAL_DETAIL + "; woodland batch submission failed for part of this "
                        + "candidate's pairing — the rest was evaluated normally", 41, 33, 9);
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(7L), eq(List.of(expected)));
    }

    @Test
    @DisplayName("submitForecastBatch: a FORCE_EVALUATED candidate whose only bucket fails is "
            + "rewritten to SUBMISSION_FAILED with the forced fact preserved in detail")
    void submitForecastBatch_forceEvaluatedCandidateBucketFails_rewritesWithForcedNote() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast farInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 5,
                DispositionCategory.FORCE_EVALUATED, FORCE_EVAL_DETAIL);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(farInlandTask), List.of(), List.of(),
                        List.of(dispo)));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(999L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        CandidateDisposition expected = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 5,
                DispositionCategory.SUBMISSION_FAILED,
                "far-term inland batch submission failed (forced)");
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(999L), eq(List.of(expected)));
    }

    @Test
    @DisplayName("submitForecastBatch: a rewritten disposition keeps the triage low-cloud readings, "
            + "both when every bucket failed and when only part of a pairing did")
    void submitForecastBatch_rewrittenDispositionsKeepTheTriageReadings() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null, 41, 33, 9);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(),
                        List.of(), List.of(),
                        List.of(dispo)));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(999L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        CandidateDisposition expected = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.SUBMISSION_FAILED,
                "near-term inland batch submission failed", 41, 33, 9);
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(999L), eq(List.of(expected)));
    }

    @Test
    @DisplayName("submitForecastBatch: a SKIPPED_TRIAGED disposition is never rewritten, even "
            + "when another candidate's bucket fails in the same cycle")
    void submitForecastBatch_skippedDispositionUntouchedByBucketFailure() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition evaluatedDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        CandidateDisposition triagedDispo = new CandidateDisposition(
                43L, "Newcastle", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.SKIPPED_TRIAGED, "cloud");
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(), List.of(), List.of(),
                        List.of(evaluatedDispo, triagedDispo)));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(2)).thenReturn(999L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        CandidateDisposition expectedEvaluated = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.SUBMISSION_FAILED,
                "near-term inland batch submission failed");
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(999L),
                eq(List.of(expectedEvaluated, triagedDispo)));
    }

    @Test
    @DisplayName("submitForecastBatch: a plain RuntimeException from one bucket's submit (e.g. "
            + "request building failing, outside BatchSubmissionService's own try/catch) is "
            + "treated as a failed bucket and the cycle CONTINUES — the next bucket still submits "
            + "and the whole cycle's dispositions are still persisted, rather than the exception "
            + "aborting submitBuckets before persistCycleDispositions ever runs")
    void submitForecastBatch_bucketThrowsPlainException_treatedAsFailedAndCycleContinues() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast nearCoastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNSET,
                EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition inlandDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        CandidateDisposition coastalDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNSET, 0,
                DispositionCategory.EVALUATED, null);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(nearCoastalTask), List.of(), List.of(), List.of(),
                        List.of(inlandDispo, coastalDispo)));
        // near-term inland (first bucket attempted) throws building its request; near-term
        // coastal (second) succeeds normally.
        when(evaluationService.submit(eq(List.of(nearInlandTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID)))
                .thenThrow(new IllegalStateException("request building failed"));
        when(evaluationService.submit(eq(List.of(nearCoastalTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(13L, "msgbatch_coastal_ok", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        CandidateDisposition expectedInland = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.SUBMISSION_FAILED,
                "near-term inland batch submission failed");
        // The coastal bucket succeeded, so its own disposition is untouched, and the cycle's
        // dispositions anchor to ITS real job_run rather than an anchor run — proving the
        // second bucket really was attempted after the first one threw.
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(13L), eq(List.of(expectedInland, coastalDispo)));
    }

    @Test
    @DisplayName("submitForecastBatch: an OrphanedBatchException from one bucket persists the "
            + "cycle's dispositions collected so far — with the orphaned bucket's OWN candidate "
            + "left EVALUATED, since a real request reached Claude for it — then rethrows so the "
            + "run still fails; a bucket after the orphaned one is never attempted")
    void submitForecastBatch_orphanedBatchException_persistsThenRethrows() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast nearCoastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNSET,
                EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition inlandDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        CandidateDisposition coastalDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNSET, 0,
                DispositionCategory.FORCE_EVALUATED, FORCE_EVAL_DETAIL);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(nearCoastalTask), List.of(), List.of(), List.of(),
                        List.of(inlandDispo, coastalDispo)));
        // near-term inland (first bucket attempted) succeeds for real; near-term coastal
        // (second) is accepted by Anthropic but its tracking row fails to persist.
        when(evaluationService.submit(eq(List.of(nearInlandTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(21L, "msgbatch_inland_ok", 1));
        OrphanedBatchException orphaned = new OrphanedBatchException(
                "msgbatch_coastal_orphan", new RuntimeException("row persist failed"));
        when(evaluationService.submit(eq(List.of(nearCoastalTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID)))
                .thenThrow(orphaned);

        assertThatThrownBy(() -> service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID))
                .isSameAs(orphaned);

        // Both candidates stay exactly as the collector wrote them: the inland one because its
        // bucket genuinely succeeded, the coastal one because a real request reached Claude for
        // it even though the tracking row was lost — and the cycle anchors to the inland bucket's
        // own real job_run, which was already known before the orphan was thrown.
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(21L), eq(List.of(inlandDispo, coastalDispo)));
    }

    @Test
    @DisplayName("submitForecastBatch: an OrphanedBatchException in the FIRST of three non-empty "
            + "buckets rewrites BOTH later, never-attempted buckets' candidates to "
            + "SUBMISSION_FAILED — not just left as the misleading EVALUATED/FORCE_EVALUATED the "
            + "collector wrote, which was the review-found gap in the first cut of this feature "
            + "(2026-09-30): a bucket queued after the orphaned one never reaches "
            + "evaluationService.submit at all, so its candidates had no matching outcome for "
            + "applySubmissionFailures to rewrite and were persisted as though a request had "
            + "reached Claude for them")
    void submitForecastBatch_orphanInFirstOfThreeBuckets_laterUnattemptedBucketsBecomeSubmissionFailed() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast nearCoastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNSET,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast farInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        // Bucket 1 (near-term inland) is the one that orphans — its own candidate stays
        // EVALUATED, since a real request DID reach Claude for it.
        CandidateDisposition inlandDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        // Bucket 2 (near-term coastal) — an ordinary EVALUATED candidate, never attempted at all.
        CandidateDisposition coastalDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNSET, 0,
                DispositionCategory.EVALUATED, null);
        // Bucket 3 (far-term inland) — a FORCE_EVALUATED candidate, never attempted at all; its
        // force-eval provenance must survive as the " (forced)" suffix, the same convention item
        // B's ordinary both-failed branch already uses.
        CandidateDisposition farInlandDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE.plusDays(1), TargetType.SUNRISE, 1,
                DispositionCategory.FORCE_EVALUATED, FORCE_EVAL_DETAIL);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(nearCoastalTask), List.of(farInlandTask),
                        List.of(), List.of(),
                        List.of(inlandDispo, coastalDispo, farInlandDispo)));
        OrphanedBatchException orphaned = new OrphanedBatchException(
                "msgbatch_inland_orphan", new RuntimeException("row persist failed"));
        when(evaluationService.submit(eq(List.of(nearInlandTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID)))
                .thenThrow(orphaned);
        // No stub for the near-coastal or far-inland buckets at all — submitBuckets must never
        // call evaluationService.submit for them, since the orphan aborts the cycle before their
        // turn. The orphan is on the FIRST bucket, so no earlier bucket set cycleJobRunId; the
        // cycle falls back to a disposition-only anchor run.
        when(jobRunService.startDispositionAnchorRun(3)).thenReturn(777L);

        assertThatThrownBy(() -> service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID))
                .isSameAs(orphaned);

        CandidateDisposition expectedCoastalFailed = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNSET, 0,
                DispositionCategory.SUBMISSION_FAILED,
                "near-term coastal batch not submitted: an earlier bucket's batch was orphaned");
        CandidateDisposition expectedFarInlandFailed = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE.plusDays(1), TargetType.SUNRISE, 1,
                DispositionCategory.SUBMISSION_FAILED,
                "far-term inland batch not submitted: an earlier bucket's batch was orphaned "
                        + "(forced)");
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(777L),
                eq(List.of(inlandDispo, expectedCoastalFailed, expectedFarInlandFailed)));
        verifyNoMoreInteractions(dispositionService);

        // Proves the later buckets were never attempted at all — not attempted-and-failed.
        verify(evaluationService).submit(eq(List.of(nearInlandTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID));
        verifyNoMoreInteractions(evaluationService);
    }

    @Test
    @DisplayName("submitForecastBatch: an OrphanedBatchException on a two-bucket candidate's sky "
            + "bucket (the FIRST bucket) counts that bucket as a SUCCESS — a real request reached "
            + "Claude for the sky rating — while the paired woodland bucket, queued after it, is "
            + "never attempted at all; the candidate's one disposition row stays EVALUATED with the "
            + "\"not submitted\" pairing note appended, never rewritten to SUBMISSION_FAILED")
    void submitForecastBatch_orphanOnPairedSkyBucket_staysEvaluatedWithNotSubmittedNote() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast skyTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast woodlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric(),
                EvaluationTask.Forecast.PromptKind.WOODLAND);
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(skyTask), List.of(), List.of(), List.of(), List.of(woodlandTask),
                        List.of(dispo)));
        OrphanedBatchException orphaned = new OrphanedBatchException(
                "msgbatch_sky_orphan", new RuntimeException("row persist failed"));
        when(evaluationService.submit(eq(List.of(skyTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID)))
                .thenThrow(orphaned);
        // No stub for the woodland bucket at all — submitBuckets must never call
        // evaluationService.submit for it, since the orphan on the first (and only preceding)
        // bucket aborts the cycle before the woodland bucket's turn. The orphan is on the FIRST
        // bucket, so no earlier bucket set cycleJobRunId; the cycle falls back to a
        // disposition-only anchor run over the collector's one disposition row.
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(778L);

        assertThatThrownBy(() -> service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID))
                .isSameAs(orphaned);

        CandidateDisposition expected = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED,
                "woodland batch not submitted for part of this candidate's pairing — an earlier "
                        + "bucket's batch was orphaned; the rest was evaluated normally");
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(778L), eq(List.of(expected)));
        verifyNoMoreInteractions(dispositionService);

        verify(jobRunService).startDispositionAnchorRun(1);

        // Proves the woodland bucket was never attempted at all — not attempted-and-failed.
        verify(evaluationService).submit(eq(List.of(skyTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID));
        verifyNoMoreInteractions(evaluationService);
    }

    @Test
    @DisplayName("submitForecastBatch: the same orphaned-sky-bucket/unattempted-woodland-bucket "
            + "pairing on a FORCE_EVALUATED two-bucket candidate APPENDS the \"not submitted\" note "
            + "to the existing force-eval detail — the row stays FORCE_EVALUATED, never "
            + "SUBMISSION_FAILED, and ForecastTaskCollector's own forced-reason text is preserved "
            + "rather than replaced")
    void submitForecastBatch_orphanOnPairedSkyBucketForceEvaluated_appendsNotSubmittedNote() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast skyTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast woodlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric(),
                EvaluationTask.Forecast.PromptKind.WOODLAND);
        CandidateDisposition dispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 1,
                DispositionCategory.FORCE_EVALUATED, FORCE_EVAL_DETAIL);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(skyTask), List.of(), List.of(), List.of(), List.of(woodlandTask),
                        List.of(dispo)));
        OrphanedBatchException orphaned = new OrphanedBatchException(
                "msgbatch_sky_orphan", new RuntimeException("row persist failed"));
        when(evaluationService.submit(eq(List.of(skyTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID)))
                .thenThrow(orphaned);
        when(jobRunService.startDispositionAnchorRun(1)).thenReturn(778L);

        assertThatThrownBy(() -> service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID))
                .isSameAs(orphaned);

        CandidateDisposition expected = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 1,
                DispositionCategory.FORCE_EVALUATED,
                FORCE_EVAL_DETAIL + "; woodland batch not submitted for part of this candidate's "
                        + "pairing — an earlier bucket's batch was orphaned; the rest was "
                        + "evaluated normally");
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(778L), eq(List.of(expected)));
        verifyNoMoreInteractions(dispositionService);

        verify(jobRunService).startDispositionAnchorRun(1);

        verify(evaluationService).submit(eq(List.of(skyTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID));
        verifyNoMoreInteractions(evaluationService);
    }

    @Test
    @DisplayName("submitForecastBatch: a successful bucket logs [BATCH DIAG] Submitted at WARN "
            + "with the batch id, and the trailing summary reports 1/1 buckets submitted")
    void submitForecastBatch_successfulBucket_logsSubmittedWithBatchId() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(),
                        List.of(), List.of(), List.of()));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(7L, "msgbatch_honest_ok", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        assertThat(logAppender.list)
                .filteredOn(event -> event.getFormattedMessage().startsWith("[BATCH DIAG]"))
                .anySatisfy(event -> {
                    assertThat(event.getLevel()).isEqualTo(Level.WARN);
                    assertThat(event.getFormattedMessage())
                            .startsWith("[BATCH DIAG] Submitted 1 near-term inland requests "
                                    + "(batchId=msgbatch_honest_ok)");
                })
                .noneSatisfy(event -> assertThat(event.getFormattedMessage())
                        .contains("NOT submitted"));

        assertThat(logAppender.list).anySatisfy(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.INFO);
            assertThat(event.getFormattedMessage()).contains("submitted 1/1 buckets");
        });
    }

    @Test
    @DisplayName("submitForecastBatch: a bucket whose submission failed logs [BATCH DIAG] NOT "
            + "submitted at ERROR rather than the WARN \"Submitted\" line — the 2026-09-29 "
            + "incident's dishonest log")
    void submitForecastBatch_failedBucket_logsNotSubmittedAtError() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(),
                        List.of(), List.of(), List.of()));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(EvaluationHandle.empty());

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        assertThat(logAppender.list)
                .filteredOn(event -> event.getFormattedMessage().startsWith("[BATCH DIAG]"))
                .anySatisfy(event -> {
                    assertThat(event.getLevel()).isEqualTo(Level.ERROR);
                    assertThat(event.getFormattedMessage())
                            .startsWith("[BATCH DIAG] NOT submitted 1 near-term inland requests "
                                    + "(submission failed)");
                })
                .noneSatisfy(event -> assertThat(event.getFormattedMessage())
                        .contains("Submitted 1 near-term inland"));

        assertThat(logAppender.list).anySatisfy(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.INFO);
            assertThat(event.getFormattedMessage()).contains("submitted 0/1 buckets");
        });
    }

    @Test
    @DisplayName("submitForecastBatch: a partial failure (one bucket ok, one fails) reports "
            + "1/2 buckets submitted in the trailing summary")
    void submitForecastBatch_partialFailure_reportsPartialBucketCount() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast nearCoastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(nearCoastalTask),
                        List.of(), List.of(), List.of(), List.of()));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(7L, "msgbatch_partial_ok", 1))
                .thenReturn(EvaluationHandle.empty());

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        assertThat(logAppender.list).anySatisfy(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.INFO);
            assertThat(event.getFormattedMessage())
                    .contains("total 2 requests")
                    .contains("submitted 1/2 buckets");
        });
    }

    @Test
    @DisplayName("submitScheduledBatchForRegions: empty collector result → returns null")
    void submitScheduledBatchForRegions_collectorEmpty_returnsNull() {
        when(forecastTaskCollector.collectRegionFilteredBatches(any()))
                .thenReturn(RegionFilteredBatchTasks.empty());

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result).isNull();
        verifyNoInteractions(evaluationService);
    }

    @Test
    @DisplayName("submitScheduledBatchForRegions: collector returns tasks → submits via ADMIN trigger")
    void submitScheduledBatchForRegions_collectorReturnsTasks_submitsAdmin() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(any()))
                .thenReturn(new RegionFilteredBatchTasks(
                        List.of(inlandTask), List.of()));
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(new EvaluationHandle(null, "msgbatch_admin", 1));

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result).isNotNull();
        assertThat(result.batchId()).isEqualTo("msgbatch_admin");
        verify(evaluationService).submit(any(List.class), eq(BatchTriggerSource.ADMIN));
    }

    @Test
    @DisplayName("submitScheduledBatchForRegions: a bucket that HAD tasks but failed to submit "
            + "logs \"(failed)\", never \"(empty)\" — that reading was indistinguishable from a "
            + "bucket with no tasks at all")
    void submitScheduledBatchForRegions_oneBucketFails_logsFailedNotEmpty() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast coastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(any()))
                .thenReturn(new RegionFilteredBatchTasks(
                        List.of(inlandTask), List.of(coastalTask)));
        // Inland is submitted first in the production code, and fails; coastal succeeds.
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(EvaluationHandle.empty())
                .thenReturn(new EvaluationHandle(null, "msgbatch_coastal_ok", 1));

        service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(logAppender.list).anySatisfy(event -> {
            assertThat(event.getLevel()).isEqualTo(Level.INFO);
            assertThat(event.getFormattedMessage()).isEqualTo(
                    "[BATCH DIAG] Admin batch split: 1 inland in (failed), "
                            + "1 coastal in msgbatch_coastal_ok");
        });
    }

    @Test
    @DisplayName("submitScheduledBatchForRegions: inland and coastal both submit ok → "
            + "returns the INLAND result")
    void submitScheduledBatchForRegions_bothOk_prefersInland() {
        LocationEntity inlandLocation = buildLocation("Durham UK");
        LocationEntity coastalLocation = buildLocation("Bamburgh");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                inlandLocation, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast coastalTask = new EvaluationTask.Forecast(
                coastalLocation, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(any()))
                .thenReturn(new RegionFilteredBatchTasks(
                        List.of(inlandTask), List.of(coastalTask)));
        when(evaluationService.submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(new EvaluationHandle(200L, "msgbatch_inland", 1));
        when(evaluationService.submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(new EvaluationHandle(201L, "msgbatch_coastal", 1));

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result).isNotNull();
        assertThat(result.jobRunId()).isEqualTo(200L);
        assertThat(result.batchId()).isEqualTo("msgbatch_inland");
        assertThat(result.requestCount()).isEqualTo(1);
        assertThat(result.failedHalf()).isNull();
        verify(evaluationService).submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.ADMIN));
        verify(evaluationService).submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.ADMIN));
    }

    @Test
    @DisplayName("submitScheduledBatchForRegions: inland submission fails, coastal ok → "
            + "returns the COASTAL result, not null (regression for the hidden-batch bug)")
    void submitScheduledBatchForRegions_inlandFailedCoastalOk_returnsCoastal() {
        LocationEntity inlandLocation = buildLocation("Durham UK");
        LocationEntity coastalLocation = buildLocation("Bamburgh");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                inlandLocation, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast coastalTask = new EvaluationTask.Forecast(
                coastalLocation, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(any()))
                .thenReturn(new RegionFilteredBatchTasks(
                        List.of(inlandTask), List.of(coastalTask)));
        when(evaluationService.submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(EvaluationHandle.empty());
        when(evaluationService.submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(new EvaluationHandle(301L, "msgbatch_coastal_only", 1));

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result).isNotNull();
        assertThat(result.jobRunId()).isEqualTo(301L);
        assertThat(result.batchId()).isEqualTo("msgbatch_coastal_only");
        assertThat(result.requestCount()).isEqualTo(1);
        verify(evaluationService).submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.ADMIN));
        verify(evaluationService).submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.ADMIN));
    }

    @ParameterizedTest(name = "{0} half refused")
    @ValueSource(strings = {"inland", "coastal"})
    @DisplayName("submitScheduledBatchForRegions: one half accepted, the other not → the answer names it")
    void submitScheduledBatchForRegions_oneHalfRefused_namesIt(String refused) {
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                buildLocation("Durham UK"), TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast coastalTask = new EvaluationTask.Forecast(
                buildLocation("Bamburgh"), TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(List.of(1L)))
                .thenReturn(new RegionFilteredBatchTasks(
                        List.of(inlandTask), List.of(coastalTask)));
        EvaluationHandle accepted = new EvaluationHandle(301L, "msgbatch_other", 1);
        when(evaluationService.submit(List.of(inlandTask), BatchTriggerSource.ADMIN))
                .thenReturn("inland".equals(refused) ? EvaluationHandle.empty() : accepted);
        when(evaluationService.submit(List.of(coastalTask), BatchTriggerSource.ADMIN))
                .thenReturn("coastal".equals(refused) ? EvaluationHandle.empty() : accepted);

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result).isEqualTo(new BatchSubmitResult(301L, "msgbatch_other", 1, refused));
    }

    @Test
    @DisplayName("submitScheduledBatchForRegions: both inland and coastal submissions fail → "
            + "returns null, but both buckets were still submitted")
    void submitScheduledBatchForRegions_bothFailed_returnsNull() {
        LocationEntity inlandLocation = buildLocation("Durham UK");
        LocationEntity coastalLocation = buildLocation("Bamburgh");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                inlandLocation, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast coastalTask = new EvaluationTask.Forecast(
                coastalLocation, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(any()))
                .thenReturn(new RegionFilteredBatchTasks(
                        List.of(inlandTask), List.of(coastalTask)));
        when(evaluationService.submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(EvaluationHandle.empty());
        when(evaluationService.submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(EvaluationHandle.empty());

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result).isNull();
        verify(evaluationService).submit(eq(List.of(inlandTask)), eq(BatchTriggerSource.ADMIN));
        verify(evaluationService).submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.ADMIN));
    }

    @Test
    @DisplayName("submitScheduledBatchForRegions: no inland tasks, coastal ok → "
            + "returns coastal, submit called exactly once")
    void submitScheduledBatchForRegions_inlandEmptyCoastalOk_submitsOnce() {
        LocationEntity coastalLocation = buildLocation("Bamburgh");
        EvaluationTask.Forecast coastalTask = new EvaluationTask.Forecast(
                coastalLocation, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(any()))
                .thenReturn(new RegionFilteredBatchTasks(List.of(), List.of(coastalTask)));
        when(evaluationService.submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.ADMIN)))
                .thenReturn(new EvaluationHandle(401L, "msgbatch_coastal_solo", 1));

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result).isNotNull();
        assertThat(result.jobRunId()).isEqualTo(401L);
        assertThat(result.batchId()).isEqualTo("msgbatch_coastal_solo");
        assertThat(result.requestCount()).isEqualTo(1);
        verify(evaluationService).submit(eq(List.of(coastalTask)), eq(BatchTriggerSource.ADMIN));
        verifyNoMoreInteractions(evaluationService);
    }

    // ── Aurora ───────────────────────────────────────────────────────────────

    @Test
    @DisplayName("submitAuroraBatch skips when NOAA fetch fails")
    void submitAuroraBatch_noaaFails_skips() {
        when(noaaSwpcClient.fetchAll()).thenThrow(new RuntimeException("network"));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        verifyNoInteractions(evaluationService);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("NOAA fetch failed: network");
    }

    @Test
    @DisplayName("aurora batch does nothing when aurora.enabled=false — no NOAA fetch, no spend")
    void submitAuroraBatch_auroraDisabled_fetchesNothingAndSubmitsNothing() {
        when(auroraProperties.isEnabled()).thenReturn(false);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        // The gate must fire before the NOAA call: resuming or triggering this job from the
        // Scheduler UI with the feature off previously fetched NOAA and submitted a batch.
        verifyNoInteractions(noaaSwpcClient);
        verifyNoInteractions(evaluationService);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Aurora is switched off");
    }

    @Test
    @DisplayName("submitAuroraBatch skips when alert level is QUIET")
    void submitAuroraBatch_quietLevel_skips() {
        SpaceWeatherData wx = new SpaceWeatherData(
                List.of(), List.of(), null, List.of(), List.of());
        when(noaaSwpcClient.fetchAll()).thenReturn(wx);
        when(auroraOrchestrator.deriveAlertLevel(wx)).thenReturn(AlertLevel.QUIET);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        verifyNoInteractions(evaluationService);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("Aurora quiet — no batch needed");
    }

    @Test
    @DisplayName("submitAuroraBatch dispatches Aurora task to evaluationService.submit on viable triage")
    void submitAuroraBatch_viableLocations_dispatchesToEvaluationService() {
        SpaceWeatherData wx = new SpaceWeatherData(
                List.of(), List.of(), null, List.of(), List.of());
        when(noaaSwpcClient.fetchAll()).thenReturn(wx);
        when(auroraOrchestrator.deriveAlertLevel(wx)).thenReturn(AlertLevel.MODERATE);
        AuroraProperties.BortleThreshold threshold = new AuroraProperties.BortleThreshold();
        when(auroraProperties.getBortleThreshold()).thenReturn(threshold);
        LocationEntity loc = buildLocation("Northumberland Coast");
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4))
                .thenReturn(List.of(loc));
        WeatherTriageService.TriageResult triage =
                new WeatherTriageService.TriageResult(
                        List.of(loc), List.of(), Map.of(loc, 30));
        when(nightWindows.restOfNight(CLOCK.instant())).thenReturn(DARK_HOURS);
        when(weatherTriageService.triage(List.of(loc), DARK_HOURS)).thenReturn(triage);
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
        // Aurora batch uses the cycle-unaware 2-arg overload (aurora is parallel
        // to, not inside, the orchestrated forecast cycle).
        when(evaluationService.submit(any(List.class), eq(BatchTriggerSource.SCHEDULED)))
                .thenReturn(new EvaluationHandle(null, "msgbatch_aurora", 1));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        ArgumentCaptor<List<EvaluationTask.Aurora>> captor =
                ArgumentCaptor.forClass(List.class);
        verify(evaluationService).submit(captor.capture(),
                eq(BatchTriggerSource.SCHEDULED));
        assertThat(captor.getValue()).hasSize(1);
        assertThat(captor.getValue().get(0).alertLevel()).isEqualTo(AlertLevel.MODERATE);
        assertThat(captor.getValue().get(0).viableLocations()).containsExactly(loc);
        // The task's label date comes from the injected clock, not the JVM's wall clock. It was a
        // bare LocalDate.now() — no zone at all — and nothing pins TZ in the Dockerfile, so it was
        // UTC by Alpine's default rather than by contract. Reverting it reads the real system
        // date, which cannot be CLOCK's. Note the limit: at midday UTC and London agree, so this
        // pins "uses the clock" and not "in Europe/London" — proportionate for a field that, on
        // this path, only names a custom ID.
        assertThat(captor.getValue().get(0).date()).isEqualTo(LocalDate.of(2026, 4, 14));
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("Alert MODERATE — 1 location submitted");
    }

    @Test
    @DisplayName("submitAuroraBatch skips when no viable locations after triage")
    void submitAuroraBatch_noViableLocations_skips() {
        SpaceWeatherData wx = new SpaceWeatherData(
                List.of(), List.of(), null, List.of(), List.of());
        when(noaaSwpcClient.fetchAll()).thenReturn(wx);
        when(auroraOrchestrator.deriveAlertLevel(wx)).thenReturn(AlertLevel.MODERATE);
        AuroraProperties.BortleThreshold threshold = new AuroraProperties.BortleThreshold();
        when(auroraProperties.getBortleThreshold()).thenReturn(threshold);
        LocationEntity loc = buildLocation("Northumberland Coast");
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4))
                .thenReturn(List.of(loc));
        WeatherTriageService.TriageResult triage =
                new WeatherTriageService.TriageResult(
                        List.of(), List.of(loc), Map.of(loc, 100));
        when(nightWindows.restOfNight(CLOCK.instant())).thenReturn(DARK_HOURS);
        when(weatherTriageService.triage(List.of(loc), DARK_HOURS)).thenReturn(triage);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        verifyNoInteractions(evaluationService);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("Alert MODERATE — no locations passed weather triage");
    }

    // ── Concurrency guards ───────────────────────────────────────────────────

    @Test
    @DisplayName("resetBatchGuards clears forecast guard")
    void resetBatchGuards_clearsForecastGuard() throws Exception {
        Field forecastField = ScheduledBatchEvaluationService.class
                .getDeclaredField("forecastBatchRunning");
        forecastField.setAccessible(true);
        ((AtomicBoolean) forecastField.get(service)).set(true);

        service.resetBatchGuards();

        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(ScheduledBatchTasks.empty());
        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);
        verify(forecastTaskCollector).collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false);
    }

    @Test
    @DisplayName("resetBatchGuards clears aurora guard")
    void resetBatchGuards_clearsAuroraGuard() throws Exception {
        Field auroraField = ScheduledBatchEvaluationService.class
                .getDeclaredField("auroraBatchRunning");
        auroraField.setAccessible(true);
        ((AtomicBoolean) auroraField.get(service)).set(true);

        service.resetBatchGuards();

        when(noaaSwpcClient.fetchAll()).thenThrow(new RuntimeException("test"));
        service.submitAuroraBatch();
        verify(noaaSwpcClient).fetchAll();
    }

    @Test
    @DisplayName("submitForecastBatch skips when guard already held")
    void submitForecastBatch_guardAlreadyHeld_skips() throws Exception {
        Field forecastField = ScheduledBatchEvaluationService.class
                .getDeclaredField("forecastBatchRunning");
        forecastField.setAccessible(true);
        ((AtomicBoolean) forecastField.get(service)).set(true);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verifyNoInteractions(forecastTaskCollector);
    }

    @Test
    @DisplayName("isForecastSubmissionRunning answers the forecast guard, not the aurora one")
    void isForecastSubmissionRunning_answersTheForecastGuard() throws Exception {
        Field forecastField = ScheduledBatchEvaluationService.class.getDeclaredField("forecastBatchRunning");
        forecastField.setAccessible(true);
        Field auroraField = ScheduledBatchEvaluationService.class.getDeclaredField("auroraBatchRunning");
        auroraField.setAccessible(true);
        ((AtomicBoolean) auroraField.get(service)).set(true);
        assertThat(service.isForecastSubmissionRunning()).isFalse();

        ((AtomicBoolean) forecastField.get(service)).set(true);

        assertThat(service.isForecastSubmissionRunning()).isTrue();
    }

    @Test
    @DisplayName("submitAuroraBatch skips when guard already held")
    void submitAuroraBatch_guardAlreadyHeld_skips() throws Exception {
        Field auroraField = ScheduledBatchEvaluationService.class
                .getDeclaredField("auroraBatchRunning");
        auroraField.setAccessible(true);
        ((AtomicBoolean) auroraField.get(service)).set(true);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        verifyNoInteractions(noaaSwpcClient);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Already running — skipped");
    }

    @Test
    @DisplayName("submitForecastBatch clears guard even when collector throws")
    void submitForecastBatch_exceptionInCollector_clearsGuard() {
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenThrow(new RuntimeException("boom"))
                .thenReturn(ScheduledBatchTasks.empty());

        try {
            service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);
        } catch (RuntimeException ignored) {
            // expected — guard must still be cleared
        }

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);
        verify(forecastTaskCollector, org.mockito.Mockito.times(2))
                .collectScheduledBatches(
                        NightlyCandidateCollectionStrategy.INSTANCE,
                        NightlyEligibilityPolicy.INSTANCE,
                        false);
    }

    // ── BatchSubmissionSummary — end to end via the 5-arg orchestrator entry point ─────────────

    @Test
    @DisplayName("submitForecastBatchForPipelineRun (5-arg, the orchestrator's own entry point) "
            + "returns a BatchSubmissionSummary whose bucketsAttempted/bucketsSubmitted/"
            + "failedBuckets/detail()/lostRequestCount()/allSucceeded() all match a real 3-bucket, "
            + "2-failure cycle — proven on the returned object itself, not only via the trailing "
            + "log line other tests already cover")
    void submitForecastBatchForPipelineRun_returnsAccurateBatchSubmissionSummary() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTaskA = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast nearInlandTaskB = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNSET,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast nearCoastalTask = new EvaluationTask.Forecast(
                location, TEST_DATE.plusDays(1), TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast farInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE.plusDays(2), TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        List<EvaluationTask.Forecast> nearInlandBucket = List.of(nearInlandTaskA, nearInlandTaskB);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        nearInlandBucket, List.of(nearCoastalTask), List.of(farInlandTask),
                        List.of(), List.of(), List.of()));
        when(evaluationService.submit(eq(nearInlandBucket), eq(BatchTriggerSource.SCHEDULED),
                eq(99L)))
                .thenReturn(new EvaluationHandle(11L, "msgbatch_near_inland_ok", 2));
        when(evaluationService.submit(eq(List.of(nearCoastalTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(99L)))
                .thenReturn(EvaluationHandle.empty());
        when(evaluationService.submit(eq(List.of(farInlandTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(99L)))
                .thenReturn(EvaluationHandle.empty());
        Consumer<ReclassSummary> noOpHook = s -> { };

        ForecastBatchSubmissionOutcome outcome = service.submitForecastBatchForPipelineRun(
                99L, NightlyCandidateCollectionStrategy.INSTANCE, NightlyEligibilityPolicy.INSTANCE,
                false, noOpHook);

        assertThat(outcome.submitted()).isTrue();
        BatchSubmissionSummary summary = outcome.summary();
        assertThat(summary.bucketsAttempted()).isEqualTo(3);
        assertThat(summary.bucketsSubmitted()).isEqualTo(1);
        assertThat(summary.allSucceeded()).isFalse();
        assertThat(summary.lostRequestCount()).isEqualTo(2);
        assertThat(summary.failedBuckets()).containsExactlyInAnyOrder(
                new BatchSubmissionSummary.FailedBucket("near-term coastal", 1),
                new BatchSubmissionSummary.FailedBucket("far-term inland", 1));
        assertThat(summary.detail()).isEqualTo(
                "2 of 3 forecast batch submissions failed (2 requests not submitted — "
                        + "near-term coastal, far-term inland)");
    }

    @Test
    @DisplayName("submitForecastBatchForPipelineRun: a clean cycle (every bucket submitted) "
            + "returns a summary with an empty failedBuckets list, allSucceeded() true, "
            + "lostRequestCount() zero, and detail() null")
    void submitForecastBatchForPipelineRun_cleanCycle_summaryReportsAllSucceeded() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(), List.of(), List.of(), List.of()));
        when(evaluationService.submit(eq(List.of(nearInlandTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(100L)))
                .thenReturn(new EvaluationHandle(12L, "msgbatch_clean_ok", 1));

        ForecastBatchSubmissionOutcome outcome = service.submitForecastBatchForPipelineRun(
                100L, NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false, s -> { });

        assertThat(outcome.submitted()).isTrue();
        BatchSubmissionSummary summary = outcome.summary();
        assertThat(summary.bucketsAttempted()).isEqualTo(1);
        assertThat(summary.bucketsSubmitted()).isEqualTo(1);
        assertThat(summary.failedBuckets()).isEmpty();
        assertThat(summary.allSucceeded()).isTrue();
        assertThat(summary.lostRequestCount()).isZero();
        assertThat(summary.detail()).isNull();
    }

    // ── Same-cycle mix: one successful candidate, one failed candidate, same location ──────────

    @Test
    @DisplayName("a cycle with an EVALUATED candidate in a successful bucket (Durham SUNRISE, "
            + "near-term inland) next to a DIFFERENT EVALUATED candidate for the SAME location in "
            + "a failed bucket (Durham SUNSET, far-term inland) rewrites only the failed one — "
            + "proving the rewrite keys on the full (location, date, event) slot identity, not "
            + "merely on location")
    void submitForecastBatch_mixedSuccessAndFailureSameLocation_rewritesOnlyTheFailedSlot() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast nearInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast farInlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE.plusDays(3), TargetType.SUNSET,
                EvaluationModel.HAIKU, buildAtmospheric());
        CandidateDisposition okDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                DispositionCategory.EVALUATED, null);
        CandidateDisposition failDispo = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE.plusDays(3), TargetType.SUNSET, 3,
                DispositionCategory.EVALUATED, null);
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(nearInlandTask), List.of(), List.of(farInlandTask), List.of(), List.of(),
                        List.of(okDispo, failDispo)));
        when(evaluationService.submit(eq(List.of(nearInlandTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID)))
                .thenReturn(new EvaluationHandle(15L, "msgbatch_mixed_ok", 1));
        when(evaluationService.submit(eq(List.of(farInlandTask)),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID)))
                .thenReturn(EvaluationHandle.empty());

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        CandidateDisposition expectedFail = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE.plusDays(3), TargetType.SUNSET, 3,
                DispositionCategory.SUBMISSION_FAILED,
                "far-term inland batch submission failed");
        // Anchored to the SUCCESSFUL bucket's real job_run — proving the failed bucket did not
        // prevent the successful one from being attempted or from anchoring the cycle.
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(15L), eq(List.of(okDispo, expectedFail)));
    }

    // ── All five buckets: far-term coastal and woodland, failures and orphans ────────

    private static final String[] BUCKET_LABELS = {"near-term inland", "near-term coastal",
        "far-term inland", "far-term coastal", "woodland"};

    /** One task per bucket, each on its own date so a disposition maps to exactly one bucket. */
    private List<EvaluationTask.Forecast> fiveBucketTasks() {
        LocationEntity location = buildLocation("Durham UK");
        java.util.ArrayList<EvaluationTask.Forecast> tasks = new java.util.ArrayList<>();
        for (int i = 0; i < BUCKET_LABELS.length; i++) {
            tasks.add(new EvaluationTask.Forecast(location, TEST_DATE.plusDays(i), TargetType.SUNRISE,
                    EvaluationModel.HAIKU, buildAtmospheric()));
        }
        return tasks;
    }

    private static CandidateDisposition evaluatedFor(int bucket) {
        return new CandidateDisposition(42L, "Durham UK", TEST_DATE.plusDays(bucket),
                TargetType.SUNRISE, bucket, DispositionCategory.EVALUATED, null);
    }

    private ScheduledBatchTasks fiveBucketCollection(List<EvaluationTask.Forecast> t) {
        return new ScheduledBatchTasks(List.of(t.get(0)), List.of(t.get(1)), List.of(t.get(2)),
                List.of(t.get(3)), List.of(t.get(4)),
                List.of(evaluatedFor(0), evaluatedFor(1), evaluatedFor(2), evaluatedFor(3),
                        evaluatedFor(4)));
    }

    private void stubNightlyCollection(ScheduledBatchTasks collected) {
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE,
                false)).thenReturn(collected);
    }

    private void stubBucketSubmit(EvaluationTask.Forecast task, EvaluationHandle handle) {
        when(evaluationService.submit(eq(List.of(task)), eq(BatchTriggerSource.SCHEDULED),
                eq(PIPELINE_RUN_ID))).thenReturn(handle);
    }

    @Test
    @DisplayName("submitForecastBatch: with all five buckets non-empty, a failed far-term coastal and "
            + "a failed woodland bucket are each counted, named in the summary and rewritten to "
            + "SUBMISSION_FAILED, while the three that reached Anthropic stay EVALUATED")
    void submitForecastBatch_allFiveBuckets_farCoastalAndWoodlandFail() {
        List<EvaluationTask.Forecast> t = fiveBucketTasks();
        stubNightlyCollection(fiveBucketCollection(t));
        stubBucketSubmit(t.get(0), new EvaluationHandle(100L, "msgbatch_0", 1));
        stubBucketSubmit(t.get(1), new EvaluationHandle(101L, "msgbatch_1", 1));
        stubBucketSubmit(t.get(2), new EvaluationHandle(102L, "msgbatch_2", 1));
        stubBucketSubmit(t.get(3), EvaluationHandle.empty());
        stubBucketSubmit(t.get(4), EvaluationHandle.empty());

        ForecastBatchSubmissionOutcome outcome = service.submitForecastBatchForPipelineRun(
                PIPELINE_RUN_ID, NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false, summary -> { });

        assertThat(outcome.submitted()).isTrue();
        assertThat(outcome.summary().bucketsAttempted()).isEqualTo(5);
        assertThat(outcome.summary().bucketsSubmitted()).isEqualTo(3);
        assertThat(outcome.summary().failedBuckets()).containsExactly(
                new BatchSubmissionSummary.FailedBucket("far-term coastal", 1),
                new BatchSubmissionSummary.FailedBucket("woodland", 1));
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(100L), eq(List.of(
                evaluatedFor(0), evaluatedFor(1), evaluatedFor(2),
                new CandidateDisposition(42L, "Durham UK", TEST_DATE.plusDays(3), TargetType.SUNRISE, 3,
                        DispositionCategory.SUBMISSION_FAILED, "far-term coastal batch submission failed"),
                new CandidateDisposition(42L, "Durham UK", TEST_DATE.plusDays(4), TargetType.SUNRISE, 4,
                        DispositionCategory.SUBMISSION_FAILED, "woodland batch submission failed"))));
    }

    @org.junit.jupiter.params.ParameterizedTest(name = "orphan at bucket index {0}")
    @org.junit.jupiter.params.provider.ValueSource(ints = {2, 3, 4})
    @DisplayName("submitForecastBatch: an orphaned batch in any later bucket keeps that bucket and "
            + "every earlier one EVALUATED, marks every bucket queued after it as never submitted, "
            + "persists against the first bucket's job run and rethrows")
    void submitForecastBatch_orphanInLaterBucket_persistsThenRethrows(int orphanAt) {
        List<EvaluationTask.Forecast> t = fiveBucketTasks();
        stubNightlyCollection(fiveBucketCollection(t));
        for (int i = 0; i < orphanAt; i++) {
            stubBucketSubmit(t.get(i), new EvaluationHandle(100L + i, "msgbatch_" + i, 1));
        }
        OrphanedBatchException orphaned = new OrphanedBatchException(
                "msgbatch_orphan", new RuntimeException("row persist failed"));
        when(evaluationService.submit(eq(List.of(t.get(orphanAt))),
                eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID))).thenThrow(orphaned);

        assertThatThrownBy(() -> service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID))
                .isSameAs(orphaned);

        java.util.ArrayList<CandidateDisposition> expected = new java.util.ArrayList<>();
        for (int i = 0; i < BUCKET_LABELS.length; i++) {
            if (i <= orphanAt) {
                expected.add(evaluatedFor(i));
            } else {
                expected.add(new CandidateDisposition(42L, "Durham UK", TEST_DATE.plusDays(i),
                        TargetType.SUNRISE, i, DispositionCategory.SUBMISSION_FAILED,
                        BUCKET_LABELS[i] + " batch not submitted: an earlier bucket's batch was "
                                + "orphaned"));
            }
        }
        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(100L), eq(expected));
        for (int i = orphanAt + 1; i < BUCKET_LABELS.length; i++) {
            verify(evaluationService, never()).submit(eq(List.of(t.get(i))),
                    eq(BatchTriggerSource.SCHEDULED), eq(PIPELINE_RUN_ID));
        }
    }

    @Test
    @DisplayName("submitForecastBatch: when a bucket fails, an EVALUATED disposition whose slot is in "
            + "no bucket at all is left exactly as the collector wrote it")
    void submitForecastBatch_failedBucket_dispositionOutsideEveryBucketUntouched() {
        List<EvaluationTask.Forecast> t = fiveBucketTasks();
        CandidateDisposition stray = evaluatedFor(5);
        stubNightlyCollection(new ScheduledBatchTasks(List.of(t.get(0)), List.of(), List.of(),
                List.of(), List.of(), List.of(evaluatedFor(0), stray)));
        stubBucketSubmit(t.get(0), EvaluationHandle.empty());
        when(jobRunService.startDispositionAnchorRun(2)).thenReturn(900L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(900L), eq(List.of(
                new CandidateDisposition(42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                        DispositionCategory.SUBMISSION_FAILED, "near-term inland batch submission failed"),
                stray)));
    }

    @Test
    @DisplayName("submitForecastBatch: a partial-pairing note replaces a blank detail rather than "
            + "being appended to it")
    void submitForecastBatch_pairedPartialFailure_blankDetailIsReplacedByNote() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast skyTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, buildAtmospheric());
        EvaluationTask.Forecast woodlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, buildAtmospheric(),
                EvaluationTask.Forecast.PromptKind.WOODLAND);
        CandidateDisposition blankDetail = new CandidateDisposition(
                42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0, DispositionCategory.EVALUATED, "  ");
        stubNightlyCollection(new ScheduledBatchTasks(List.of(skyTask), List.of(), List.of(), List.of(),
                List.of(woodlandTask), List.of(blankDetail)));
        stubBucketSubmit(skyTask, new EvaluationHandle(7L, "msgbatch_sky_ok", 1));
        stubBucketSubmit(woodlandTask, EvaluationHandle.empty());

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verify(dispositionService).persist(eq(PIPELINE_RUN_ID), eq(7L), eq(List.of(
                new CandidateDisposition(42L, "Durham UK", TEST_DATE, TargetType.SUNRISE, 0,
                        DispositionCategory.EVALUATED,
                        "woodland batch submission failed for part of this candidate's pairing — "
                                + "the rest was evaluated normally"))));
    }

    @Test
    @DisplayName("submitScheduledBatchForRegions: a second trigger while one is running is dropped "
            + "with a null result and collects nothing")
    void submitScheduledBatchForRegions_whileRunning_isDropped() throws Exception {
        java.util.concurrent.CountDownLatch inCollector = new java.util.concurrent.CountDownLatch(1);
        java.util.concurrent.CountDownLatch release = new java.util.concurrent.CountDownLatch(1);
        when(forecastTaskCollector.collectRegionFilteredBatches(List.of(1L))).thenAnswer(inv -> {
            inCollector.countDown();
            assertThat(release.await(10, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
            return RegionFilteredBatchTasks.empty();
        });
        Thread first = new Thread(() -> service.submitScheduledBatchForRegions(List.of(1L)),
                "b3-region-batch-first");
        first.start();
        try {
            assertThat(inCollector.await(10, java.util.concurrent.TimeUnit.SECONDS)).isTrue();

            BatchSubmitResult second = service.submitScheduledBatchForRegions(List.of(2L));

            assertThat(second).isNull();
            verify(forecastTaskCollector, never()).collectRegionFilteredBatches(List.of(2L));
            assertThat(logAppender.list).extracting(ILoggingEvent::getFormattedMessage)
                    .contains("Forecast batch already running — skipping concurrent trigger");
        } finally {
            release.countDown();
            first.join(10_000);
        }
        assertThat(first.isAlive()).isFalse();
    }

    @Test
    @DisplayName("submitScheduledBatchForRegions: batches with no job run id record no pre-fetch run "
            + "but still return the accepted batch")
    void submitScheduledBatchForRegions_noJobRunId_skipsPrefetchRecording() {
        LocationEntity location = buildLocation("Durham UK");
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                location, TEST_DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(List.of(1L)))
                .thenReturn(new RegionFilteredBatchTasks(List.of(inlandTask), List.of()));
        when(evaluationService.submit(List.of(inlandTask), BatchTriggerSource.ADMIN))
                .thenReturn(new EvaluationHandle(null, "msgbatch_admin", 1));

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result.batchId()).isEqualTo("msgbatch_admin");
        verifyNoInteractions(jobRunService);
    }

    @Test
    @DisplayName("a cycle with a pre-fetch that ran fine but nothing to evaluate still gets a plain "
            + "anchor run (no abort note) carrying the pre-fetch rows, linked to the pipeline cycle")
    void prefetchRanCleanly_noDispositions_plainAnchorCarriesRows() {
        when(forecastTaskCollector.collectScheduledBatches(
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE, false))
                .thenReturn(new ScheduledBatchTasks(
                        List.of(), List.of(), List.of(), List.of(), List.of(),
                        List.of(), reportWithCalls()));
        when(jobRunService.startDispositionAnchorRun(0)).thenReturn(557L);

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        verifyNoInteractions(dispositionService);
        verify(pipelineRunRepository).recordDispositionJobRun(PIPELINE_RUN_ID, 557L);
        verify(jobRunService).logPrefetchCalls(557L, List.of(PREFETCH_OK, PREFETCH_429));
    }

    @Test
    @DisplayName("the batch breakdown log names a task's location when it has no region")
    void batchBreakdown_locationWithoutRegion_usesLocationName() {
        LocationEntity regionless = buildLocation("Solo Spot");
        regionless.setRegion(null);
        EvaluationTask.Forecast task = new EvaluationTask.Forecast(
                regionless, TEST_DATE, TargetType.SUNRISE, EvaluationModel.HAIKU, buildAtmospheric());
        stubNightlyCollection(new ScheduledBatchTasks(List.of(task), List.of(), List.of(), List.of(), List.of(),
                List.of()));
        stubBucketSubmit(task, new EvaluationHandle(11L, "msgbatch_solo", 1));

        service.submitForecastBatchForPipelineRun(PIPELINE_RUN_ID);

        assertThat(logAppender.list).extracting(ILoggingEvent::getFormattedMessage)
                .anySatisfy(message -> assertThat(message)
                        .contains("Submitted 1 near-term inland requests (batchId=msgbatch_solo)")
                        .contains("by region: [Solo Spot=1]"));
    }

    @Test
    @DisplayName("submitScheduledBatchForRegions: a failed inland submission with no coastal bucket "
            + "returns null")
    void submitScheduledBatchForRegions_inlandFailedNoCoastal_returnsNull() {
        EvaluationTask.Forecast inlandTask = new EvaluationTask.Forecast(
                buildLocation("Durham UK"), TEST_DATE, TargetType.SUNRISE,
                EvaluationModel.HAIKU, buildAtmospheric());
        when(forecastTaskCollector.collectRegionFilteredBatches(List.of(1L)))
                .thenReturn(new RegionFilteredBatchTasks(List.of(inlandTask), List.of()));
        when(evaluationService.submit(List.of(inlandTask), BatchTriggerSource.ADMIN))
                .thenReturn(EvaluationHandle.empty());

        assertThat(service.submitScheduledBatchForRegions(List.of(1L))).isNull();
        verify(evaluationService, times(1)).submit(List.of(inlandTask), BatchTriggerSource.ADMIN);
    }

    // ── admin region batch: one bucket throwing ──────────────────────────────

    private final EvaluationTask.Forecast adminInland = adminTask(TargetType.SUNRISE);
    private final EvaluationTask.Forecast adminCoastal = adminTask(TargetType.SUNSET);

    private EvaluationTask.Forecast adminTask(TargetType event) {
        return new EvaluationTask.Forecast(
                buildLocation("Durham UK"), TEST_DATE, event, EvaluationModel.HAIKU, buildAtmospheric());
    }

    private void stubAdminTwoBuckets() {
        when(forecastTaskCollector.collectRegionFilteredBatches(List.of(1L)))
                .thenReturn(new RegionFilteredBatchTasks(
                        List.of(adminInland), List.of(adminCoastal), reportWithCalls()));
    }

    private OngoingStubbing<EvaluationHandle> whenAdminSubmits(EvaluationTask.Forecast task) {
        return when(evaluationService.submit(List.of(task), BatchTriggerSource.ADMIN));
    }

    @Test
    @DisplayName("admin region path: coastal throwing after inland was sent returns inland and records the pre-fetch")
    void adminRegion_coastalThrows_returnsInland() {
        stubAdminTwoBuckets();
        whenAdminSubmits(adminInland).thenReturn(new EvaluationHandle(31L, "msgbatch_in", 1));
        whenAdminSubmits(adminCoastal).thenThrow(new IllegalStateException("cannot build"));

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result.batchId()).isEqualTo("msgbatch_in");
        verify(jobRunService).logPrefetchCalls(31L, List.of(PREFETCH_OK, PREFETCH_429));
    }

    @Test
    @DisplayName("admin region path: inland throwing still sends coastal and returns it")
    void adminRegion_inlandThrows_returnsCoastal() {
        stubAdminTwoBuckets();
        whenAdminSubmits(adminInland).thenThrow(new IllegalStateException("cannot build"));
        whenAdminSubmits(adminCoastal).thenReturn(new EvaluationHandle(32L, "msgbatch_co", 1));

        BatchSubmitResult result = service.submitScheduledBatchForRegions(List.of(1L));

        assertThat(result.batchId()).isEqualTo("msgbatch_co");
        verify(jobRunService).logPrefetchCalls(32L, List.of(PREFETCH_OK, PREFETCH_429));
    }

    @Test
    @DisplayName("admin region path: both buckets throwing is nothing sent")
    void adminRegion_bothThrow_returnsNull() {
        stubAdminTwoBuckets();
        whenAdminSubmits(adminInland).thenThrow(new IllegalStateException("cannot build"));
        whenAdminSubmits(adminCoastal).thenThrow(new IllegalStateException("cannot build"));

        assertThat(service.submitScheduledBatchForRegions(List.of(1L))).isNull();
        verifyNoInteractions(jobRunService);
    }

    @Test
    @DisplayName("admin region path: a coastal orphan is thrown on after the pre-fetch is on inland's run")
    void adminRegion_coastalOrphans_recordsThenThrows() {
        OrphanedBatchException orphan = new OrphanedBatchException("msgbatch_lost", new IllegalStateException());
        stubAdminTwoBuckets();
        whenAdminSubmits(adminInland).thenReturn(new EvaluationHandle(31L, "msgbatch_in", 1));
        whenAdminSubmits(adminCoastal).thenThrow(orphan);

        assertThatThrownBy(() -> service.submitScheduledBatchForRegions(List.of(1L))).isSameAs(orphan);
        verify(jobRunService).logPrefetchCalls(31L, List.of(PREFETCH_OK, PREFETCH_429));
    }

    @Test
    @DisplayName("admin region path: an inland orphan is thrown on at once and coastal is not sent")
    void adminRegion_inlandOrphans_throwsAtOnce() {
        OrphanedBatchException orphan = new OrphanedBatchException("msgbatch_lost", new IllegalStateException());
        stubAdminTwoBuckets();
        whenAdminSubmits(adminInland).thenThrow(orphan);

        assertThatThrownBy(() -> service.submitScheduledBatchForRegions(List.of(1L))).isSameAs(orphan);
        verify(evaluationService, never()).submit(List.of(adminCoastal), BatchTriggerSource.ADMIN);
        verifyNoInteractions(jobRunService);
    }

    private void stubViableAurora(AlertLevel level, int bortleThreshold, LocationEntity loc) {
        SpaceWeatherData wx = new SpaceWeatherData(
                List.of(), List.of(), null, List.of(), List.of());
        when(noaaSwpcClient.fetchAll()).thenReturn(wx);
        when(auroraOrchestrator.deriveAlertLevel(wx)).thenReturn(level);
        when(auroraProperties.getBortleThreshold()).thenReturn(new AuroraProperties.BortleThreshold());
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(bortleThreshold))
                .thenReturn(List.of(loc));
        when(nightWindows.restOfNight(CLOCK.instant())).thenReturn(DARK_HOURS);
        when(weatherTriageService.triage(List.of(loc), DARK_HOURS)).thenReturn(
                new WeatherTriageService.TriageResult(List.of(loc), List.of(), Map.of(loc, 30)));
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
    }

    @Test
    @DisplayName("submitAuroraBatch: a STRONG alert looks for locations up to the STRONG Bortle "
            + "threshold (5), not the MODERATE one")
    void submitAuroraBatch_strongAlert_usesStrongBortleThreshold() {
        LocationEntity loc = buildLocation("Kielder");
        stubViableAurora(AlertLevel.STRONG, 5, loc);
        when(evaluationService.submit(argThat((List<? extends EvaluationTask> tasks) -> tasks.size() == 1
                && tasks.get(0) instanceof EvaluationTask.Aurora aurora
                && aurora.alertLevel() == AlertLevel.STRONG), eq(BatchTriggerSource.SCHEDULED)))
                .thenReturn(new EvaluationHandle(null, "msgbatch_strong", 1));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("Alert STRONG — 1 location submitted");
    }

    @Test
    @DisplayName("submitAuroraBatch: a null handle from the engine is reported as a failed submission")
    void submitAuroraBatch_nullHandle_reportsFailed() {
        LocationEntity loc = buildLocation("Kielder");
        stubViableAurora(AlertLevel.MODERATE, 4, loc);
        when(evaluationService.submit(argThat((List<? extends EvaluationTask> tasks) -> tasks.size() == 1
                && tasks.get(0) instanceof EvaluationTask.Aurora aurora
                && aurora.alertLevel() == AlertLevel.MODERATE), eq(BatchTriggerSource.SCHEDULED)))
                .thenReturn(null);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("Aurora batch not submitted — Anthropic submission failed");
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private LocationEntity buildLocation(String name) {
        LocationEntity location = new LocationEntity();
        location.setId(42L);
        location.setName(name);
        location.setLat(54.7753);
        location.setLon(-1.5849);
        RegionEntity region = new RegionEntity();
        region.setName("North East");
        location.setRegion(region);
        location.setTideType(Set.of());
        return location;
    }

    private AtmosphericData buildAtmospheric() {
        return com.gregochr.goldenhour.TestAtmosphericData.builder()
                .locationName("Durham UK")
                .solarEventTime(TEST_EVENT_TIME)
                .targetType(TargetType.SUNRISE)
                .build();
    }

    @Test
    @DisplayName("submitAuroraBatch reports SUCCEEDED when no location is Bortle-eligible")
    void submitAuroraBatch_noEligibleLocations_reportsSucceeded() {
        SpaceWeatherData wx = new SpaceWeatherData(
                List.of(), List.of(), null, List.of(), List.of());
        when(noaaSwpcClient.fetchAll()).thenReturn(wx);
        when(auroraOrchestrator.deriveAlertLevel(wx)).thenReturn(AlertLevel.MODERATE);
        when(auroraProperties.getBortleThreshold()).thenReturn(new AuroraProperties.BortleThreshold());
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(List.of());

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        verifyNoInteractions(evaluationService);
        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("Alert MODERATE — no Bortle-eligible locations");
    }

    @Test
    @DisplayName("submitAuroraBatch reports FAILED when the submission comes back as an empty handle")
    void submitAuroraBatch_emptyHandle_reportsFailed() {
        SpaceWeatherData wx = new SpaceWeatherData(
                List.of(), List.of(), null, List.of(), List.of());
        when(noaaSwpcClient.fetchAll()).thenReturn(wx);
        when(auroraOrchestrator.deriveAlertLevel(wx)).thenReturn(AlertLevel.MODERATE);
        when(auroraProperties.getBortleThreshold()).thenReturn(new AuroraProperties.BortleThreshold());
        LocationEntity loc = buildLocation("Northumberland Coast");
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4)).thenReturn(List.of(loc));
        WeatherTriageService.TriageResult triage =
                new WeatherTriageService.TriageResult(List.of(loc), List.of(), Map.of(loc, 30));
        when(nightWindows.restOfNight(CLOCK.instant())).thenReturn(DARK_HOURS);
        when(weatherTriageService.triage(List.of(loc), DARK_HOURS)).thenReturn(triage);
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION)).thenReturn(EvaluationModel.HAIKU);
        when(evaluationService.submit(argThat((List<? extends EvaluationTask> tasks) -> tasks.size() == 1
                && tasks.get(0) instanceof EvaluationTask.Aurora aurora
                && aurora.alertLevel() == AlertLevel.MODERATE), eq(BatchTriggerSource.SCHEDULED)))
                .thenReturn(EvaluationHandle.empty());

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(service::submitAuroraBatch);

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("Aurora batch not submitted — Anthropic submission failed");
    }
}
