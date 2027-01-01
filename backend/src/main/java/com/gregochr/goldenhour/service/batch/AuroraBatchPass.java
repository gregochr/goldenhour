package com.gregochr.goldenhour.service.batch;

import com.anthropic.client.AnthropicClient;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.Usage;
import com.anthropic.models.messages.batches.MessageBatchIndividualResponse;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.EvaluationFailure;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.evaluation.AuroraResultHandler;
import com.gregochr.goldenhour.service.evaluation.AuroraResultHandler.AuroraBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.ClaudeStopOutcome;
import com.gregochr.goldenhour.service.evaluation.ResultContext;

import java.time.Instant;
import java.util.Iterator;

/**
 * One AURORA batch's result pass: reads the batch's single response, hands it to the
 * {@link AuroraResultHandler}, and completes or fails the batch and its job run. Mirrors the
 * processor's forecast pass; log lines go through {@link BatchResultProcessor}'s logger.
 */
final class AuroraBatchPass {

    private final BatchResultProcessor owner;
    private final AnthropicClient anthropicClient;
    private final ForecastBatchRepository batchRepository;
    private final JobRunService jobRunService;
    private final AuroraResultHandler auroraResultHandler;
    private final ForecastBatchEntity batch;

    private String rawResponse;
    private AlertLevel level = AlertLevel.QUIET;
    private String modelId;
    private CacheDiagnostics diagnostics = CacheDiagnostics.EMPTY;
    private String customId;
    private TokenUsage tokens = TokenUsage.EMPTY;

    /**
     * Builds the pass for one batch.
     *
     * @param owner               the processor, which owns cost persistence and batch failure
     * @param anthropicClient     the SDK client that streams the batch's results
     * @param batchRepository     repository the completed batch is saved to
     * @param jobRunService       completes the linked job run and logs a rejected response
     * @param auroraResultHandler the aurora batch handler
     * @param batch               the ended aurora batch
     */
    AuroraBatchPass(BatchResultProcessor owner, AnthropicClient anthropicClient,
            ForecastBatchRepository batchRepository, JobRunService jobRunService,
            AuroraResultHandler auroraResultHandler, ForecastBatchEntity batch) {
        this.owner = owner;
        this.anthropicClient = anthropicClient;
        this.batchRepository = batchRepository;
        this.jobRunService = jobRunService;
        this.auroraResultHandler = auroraResultHandler;
        this.batch = batch;
    }

    /** Runs the pass: read the response, hand it to the handler, complete or fail the batch. */
    void run() {
        // Above every early return: the billed-but-rejected path drops its cost row too.
        if (batch.getJobRunId() == null) {
            BatchResultProcessor.LOG.warn("Aurora batch {} has no jobRunId: no api_call_log cost rows "
                    + "will be recorded for it because api_call_log.job_run_id is NOT NULL",
                    batch.getAnthropicBatchId());
        }
        if (!readResponse()) {
            return;
        }
        if (rawResponse == null) {
            owner.markFailed(batch, "Aurora batch returned no text content");
            return;
        }
        AuroraBatchOutcome handlerResult = handOff();
        if (!handlerResult.success()) {
            // The response was billed whatever the handler made of it.
            persistUsage();
            owner.markFailed(batch, handlerResult.failureReason());
            return;
        }
        complete(handlerResult);
    }

    /**
     * Streams the batch's results and inspects the first response.
     *
     * @return true when the batch should carry on to the handler, false when it was failed here
     */
    private boolean readResponse() {
        try (var streamResp = anthropicClient.messages().batches()
                .resultsStreaming(batch.getAnthropicBatchId())) {
            Iterator<MessageBatchIndividualResponse> responses = streamResp.stream().iterator();
            return !responses.hasNext() || inspect(responses.next());
        } catch (Exception e) {
            BatchResultProcessor.LOG.error("Aurora batch: failed to stream results for {}: {}",
                    batch.getAnthropicBatchId(), e.getMessage(), e);
            owner.markFailed(batch, "Failed to stream results: " + e.getMessage());
            return false;
        }
    }

    private boolean inspect(MessageBatchIndividualResponse response) {
        customId = response.customId();
        if (!response.result().isSucceeded()) {
            failErroredRequest(response);
            return false;
        }
        Message message = BatchResultProcessor.extractMessage(response);
        if (message != null && !takeMessage(message)) {
            return false;
        }
        parseAlertLevel();
        return true;
    }

    private void failErroredRequest(MessageBatchIndividualResponse response) {
        String[] detail = BatchResultProcessor.describeFailedResult(response.result());
        BatchResultProcessor.LOG.warn("Aurora batch: request '{}' {} — {}", customId,
                detail[0], detail[1]);
        BatchResultProcessor.LOG.info("Aurora batch: error detail — resultObject={}",
                response.result());
        owner.markFailed(batch, "Aurora batch request " + detail[0] + ": " + detail[1]);
    }

