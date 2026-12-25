package com.gregochr.goldenhour.service.batch;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.anthropic.models.messages.batches.BatchCreateParams;
import com.anthropic.models.messages.batches.MessageBatch;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.JobRunService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.ArgumentMatcher;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Tests the unified batch submission service that replaced {@code submitBatch} and
 * {@code submitBatchWithResult} in Pass 2, and now delegates the actual Anthropic call to
 * {@link AnthropicBatchClient} (the retry-hardened batch-creation seam added alongside the
 * 2026-09-30 batch-submit-retry fix).
 */
@ExtendWith(MockitoExtension.class)
class BatchSubmissionServiceTest {

    @Mock
    private AnthropicBatchClient anthropicBatchClient;
    @Mock
    private ForecastBatchRepository batchRepository;
    @Mock
    private JobRunService jobRunService;
    @Mock
    private MessageBatch messageBatch;

    private BatchSubmissionService service;
    private ListAppender<ILoggingEvent> logAppender;
    private Logger serviceLogger;

    @BeforeEach
    void setUp() {
        service = new BatchSubmissionService(anthropicBatchClient, batchRepository, jobRunService);
        serviceLogger = (Logger) LoggerFactory.getLogger(BatchSubmissionService.class);
        logAppender = new ListAppender<>();
        logAppender.start();
        serviceLogger.addAppender(logAppender);
    }

    @AfterEach
    void detachLogAppender() {
        serviceLogger.detachAppender(logAppender);
    }

    private void stubBatchCreate(String batchId) {
        when(anthropicBatchClient.createBatch(any(BatchCreateParams.class))).thenReturn(messageBatch);
        when(messageBatch.id()).thenReturn(batchId);
        when(messageBatch.expiresAt()).thenReturn(OffsetDateTime.now().plusHours(24));
    }

