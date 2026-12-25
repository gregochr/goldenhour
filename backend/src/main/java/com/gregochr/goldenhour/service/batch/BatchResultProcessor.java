package com.gregochr.goldenhour.service.batch;

import com.anthropic.client.AnthropicClient;
import com.anthropic.models.ErrorObject;
import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.batches.MessageBatchIndividualResponse;
import com.anthropic.models.messages.batches.MessageBatchResult;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.CostCalculator;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.ServedBriefingEpoch;
import com.gregochr.goldenhour.service.evaluation.AuroraResultHandler;
import com.gregochr.goldenhour.service.evaluation.EvaluationAbandonmentService;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.util.List;

/**
 * Fetches completed Anthropic Batch API results and dispatches them through the per-task-type
 * {@link ForecastResultHandler} / {@link AuroraResultHandler}.
 *
 * <p>This class and its package helpers own only the outer loop (streaming individual responses,
 * error counting, token aggregation, batch entity status updates); a forecast batch's loop is
 * {@code ForecastBatchPass}, with {@code BatchResultRouter} placing each response. All per-response
 * parsing, rating validation, cache writes, and {@code api_call_log} bookkeeping live inside the handlers,
 * which are also reachable from {@code EvaluationService.evaluateNow} so the sync and batch
 * paths produce byte-identical observability.
 *
 * <p>Called by {@link BatchPollingService} once a batch transitions to {@code ENDED}.
 */
@Service
public class BatchResultProcessor {

    static final Logger LOG = LoggerFactory.getLogger(BatchResultProcessor.class);

    private final AnthropicClient anthropicClient;
    private final ForecastBatchRepository batchRepository;
    private final JobRunService jobRunService;
    private final CostCalculator costCalculator;
    private final AuroraResultHandler auroraResultHandler;
    private final PipelineRunRepository pipelineRunRepository;
    private final ServedBriefingEpoch servedEpoch;
    private final ForecastBatchPass.Deps forecastDeps;

    /**
     * Constructs the batch result processor.
     *
     * @param anthropicClient        raw SDK client for downloading batch results
     * @param batchRepository        repository for updating batch status
     * @param locationRepository     for {@code locationId → LocationEntity} resolution
     * @param jobRunService          service for completing the linked job run record and
     *                               recording inline failures (malformed id, missing
     *                               location) where no handler can act
     * @param costCalculator         calculates token-based costs for batch results
     * @param forecastResultHandler  per-response forecast result handler
     * @param auroraResultHandler    aurora batch handler
     * @param evaluationAbandonmentService R7(a) event-driven sweep: stamps ABANDONED every
     *                               still-PENDING {@code forecast_evaluation} row this
     *                               forecast batch's requests never scored
     * @param pipelineRunRepository  round 12: resolves a forecast batch's orchestrated cycle's own
     *                               {@code triggerTime} — the submission instant stamped onto
     *                               every result this batch produces, shared identically by every
     *                               batch (including a retry) the same cycle submits. See {@link
     *                               #resolveSubmissionInstant}
     * @param servedEpoch            bumped once a result batch has been processed, whichever way it ended
     */
    public BatchResultProcessor(AnthropicClient anthropicClient,
            ForecastBatchRepository batchRepository,
            LocationRepository locationRepository,
            JobRunService jobRunService,
            CostCalculator costCalculator,
            ForecastResultHandler forecastResultHandler,
            AuroraResultHandler auroraResultHandler,
            EvaluationAbandonmentService evaluationAbandonmentService,
            PipelineRunRepository pipelineRunRepository,
            ServedBriefingEpoch servedEpoch) {
        this.servedEpoch = servedEpoch;
        this.anthropicClient = anthropicClient;
        this.batchRepository = batchRepository;
        this.jobRunService = jobRunService;
        this.costCalculator = costCalculator;
        this.auroraResultHandler = auroraResultHandler;
        this.pipelineRunRepository = pipelineRunRepository;
        this.forecastDeps = new ForecastBatchPass.Deps(anthropicClient,
                new BatchResultRouter(jobRunService, locationRepository), forecastResultHandler,
                batchRepository, jobRunService, evaluationAbandonmentService);
    }

    /**
     * Downloads and processes results for an ended batch.
     *
     * <p>Updates the batch entity to {@code COMPLETED} or {@code FAILED} depending on
     * whether any results were successfully processed.
     *
     * @param batch the ended batch entity to process
     */
    public void processResults(ForecastBatchEntity batch) {
        LOG.info("Processing batch results: batchId={}, type={}", batch.getAnthropicBatchId(),
                batch.getBatchType());

        try {
            if (batch.getBatchType() == BatchType.FORECAST) {
                processForecastBatch(batch);
            } else if (batch.getBatchType() == BatchType.AURORA) {
                processAuroraBatch(batch);
            } else {
                LOG.warn("Unknown batch type: {}", batch.getBatchType());
                markFailed(batch, "Unknown batch type: " + batch.getBatchType());
            }
        } finally {
            // The end of every result batch (also a failed or partial one: results flushed before
            // a failure are already written): the memoised served briefing re-reads the ratings.
            servedEpoch.bump();
        }
    }

