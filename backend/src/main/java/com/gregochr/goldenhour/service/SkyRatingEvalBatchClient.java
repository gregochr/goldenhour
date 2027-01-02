package com.gregochr.goldenhour.service;

import com.anthropic.client.AnthropicClient;
import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.batches.BatchCreateParams;
import com.anthropic.models.messages.batches.MessageBatch;
import com.anthropic.models.messages.batches.MessageBatchIndividualResponse;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.batch.AnthropicBatchClient;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.ClaudeStopOutcome;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;

/**
 * Thin, testable wrapper over the three Anthropic Batch API calls the sky-rating eval needs:
 * submit, check completion, and collect results. It exists so {@link SkyRatingEvalBatchService}
 * can orchestrate against plain records ({@link ClaudeBatchOutcome}) and a boolean, mocking this
 * seam rather than the deep SDK batch types.
 *
 * <p>Deliberately lighter than the forecast pipeline's {@code BatchSubmissionService} /
 * {@code BatchPollingService} / {@code BatchResultProcessor}: those are coupled to
 * {@code ForecastBatchEntity} persistence, dispositions, and pipeline runs. The eval is a small,
 * self-contained weekly job (fixtures × runs × models = a few hundred requests). Like the forecast
 * poller, its batch id is persisted on the run and reconciled by a scheduled job (see
 * {@link SkyRatingEvalBatchService}), so the completion check here is a single non-blocking call.
 *
 * <p>Batch creation itself goes through {@link AnthropicBatchClient} — the same retry-with-
 * duplicate-adoption guard the forecast pipeline uses — rather than calling the raw SDK directly,
 * so this weekly job is no less resilient to a transient Anthropic 5xx than the production path.
 */
@Service
public class SkyRatingEvalBatchClient {

    private static final Logger LOG = LoggerFactory.getLogger(SkyRatingEvalBatchClient.class);

    private final AnthropicClient anthropicClient;
    private final AnthropicBatchClient anthropicBatchClient;

    /**
     * Constructs the client.
     *
     * @param anthropicClient      the raw Anthropic SDK client, still used for retrieve/results
     * @param anthropicBatchClient retry-hardened batch creation call
     */
    public SkyRatingEvalBatchClient(AnthropicClient anthropicClient,
            AnthropicBatchClient anthropicBatchClient) {
        this.anthropicClient = anthropicClient;
        this.anthropicBatchClient = anthropicBatchClient;
    }

    /**
     * Submits the requests as a single Anthropic message batch.
     *
     * @param requests the batch requests (must be non-empty)
     * @return the Anthropic batch id
     */
    public String submit(List<BatchCreateParams.Request> requests) {
        MessageBatch batch = anthropicBatchClient.createBatch(
                BatchCreateParams.builder().requests(requests).build());
        LOG.info("Sky-rating eval batch submitted: batchId={}, {} request(s), expires={}",
                batch.id(), requests.size(), batch.expiresAt());
        return batch.id();
    }

    /**
     * Checks — in a single, non-blocking status call — whether the batch has finished processing.
     *
     * <p>Anthropic always drives a batch to {@code ENDED} once processing finishes (even if every
     * request errored), so this one terminal state is sufficient to decide the batch is ready to
     * collect. The scheduled reconciler ({@code SkyRatingEvalBatchService}) calls this once per tick
     * instead of blocking a thread on an await loop, so a restart cannot lose an in-flight batch.
     *
     * @param batchId the Anthropic batch id
     * @return {@code true} if the batch's processing status is {@code ENDED}
     */
    public boolean isEnded(String batchId) {
        MessageBatch.ProcessingStatus status =
                anthropicClient.messages().batches().retrieve(batchId).processingStatus();
        LOG.debug("Sky-rating eval batch {} processing status {}", batchId, status);
        return status.equals(MessageBatch.ProcessingStatus.ENDED);
    }

    /**
     * Streams the batch's individual responses and drains each into a {@link ClaudeBatchOutcome}.
     *
     * @param batchId the Anthropic batch id (must have ended)
     * @return one outcome per response, in stream order
     */
    public List<ClaudeBatchOutcome> collectResults(String batchId) {
        List<ClaudeBatchOutcome> outcomes = new ArrayList<>();
        try (var streamResp = anthropicClient.messages().batches().resultsStreaming(batchId)) {
            for (MessageBatchIndividualResponse response : (Iterable<MessageBatchIndividualResponse>)
                    streamResp.stream()::iterator) {
                outcomes.add(toOutcome(response));
            }
        }
        return outcomes;
    }

    private static ClaudeBatchOutcome toOutcome(MessageBatchIndividualResponse response) {
        String customId = response.customId();
        if (!response.result().isSucceeded()) {
            return ClaudeBatchOutcome.failure(customId, "ERRORED", "batch_error",
                    "request did not succeed");
        }
        Message message = response.result().succeeded()
                .map(succeeded -> succeeded.message())
                .orElse(null);
        if (message == null) {
            return ClaudeBatchOutcome.failure(customId, "NO_MESSAGE", "extraction_error",
                    "succeeded but no message");
        }
        // Same stop-reason rules as BatchResultProcessor: a refusal must not read as NO_TEXT, and
        // a truncated reply with partial text must not be scored as a success.
        // Every outcome below this point comes from a response Anthropic billed (a "succeeded"
        // batch result), so each carries its usage; errored/expired/canceled results above were
        // never billed and carry none.
        TokenUsage billed = TokenUsage.from(message.usage());
        ClaudeBatchOutcome rejected = switch (ClaudeStopOutcome.of(message.stopReason().orElse(null))) {
            case REFUSAL -> ClaudeBatchOutcome.failure(customId, "REFUSAL", EvaluationFailure.TYPE_REFUSAL,
                    "Claude refused to evaluate this fixture (stop_reason=refusal)", billed);
            case SCHEMA_ENFORCEMENT_FAILED -> ClaudeBatchOutcome.failure(customId, "SCHEMA_ENFORCEMENT_FAILED",
                    EvaluationFailure.TYPE_REPLY_UNREADABLE,
                    "Claude's response did not match the requested output schema "
                            + "(stop_reason=schema_enforcement_failed)", billed);
            case MAX_TOKENS -> ClaudeBatchOutcome.failure(customId, "MAX_TOKENS", "truncation_error",
                    "Claude's response was truncated at the max_tokens limit "
                            + "(stop_reason=max_tokens)", billed);
            case CONTEXT_WINDOW_EXCEEDED -> ClaudeBatchOutcome.failure(customId, "CONTEXT_WINDOW_EXCEEDED",
                    "truncation_error",
                    "Claude's response was cut short by the context window limit "
                            + "(stop_reason=model_context_window_exceeded)", billed);
            case OTHER -> null;
        };
        if (rejected != null) {
            return rejected;
        }
        String text = message.content().stream()
                .filter(ContentBlock::isText)
                .map(ContentBlock::asText)
                .map(TextBlock::text)
                .findFirst()
                .orElse(null);
        if (text == null) {
            return ClaudeBatchOutcome.failure(customId, "NO_TEXT", "extraction_error",
                    "no text content blocks", billed);
        }
        return ClaudeBatchOutcome.success(customId, text, billed, null);
    }
}