    /**
     * Opt-in stub for the tests whose submission actually reaches persistence: save() returns the
     * instance it was given, because the service keeps that instance to link the job run by id.
     * Deliberately not in stubBatchCreate — the tests that make save throw would then carry a stub
     * they never use, which strict stubbing correctly rejects.
     */
    private void stubSaveEchoes() {
        when(batchRepository.save(any(ForecastBatchEntity.class)))
                .thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    @DisplayName("submit: empty request list returns null without contacting Anthropic")
    void submit_emptyRequests_returnsNull() {
        BatchSubmitResult result = service.submit(List.of(), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test");

        assertThat(result).isNull();
        verify(anthropicBatchClient, never()).createBatch(any());
        verify(batchRepository, never()).save(any());
        verify(jobRunService, never()).startBatchRun(anyInt(), anyString());
    }

    @Test
    @DisplayName("submit: successful scheduled submission persists entity and returns result")
    void submit_scheduledSucceeds_persistsAndReturns() {
        stubBatchCreate("msgbatch_scheduled");
        stubSaveEchoes();
        JobRunEntity jobRun = new JobRunEntity();
        jobRun.setId(42L);
        when(jobRunService.startBatchRun(anyInt(), anyString())).thenReturn(jobRun);

        BatchCreateParams.Request request = BatchCreateParams.Request.builder()
                .customId("fc-1-2026-04-16-SUNRISE")
                .params(BatchCreateParams.Request.Params.builder()
                        .model("claude-sonnet-4-6")
                        .maxTokens(1024)
                        .addUserMessage("test")
                        .build())
                .build();

        BatchSubmitResult result = service.submit(List.of(request), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test scheduled");

        assertThat(result).isNotNull();
        assertThat(result.batchId()).isEqualTo("msgbatch_scheduled");
        assertThat(result.requestCount()).isEqualTo(1);
        // V101 disposition write fix: the BatchSubmitResult must carry the
        // jobRunId of the JobRunEntity that JobRunService.startBatchRun created.
        // Before the fix this field did not exist and the disposition write
        // downstream silently no-opped on a null jobRunId in EvaluationHandle.
        assertThat(result.jobRunId()).isEqualTo(42L);

        ArgumentCaptor<ForecastBatchEntity> entityCaptor =
                ArgumentCaptor.forClass(ForecastBatchEntity.class);
        // ONE save — the row is written the moment Anthropic returns, which is the only way the
        // poller ever discovers the batch. The job-run link that follows is a TARGETED update, not
        // a second save: by then the row is already pollable, and merging this in-memory instance
        // back would revert a batch the poller had just completed to SUBMITTED.
        verify(batchRepository).save(entityCaptor.capture());
        verify(batchRepository).linkJobRun(any(), eq(42L));
        assertThat(entityCaptor.getValue().getAnthropicBatchId())
                .isEqualTo("msgbatch_scheduled");
        assertThat(entityCaptor.getValue().getBatchType()).isEqualTo(BatchType.FORECAST);
        assertThat(entityCaptor.getValue().getJobRunId()).isEqualTo(42L);
    }

    @Test
    @DisplayName("submit: force trigger is accepted and flagged through logs/result the same way")
    void submit_forceTrigger_producesResultSameShape() {
        stubBatchCreate("msgbatch_force");
        stubSaveEchoes();
        when(jobRunService.startBatchRun(anyInt(), anyString())).thenReturn(null);

        BatchCreateParams.Request request = BatchCreateParams.Request.builder()
                .customId("force-LakeDist-1-2026-04-16-SUNRISE")
                .params(BatchCreateParams.Request.Params.builder()
                        .model("claude-sonnet-4-6")
                        .maxTokens(512)
                        .addUserMessage("test")
                        .build())
                .build();

        BatchSubmitResult result = service.submit(List.of(request), BatchType.FORECAST,
                BatchTriggerSource.FORCE, "Force test");

        assertThat(result).isNotNull();
        assertThat(result.batchId()).isEqualTo("msgbatch_force");
    }

    @Test
    @DisplayName("submit: a generic exception from AnthropicBatchClient returns null without rethrowing")
    void submit_anthropicThrows_returnsNull() {
        when(anthropicBatchClient.createBatch(any(BatchCreateParams.class)))
                .thenThrow(new RuntimeException("boom"));

        BatchCreateParams.Request request = BatchCreateParams.Request.builder()
                .customId("fc-1-2026-04-16-SUNRISE")
                .params(BatchCreateParams.Request.Params.builder()
                        .model("claude-sonnet-4-6")
                        .maxTokens(1024)
                        .addUserMessage("test")
                        .build())
                .build();

        BatchSubmitResult result = service.submit(List.of(request), BatchType.FORECAST,
                BatchTriggerSource.JFDI, "JFDI test");

        assertThat(result).isNull();
        verify(batchRepository, never()).save(any());

        assertThat(logAppender.list).hasSize(1);
        ILoggingEvent event = logAppender.list.get(0);
        assertThat(event.getLevel()).isEqualTo(Level.ERROR);
        assertThat(event.getFormattedMessage())
                .isEqualTo("JFDI test submission failed (trigger=JFDI): boom");
    }

    @Test
    @DisplayName("submit: retries exhausted on AnthropicBatchClient returns null and logs the "
            + "exact attempt count at ERROR")
    void submit_retriesExhausted_returnsNullAndLogsAttemptCount() {
        when(anthropicBatchClient.createBatch(any(BatchCreateParams.class)))
                .thenThrow(new BatchRetryExhaustedException(4,
                        new RuntimeException("Internal server error")));

        BatchSubmitResult result = service.submit(List.of(aRequest()), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test exhausted");

        assertThat(result).isNull();
        verify(batchRepository, never()).save(any());
        verify(jobRunService, never()).startBatchRun(anyInt(), anyString());

        assertThat(logAppender.list).hasSize(1);
        ILoggingEvent event = logAppender.list.get(0);
        assertThat(event.getLevel()).isEqualTo(Level.ERROR);
        assertThat(event.getFormattedMessage())
                .isEqualTo("Test exhausted submission failed after 4 attempt(s) "
                        + "(trigger=SCHEDULED): Batch creation failed after 4 attempt(s): "
                        + "Internal server error");
    }

    @Test
    @DisplayName("submit: null job run still persists batch entity without linking")
    void submit_nullJobRun_persistsWithoutLink() {
        stubBatchCreate("msgbatch_nojobrun");
        stubSaveEchoes();
        when(jobRunService.startBatchRun(anyInt(), anyString())).thenReturn(null);

        BatchCreateParams.Request request = BatchCreateParams.Request.builder()
                .customId("au-MODERATE-2026-04-16")
                .params(BatchCreateParams.Request.Params.builder()
                        .model("claude-sonnet-4-6")
                        .maxTokens(1024)
                        .addUserMessage("test")
                        .build())
                .build();

        BatchSubmitResult result = service.submit(List.of(request), BatchType.AURORA,
                BatchTriggerSource.SCHEDULED, "Aurora");

        assertThat(result).isNotNull();
        // Null JobRun → BatchSubmitResult.jobRunId is also null (the corner
        // case where JobRunService.startBatchRun failed; the batch still went
        // out but no run was created to anchor dispositions against).
        assertThat(result.jobRunId()).isNull();
        ArgumentCaptor<ForecastBatchEntity> entityCaptor =
                ArgumentCaptor.forClass(ForecastBatchEntity.class);
        verify(batchRepository).save(entityCaptor.capture());
        assertThat(entityCaptor.getValue().getJobRunId()).isNull();
        assertThat(entityCaptor.getValue().getBatchType()).isEqualTo(BatchType.AURORA);
    }

    @Test
    @DisplayName("submit: a tracking-row failure throws rather than returning the null that means "
            + "'nothing was submitted'")
    void submit_trackingRowFails_throwsOrphanedBatchRatherThanNull() {
        stubBatchCreate("msgbatch_orphan");
        when(batchRepository.save(any())).thenThrow(new RuntimeException("connection reset"));

        assertThatThrownBy(() -> service.submit(List.of(aRequest()), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test orphan"))
                .isInstanceOf(OrphanedBatchException.class)
                .hasMessageContaining("msgbatch_orphan")
                .extracting(e -> ((OrphanedBatchException) e).getAnthropicBatchId())
                .isEqualTo("msgbatch_orphan");

        // The batch is real, running and billable. Returning null would have been reported to the
        // orchestrator as an empty cycle — terminal — and it would have briefed from stale cache.
    }

    @Test
    @DisplayName("submit: the tracking row is persisted BEFORE job-run bookkeeping, so a job-run "
            + "failure cannot strand a paid batch")
    void submit_persistsTrackingRowBeforeJobRun() {
        stubBatchCreate("msgbatch_order");
        stubSaveEchoes();
        JobRunEntity jobRun = new JobRunEntity();
        jobRun.setId(7L);
        when(jobRunService.startBatchRun(anyInt(), anyString())).thenReturn(jobRun);

        service.submit(List.of(aRequest()), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test ordering");

        // Ordering is the entire fix: forecast_batch is the only row the poller discovers work
        // through, so it must exist before anything that merely feeds metrics is attempted.
        InOrder inOrder = inOrder(batchRepository, jobRunService);
        inOrder.verify(batchRepository).save(any(ForecastBatchEntity.class));
        inOrder.verify(jobRunService).startBatchRun(anyInt(), anyString());
    }

    @Test
    @DisplayName("submit: job-run bookkeeping THROWING (a transient job_run insert failure) still "
            + "returns a real, non-null result — the batch genuinely reached Anthropic and its "
            + "tracking row is already saved and pollable, so this must not read as a failed "
            + "submission (SUBMISSION_FAILED / DEGRADED / a false admin alert)")
    void submit_jobRunBookkeepingThrows_stillReturnsRealResultWithNullJobRunId() {
        stubBatchCreate("msgbatch_jobrun_throws");
        stubSaveEchoes();
        when(jobRunService.startBatchRun(anyInt(), anyString()))
                .thenThrow(new RuntimeException("job_run insert failed"));

        BatchSubmitResult result = service.submit(List.of(aRequest()), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test jobrun throws");

        assertThat(result).isNotNull();
        assertThat(result.batchId()).isEqualTo("msgbatch_jobrun_throws");
        assertThat(result.requestCount()).isEqualTo(1);
        assertThat(result.jobRunId()).isNull();
        verify(batchRepository).save(any(ForecastBatchEntity.class));
        verify(batchRepository, never()).linkJobRun(any(), any());

        // Two lines: the best-effort WARN for the bookkeeping failure, and the ordinary trailing
        // INFO "submitted" line the success path always logs (jobRunId=null in it, since none
        // was created) — the submission itself is NOT an error, only the bookkeeping was.
        assertThat(logAppender.list).hasSize(2);
        assertThat(logAppender.list)
                .filteredOn(e -> e.getLevel() == Level.WARN)
                .extracting(ILoggingEvent::getFormattedMessage)
                .containsExactly("Test jobrun throws batchId=msgbatch_jobrun_throws: job-run "
                        + "bookkeeping failed (best-effort, batch is still submitted and "
                        + "pollable) — job_run insert failed");
        assertThat(logAppender.list)
                .filteredOn(e -> e.getLevel() == Level.INFO)
                .extracting(ILoggingEvent::getFormattedMessage)
                .allSatisfy(message -> assertThat(message)
                        .startsWith("Test jobrun throws submitted: batchId=msgbatch_jobrun_throws")
                        .contains("jobRunId=null, pipelineRunId=null, trigger=SCHEDULED"));
    }

    @Test
    @DisplayName("submit: an orchestrated cycle's pipelineRunId is stamped on the persisted row, "
            + "which is not marked as a retry")
    void submit_withPipelineRunId_stampsRowNotRetry() {
        stubBatchCreate("msgbatch_cycle");
        stubSaveEchoes();
        when(jobRunService.startBatchRun(1, "msgbatch_cycle")).thenReturn(null);

        service.submit(List.of(aRequest()), BatchType.FORECAST, BatchTriggerSource.SCHEDULED,
                "Test cycle", 33L);

        ArgumentCaptor<ForecastBatchEntity> captor = ArgumentCaptor.forClass(ForecastBatchEntity.class);
        verify(batchRepository).save(captor.capture());
        assertThat(captor.getValue().getPipelineRunId()).isEqualTo(33L);
        assertThat(captor.getValue().isRetry()).isFalse();
    }

    @Test
    @DisplayName("submit: the retry flag is set at row creation so the poller can never see a retry "
            + "batch as an ordinary one")
    void submit_retryFlag_setOnPersistedRow() {
        stubBatchCreate("msgbatch_retry");
        stubSaveEchoes();
        when(jobRunService.startBatchRun(1, "msgbatch_retry")).thenReturn(null);

        service.submit(List.of(aRequest()), BatchType.FORECAST, BatchTriggerSource.RETRY,
                "Test retry", 33L, true);

        ArgumentCaptor<ForecastBatchEntity> captor = ArgumentCaptor.forClass(ForecastBatchEntity.class);
        verify(batchRepository).save(captor.capture());
        assertThat(captor.getValue().isRetry()).isTrue();
        assertThat(captor.getValue().getPipelineRunId()).isEqualTo(33L);
    }

    @Test
    @DisplayName("submit: with DEBUG logging on, the first request's output config is logged")
    void submit_debugEnabled_logsOutputConfigDiagnostic() {
        Level original = serviceLogger.getLevel();
        serviceLogger.setLevel(Level.DEBUG);
        try {
            stubBatchCreate("msgbatch_debug");
            stubSaveEchoes();
            when(jobRunService.startBatchRun(1, "msgbatch_debug")).thenReturn(null);

            service.submit(List.of(aRequest()), BatchType.FORECAST, BatchTriggerSource.SCHEDULED,
                    "Test debug");

            assertThat(logAppender.list)
                    .filteredOn(e -> e.getLevel() == Level.DEBUG)
                    .extracting(ILoggingEvent::getFormattedMessage)
                    .singleElement()
                    .asString()
                    .startsWith("[BATCH DIAG] Output config schema: ");
        } finally {
            serviceLogger.setLevel(original);
        }
    }

    @Test
    @DisplayName("submit: request_models is already set on the entity given to the first save, distinct "
            + "and in declaration order")
    void submit_requestModels_setBeforeFirstSave() {
        stubBatchCreate("msgbatch_models");
        List<String> atSave = new ArrayList<>();
        ArgumentMatcher<ForecastBatchEntity> thisBatch =
                e -> "msgbatch_models".equals(e.getAnthropicBatchId());
        when(batchRepository.save(argThat(thisBatch))).thenAnswer(invocation -> {
            ForecastBatchEntity saved = invocation.getArgument(0);
            atSave.add(saved.getRequestModels());
            return saved;
        });
        when(jobRunService.startBatchRun(1, "msgbatch_models")).thenReturn(null);

        service.submit(List.of(aRequest()), BatchType.FORECAST, BatchTriggerSource.SCHEDULED,
                "Test models", null, false,
                List.of(EvaluationModel.SONNET_55, EvaluationModel.HAIKU_55_T, EvaluationModel.SONNET_55));

        assertThat(atSave).containsExactly("HAIKU_55_T,SONNET_55");
    }

    @Test
    @DisplayName("submit: a caller that names no models leaves request_models null")
    void submit_noRequestModels_leavesColumnNull() {
        stubBatchCreate("msgbatch_nomodels");
        stubSaveEchoes();
        when(jobRunService.startBatchRun(1, "msgbatch_nomodels")).thenReturn(null);

        service.submit(List.of(aRequest()), BatchType.AURORA, BatchTriggerSource.SCHEDULED,
                "Test aurora");

        ArgumentCaptor<ForecastBatchEntity> captor = ArgumentCaptor.forClass(ForecastBatchEntity.class);
        verify(batchRepository).save(captor.capture());
        assertThat(captor.getValue().getRequestModels()).isNull();
    }

    @Test
    @DisplayName("submit: the ORPHANED BATCH line names the requested models, for the hand-inserted row")
    void submit_persistFails_orphanLineNamesModels() {
        stubBatchCreate("msgbatch_orphan_models");
        when(batchRepository.save(argThat((ForecastBatchEntity e) ->
                "msgbatch_orphan_models".equals(e.getAnthropicBatchId()))))
                .thenThrow(new IllegalStateException("db down"));

        assertThatThrownBy(() -> service.submit(List.of(aRequest()), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test orphan", null, false,
                List.of(EvaluationModel.HAIKU_55_T)))
                .isInstanceOf(OrphanedBatchException.class);

        assertThat(logAppender.list)
                .filteredOn(e -> e.getLevel() == Level.ERROR)
                .extracting(ILoggingEvent::getFormattedMessage)
                .singleElement()
                .asString()
                .startsWith("ORPHANED BATCH msgbatch_orphan_models")
                .contains("request_models=HAIKU_55_T.");
    }

    @Test
    @DisplayName("every model name joined together fits request_models VARCHAR(100)")
    void requestModels_allNamesFitTheColumn() {
        ForecastBatchEntity entity = new ForecastBatchEntity();

        entity.setRequestModels(List.of(EvaluationModel.values()));

        assertThat(entity.getRequestModels().length()).isLessThanOrEqualTo(100);
    }

    private static BatchCreateParams.Request aRequest() {
        return BatchCreateParams.Request.builder()
                .customId("fc-1-2026-04-16-SUNRISE")
                .params(BatchCreateParams.Request.Params.builder()
                        .model("claude-sonnet-4-6")
                        .maxTokens(1024)
                        .addUserMessage("test")
                        .build())
                .build();
    }

    @Test
    @DisplayName("submit: when the tracking row fails to save, no job run is started for the batch")
    void submit_trackingRowFails_startsNoJobRun() {
        stubBatchCreate("msgbatch_orphan_norun");
        when(batchRepository.save(argThat(rowFor("msgbatch_orphan_norun"))))
                .thenThrow(new RuntimeException("connection reset"));

        assertThatThrownBy(() -> service.submit(List.of(aRequest()), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test orphan"))
                .isInstanceOf(OrphanedBatchException.class);

        verifyNoInteractions(jobRunService);
    }

    private static ArgumentMatcher<ForecastBatchEntity> rowFor(String batchId) {
        return row -> row != null && batchId.equals(row.getAnthropicBatchId());
    }

    @Test
    @DisplayName("submit: a failing job-run link does not throw and reports no job run id")
    void submit_linkJobRunThrows_returnsResultWithNullJobRunId() {
        stubBatchCreate("msgbatch_link_throws");
        stubSaveEchoes();
        JobRunEntity jobRun = new JobRunEntity();
        jobRun.setId(8L);
        when(jobRunService.startBatchRun(1, "msgbatch_link_throws")).thenReturn(jobRun);
        doThrow(new RuntimeException("update failed")).when(batchRepository).linkJobRun(null, 8L);

        BatchSubmitResult result = service.submit(List.of(aRequest()), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test link throws");

        assertThat(result).isEqualTo(new BatchSubmitResult(null, "msgbatch_link_throws", 1));
    }

    @Test
    @DisplayName("submit: the job run is linked by the id of the row the save returned")
    void submit_linksTheSavedRow() {
        stubBatchCreate("msgbatch_saved_row");
        ForecastBatchEntity stored = org.mockito.Mockito.mock(ForecastBatchEntity.class);
        when(stored.getId()).thenReturn(55L);
        when(batchRepository.save(argThat(rowFor("msgbatch_saved_row")))).thenReturn(stored);
        JobRunEntity jobRun = new JobRunEntity();
        jobRun.setId(9L);
        when(jobRunService.startBatchRun(1, "msgbatch_saved_row")).thenReturn(jobRun);

        BatchSubmitResult result = service.submit(List.of(aRequest()), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test saved row");

        verify(batchRepository).linkJobRun(55L, 9L);
        verify(stored).setJobRunId(9L);
        assertThat(result.jobRunId()).isEqualTo(9L);
    }

    private void stubTwoRequestBatch(String batchId) {
        when(anthropicBatchClient.createBatch(argThat((BatchCreateParams params) ->
                params != null && params.requests().size() == 2))).thenReturn(messageBatch);
        when(messageBatch.id()).thenReturn(batchId);
        when(messageBatch.expiresAt()).thenReturn(OffsetDateTime.parse("2026-04-17T10:00:00Z"));
    }

    @Test
    @DisplayName("submit: the ORPHANED BATCH line gives the request count, trigger and expiry")
    void submit_persistFails_orphanLineGivesCountTriggerAndExpiry() {
        stubTwoRequestBatch("msgbatch_two_orphan");
        when(batchRepository.save(argThat(rowFor("msgbatch_two_orphan"))))
                .thenThrow(new RuntimeException("connection reset"));

        assertThatThrownBy(() -> service.submit(List.of(aRequest(), aRequest()), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test two"))
                .isInstanceOf(OrphanedBatchException.class);

        assertThat(logAppender.list).extracting(ILoggingEvent::getFormattedMessage)
                .containsExactly("ORPHANED BATCH msgbatch_two_orphan: submitted to Anthropic but the "
                        + "tracking row could not be persisted, so polling will never discover it. "
                        + "2 request(s), trigger=SCHEDULED, expires=2026-04-17T10:00:00Z, "
                        + "request_models=null. Recover by inserting a forecast_batch row for this id.");
    }

    @Test
    @DisplayName("submit: the job run is started with the number of requests in the batch")
    void submit_twoRequests_startsJobRunForTwo() {
        stubTwoRequestBatch("msgbatch_two_run");
        when(batchRepository.save(argThat(rowFor("msgbatch_two_run"))))
                .thenAnswer(inv -> inv.getArgument(0));
        JobRunEntity jobRun = new JobRunEntity();
        jobRun.setId(11L);
        when(jobRunService.startBatchRun(2, "msgbatch_two_run")).thenReturn(jobRun);

        BatchSubmitResult result = service.submit(List.of(aRequest(), aRequest()), BatchType.FORECAST,
                BatchTriggerSource.SCHEDULED, "Test two");

        verify(jobRunService).startBatchRun(2, "msgbatch_two_run");
        assertThat(result).isEqualTo(new BatchSubmitResult(11L, "msgbatch_two_run", 2));
    }
}
