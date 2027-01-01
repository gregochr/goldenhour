package com.gregochr.goldenhour.service.batch;

import static org.mockito.Mockito.mock;
import java.util.Map;
import com.gregochr.goldenhour.service.PrefetchedInputs;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.TestAtmosphericData;
import com.gregochr.goldenhour.entity.ApiCallLogEntity;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.repository.ApiCallLogRepository;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.evaluation.CustomIdFactory;
import com.gregochr.goldenhour.service.evaluation.EvaluationHandle;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link BatchRetryService} failure selection and the cap-as-tripwire
 * policy (commit 1 — selection only, no submission).
 *
 * <p>The cost-safety guarantee under test: the retry set is derived purely from
 * {@code api_call_log} failure rows. A deliberate skip ({@code SKIPPED_*}) is never
 * sent to the model and therefore has no failure row, so it cannot be selected —
 * proven here by seeding only genuine failures and asserting the selection contains
 * exactly those custom ids and nothing else.
 */
@ExtendWith(MockitoExtension.class)
class BatchRetryServiceTest {

    private static final Long RUN_ID = 77L;
    private static final int CAP = 5;
    private static final LocalDate DATE = LocalDate.of(2026, 4, 16);
    /** Fixed so the retried request's model-tier horizon never depends on wall-clock time. */
    private static final Clock CLOCK = Clock.fixed(
            java.time.Instant.parse("2026-04-14T12:00:00Z"), java.time.ZoneOffset.UTC);

    @Mock
    private ForecastBatchRepository forecastBatchRepository;
    @Mock
    private ApiCallLogRepository apiCallLogRepository;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private ForecastService forecastService;
    @Mock
    private ModelSelectionService modelSelectionService;
    @Mock
    private EvaluationService evaluationService;
    @Mock
    private ForecastDispositionService dispositionService;

    private BatchRetryService service() {
        return service(offPrefetch());
    }

    private BatchRetryService service(RescueRetryPrefetch rescuePrefetch) {
        return new BatchRetryService(forecastBatchRepository, apiCallLogRepository,
                locationRepository, forecastService, modelSelectionService, evaluationService,
                dispositionService, rescuePrefetch, CAP, CLOCK);
    }

    /** The real retry prefetch with the blend off: it reads and fetches nothing. */
    private static RescueRetryPrefetch offPrefetch() {
        return new RescueRetryPrefetch(new LowCloudBlendProperties(), null, null, null, null, null, CLOCK,
                null, null, null);
    }

    private static ForecastBatchEntity precursor(String anthropicBatchId) {
        ForecastBatchEntity b = new ForecastBatchEntity(
                anthropicBatchId, BatchType.FORECAST, 10, Instant.now());
        b.setRetry(false);
        return b;
    }

    private static ApiCallLogEntity failedCall(String customId, String batchId, String errorType) {
        return ApiCallLogEntity.builder()
                .jobRunId(1L)
                .service(com.gregochr.goldenhour.entity.ServiceName.ANTHROPIC)
                .calledAt(java.time.LocalDateTime.now())
                .succeeded(false)
                .isBatch(true)
                .customId(customId)
                .batchId(batchId)
                .errorType(errorType)
                .build();
    }