    /**
     * Records the message's text, model, diagnostics and usage, then rejects a refused,
     * cut-short or schema-mismatched answer.
     *
     * @return false when the response was rejected and the batch failed
     */
    private boolean takeMessage(Message message) {
        rawResponse = BatchResultProcessor.extractTextFromMessage(message);
        modelId = message.model().asString();
        diagnostics = CacheDiagnostics.from(message);

        Usage usage = message.usage();
        tokens = TokenUsage.from(usage);
        BatchResultProcessor.LOG.info("Batch token usage [{}]: input={}, output={}, cacheRead={}, "
                + "cacheCreate={}", customId, tokens.inputTokens(), tokens.outputTokens(),
                tokens.cacheReadInputTokens(), tokens.cacheCreationInputTokens());

        // A refused, truncated or schema-mismatched aurora answer was still billed, so its usage is
        // costed on the batch and logged on a failed row before the batch is
        // failed. A truncated array must never reach the parser, for any model.
        Rejection rejection = Rejection.of(ClaudeStopOutcome.of(message.stopReason().orElse(null)));
        if (rejection != null) {
            failRejectedResponse(message, rejection);
            return false;
        }
        return true;
    }

    private void parseAlertLevel() {
        String[] parts = customId.split("-", 3);
        if (parts.length < 2) {
            return;
        }
        try {
            level = AlertLevel.valueOf(parts[1]);
        } catch (IllegalArgumentException e) {
            BatchResultProcessor.LOG.warn(
                    "Aurora batch: unrecognised alert level '{}', defaulting to QUIET", parts[1]);
        }
    }

    private AuroraBatchOutcome handOff() {
        ResultContext context = ResultContext.forBatch(
                batch.getJobRunId(), batch.getAnthropicBatchId(), null);
        EvaluationModel model = BatchResultProcessor.resolveEvaluationModel(modelId);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                customId, rawResponse, tokens, model, diagnostics);
        return auroraResultHandler.processBatchResponse(level, outcome, context);
    }

    private void complete(AuroraBatchOutcome handlerResult) {
        BatchResultProcessor.LOG.info("Aurora batch complete: batchId={}, {} scores written to state cache",
                batch.getAnthropicBatchId(), handlerResult.scoredCount());

        batch.setSucceededCount(handlerResult.scoredCount());
        batch.setErroredCount(0);
        batch.setEndedAt(Instant.now());
        batch.setStatus(BatchStatus.COMPLETED);

        persistUsage();

        batchRepository.save(batch);
        if (batch.getJobRunId() != null) {
            jobRunService.completeBatchRun(batch.getJobRunId(),
                    handlerResult.scoredCount(), 0,
                    BatchResultProcessor.toMicroDollars(batch.getEstimatedCostUsd()));
        }
    }

    private void persistUsage() {
        owner.persistTokenUsage(batch, tokens.inputTokens(), tokens.outputTokens(),
                tokens.cacheReadInputTokens(), tokens.cacheCreationInputTokens(),
                tokens.cacheCreationOneHourTokens(), modelId);
    }

    /**
     * Fails the batch for a single response that was refused, cut off (at max_tokens or by the
     * context window), or did not match the output schema: logs a failed {@code api_call_log} row
     * (error type {@link EvaluationFailure#TYPE_REFUSAL}, {@code truncation_error} or
     * {@link EvaluationFailure#TYPE_REPLY_UNREADABLE}) carrying the response's real usage, costs the
     * batch, and marks it FAILED.
     */
    private void failRejectedResponse(Message message, Rejection rejection) {
        String errorType = rejection.errorType();
        String reason = rejection.reason();
        BatchResultProcessor.LOG.warn("Aurora batch: {} for '{}'", rejection.logText(), customId);
        persistUsage();
        // A null jobRunId skips the row silently here: that drop is announced by the per-batch
        // WARN at the top of run().
        if (batch.getJobRunId() != null) {
            logRejectedRow(message, reason, errorType);
        }
        owner.markFailed(batch, "Aurora batch request failed: " + reason);
    }

    private void logRejectedRow(Message message, String reason, String errorType) {
        try {
            jobRunService.logBatchResult(batch.getJobRunId(), batch.getAnthropicBatchId(),
                    customId, CallOutcome.failed(reason, errorType),
                    ModelUsage.batch(BatchResultProcessor.resolveEvaluationModel(message.model().asString()),
                            TokenUsage.from(message.usage()), CacheDiagnostics.from(message)),
                    TargetEvent.NONE, null);
        } catch (Exception e) {
            BatchResultProcessor.LOG.warn("Aurora batch: failed to persist api_call_log for customId={}: {}",
                    customId, e.getMessage());
        }
    }

    /** How each rejected stop reason is logged and stored. */
    private record Rejection(String errorType, String reason, String logText) {

        /** The rejection for an outcome, or null when the reply goes on to the parser. */
        private static Rejection of(ClaudeStopOutcome outcome) {
            return switch (outcome) {
                case REFUSAL -> new Rejection(EvaluationFailure.TYPE_REFUSAL,
                        "Claude refused to interpret the aurora conditions (stop_reason=refusal)",
                        "Claude refused");
                case SCHEMA_ENFORCEMENT_FAILED -> new Rejection(EvaluationFailure.TYPE_REPLY_UNREADABLE,
                        "Claude's aurora response did not match the requested output schema "
                                + "(stop_reason=schema_enforcement_failed)",
                        "schema enforcement failed");
                case MAX_TOKENS -> new Rejection("truncation_error",
                        "Claude's aurora response was truncated at the max_tokens limit "
                                + "(stop_reason=max_tokens)",
                        "response truncated");
                case CONTEXT_WINDOW_EXCEEDED -> new Rejection("truncation_error",
                        "Claude's aurora response was cut short by the context window limit "
                                + "(stop_reason=model_context_window_exceeded)",
                        "response cut short by the context window");
                case OTHER -> null;
            };
        }
    }
}
