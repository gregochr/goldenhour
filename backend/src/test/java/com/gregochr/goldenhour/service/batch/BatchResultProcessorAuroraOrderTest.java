package com.gregochr.goldenhour.service.batch;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.anthropic.client.AnthropicClient;
import com.anthropic.core.http.StreamResponse;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.Model;
import com.anthropic.models.messages.StopReason;
import com.anthropic.models.messages.Usage;
import com.anthropic.models.messages.batches.MessageBatchIndividualResponse;
import com.anthropic.models.messages.batches.MessageBatchResult;
import com.anthropic.models.messages.batches.MessageBatchSucceededResult;
import com.anthropic.services.blocking.MessageService;
import com.anthropic.services.blocking.messages.BatchService;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.CostCalculator;
import com.gregochr.goldenhour.service.EvaluationFailure;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.ServedBriefingEpoch;
import com.gregochr.goldenhour.service.evaluation.AuroraResultHandler;
import com.gregochr.goldenhour.service.evaluation.AuroraResultHandler.AuroraBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.EvaluationAbandonmentService;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler;
import com.gregochr.goldenhour.service.evaluation.ResultContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins the order of every side effect on the AURORA batch path of {@link BatchResultProcessor}:
 * handler call, cost persistence, repository save, job-run completion, the failed {@code
 * api_call_log} row and the log lines. The existing processor tests assert each effect singly;
 * this one asserts the sequence, with exact arguments and nothing else touched.
 */
@ExtendWith(MockitoExtension.class)
class BatchResultProcessorAuroraOrderTest {

    private static final String BATCH_ID = "msgbatch_aurora";
    private static final long JOB_RUN_ID = 77L;

    @Mock
    private AnthropicClient anthropicClient;
    @Mock
    private MessageService messageService;
    @Mock
    private BatchService batchService;
    @Mock
    private ForecastBatchRepository batchRepository;
    @Mock
    private LocationRepository locationRepository;
    @Mock
    private JobRunService jobRunService;
    @Mock
    private CostCalculator costCalculator;
    @Mock
    private ForecastResultHandler forecastResultHandler;
    @Mock
    private AuroraResultHandler auroraResultHandler;
    @Mock
    private EvaluationAbandonmentService evaluationAbandonmentService;
    @Mock
    private PipelineRunRepository pipelineRunRepository;

    private BatchResultProcessor processor;
    private ListAppender<ILoggingEvent> appender;
    private ForecastBatchEntity batch;