    /**
     * Processes a completed FORECAST batch.
     *
     * <p>Streams individual responses, dispatches each through
     * {@link ForecastResultHandler#parseBatchResponse}, groups successful results by
     * {@code "regionName|date|targetType"}, and flushes each group to
     * {@link ForecastResultHandler#mergeCacheKey} after the loop.
     */
    private void processForecastBatch(ForecastBatchEntity batch) {
        new ForecastBatchPass(this, forecastDeps, batch).run();
    }

    /**
     * Processes a completed AURORA batch via {@link AuroraResultHandler}.
     */
    private void processAuroraBatch(ForecastBatchEntity batch) {
        new AuroraBatchPass(this, anthropicClient, batchRepository, jobRunService,
                auroraResultHandler, batch).run();
    }

    /**
     * Resolves the submission instant to stamp onto every {@link BriefingEvaluationResult} this
     * batch produces (round 12) — {@code BriefingEvaluationResult#submittedAt}'s own javadoc has
     * the full rule this backs; here only how the instant is FOUND.
     *
     * <p>For a batch belonging to an orchestrated cycle, that is the cycle's own {@code
     * PipelineRunEntity#getTriggerTime()} — set once, at cycle start, and never updated — rather
     * than this batch's own {@link ForecastBatchEntity#getSubmittedAt()}. The two differ in
     * practice: {@code submitBuckets} submits the near/far, coastal/inland, bluebell and woodland
     * lanes as up to six SEPARATE Anthropic batch-create calls, each stamping its own {@code
     * submittedAt} at its own {@code Instant.now()}, seconds or more apart — so an OPEN_FELL
     * candidate's sky and bluebell batches would almost never carry an equal {@code submittedAt}
     * even though both belong to the same cycle. Reading the shared pipeline-run instant instead
     * makes every batch of one cycle — including a {@code is_retry} batch, which carries the SAME
     * {@code pipelineRunId} as the precursor it retries — agree on ONE instant by construction, so
     * {@code BriefingEvaluationService.recombineBluebell}'s same-cycle test can be a plain equality
     * check rather than a tolerance window.
     *
     * <p>Falls back to the batch's own {@code submittedAt} when {@code pipelineRunId} is null (an
     * ad-hoc submission outside any cycle — a region-filtered admin batch, JFDI, force-submit) or
     * when the pipeline run row is somehow missing (defensive; should not happen in practice, since
     * the row is created before any batch that references it).
     *
     * @param batch the ended batch being processed
     * @return the submission instant to stamp on this batch's results
     */
    Instant resolveSubmissionInstant(ForecastBatchEntity batch) {
        Long pipelineRunId = batch.getPipelineRunId();
        if (pipelineRunId == null) {
            return batch.getSubmittedAt();
        }
        return pipelineRunRepository.findById(pipelineRunId)
                .map(PipelineRunEntity::getTriggerTime)
                .orElse(batch.getSubmittedAt());
    }

    /**
     * Extracts the {@link Message} from a succeeded batch individual response.
     */
    static Message extractMessage(MessageBatchIndividualResponse response) {
        return response.result().succeeded()
                .map(succeeded -> succeeded.message())
                .orElse(null);
    }

    /**
     * Extracts the text content from a {@link Message}.
     */
    static String extractTextFromMessage(Message message) {
        return message.content().stream()
                .filter(ContentBlock::isText)
                .map(ContentBlock::asText)
                .map(TextBlock::text)
                .findFirst()
                .orElse(null);
    }

    /**
     * Persists token usage totals and estimated cost on the batch entity.
     */
    void persistTokenUsage(ForecastBatchEntity batch, long totalInput, long totalOutput,
            long totalCacheRead, long totalCacheCreate, long totalCacheCreate1h, String modelId) {
        if (totalInput == 0 && totalOutput == 0) {
            return;
        }

        batch.setTotalInputTokens(totalInput);
        batch.setTotalOutputTokens(totalOutput);
        batch.setTotalCacheReadTokens(totalCacheRead);
        batch.setTotalCacheCreationTokens(totalCacheCreate);

        EvaluationModel evalModel = resolveEvaluationModel(modelId, batch.requestedModels());
        TokenUsage tokenUsage = new TokenUsage(totalInput, totalOutput, totalCacheCreate,
                totalCacheRead, totalCacheCreate1h);
        long costMicroDollars = costCalculator.calculateCostMicroDollars(evalModel, tokenUsage, true);
        BigDecimal costUsd = BigDecimal.valueOf(costMicroDollars)
                .divide(BigDecimal.valueOf(1_000_000), 6, RoundingMode.HALF_UP);
        batch.setEstimatedCostUsd(costUsd);

        LOG.info("Batch cost summary [{}]: model={}, input={}k, output={}k, cacheRead={}k, "
                + "cacheCreate={}k, estimated cost=${} USD",
                batch.getAnthropicBatchId(), modelId != null ? modelId : "unknown",
                totalInput / 1000, totalOutput / 1000, totalCacheRead / 1000,
                totalCacheCreate / 1000, costUsd.toPlainString());
    }