    @Test
    @DisplayName("selects only attempted-and-failed forecast requests; queries precursor batches only")
    void selectsOnlyAttemptedFailures() {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(precursor("msgbatch_A")));
        String failed = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE);
        when(apiCallLogRepository.findFailedBatchCalls(List.of("msgbatch_A")))
                .thenReturn(List.of(failedCall(failed, "msgbatch_A", "parse_error")));

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.decision()).isEqualTo(RetrySelection.Decision.RETRY);
        assertThat(selection.failures())
                .singleElement()
                .satisfies(f -> {
                    assertThat(f.customId()).isEqualTo(failed);
                    assertThat(f.locationId()).isEqualTo(42L);
                    assertThat(f.date()).isEqualTo(DATE);
                    assertThat(f.targetType()).isEqualTo(TargetType.SUNRISE);
                });
        // Cost-safety: the precursor (non-retry) lookup is the seam, not findByPipelineRunId.
        verify(forecastBatchRepository).findByPipelineRunIdAndRetryFalse(RUN_ID);
    }

    @Test
    @DisplayName("a failed custom id carrying the -f force-evaluation marker selects with "
            + "forced=true; an ordinary one selects with forced=false")
    void selectFailures_parsesForcedMarkerFromCustomId() {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(precursor("msgbatch_A")));
        String forcedId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 555L, true);
        String ordinaryId = CustomIdFactory.forForecast(43L, DATE, TargetType.SUNSET);
        when(apiCallLogRepository.findFailedBatchCalls(List.of("msgbatch_A")))
                .thenReturn(List.of(
                        failedCall(forcedId, "msgbatch_A", "parse_error"),
                        failedCall(ordinaryId, "msgbatch_A", "parse_error")));

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.failures())
                .filteredOn(f -> f.customId().equals(forcedId))
                .singleElement()
                .satisfies(f -> assertThat(f.forced()).isTrue());
        assertThat(selection.failures())
                .filteredOn(f -> f.customId().equals(ordinaryId))
                .singleElement()
                .satisfies(f -> assertThat(f.forced()).isFalse());
    }

    @Test
    @DisplayName("no precursor batches → NONE (no api_call_log query)")
    void noPrecursorBatchesIsNoOp() {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of());

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.decision()).isEqualTo(RetrySelection.Decision.NONE);
        assertThat(selection.failures()).isEmpty();
        verifyNoInteractions(apiCallLogRepository);
    }

    @Test
    @DisplayName("no failures (clean cycle) → NONE")
    void cleanCycleIsNoOp() {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(precursor("msgbatch_A")));
        when(apiCallLogRepository.findFailedBatchCalls(List.of("msgbatch_A")))
                .thenReturn(List.of());

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.decision()).isEqualTo(RetrySelection.Decision.NONE);
        assertThat(selection.failureCount()).isZero();
    }

    @Test
    @DisplayName("failures exactly at cap → RETRY")
    void atCapRetries() {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(precursor("msgbatch_A")));
        when(apiCallLogRepository.findFailedBatchCalls(List.of("msgbatch_A")))
                .thenReturn(failuresFor(CAP));

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.decision()).isEqualTo(RetrySelection.Decision.RETRY);
        assertThat(selection.failures()).hasSize(CAP);
        assertThat(selection.failureCount()).isEqualTo(CAP);
    }

    @Test
    @DisplayName("failures one over cap → SYSTEMATIC, not retried")
    void overCapIsSystematic() {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(precursor("msgbatch_A")));
        when(apiCallLogRepository.findFailedBatchCalls(List.of("msgbatch_A")))
                .thenReturn(failuresFor(CAP + 1));

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.decision()).isEqualTo(RetrySelection.Decision.SYSTEMATIC);
        assertThat(selection.failures()).isEmpty();
        assertThat(selection.failureCount()).isEqualTo(CAP + 1);
    }

    @Test
    @DisplayName("malformed ids and lanes that are not retried are dropped")
    void dropsUnreconstructableCustomIds() {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(precursor("msgbatch_A")));
        String good = CustomIdFactory.forForecast(7L, DATE, TargetType.SUNSET);
        when(apiCallLogRepository.findFailedBatchCalls(List.of("msgbatch_A")))
                .thenReturn(List.of(
                        failedCall(good, "msgbatch_A", "parse_error"),
                        failedCall("garbage-not-a-custom-id", "msgbatch_A", "parse_error"),
                        failedCall("au-MODERATE-2026-04-16", "msgbatch_A", "parse_error")));

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.decision()).isEqualTo(RetrySelection.Decision.RETRY);
        assertThat(selection.failures())
                .singleElement()
                .satisfies(f -> assertThat(f.customId()).isEqualTo(good));
    }

    @Test
    @DisplayName("duplicate failure rows for one custom id are de-duplicated")
    void dedupesByCustomId() {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(precursor("msgbatch_A")));
        String dup = CustomIdFactory.forForecast(9L, DATE, TargetType.SUNRISE);
        when(apiCallLogRepository.findFailedBatchCalls(List.of("msgbatch_A")))
                .thenReturn(List.of(
                        failedCall(dup, "msgbatch_A", "parse_error"),
                        failedCall(dup, "msgbatch_A", "overloaded_error")));

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.failureCount()).isEqualTo(1);
        assertThat(selection.failures()).hasSize(1);
    }

    // ── submitRetry ────────────────────────────────────────────────────────────

    private static LocationEntity location(Long id, String name) {
        LocationEntity loc = new LocationEntity();
        loc.setId(id);
        loc.setName(name);
        loc.setTideType(Set.<TideType>of());
        return loc;
    }

    private ForecastPreEvalResult preEval(LocationEntity loc, LocalDate date,
            TargetType targetType, boolean triaged) {
        return new ForecastPreEvalResult(
                triaged, triaged ? "triaged" : null,
                TestAtmosphericData.defaults(),
                loc, date, targetType, null, 100, 0, EvaluationModel.HAIKU, Set.of(),
                loc.getName() + "|" + date + "|" + targetType, null);
    }

    @Test
    @DisplayName("submitRetry reconstructs the failed request and submits ONE retry batch "
            + "(isRetry=true) — only the failed location, nothing else")
    void submitRetryReconstructsAndSubmits() {
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenReturn(preEval(loc, DATE, TargetType.SUNRISE, false));
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());
        when(evaluationService.submit(anyList(), eq(BatchTriggerSource.RETRY), eq(RUN_ID), eq(true)))
                .thenReturn(new EvaluationHandle(5L, "msgbatch_retry", 1));
        when(forecastService.persistPendingEvaluation(any())).thenReturn(999L);

        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 555L);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, 555L)),
                CAP);

        int submitted = service().submitRetry(RUN_ID, selection).submittedCount();

        assertThat(submitted).isEqualTo(1);
        ArgumentCaptor<List<EvaluationTask>> captor = ArgumentCaptor.forClass(List.class);
        verify(evaluationService).submit(captor.capture(),
                eq(BatchTriggerSource.RETRY), eq(RUN_ID), eq(true));
        assertThat(captor.getValue()).singleElement()
                .isInstanceOfSatisfying(EvaluationTask.Forecast.class, t -> {
                    assertThat(t.location()).isEqualTo(loc);
                    assertThat(t.date()).isEqualTo(DATE);
                    assertThat(t.targetType()).isEqualTo(TargetType.SUNRISE);
                    // R6: the retry's task carries the NEW pending row's id, never the precursor's.
                    assertThat(t.evalRowId()).isEqualTo(999L);
                });
        // R6: the precursor is stamped ABANDONED by id, not re-derived from the slot.
        verify(forecastService).markAbandoned(555L);
    }

    @Test
    @DisplayName("submitRetry carries the precursor's own forced marker onto the reconstructed "
            + "task — a retry of a force-evaluated slot's failed request is still that same "
            + "slot's force-evaluation attempt, not a fresh ordinary one")
    void submitRetry_precursorWasForced_reconstructedTaskIsForcedToo() {
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenReturn(preEval(loc, DATE, TargetType.SUNRISE, false));
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());
        when(evaluationService.submit(anyList(), eq(BatchTriggerSource.RETRY), eq(RUN_ID), eq(true)))
                .thenReturn(new EvaluationHandle(5L, "msgbatch_retry", 1));
        when(forecastService.persistPendingEvaluation(any())).thenReturn(999L);

        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 555L, true);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(
                        customId, 42L, DATE, TargetType.SUNRISE, 555L, true)),
                CAP);

        service().submitRetry(RUN_ID, selection);

        ArgumentCaptor<List<EvaluationTask>> captor = ArgumentCaptor.forClass(List.class);
        verify(evaluationService).submit(captor.capture(),
                eq(BatchTriggerSource.RETRY), eq(RUN_ID), eq(true));
        assertThat(captor.getValue()).singleElement()
                .isInstanceOfSatisfying(EvaluationTask.Forecast.class,
                        t -> assertThat(t.forced()).isTrue());
    }

    @Test
    @DisplayName("submitRetry: a real, reconstructed retry batch that fails to reach Anthropic "
            + "(evaluationService.submit returns an empty handle) is reported as submissionFailed "
            + "— distinct from RetrySubmitResult.none(), and logged at ERROR, not INFO, since "
            + "PipelineOrchestrator's DEGRADED decision depends on telling the two apart")
    void submitRetry_evaluationServiceReturnsEmptyHandle_reportsSubmissionFailed() {
        ch.qos.logback.classic.Logger serviceLogger = (ch.qos.logback.classic.Logger)
                LoggerFactory.getLogger(BatchRetryService.class);
        ListAppender<ILoggingEvent> logAppender = new ListAppender<>();
        logAppender.start();
        serviceLogger.addAppender(logAppender);
        try {
            LocationEntity loc = location(42L, "Bamburgh");
            when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
            when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(EvaluationModel.HAIKU);
            when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                    eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                    .thenReturn(preEval(loc, DATE, TargetType.SUNRISE, false));
            when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                    .thenReturn(List.of());
            when(evaluationService.submit(anyList(), eq(BatchTriggerSource.RETRY), eq(RUN_ID),
                    eq(true)))
                    .thenReturn(EvaluationHandle.empty());
            when(forecastService.persistPendingEvaluation(any())).thenReturn(999L);

            String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 555L);
            RetrySelection selection = RetrySelection.retry(List.of(
                    new RetrySelection.RetryFailure(
                            customId, 42L, DATE, TargetType.SUNRISE, 555L)),
                    CAP);

            RetrySubmitResult result = service().submitRetry(RUN_ID, selection);

            assertThat(result.submissionFailed()).isTrue();
            assertThat(result.submittedCount()).isZero();
            assertThat(result.taskCount()).isEqualTo(1);
            assertThat(result.batchId()).isNull();

            assertThat(logAppender.list)
                    .filteredOn(e -> e.getFormattedMessage().startsWith("RETRY_FAILED:"))
                    .anySatisfy(e -> {
                        assertThat(e.getLevel()).isEqualTo(Level.ERROR);
                        assertThat(e.getFormattedMessage()).isEqualTo(
                                "RETRY_FAILED: retry batch submission FAILED for pipelineRunId=77 "
                                        + "— 1 request(s) reconstructed but none reached "
                                        + "Anthropic");
                    })
                    .noneSatisfy(e -> assertThat(e.getFormattedMessage())
                            .contains("submitted retry batch"));
        } finally {
            serviceLogger.detachAppender(logAppender);
        }
    }

    @Test
    @DisplayName("submitRetry: RetrySubmitResult.none() cases (nothing to reconstruct, idempotent "
            + "re-entry, non-RETRY selection) never report submissionFailed — 'nothing to retry' "
            + "is not a failure of anything")
    void submitRetry_noneResultCases_neverReportSubmissionFailed() {
        assertThat(RetrySubmitResult.none().submissionFailed()).isFalse();

        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());
        when(locationRepository.findById(42L)).thenReturn(Optional.empty());
        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, null)),
                CAP);

        RetrySubmitResult result = service().submitRetry(RUN_ID, selection);

        assertThat(result.taskCount()).isZero();
        assertThat(result.submissionFailed()).isFalse();
    }

    // ── R6: retry pending-row lifecycle ──────────────────────────────────────

    @Test
    @DisplayName("R6: submitRetry inserts a NEW pending row and stamps the precursor ABANDONED "
            + "by id — never staples a rating onto the precursor's stale snapshot")
    void submitRetry_insertsNewPendingRow_andAbandonsPrecursorById() {
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenReturn(preEval(loc, DATE, TargetType.SUNRISE, false));
        when(forecastService.persistPendingEvaluation(any())).thenReturn(4242L);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());
        when(evaluationService.submit(anyList(), eq(BatchTriggerSource.RETRY), eq(RUN_ID), eq(true)))
                .thenReturn(new EvaluationHandle(5L, "msgbatch_retry", 1));

        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 111L);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, 111L)),
                CAP);

        service().submitRetry(RUN_ID, selection);

        ArgumentCaptor<ForecastPreEvalResult> pendingCaptor =
                ArgumentCaptor.forClass(ForecastPreEvalResult.class);
        verify(forecastService).persistPendingEvaluation(pendingCaptor.capture());
        assertThat(pendingCaptor.getValue().location()).isEqualTo(loc);
        assertThat(pendingCaptor.getValue().date()).isEqualTo(DATE);
        assertThat(pendingCaptor.getValue().targetType()).isEqualTo(TargetType.SUNRISE);
        verify(forecastService).markAbandoned(111L);
        // Never the new row's id — that would be a self-abandon.
        verify(forecastService, never()).markAbandoned(4242L);
    }

    @Test
    @DisplayName("R6: a retry that triages away leaves the precursor for the R7 sweep — no new "
            + "pending row, no ABANDONED stamp")
    void submitRetry_triagedAway_leavesPrecursorForSweep() {
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        // A real triaged result keeps its data (ForecastService attaches it), so the slot must
        // be stopped on triaged(), not on null data.
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenReturn(preEval(loc, DATE, TargetType.SUNRISE, true));
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());

        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 222L);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, 222L)),
                CAP);

        int submitted = service().submitRetry(RUN_ID, selection).submittedCount();

        assertThat(submitted).isZero();
        verify(forecastService, never()).persistPendingEvaluation(any());
        verify(forecastService, never()).markAbandoned(any());
        verifyNoInteractions(evaluationService);
    }

    @Test
    @DisplayName("a retried slot that triages with its weather data attached is recorded and "
            + "never submitted for rating")
    void submitRetry_triagedWithDataAttached_notSubmitted() {
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        ForecastPreEvalResult triaged = preEval(loc, DATE, TargetType.SUNRISE, true);
        assertThat(triaged.atmosphericData()).isNotNull();
        assertThat(triaged.triaged()).isTrue();
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull())).thenReturn(triaged);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());
        ForecastBatchEntity first = precursor("msgbatch_first");
        first.setJobRunId(555L);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(first));
        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 222L);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, 222L)),
                CAP);

        RetrySubmitResult result = service().submitRetry(RUN_ID, selection);

        assertThat(result.submittedCount()).isZero();
        verify(dispositionService).persist(555L, List.of(new CandidateDisposition(
                42L, "Bamburgh", DATE, TargetType.SUNRISE, 0,
                DispositionCategory.SKIPPED_TRIAGED, "triaged", null, null, 10)));
        verify(forecastService, never()).persistPendingEvaluation(any());
        verifyNoInteractions(evaluationService);
    }

    @Test
    @DisplayName("a retry that triages the slot away writes a SKIPPED_TRIAGED disposition on the "
            + "cycle's first precursor job run, in the collector's shape, so the location "
            + "auto-disable rule sees the place was answered rather than still failed")
    void submitRetry_triagedAway_recordsTriagedDisposition() {
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenReturn(preEval(loc, DATE, TargetType.SUNRISE, true));
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());
        ForecastBatchEntity first = precursor("msgbatch_first");
        first.setJobRunId(555L);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(first));
        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 222L);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, 222L)),
                CAP);

        service().submitRetry(RUN_ID, selection);

        verify(dispositionService).persist(555L, List.of(new CandidateDisposition(
                42L, "Bamburgh", DATE, TargetType.SUNRISE, 0,
                DispositionCategory.SKIPPED_TRIAGED, "triaged", null, null, 10)));
    }

    @Test
    @DisplayName("a retry-triage disposition whose insert throws is NOT swallowed: it escapes "
            + "submitRetry as a RetryEvidenceException, and nothing is submitted")
    void submitRetry_triageDispositionWriteFails_propagates() {
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenReturn(preEval(loc, DATE, TargetType.SUNRISE, true));
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());
        ForecastBatchEntity first = precursor("msgbatch_first");
        first.setJobRunId(555L);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(first));
        org.mockito.Mockito.doThrow(new IllegalStateException("db down"))
                .when(dispositionService).persist(555L, List.of(new CandidateDisposition(
                        42L, "Bamburgh", DATE, TargetType.SUNRISE, 0,
                        DispositionCategory.SKIPPED_TRIAGED, "triaged", null, null, 10)));
        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 222L);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, 222L)),
                CAP);

        org.assertj.core.api.Assertions.assertThatThrownBy(
                        () -> service().submitRetry(RUN_ID, selection))
                .isInstanceOf(BatchRetryService.RetryEvidenceException.class)
                .hasMessageContaining("could not record the retry triage disposition for "
                        + customId)
                .hasRootCauseMessage("db down");
        verifyNoInteractions(evaluationService);
    }

    @Test
    @DisplayName("a retry that cannot be reconstructed for another reason (location gone) writes "
            + "no disposition: the place stays failed")
    void submitRetry_locationGone_recordsNoDisposition() {
        when(locationRepository.findById(42L)).thenReturn(Optional.empty());
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());
        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 222L);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, 222L)),
                CAP);

        service().submitRetry(RUN_ID, selection);

        verifyNoInteractions(dispositionService);
    }

    @Test
    @DisplayName("R6: a pre-deploy custom id (no embedded row id) still submits the retry, but "
            + "cannot stamp a precursor ABANDONED — left for the R7 backstop instead")
    void submitRetry_oldFormatCustomId_doesNotCallMarkAbandoned() {
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenReturn(preEval(loc, DATE, TargetType.SUNRISE, false));
        when(forecastService.persistPendingEvaluation(any())).thenReturn(4343L);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());
        when(evaluationService.submit(anyList(), eq(BatchTriggerSource.RETRY), eq(RUN_ID), eq(true)))
                .thenReturn(new EvaluationHandle(5L, "msgbatch_retry", 1));

        // Old-format id — no -r{rowId} suffix, so evalRowId (and therefore precursorRowId) is null.
        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, null)),
                CAP);

        int submitted = service().submitRetry(RUN_ID, selection).submittedCount();

        assertThat(submitted).isEqualTo(1);
        ArgumentCaptor<ForecastPreEvalResult> pendingCaptor =
                ArgumentCaptor.forClass(ForecastPreEvalResult.class);
        verify(forecastService).persistPendingEvaluation(pendingCaptor.capture());
        assertThat(pendingCaptor.getValue().location()).isEqualTo(loc);
        assertThat(pendingCaptor.getValue().date()).isEqualTo(DATE);
        assertThat(pendingCaptor.getValue().targetType()).isEqualTo(TargetType.SUNRISE);
        verify(forecastService, never()).markAbandoned(any());
    }

    @Test
    @DisplayName("submitRetry is idempotent — a retry batch already existing → no second submit")
    void submitRetryIsIdempotent() {
        ForecastBatchEntity existingRetry = precursor("msgbatch_retry_existing");
        existingRetry.setRetry(true);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of(existingRetry));

        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, null)), CAP);

        int submitted = service().submitRetry(RUN_ID, selection).submittedCount();

        assertThat(submitted).isZero();
        verifyNoInteractions(evaluationService);
        verifyNoInteractions(forecastService);
    }

    @Test
    @DisplayName("submitRetry does nothing for a non-RETRY selection")
    void submitRetryIgnoresNonRetrySelection() {
        int submitted = service().submitRetry(RUN_ID, RetrySelection.systematic(99, CAP)).submittedCount();

        assertThat(submitted).isZero();
        verifyNoInteractions(evaluationService);
        verifyNoInteractions(forecastService);
        verifyNoInteractions(locationRepository);
    }

    @Test
    @DisplayName("submitRetry: a request that cannot be reconstructed (location gone) "
            + "is left failed and no batch is submitted")
    void submitRetrySkipsUnreconstructable() {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of());
        when(locationRepository.findById(42L)).thenReturn(Optional.empty());

        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, null)), CAP);

        int submitted = service().submitRetry(RUN_ID, selection).submittedCount();

        assertThat(submitted).isZero();
        verify(evaluationService, never()).submit(anyList(), any(), any(), eq(true));
    }

    @Test
    @DisplayName("summariseRecovery reads the retry batch counts into the phase detail")
    void summariseRecoveryFormatsDetail() {
        ForecastBatchEntity retryBatch = precursor("msgbatch_retry");
        retryBatch.setRetry(true);
        // 3 reconstructed, 2 recovered, 1 still-failed.
        retryBatch.setSucceededCount(2);
        retryBatch.setErroredCount(1);
        ForecastBatchEntity threeReq = new ForecastBatchEntity(
                "msgbatch_retry", BatchType.FORECAST, 3, Instant.now());
        threeReq.setRetry(true);
        threeReq.setSucceededCount(2);
        threeReq.setErroredCount(1);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of(threeReq));

        String detail = service().summariseRecovery(RUN_ID, 4);

        assertThat(detail).isEqualTo("4 failed, 3 retried, 2 recovered, 1 still-failed");
    }

    @Test
    @DisplayName("only FORECAST precursors are queried for failures; an AURORA precursor is ignored")
    void selectFailures_ignoresNonForecastPrecursors() {
        ForecastBatchEntity aurora = new ForecastBatchEntity(
                "msgbatch_aurora", BatchType.AURORA, 1, Instant.now());
        aurora.setRetry(false);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(aurora, precursor("msgbatch_A")));
        String failed = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE);
        when(apiCallLogRepository.findFailedBatchCalls(List.of("msgbatch_A")))
                .thenReturn(List.of(failedCall(failed, "msgbatch_A", "parse_error")));

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.failures()).extracting(RetrySelection.RetryFailure::customId)
                .containsExactly(failed);
    }

    @Test
    @DisplayName("a run whose only precursor is an AURORA batch has nothing to retry")
    void selectFailures_onlyAuroraPrecursor_isNone() {
        ForecastBatchEntity aurora = new ForecastBatchEntity(
                "msgbatch_aurora", BatchType.AURORA, 1, Instant.now());
        aurora.setRetry(false);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(aurora));

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.decision()).isEqualTo(RetrySelection.Decision.NONE);
        verifyNoInteractions(apiCallLogRepository);
    }

    @Test
    @DisplayName("a failure row with no custom id is skipped")
    void selectFailures_skipsNullCustomId() {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(precursor("msgbatch_A")));
        String failed = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE);
        when(apiCallLogRepository.findFailedBatchCalls(List.of("msgbatch_A")))
                .thenReturn(List.of(failedCall(null, "msgbatch_A", "parse_error"),
                        failedCall(failed, "msgbatch_A", "parse_error")));

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.failureCount()).isEqualTo(1);
        assertThat(selection.failures()).extracting(RetrySelection.RetryFailure::customId)
                .containsExactly(failed);
    }

    @Test
    @DisplayName("a retry whose weather yields no data and was not triaged records no disposition")
    void submitRetry_noDataNotTriaged_recordsNothingAndSubmitsNothing() {
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        ForecastPreEvalResult noData = new ForecastPreEvalResult(false, null, null, loc, DATE,
                TargetType.SUNRISE, null, 100, 0, EvaluationModel.HAIKU, Set.of(), "k", null);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull())).thenReturn(noData);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID)).thenReturn(List.of());
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID)).thenReturn(List.of());
        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 222L);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, 222L)), CAP);

        RetrySubmitResult result = service().submitRetry(RUN_ID, selection);

        assertThat(result.submittedCount()).isZero();
        verifyNoInteractions(dispositionService);
        verifyNoInteractions(evaluationService);
    }

    @Test
    @DisplayName("an unexpected error while rebuilding a request leaves it failed and submits nothing")
    void submitRetry_reconstructionThrows_staysFailed() {
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenThrow(new IllegalStateException("open-meteo down"));
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID)).thenReturn(List.of());
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID)).thenReturn(List.of());
        String customId = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 222L);
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure(customId, 42L, DATE, TargetType.SUNRISE, 222L)), CAP);

        RetrySubmitResult result = service().submitRetry(RUN_ID, selection);

        assertThat(result.submittedCount()).isZero();
        verify(forecastService, never()).persistPendingEvaluation(any());
        verifyNoInteractions(evaluationService);
    }

    @Test
    @DisplayName("a retried T+1 request uses the near-term model; a T+2 request uses the far-term one")
    void submitRetry_modelTierFollowsHorizon() {
        LocalDate nearDate = LocalDate.of(2026, 4, 15);
        LocationEntity loc = location(42L, "Bamburgh");
        when(locationRepository.findById(42L)).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM))
                .thenReturn(EvaluationModel.SONNET);
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        ForecastPreEvalResult nearPre = preEval(loc, nearDate, TargetType.SUNSET, false);
        ForecastPreEvalResult farPre = preEval(loc, DATE, TargetType.SUNRISE, false);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(nearDate), eq(TargetType.SUNSET),
                eq(loc.getTideType()), eq(EvaluationModel.SONNET), isNull()))
                .thenReturn(nearPre);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenReturn(farPre);
        when(forecastService.persistPendingEvaluation(nearPre)).thenReturn(1L);
        when(forecastService.persistPendingEvaluation(farPre)).thenReturn(2L);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID)).thenReturn(List.of());
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID)).thenReturn(List.of());
        List<EvaluationTask.Forecast> expectedTasks = List.of(
                new EvaluationTask.Forecast(loc, nearDate, TargetType.SUNSET, EvaluationModel.SONNET,
                        nearPre.atmosphericData(), EvaluationTask.Forecast.PromptKind.SKY, 1L, false),
                new EvaluationTask.Forecast(loc, DATE, TargetType.SUNRISE, EvaluationModel.HAIKU,
                        farPre.atmosphericData(), EvaluationTask.Forecast.PromptKind.SKY, 2L, false));
        when(evaluationService.submit(expectedTasks, BatchTriggerSource.RETRY, RUN_ID, true))
                .thenReturn(new EvaluationHandle(5L, "msgbatch_retry", 2));
        RetrySelection selection = RetrySelection.retry(List.of(
                new RetrySelection.RetryFailure("near", 42L, nearDate, TargetType.SUNSET, null),
                new RetrySelection.RetryFailure("far", 42L, DATE, TargetType.SUNRISE, null)), CAP);

        service().submitRetry(RUN_ID, selection);

        @SuppressWarnings("unchecked")
        ArgumentCaptor<List<EvaluationTask>> captor = ArgumentCaptor.forClass(List.class);
        verify(evaluationService).submit(captor.capture(), eq(BatchTriggerSource.RETRY), eq(RUN_ID),
                eq(true));
        assertThat(captor.getValue()).hasSize(2);
        assertThat(captor.getValue()).extracting(t -> ((EvaluationTask.Forecast) t).model())
                .containsExactly(EvaluationModel.SONNET, EvaluationModel.HAIKU);
    }

    @Test
    @DisplayName("summariseRecovery treats batches whose outcome counts are not yet recorded as zero")
    void summariseRecovery_nullCountsAreZero() {
        ForecastBatchEntity unrecorded = new ForecastBatchEntity(
                "msgbatch_retry", BatchType.FORECAST, 3, Instant.now());
        unrecorded.setRetry(true);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of(unrecorded));

        assertThat(service().summariseRecovery(RUN_ID, 3))
                .isEqualTo("3 failed, 3 retried, 0 recovered, 0 still-failed");
    }

    @Test
    @DisplayName("failureCap exposes the configured cap")
    void failureCap_exposed() {
        assertThat(service().failureCap()).isEqualTo(CAP);
    }

    // ── woodland lane ──────────────────────────────────────────────────────────

    private void givenFailedCustomIds(String... customIds) {
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID))
                .thenReturn(List.of(precursor("msgbatch_A")));
        when(apiCallLogRepository.findFailedBatchCalls(List.of("msgbatch_A")))
                .thenReturn(Arrays.stream(customIds)
                        .map(id -> failedCall(id, "msgbatch_A", "parse_error"))
                        .toList());
    }

    private void givenFarTermFetch(LocationEntity loc, boolean triaged) {
        when(locationRepository.findById(loc.getId())).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        when(forecastService.fetchWeatherAndTriage(eq(loc), eq(DATE), eq(TargetType.SUNRISE),
                eq(loc.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenReturn(preEval(loc, DATE, TargetType.SUNRISE, triaged));
    }

    @SuppressWarnings("unchecked")
    private List<EvaluationTask.Forecast> submitAndCapture(RetrySelection selection) {
        when(evaluationService.submit(anyList(), eq(BatchTriggerSource.RETRY), eq(RUN_ID), eq(true)))
                .thenReturn(new EvaluationHandle(5L, "msgbatch_retry", selection.failureCount()));
        service().submitRetry(RUN_ID, selection);
        ArgumentCaptor<List<EvaluationTask.Forecast>> captor = ArgumentCaptor.forClass(List.class);
        verify(evaluationService).submit(captor.capture(), eq(BatchTriggerSource.RETRY),
                eq(RUN_ID), eq(true));
        return captor.getValue();
    }

    @Test
    @DisplayName("a woodland failure alone is selected and resubmitted as a woodland request, with "
            + "no pending row written or abandoned")
    void woodlandFailureIsRetriedAsWoodland() {
        LocationEntity wood = location(51L, "Hamsterley Forest");
        givenFailedCustomIds(CustomIdFactory.forWoodland(51L, DATE, TargetType.SUNRISE));
        givenFarTermFetch(wood, false);

        List<EvaluationTask.Forecast> tasks = submitAndCapture(service().selectFailures(RUN_ID));

        assertThat(tasks).singleElement().satisfies(t -> {
            assertThat(t.promptKind()).isEqualTo(EvaluationTask.Forecast.PromptKind.WOODLAND);
            assertThat(t.location()).isEqualTo(wood);
            assertThat(t.date()).isEqualTo(DATE);
            assertThat(t.targetType()).isEqualTo(TargetType.SUNRISE);
            assertThat(t.model()).isEqualTo(EvaluationModel.HAIKU);
            assertThat(t.evalRowId()).isNull();
            assertThat(t.forced()).isFalse();
        });
        verify(forecastService, never()).persistPendingEvaluation(any());
        verify(forecastService, never()).markAbandoned(any());
    }

    @Test
    @DisplayName("a woodland retry whose weather trips sky triage is still submitted, keeps its "
            + "forced marker and records no triage disposition")
    void woodlandRetryIgnoresSkyTriage() {
        LocationEntity wood = location(51L, "Hamsterley Forest");
        givenFailedCustomIds(
                CustomIdFactory.forWoodland(51L, DATE, TargetType.SUNRISE, true));
        givenFarTermFetch(wood, true);

        List<EvaluationTask.Forecast> tasks = submitAndCapture(service().selectFailures(RUN_ID));

        assertThat(tasks).singleElement().satisfies(t -> {
            assertThat(t.promptKind()).isEqualTo(EvaluationTask.Forecast.PromptKind.WOODLAND);
            assertThat(t.forced()).isTrue();
        });
        verifyNoInteractions(dispositionService);
    }

    @Test
    @DisplayName("sky and woodland failures go into ONE retry batch, each as its own kind; a "
            + "bluebell failure is dropped")
    void mixedLanesShareOneRetryBatch() {
        LocationEntity coast = location(42L, "Bamburgh");
        LocationEntity wood = location(51L, "Hamsterley Forest");
        givenFailedCustomIds(
                CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 555L),
                CustomIdFactory.forWoodland(51L, DATE, TargetType.SUNRISE),
                "bb-60-" + DATE + "-SUNRISE");
        givenFarTermFetch(coast, false);
        givenFarTermFetch(wood, false);
        when(forecastService.persistPendingEvaluation(any())).thenReturn(999L);
        RetrySelection selection = service().selectFailures(RUN_ID);

        List<EvaluationTask.Forecast> tasks = submitAndCapture(selection);

        assertThat(selection.failureCount()).isEqualTo(2);
        assertThat(tasks)
                .extracting(t -> t.location().getName(), EvaluationTask.Forecast::promptKind,
                        EvaluationTask.Forecast::evalRowId)
                .containsExactly(
                        tuple("Bamburgh", EvaluationTask.Forecast.PromptKind.SKY, 999L),
                        tuple("Hamsterley Forest",
                                EvaluationTask.Forecast.PromptKind.WOODLAND, null));
        verify(forecastService).markAbandoned(555L);
    }

    @Test
    @DisplayName("sky and woodland failures count against one cap: together over it is SYSTEMATIC")
    void capIsSharedAcrossLanes() {
        List<String> ids = new ArrayList<>();
        for (long i = 0; i < CAP; i++) {
            ids.add(CustomIdFactory.forForecast(100L + i, DATE, TargetType.SUNRISE));
        }
        ids.add(CustomIdFactory.forWoodland(200L, DATE, TargetType.SUNRISE));
        givenFailedCustomIds(ids.toArray(String[]::new));

        RetrySelection selection = service().selectFailures(RUN_ID);

        assertThat(selection.decision()).isEqualTo(RetrySelection.Decision.SYSTEMATIC);
        assertThat(selection.failureCount()).isEqualTo(CAP + 1);
        assertThat(selection.failures()).isEmpty();
    }

    @Test
    @DisplayName("a woodland failure is not resubmitted when the cycle already has a retry batch")
    void woodlandRetryIsIdempotent() {
        givenFailedCustomIds(CustomIdFactory.forWoodland(51L, DATE, TargetType.SUNRISE));
        ForecastBatchEntity retry = precursor("msgbatch_retry");
        retry.setRetry(true);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID))
                .thenReturn(List.of(retry));

        RetrySubmitResult result = service().submitRetry(RUN_ID, service().selectFailures(RUN_ID));

        assertThat(result).isEqualTo(RetrySubmitResult.none());
        verifyNoInteractions(evaluationService, forecastService, locationRepository);
    }

    @Test
    @DisplayName("a woodland failure whose place has been deleted submits nothing")
    void woodlandRetryOfDeletedPlaceSubmitsNothing() {
        givenFailedCustomIds(CustomIdFactory.forWoodland(51L, DATE, TargetType.SUNRISE));
        when(locationRepository.findById(51L)).thenReturn(Optional.empty());

        RetrySubmitResult result = service().submitRetry(RUN_ID, service().selectFailures(RUN_ID));

        assertThat(result).isEqualTo(RetrySubmitResult.none());
        verifyNoInteractions(evaluationService, forecastService);
    }

    @Test
    @DisplayName("a woodland request whose weather fetch fails cannot be rebuilt and submits nothing")
    void woodlandRetryThatCannotBeRebuiltSubmitsNothing() {
        LocationEntity wood = location(51L, "Hamsterley Forest");
        givenFailedCustomIds(CustomIdFactory.forWoodland(51L, DATE, TargetType.SUNRISE));
        when(locationRepository.findById(51L)).thenReturn(Optional.of(wood));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM))
                .thenReturn(EvaluationModel.HAIKU);
        when(forecastService.fetchWeatherAndTriage(eq(wood), eq(DATE), eq(TargetType.SUNRISE),
                eq(wood.getTideType()), eq(EvaluationModel.HAIKU), isNull()))
                .thenThrow(new IllegalStateException("no weather"));

        RetrySubmitResult result = service().submitRetry(RUN_ID, service().selectFailures(RUN_ID));

        assertThat(result).isEqualTo(RetrySubmitResult.none());
        verifyNoInteractions(evaluationService, dispositionService);
    }

    private static List<ApiCallLogEntity> failuresFor(int count) {
        List<ApiCallLogEntity> rows = new ArrayList<>(count);
        for (int i = 0; i < count; i++) {
            String customId = CustomIdFactory.forForecast(
                    (long) (100 + i), DATE, TargetType.SUNRISE);
            rows.add(failedCall(customId, "msgbatch_A", "parse_error"));
        }
        return rows;
    }

    // ── rescued slots (low-cloud-blend-rescue-plan.md §4) ─────────────────────

    private static final Long JOB_RUN = 900L;
    private static final String RESCUED_ID = CustomIdFactory.forForecast(42L, DATE, TargetType.SUNRISE, 555L);
    private static final PrefetchedInputs INPUTS = new PrefetchedInputs(Map.of(),
            new CloudPointCache(Map.of()), null, null);

    private RetrySelection rescuedSelection(LocationEntity loc, RetrySelection.RetryFailure... failures) {
        when(locationRepository.findById(loc.getId())).thenReturn(Optional.of(loc));
        when(modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM)).thenReturn(EvaluationModel.HAIKU);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryTrue(RUN_ID)).thenReturn(List.of());
        ForecastBatchEntity precursor = precursor("msgbatch_A");
        precursor.setJobRunId(JOB_RUN);
        when(forecastBatchRepository.findByPipelineRunIdAndRetryFalse(RUN_ID)).thenReturn(List.of(precursor));
        return RetrySelection.retry(List.of(failures), CAP);
    }

    private static RetrySelection.RetryFailure rescuedFailure() {
        return new RetrySelection.RetryFailure(RESCUED_ID, 42L, DATE, TargetType.SUNRISE, 555L);
    }

    private RescueRetryPrefetch prepared(RetrySelection.RetryFailure failure, PrefetchedInputs inputs) {
        RescueRetryPrefetch prefetch = mock(RescueRetryPrefetch.class);
        when(prefetch.prepare(List.of(failure), JOB_RUN))
                .thenReturn(new RescueRetryPrefetch.Prepared(Set.of(failure.customId()), Set.of(), inputs));
        return prefetch;
    }

    private void givenRescuedFetch(LocationEntity loc, Optional<ForecastPreEvalResult> result) {
        when(forecastService.fetchWeatherAndTriageRescued(loc, DATE, TargetType.SUNRISE, loc.getTideType(),
                EvaluationModel.HAIKU, INPUTS)).thenReturn(result);
    }

    @Test
    @DisplayName("a rescued slot is reconstructed from the prefetch, never on demand")
    void rescuedSlotUsesThePrefetch() {
        LocationEntity loc = location(42L, "Bamburgh");
        RetrySelection selection = rescuedSelection(loc, rescuedFailure());
        ForecastPreEvalResult pre = preEval(loc, DATE, TargetType.SUNRISE, false);
        givenRescuedFetch(loc, Optional.of(pre));
        when(forecastService.persistPendingEvaluation(pre)).thenReturn(999L);
        when(evaluationService.submit(List.of(new EvaluationTask.Forecast(loc, DATE, TargetType.SUNRISE,
                        EvaluationModel.HAIKU, pre.atmosphericData(), EvaluationTask.Forecast.PromptKind.SKY,
                        999L, false)), BatchTriggerSource.RETRY, RUN_ID, true))
                .thenReturn(new EvaluationHandle(5L, "msgbatch_retry", 1));

        RetrySubmitResult result = service(prepared(rescuedFailure(), INPUTS)).submitRetry(RUN_ID, selection);

        assertThat(result.submittedCount()).isEqualTo(1);
        verify(forecastService).markAbandoned(555L);
        verify(forecastService, never()).fetchWeatherAndTriage(loc, DATE, TargetType.SUNRISE,
                loc.getTideType(), EvaluationModel.HAIKU, null);
    }

    @Test
    @DisplayName("a rescued slot with no blend stays failed: no stand-down row, no disposition, no submission")
    void rescuedSlotWithoutABlendStaysFailed() {
        LocationEntity loc = location(42L, "Bamburgh");
        RetrySelection selection = rescuedSelection(loc, rescuedFailure());
        givenRescuedFetch(loc, Optional.empty());

        RetrySubmitResult result = service(prepared(rescuedFailure(), INPUTS)).submitRetry(RUN_ID, selection);

        assertThat(result.submittedCount()).isZero();
        verifyNoInteractions(evaluationService, dispositionService);
        verify(forecastService, never()).markAbandoned(555L);
        verify(forecastService, never()).fetchWeatherAndTriage(loc, DATE, TargetType.SUNRISE,
                loc.getTideType(), EvaluationModel.HAIKU, null);
    }

    @Test
    @DisplayName("a rescued slot whose prefetch failed is not read at all")
    void rescuedSlotWithoutAPrefetchStaysFailed() {
        LocationEntity loc = location(42L, "Bamburgh");
        RetrySelection selection = rescuedSelection(loc, rescuedFailure());

        service(prepared(rescuedFailure(), null)).submitRetry(RUN_ID, selection);

        verifyNoInteractions(forecastService, evaluationService, dispositionService);
    }

    @Test
    @DisplayName("a rescued slot the blend now refuses is stood down and recorded as usual")
    void rescuedSlotTheBlendNowRefuses() {
        LocationEntity loc = location(42L, "Bamburgh");
        RetrySelection selection = rescuedSelection(loc, rescuedFailure());
        givenRescuedFetch(loc, Optional.of(preEval(loc, DATE, TargetType.SUNRISE, true)));

        service(prepared(rescuedFailure(), INPUTS)).submitRetry(RUN_ID, selection);

        ArgumentCaptor<List<CandidateDisposition>> recorded = ArgumentCaptor.captor();
        verify(dispositionService).persist(eq(JOB_RUN), recorded.capture());
        assertThat(recorded.getValue()).extracting(CandidateDisposition::category)
                .containsExactly(DispositionCategory.SKIPPED_TRIAGED);
        verifyNoInteractions(evaluationService);
    }
}