    @BeforeEach
    void setUp() {
        processor = new BatchResultProcessor(anthropicClient, batchRepository, locationRepository,
                jobRunService, costCalculator, forecastResultHandler, auroraResultHandler,
                evaluationAbandonmentService, pipelineRunRepository, new ServedBriefingEpoch());
        batch = new ForecastBatchEntity(BATCH_ID, BatchType.AURORA, 1, Instant.now().plusSeconds(86400));
        batch.setJobRunId(JOB_RUN_ID);
        when(anthropicClient.messages()).thenReturn(messageService);
        when(messageService.batches()).thenReturn(batchService);

        ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger)
                LoggerFactory.getLogger(BatchResultProcessor.class);
        appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        logger.setLevel(Level.DEBUG);
    }

    @AfterEach
    void tearDown() {
        ch.qos.logback.classic.Logger logger = (ch.qos.logback.classic.Logger)
                LoggerFactory.getLogger(BatchResultProcessor.class);
        logger.detachAppender(appender);
        logger.setLevel(null);
    }

    @Test
    @DisplayName("success: handler, then cost, then save, then job-run completion, with these log lines")
    void success_runsHandlerThenCostThenSaveThenCompletion() {
        stubStream(succeeded("au-STRONG-2026-04-07", "[{\"n\":1}]", "claude-sonnet-4-6", 500, 200, 0, 1000));
        when(auroraResultHandler.processBatchResponse(
                eq(AlertLevel.STRONG), eq(outcomeFor("au-STRONG-2026-04-07", "[{\"n\":1}]",
                        new TokenUsage(500, 200, 0, 1000, 0), EvaluationModel.SONNET)),
                eq(ResultContext.forBatch(JOB_RUN_ID, BATCH_ID, null))))
                .thenReturn(AuroraBatchOutcome.ok(4));
        when(costCalculator.calculateCostMicroDollars(
                EvaluationModel.SONNET, new TokenUsage(500, 200, 0, 1000, 0), true))
                .thenReturn(2_500L);

        processor.processResults(batch);

        InOrder order = inOrder(auroraResultHandler, costCalculator, batchRepository, jobRunService);
        order.verify(auroraResultHandler).processBatchResponse(
                eq(AlertLevel.STRONG), eq(outcomeFor("au-STRONG-2026-04-07", "[{\"n\":1}]",
                        new TokenUsage(500, 200, 0, 1000, 0), EvaluationModel.SONNET)),
                eq(ResultContext.forBatch(JOB_RUN_ID, BATCH_ID, null)));
        order.verify(costCalculator).calculateCostMicroDollars(
                EvaluationModel.SONNET, new TokenUsage(500, 200, 0, 1000, 0), true);
        ArgumentCaptor<ForecastBatchEntity> saved = ArgumentCaptor.forClass(ForecastBatchEntity.class);
        order.verify(batchRepository).save(saved.capture());
        order.verify(jobRunService).completeBatchRun(JOB_RUN_ID, 4, 0, 2_500L);
        verifyNoMoreInteractions(auroraResultHandler, costCalculator, batchRepository, jobRunService);

        ForecastBatchEntity entity = saved.getValue();
        assertThat(entity.getStatus()).isEqualTo(BatchStatus.COMPLETED);
        assertThat(entity.getSucceededCount()).isEqualTo(4);
        assertThat(entity.getErroredCount()).isZero();
        assertThat(entity.getEndedAt()).isNotNull();
        assertThat(entity.getTotalInputTokens()).isEqualTo(500L);
        assertThat(entity.getTotalOutputTokens()).isEqualTo(200L);
        assertThat(entity.getTotalCacheReadTokens()).isEqualTo(1000L);
        assertThat(entity.getTotalCacheCreationTokens()).isZero();
        assertThat(entity.getEstimatedCostUsd()).isEqualByComparingTo("0.0025");
        assertThat(logs()).containsExactly(
                "INFO Processing batch results: batchId=msgbatch_aurora, type=AURORA",
                "INFO Batch token usage [au-STRONG-2026-04-07]: input=500, output=200, cacheRead=1000, "
                        + "cacheCreate=0",
                "INFO Aurora batch complete: batchId=msgbatch_aurora, 4 scores written to state cache",
                "INFO Batch cost summary [msgbatch_aurora]: model=claude-sonnet-4-6, input=0k, output=0k, "
                        + "cacheRead=1k, cacheCreate=0k, estimated cost=$0.002500 USD");
    }

    @Test
    @DisplayName("refusal: cost, then the failed api_call_log row, then save, then completion; no handler")
    void refusal_costsThenLogsRowThenSavesThenCompletes() {
        stubStream(rejected("au-MODERATE-2026-04-07", StopReason.REFUSAL));
        when(costCalculator.calculateCostMicroDollars(
                EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0), true))
                .thenReturn(1_234_567L);

        processor.processResults(batch);

        InOrder order = inOrder(costCalculator, jobRunService, batchRepository);
        order.verify(costCalculator).calculateCostMicroDollars(
                EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0), true);
        order.verify(jobRunService).logBatchResult(
                JOB_RUN_ID, BATCH_ID, "au-MODERATE-2026-04-07",
                CallOutcome.failed("Claude refused to interpret the aurora conditions (stop_reason=refusal)",
                        EvaluationFailure.TYPE_REFUSAL),
                ModelUsage.batch(EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0),
                        CacheDiagnostics.EMPTY),
                TargetEvent.NONE, null);
        ArgumentCaptor<ForecastBatchEntity> saved = ArgumentCaptor.forClass(ForecastBatchEntity.class);
        order.verify(batchRepository).save(saved.capture());
        order.verify(jobRunService).completeBatchRun(JOB_RUN_ID, 0, 1, 1_234_567L);
        verifyNoMoreInteractions(auroraResultHandler, costCalculator, batchRepository, jobRunService);

        assertThat(saved.getValue().getStatus()).isEqualTo(BatchStatus.FAILED);
        assertThat(saved.getValue().getErrorMessage()).isEqualTo(
                "Aurora batch request failed: Claude refused to interpret the aurora conditions "
                        + "(stop_reason=refusal)");
        assertThat(logs()).containsExactly(
                "INFO Processing batch results: batchId=msgbatch_aurora, type=AURORA",
                "INFO Batch token usage [au-MODERATE-2026-04-07]: input=700, output=123, cacheRead=40, "
                        + "cacheCreate=300",
                "WARN Aurora batch: Claude refused for 'au-MODERATE-2026-04-07'",
                "INFO Batch cost summary [msgbatch_aurora]: model=claude-sonnet-5-5, input=0k, output=0k, "
                        + "cacheRead=0k, cacheCreate=0k, estimated cost=$1.234567 USD");
    }

    @Test
    @DisplayName("truncation: costs, logs a truncation_error row, then fails the batch")
    void truncation_logsTruncationRowThenFailsBatch() {
        stubStream(rejected("au-MODERATE-2026-04-07", StopReason.MAX_TOKENS));
        when(costCalculator.calculateCostMicroDollars(
                EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0), true))
                .thenReturn(1_234_567L);

        processor.processResults(batch);

        InOrder order = inOrder(costCalculator, jobRunService, batchRepository);
        order.verify(costCalculator).calculateCostMicroDollars(
                EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0), true);
        order.verify(jobRunService).logBatchResult(
                JOB_RUN_ID, BATCH_ID, "au-MODERATE-2026-04-07",
                CallOutcome.failed("Claude's aurora response was truncated at the max_tokens limit "
                        + "(stop_reason=max_tokens)", "truncation_error"),
                ModelUsage.batch(EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0),
                        CacheDiagnostics.EMPTY),
                TargetEvent.NONE, null);
        order.verify(batchRepository).save(batch);
        order.verify(jobRunService).completeBatchRun(JOB_RUN_ID, 0, 1, 1_234_567L);
        verifyNoMoreInteractions(auroraResultHandler, costCalculator, batchRepository, jobRunService);
        assertThat(logs()).contains("WARN Aurora batch: response truncated for 'au-MODERATE-2026-04-07'");
    }

    @Test
    @DisplayName("context-window stop: costs, logs a truncation row, then fails the batch; no handler")
    void contextWindowStop_logsTruncationRowThenFailsBatch() {
        stubStream(rejected("au-MODERATE-2026-04-07", StopReason.MODEL_CONTEXT_WINDOW_EXCEEDED));
        when(costCalculator.calculateCostMicroDollars(
                EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0), true))
                .thenReturn(1_234_567L);

        processor.processResults(batch);

        InOrder order = inOrder(costCalculator, jobRunService, batchRepository);
        order.verify(costCalculator).calculateCostMicroDollars(
                EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0), true);
        order.verify(jobRunService).logBatchResult(
                JOB_RUN_ID, BATCH_ID, "au-MODERATE-2026-04-07",
                CallOutcome.failed("Claude's aurora response was cut short by the context window limit "
                        + "(stop_reason=model_context_window_exceeded)", "truncation_error"),
                ModelUsage.batch(EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0),
                        CacheDiagnostics.EMPTY),
                TargetEvent.NONE, null);
        order.verify(batchRepository).save(batch);
        order.verify(jobRunService).completeBatchRun(JOB_RUN_ID, 0, 1, 1_234_567L);
        verifyNoMoreInteractions(auroraResultHandler, costCalculator, batchRepository, jobRunService);
        assertThat(batch.getStatus()).isEqualTo(BatchStatus.FAILED);
        assertThat(batch.getErrorMessage()).isEqualTo(
                "Aurora batch request failed: Claude's aurora response was cut short by the context window "
                        + "limit (stop_reason=model_context_window_exceeded)");
        assertThat(logs()).contains(
                "WARN Aurora batch: response cut short by the context window for 'au-MODERATE-2026-04-07'");
    }

    @Test
    @DisplayName("schema enforcement failure: costs, logs a reply_unreadable row, then fails the batch")
    void schemaEnforcementFailed_logsUnreadableRowThenFailsBatch() {
        stubStream(rejected("au-MODERATE-2026-04-07", StopReason.SCHEMA_ENFORCEMENT_FAILED));
        when(costCalculator.calculateCostMicroDollars(
                EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0), true))
                .thenReturn(1_234_567L);

        processor.processResults(batch);

        InOrder order = inOrder(costCalculator, jobRunService, batchRepository);
        order.verify(costCalculator).calculateCostMicroDollars(
                EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0), true);
        order.verify(jobRunService).logBatchResult(
                JOB_RUN_ID, BATCH_ID, "au-MODERATE-2026-04-07",
                CallOutcome.failed("Claude's aurora response did not match the requested output schema "
                        + "(stop_reason=schema_enforcement_failed)", "reply_unreadable"),
                ModelUsage.batch(EvaluationModel.SONNET_55, new TokenUsage(700, 123, 300, 40, 0),
                        CacheDiagnostics.EMPTY),
                TargetEvent.NONE, null);
        order.verify(batchRepository).save(batch);
        order.verify(jobRunService).completeBatchRun(JOB_RUN_ID, 0, 1, 1_234_567L);
        verifyNoMoreInteractions(auroraResultHandler, costCalculator, batchRepository, jobRunService);
        assertThat(batch.getStatus()).isEqualTo(BatchStatus.FAILED);
        assertThat(batch.getErrorMessage()).isEqualTo(
                "Aurora batch request failed: Claude's aurora response did not match the requested "
                        + "output schema (stop_reason=schema_enforcement_failed)");
        assertThat(logs()).containsExactly(
                "INFO Processing batch results: batchId=msgbatch_aurora, type=AURORA",
                "INFO Batch token usage [au-MODERATE-2026-04-07]: input=700, output=123, cacheRead=40, "
                        + "cacheCreate=300",
                "WARN Aurora batch: schema enforcement failed for 'au-MODERATE-2026-04-07'",
                "INFO Batch cost summary [msgbatch_aurora]: model=claude-sonnet-5-5, input=0k, output=0k, "
                        + "cacheRead=0k, cacheCreate=0k, estimated cost=$1.234567 USD");
    }

    @Test
    @DisplayName("handler failure: handler, then cost, then save, then completion with the cost")
    void handlerFailure_runsHandlerThenCostThenSaveThenCompletion() {
        stubStream(succeeded("au-STRONG-2026-04-07", "[]", "claude-sonnet-4-6", 500, 200, 0, 1000));
        when(auroraResultHandler.processBatchResponse(
                eq(AlertLevel.STRONG), eq(outcomeFor("au-STRONG-2026-04-07", "[]",
                        new TokenUsage(500, 200, 0, 1000, 0), EvaluationModel.SONNET)),
                eq(ResultContext.forBatch(JOB_RUN_ID, BATCH_ID, null))))
                .thenReturn(AuroraBatchOutcome.failure("triage failed"));
        when(costCalculator.calculateCostMicroDollars(
                EvaluationModel.SONNET, new TokenUsage(500, 200, 0, 1000, 0), true))
                .thenReturn(2_500L);

        processor.processResults(batch);

        InOrder order = inOrder(auroraResultHandler, costCalculator, batchRepository, jobRunService);
        order.verify(auroraResultHandler).processBatchResponse(
                eq(AlertLevel.STRONG), eq(outcomeFor("au-STRONG-2026-04-07", "[]",
                        new TokenUsage(500, 200, 0, 1000, 0), EvaluationModel.SONNET)),
                eq(ResultContext.forBatch(JOB_RUN_ID, BATCH_ID, null)));
        order.verify(costCalculator).calculateCostMicroDollars(
                EvaluationModel.SONNET, new TokenUsage(500, 200, 0, 1000, 0), true);
        ArgumentCaptor<ForecastBatchEntity> saved = ArgumentCaptor.forClass(ForecastBatchEntity.class);
        order.verify(batchRepository).save(saved.capture());
        order.verify(jobRunService).completeBatchRun(JOB_RUN_ID, 0, 1, 2_500L);
        verifyNoMoreInteractions(auroraResultHandler, costCalculator, batchRepository, jobRunService);
        assertThat(saved.getValue().getStatus()).isEqualTo(BatchStatus.FAILED);
        assertThat(saved.getValue().getErrorMessage()).isEqualTo("triage failed");
    }

    @Test
    @DisplayName("unrecognised alert level: warns, then hands the response to the handler as QUIET")
    void unrecognisedAlertLevel_warnsThenDefaultsToQuiet() {
        stubStream(succeeded("au-BOGUS-2026-04-07", "[]", "claude-sonnet-4-6", 500, 200, 0, 1000));
        when(auroraResultHandler.processBatchResponse(
                eq(AlertLevel.QUIET), eq(outcomeFor("au-BOGUS-2026-04-07", "[]",
                        new TokenUsage(500, 200, 0, 1000, 0), EvaluationModel.SONNET)),
                eq(ResultContext.forBatch(JOB_RUN_ID, BATCH_ID, null))))
                .thenReturn(AuroraBatchOutcome.ok(0));
        when(costCalculator.calculateCostMicroDollars(
                EvaluationModel.SONNET, new TokenUsage(500, 200, 0, 1000, 0), true))
                .thenReturn(2_500L);

        processor.processResults(batch);

        assertThat(logs().subList(1, 4)).containsExactly(
                "INFO Batch token usage [au-BOGUS-2026-04-07]: input=500, output=200, cacheRead=1000, "
                        + "cacheCreate=0",
                "WARN Aurora batch: unrecognised alert level 'BOGUS', defaulting to QUIET",
                "INFO Aurora batch complete: batchId=msgbatch_aurora, 0 scores written to state cache");
    }

    @Test
    @DisplayName("stream failure: error log, then save, then completion; no cost and no handler")
    void streamFailure_logsErrorThenSavesThenCompletes() {
        when(batchService.resultsStreaming(BATCH_ID)).thenThrow(new IllegalStateException("boom"));

        processor.processResults(batch);

        InOrder order = inOrder(batchRepository, jobRunService);
        ArgumentCaptor<ForecastBatchEntity> saved = ArgumentCaptor.forClass(ForecastBatchEntity.class);
        order.verify(batchRepository).save(saved.capture());
        order.verify(jobRunService).completeBatchRun(JOB_RUN_ID, 0, 1, 0L);
        verifyNoMoreInteractions(auroraResultHandler, costCalculator, batchRepository, jobRunService);
        assertThat(saved.getValue().getErrorMessage()).isEqualTo("Failed to stream results: boom");
        assertThat(logs()).containsExactly(
                "INFO Processing batch results: batchId=msgbatch_aurora, type=AURORA",
                "ERROR Aurora batch: failed to stream results for msgbatch_aurora: boom");
    }

    @Test
    @DisplayName("an empty stream fails the batch as 'no text content' without touching the handler")
    void emptyStream_failsWithNoTextContent() {
        stubStream();

        processor.processResults(batch);

        InOrder order = inOrder(batchRepository, jobRunService);
        order.verify(batchRepository).save(batch);
        order.verify(jobRunService).completeBatchRun(JOB_RUN_ID, 0, 1, 0L);
        verifyNoMoreInteractions(auroraResultHandler, costCalculator, batchRepository, jobRunService);
        assertThat(batch.getErrorMessage()).isEqualTo("Aurora batch returned no text content");
    }

    @Test
    @DisplayName("a batch with no job run warns first, before any response is read")
    void noJobRun_warnsBeforeReadingResponse() {
        batch.setJobRunId(null);
        stubStream(succeeded("au-STRONG-2026-04-07", "[]", "claude-sonnet-4-6", 500, 200, 0, 1000));
        when(auroraResultHandler.processBatchResponse(
                eq(AlertLevel.STRONG), eq(outcomeFor("au-STRONG-2026-04-07", "[]",
                        new TokenUsage(500, 200, 0, 1000, 0), EvaluationModel.SONNET)),
                eq(ResultContext.forBatch(null, BATCH_ID, null))))
                .thenReturn(AuroraBatchOutcome.ok(2));
        when(costCalculator.calculateCostMicroDollars(
                EvaluationModel.SONNET, new TokenUsage(500, 200, 0, 1000, 0), true))
                .thenReturn(2_500L);

        processor.processResults(batch);

        assertThat(logs().subList(0, 3)).containsExactly(
                "INFO Processing batch results: batchId=msgbatch_aurora, type=AURORA",
                "WARN Aurora batch msgbatch_aurora has no jobRunId: no api_call_log cost rows will be "
                        + "recorded for it because api_call_log.job_run_id is NOT NULL",
                "INFO Batch token usage [au-STRONG-2026-04-07]: input=500, output=200, cacheRead=1000, "
                        + "cacheCreate=0");
        verifyNoMoreInteractions(jobRunService);
    }

    private List<String> logs() {
        return appender.list.stream()
                .map(event -> event.getLevel() + " " + event.getFormattedMessage())
                .toList();
    }

    private static ClaudeBatchOutcome outcomeFor(String customId, String text, TokenUsage tokens,
            EvaluationModel model) {
        return ClaudeBatchOutcome.success(customId, text, tokens, model, CacheDiagnostics.EMPTY);
    }

    @SuppressWarnings("unchecked")
    private void stubStream(MessageBatchIndividualResponse... responses) {
        StreamResponse<MessageBatchIndividualResponse> streamResp = mock(StreamResponse.class);
        when(streamResp.stream()).thenReturn(Stream.of(responses));
        when(batchService.resultsStreaming(BATCH_ID)).thenReturn(streamResp);
    }

    private static MessageBatchIndividualResponse succeeded(String customId, String text, String modelId,
            long input, long output, long cacheCreate, long cacheRead) {
        Message message = mock(Message.class);
        com.anthropic.models.messages.TextBlock textBlock = mock(com.anthropic.models.messages.TextBlock.class);
        com.anthropic.models.messages.ContentBlock contentBlock =
                mock(com.anthropic.models.messages.ContentBlock.class);
        Usage usage = usageOf(input, output, cacheCreate, cacheRead);
        when(message.content()).thenReturn(List.of(contentBlock));
        when(message.usage()).thenReturn(usage);
        when(message.model()).thenReturn(Model.of(modelId));
        when(contentBlock.isText()).thenReturn(true);
        when(contentBlock.asText()).thenReturn(textBlock);
        when(textBlock.text()).thenReturn(text);
        return responseWith(customId, message);
    }

    private static MessageBatchIndividualResponse rejected(String customId, StopReason stopReason) {
        Message message = mock(Message.class);
        Usage usage = usageOf(700, 123, 300, 40);
        when(message.stopReason()).thenReturn(Optional.of(stopReason));
        when(message.usage()).thenReturn(usage);
        when(message.model()).thenReturn(Model.of("claude-sonnet-5-5"));
        return responseWith(customId, message);
    }

    private static Usage usageOf(long input, long output, long cacheCreate, long cacheRead) {
        Usage usage = mock(Usage.class);
        when(usage.inputTokens()).thenReturn(input);
        when(usage.outputTokens()).thenReturn(output);
        when(usage.cacheReadInputTokens()).thenReturn(Optional.of(cacheRead));
        when(usage.cacheCreationInputTokens()).thenReturn(Optional.of(cacheCreate));
        return usage;
    }

    private static MessageBatchIndividualResponse responseWith(String customId, Message message) {
        MessageBatchIndividualResponse response = mock(MessageBatchIndividualResponse.class);
        MessageBatchResult result = mock(MessageBatchResult.class);
        MessageBatchSucceededResult succeededResult = mock(MessageBatchSucceededResult.class);
        when(response.result()).thenReturn(result);
        when(response.customId()).thenReturn(customId);
        when(result.isSucceeded()).thenReturn(true);
        when(result.succeeded()).thenReturn(Optional.of(succeededResult));
        when(succeededResult.message()).thenReturn(message);
        return response;
    }
}