    /**
     * Resolves a response's model id against the models its batch recorded asking for, so that
     * constants sharing an id ({@code HAIKU_55} and {@code HAIKU_55_T}) are told apart. Where exactly
     * one recorded model has the id, that is the answer; where none does (or none is recorded) it is
     * {@link #resolveEvaluationModel(String)}'s; where several do, the id cannot separate them, so it
     * is that answer too, with a warning.
     *
     * @param modelId     the response's model id, or null
     * @param batchModels the models the batch asked for; empty when not recorded
     * @return the model to record
     */
    static EvaluationModel resolveEvaluationModel(String modelId, List<EvaluationModel> batchModels) {
        if (modelId != null) {
            List<EvaluationModel> matches = batchModels.stream()
                    .filter(m -> m.getModelId() != null && modelId.contains(m.getModelId()))
                    .distinct()
                    .toList();
            if (matches.size() == 1) {
                return matches.get(0);
            }
            if (matches.size() > 1) {
                EvaluationModel fallback = resolveEvaluationModel(modelId);
                LOG.warn("Batch asked for {} which share model id {}: recording {}",
                        matches, modelId, fallback);
                return fallback;
            }
        }
        return resolveEvaluationModel(modelId);
    }

    /**
     * Resolves an Anthropic model ID string to an {@link EvaluationModel} enum value.
     */
    static EvaluationModel resolveEvaluationModel(String modelId) {
        if (modelId == null) {
            return EvaluationModel.SONNET;
        }
        for (EvaluationModel em : EvaluationModel.values()) {
            if (em.getModelId() != null && modelId.contains(em.getModelId())) {
                return em;
            }
        }
        if (modelId.contains("haiku")) {
            return EvaluationModel.HAIKU;
        } else if (modelId.contains("opus")) {
            return EvaluationModel.OPUS;
        } else if (modelId.contains("sonnet")) {
            return EvaluationModel.SONNET;
        }
        LOG.warn("Unknown model for pricing: {} — using Sonnet rates", modelId);
        return EvaluationModel.SONNET;
    }

    /**
     * Describes a non-succeeded batch result as a two-element array: [type, detail].
     *
     * <p>For errored results, drills into the {@link ErrorObject} to extract the specific
     * error type (e.g. "overloaded_error") and message. For expired/canceled results,
     * returns a descriptive status string.
     *
     * @param result the non-succeeded batch result
     * @return {@code [statusType, detailMessage]}
     */
    static String[] describeFailedResult(MessageBatchResult result) {
        if (result.isErrored()) {
            var errResult = result.asErrored();
            ErrorObject err = errResult.error().error();
            return new String[]{resolveErrorType(err), resolveErrorMessage(err)};
        }
        if (result.isExpired()) {
            return new String[]{"expired", "request expired before processing"};
        }
        if (result.isCanceled()) {
            return new String[]{"canceled", "request was canceled"};
        }
        return new String[]{"unknown", result.toString()};
    }

    /**
     * Resolves the Anthropic error type string from an {@link ErrorObject}.
     */
    static String resolveErrorType(ErrorObject err) {
        return AnthropicErrorKinds.type(err);
    }

    /**
     * Extracts the error message from an {@link ErrorObject}.
     */
    static String resolveErrorMessage(ErrorObject err) {
        return AnthropicErrorKinds.message(err);
    }

    /**
     * Converts a USD cost (as {@link BigDecimal}) to micro-dollars.
     *
     * @param costUsd the cost in USD, or null
     * @return cost in micro-dollars, or 0 if null
     */
    static long toMicroDollars(BigDecimal costUsd) {
        if (costUsd == null) {
            return 0L;
        }
        return costUsd.multiply(BigDecimal.valueOf(1_000_000)).longValue();
    }

    void markFailed(ForecastBatchEntity batch, String reason) {
        batch.setStatus(BatchStatus.FAILED);
        batch.setErrorMessage(reason);
        batch.setEndedAt(Instant.now());
        batchRepository.save(batch);
        if (batch.getJobRunId() != null) {
            int succeeded = batch.getSucceededCount() != null ? batch.getSucceededCount() : 0;
            // Complete with the cost the batch accrued (set by persistTokenUsage when a billed
            // response preceded the failure; 0 when nothing was billed).
            jobRunService.completeBatchRun(batch.getJobRunId(), succeeded,
                    batch.getRequestCount() - succeeded,
                    toMicroDollars(batch.getEstimatedCostUsd()));
        }
    }
}
