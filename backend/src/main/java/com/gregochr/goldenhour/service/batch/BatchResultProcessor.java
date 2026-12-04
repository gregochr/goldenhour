package com.gregochr.goldenhour.service.batch;

import com.anthropic.client.AnthropicClient;
import com.anthropic.models.ErrorObject;
import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.StopReason;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.Usage;
import com.anthropic.models.messages.batches.MessageBatchIndividualResponse;
import com.anthropic.models.messages.batches.MessageBatchResult;
import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.service.EvaluationFailure;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.CostCalculator;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.ServedBriefingEpoch;
import com.gregochr.goldenhour.service.evaluation.AuroraResultHandler;
import com.gregochr.goldenhour.service.evaluation.AuroraResultHandler.AuroraBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.CustomIdFactory;
import com.gregochr.goldenhour.service.evaluation.EvaluationAbandonmentService;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler.BatchSuccess;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler.ForecastIdentity;
import com.gregochr.goldenhour.service.evaluation.ParsedCustomId;
import com.gregochr.goldenhour.service.evaluation.ResultContext;
import com.gregochr.goldenhour.entity.TargetType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

/**
 * Fetches completed Anthropic Batch API results and dispatches them through the per-task-type
 * {@link ForecastResultHandler} / {@link AuroraResultHandler}.
 *
 * <p>This class owns only the outer loop (streaming individual responses, error counting,
 * token aggregation, batch entity status updates). All per-response parsing, rating
 * validation, cache writes, and {@code api_call_log} bookkeeping live inside the handlers,
 * which are also reachable from {@code EvaluationService.evaluateNow} so the sync and batch
 * paths produce byte-identical observability.
 *
 * <p>Called by {@link BatchPollingService} once a batch transitions to {@code ENDED}.
 */
@Service
public class BatchResultProcessor {

    private static final Logger LOG = LoggerFactory.getLogger(BatchResultProcessor.class);

    private final AnthropicClient anthropicClient;
    private final ForecastBatchRepository batchRepository;
    private final LocationRepository locationRepository;
    private final JobRunService jobRunService;
    private final CostCalculator costCalculator;
    private final ForecastResultHandler forecastResultHandler;
    private final AuroraResultHandler auroraResultHandler;
    private final EvaluationAbandonmentService evaluationAbandonmentService;
    private final PipelineRunRepository pipelineRunRepository;
    private final ServedBriefingEpoch servedEpoch;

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
        this.locationRepository = locationRepository;
        this.jobRunService = jobRunService;
        this.costCalculator = costCalculator;
        this.forecastResultHandler = forecastResultHandler;
        this.auroraResultHandler = auroraResultHandler;
        this.evaluationAbandonmentService = evaluationAbandonmentService;
        this.pipelineRunRepository = pipelineRunRepository;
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
        new ForecastBatchPass(batch).run();
    }

    /** One FORECAST batch's result pass: the three sinks, the tallies and the per-response handling. */
    private final class ForecastBatchPass {
        private final ForecastBatchEntity batch;
        private final ResultContext context;
        private final Map<String, List<BriefingEvaluationResult>> byKey = new HashMap<>();
        // Bluebell responses (bb- custom ids) are kept separate and always MERGED into the
        // region cache entry, never replaced — a bluebell mini-batch carries only the bluebell
        // sites of a region, so a replace would wipe that region's sky locations.
        private final Map<String, List<BriefingEvaluationResult>> bluebellByKey = new HashMap<>();
        // The recombination decision (average onto a prior sky entry, or stand alone) must key on
        // the location's ACTUAL exposure, not on the shape of whatever is sitting in the cache —
        // BriefingEvaluationResult carries no exposure field, so it is captured here, at the one
        // point in the pipeline where the LocationEntity is still in hand, and carried alongside
        // bluebellByKey rather than being re-derived (or guessed) downstream.
        private final Map<String, BluebellExposure> bluebellExposureByLocation = new HashMap<>();
        private final Map<String, List<BriefingEvaluationResult>> woodlandByKey = new HashMap<>();
        private final UsageTotals totals = new UsageTotals();
        private final Map<String, Integer> errorTypeCounts = new HashMap<>();
        private boolean firstError = true;
        private int succeeded;
        private int errored;
        private Map<Long, LocationEntity> locationsById;

        /**
         * Builds the pass's result context for the batch, warning when it has no job run.
         *
         * @param batch the ended forecast batch
         */
        ForecastBatchPass(ForecastBatchEntity batch) {
            this.batch = batch;
            this.context = ResultContext.forBatch(
                    batch.getJobRunId(), batch.getAnthropicBatchId(),
                    batch.getPipelineRunId(), resolveSubmissionInstant(batch), null);
            if (batch.getJobRunId() == null) {
                LOG.warn("Forecast batch {} has no jobRunId: no api_call_log cost rows will be recorded "
                        + "for it because api_call_log.job_run_id is NOT NULL", batch.getAnthropicBatchId());
            }
        }

        /** Streams every response through {@link #handle}, then flushes and completes, or fails the batch. */
        void run() {
            try (var streamResp = anthropicClient.messages().batches()
                    .resultsStreaming(batch.getAnthropicBatchId())) {
                // Results are streamed and iterated once, so their location ids cannot be collected
                // first: one findAll() (a few hundred rows) replaces a findById per result.
                locationsById = new HashMap<>();
                for (LocationEntity loaded : locationRepository.findAll()) {
                    locationsById.put(loaded.getId(), loaded);
                }
                for (MessageBatchIndividualResponse response : (Iterable<MessageBatchIndividualResponse>)
                        streamResp.stream()::iterator) {
                    handle(response);
                }
            } catch (Exception e) {
                failStream(e);
                return;
            }

            logErrorSummary();

            // A retry batch carries only the locations that failed in its precursor(s);
            // its results MERGE into the existing region entries (preserving the
            // originally-successful locations) rather than replacing them. A normal
            // batch holds the whole region and replaces. Parsing, api_call_log, token
            // accounting and status are identical for both — only the terminal cache
            // write differs, keyed on the batch's retry flag.
            // ALWAYS merge, never replace — including for a first-attempt batch.
            //
            // The cache key is per REGION (region|date|event) but buckets are per BATCH, and a single
            // region's slots routinely land in more than one batch: coastal and inland are split
            // per-location (isCoastal is a per-slot tide test), and bluebell and woodland are their own
            // buckets. writeFromBatch rebuilds the entry from ONLY the incoming batch's results and
            // replaces both the cache and cached_evaluation.results_json wholesale, so whichever batch
            // finished second silently deleted the first's locations from the region.
            //
            // That was already live before the woodland lane existed: three production regions mix
            // coastal and inland locations (Northumberland 33/43, The North Yorkshire Coast 16/9,
            // Tyne and Wear 2/9), so one of the two halves was being discarded on every cycle. The
            // woodland bucket would simply have been its most visible victim, being the ONLY output a
            // canopy site produces.
            //
            // Merging costs a stale location lingering in a region entry until that key ages out;
            // replacing costs a paid-for evaluation. The retry path has merged for exactly this reason
            // since it was written.
            flushAccumulated(byKey, bluebellByKey, bluebellExposureByLocation, woodlandByKey);

            complete();
        }

        /**
         * Handles one streamed response: failure rows, usage, stop-reason rejection, custom-id
         * routing, location lookup, then the parse into the lane's sink.
         *
         * @param response the individual batch response
         */
        private void handle(MessageBatchIndividualResponse response) {
            String customId = response.customId();

            if (!response.result().isSucceeded()) {
                recordFailedResult(customId, response);
                return;
            }

            Message message = extractMessage(response);
            if (message == null) {
                LOG.warn("Forecast batch: no message for '{}'", customId);
                errored++;
                inlineFailureLog(context, customId,
                        "extraction_error", "succeeded but no message", null, null);
                return;
            }

            TokenUsage tokens = totals.add(customId, message.usage(), message.model().asString());
            EvaluationModel responseModel = resolveEvaluationModel(message.model().asString());
            TokenUsage responseUsage = TokenUsage.from(message.usage());

            if (rejectedStopReason(customId, message, responseModel, responseUsage)) {
                return;
            }

            String text = extractTextFromMessage(message);
            if (text == null) {
                LOG.warn("Forecast batch: no text content for '{}'", customId);
                errored++;
                inlineFailureLog(context, customId,
                        "extraction_error", "no text content blocks", null, null);
                return;
            }

            ParsedCustomId parsed = parseCustomId(customId);
            if (parsed == null) {
                return;
            }

            Routing routing = route(parsed, customId);
            if (routing == null) {
                return;
            }

            LocationEntity location = locationOf(routing.identity(), customId);
            if (location == null) {
                return;
            }

            EvaluationModel model = resolveEvaluationModel(message.model().asString());
            ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                    customId, text, tokens, model, CacheDiagnostics.from(message));
            parseAndSink(routing, location, outcome);
        }

        /**
         * Records a request whose batch result was not a success: logs it, tallies its error type
         * and writes its failure row.
         *
         * @param customId the request's custom id
         * @param response the failed response
         */
        private void recordFailedResult(String customId, MessageBatchIndividualResponse response) {
            String[] detail;
            try {
                detail = describeFailedResult(response.result());
            } catch (Exception ex) {
                detail = new String[]{"unknown", "failed to extract error: "
                        + ex.getMessage()};
            }
            LOG.warn("Forecast batch: request '{}' {} — {}", customId,
                    detail[0], detail[1]);
            if (firstError) {
                LOG.info("Forecast batch: first error sample — customId={}, "
                        + "resultObject={}", customId, response.result());
                firstError = false;
            }
            errorTypeCounts.merge(detail[0], 1, Integer::sum);
            errored++;
            inlineFailureLog(context, customId, detail[0], detail[1], null, null);
        }

        /**
         * Fails a response whose stop reason is {@code max_tokens} or {@code refusal}.
         *
         * @param customId      the request's custom id
         * @param message       the response message
         * @param responseModel the model the response ran on
         * @param responseUsage the response's token usage
         * @return true when the response was rejected and its failure row written
         */
        private boolean rejectedStopReason(String customId, Message message,
                EvaluationModel responseModel, TokenUsage responseUsage) {
            // Reject a max_tokens truncation as a failure, not a partial success. The
            // parser's regex-salvage fallback can reconstruct a valid-looking evaluation
            // from a truncated prefix (rating, potentials, closed summary) when the cut
            // lands before optional fields — so without this check a truncated response
            // is persisted as a complete forecast. Checked before text is even extracted:
            // content is irrelevant once Anthropic itself reports the cut. Counted as
            // errored so the RETRY_FAILED phase (selecting from failed api_call_log rows)
            // picks it back up.
            if (StopReason.MAX_TOKENS.equals(message.stopReason().orElse(null))) {
                LOG.warn("Forecast batch: response truncated at max_tokens for '{}'", customId);
                errored++;
                inlineFailureLog(context, customId,
                        "truncation_error",
                        "Claude's response was truncated at the max_tokens limit "
                                + "(stop_reason=max_tokens)", null, null,
                        responseModel, responseUsage, CacheDiagnostics.from(message));
                return true;
            }

            // A refusal arrives as a succeeded batch result (stop_reason=refusal), so it
            // is failed here under its own recognisable error type instead of reaching
            // the parser as an empty or partial reply.
            if (StopReason.REFUSAL.equals(message.stopReason().orElse(null))) {
                LOG.warn("Forecast batch: Claude refused '{}'", customId);
                errored++;
                inlineFailureLog(context, customId,
                        EvaluationFailure.TYPE_REFUSAL,
                        "Claude refused to evaluate this forecast (stop_reason=refusal)",
                        null, null, responseModel, responseUsage, CacheDiagnostics.from(message));
                return true;
            }
            return false;
        }

        /**
         * Parses a custom id, failing the response when it is malformed.
         *
         * @param customId the request's custom id
         * @return the parsed id, or null after logging and erroring a malformed one
         */
        private ParsedCustomId parseCustomId(String customId) {
            try {
                return CustomIdFactory.parse(customId);
            } catch (IllegalArgumentException e) {
                LOG.warn("Forecast batch: malformed customId '{}', skipping", customId);
                errored++;
                inlineFailureLog(context, customId,
                        EvaluationFailure.TYPE_PARSE_ERROR, "malformed customId", null, null);
                return null;
            }
        }

        /**
         * Routes a parsed custom id to its forecast identity and lane.
         *
         * @param parsed   the parsed custom id
         * @param customId the request's custom id
         * @return the routing, or null after logging and erroring an aurora id in a forecast batch
         */
        private Routing route(ParsedCustomId parsed, String customId) {
            ForecastIdentity identity;
            boolean isBluebell = false;
            boolean isWoodland = false;
            switch (parsed) {
                case ParsedCustomId.Forecast f ->
                    identity = new ForecastIdentity(
                            f.locationId(), f.date(), f.targetType(), f.evalRowId(),
                            f.forced());
                case ParsedCustomId.Bluebell b -> {
                    identity = new ForecastIdentity(
                            b.locationId(), b.date(), b.targetType(), null, b.forced());
                    isBluebell = true;
                }
                case ParsedCustomId.Woodland w -> {
                    identity = new ForecastIdentity(
                            w.locationId(), w.date(), w.targetType(), null, w.forced());
                    isWoodland = true;
                }
                case ParsedCustomId.Jfdi j ->
                    identity = new ForecastIdentity(
                            j.locationId(), j.date(), j.targetType(), null);
                case ParsedCustomId.ForceSubmit fs -> {
                    identity = new ForecastIdentity(
                            fs.locationId(), fs.date(), fs.targetType(), null);
                    LOG.info("Batch result: processing force-submit result for "
                            + "locationId={} date={} event={}",
                            fs.locationId(), fs.date(), fs.targetType());
                }
                case ParsedCustomId.Aurora ignored -> {
                    LOG.warn("Forecast batch: aurora customId '{}' in forecast batch, "
                            + "skipping", customId);
                    errored++;
                    inlineFailureLog(context, customId,
                            EvaluationFailure.TYPE_PARSE_ERROR, "aurora customId in forecast batch",
                            null, null);
                    return null;
                }
                default -> throw new IllegalStateException(
                        "Unhandled parsed custom id: " + parsed);
            }
            return new Routing(identity, isBluebell, isWoodland);
        }

        /**
         * Looks up the identity's location, failing the response when it is unknown.
         *
         * @param identity the routed forecast identity
         * @param customId the request's custom id
         * @return the location, or null after logging and erroring a missing one
         */
        private LocationEntity locationOf(ForecastIdentity identity, String customId) {
            LocationEntity location = locationsById.get(identity.locationId());
            if (location == null) {
                LOG.warn("Forecast batch: location {} not found for customId '{}', skipping",
                        identity.locationId(), customId);
                errored++;
                inlineFailureLog(context, customId,
                        "lookup_error",
                        "location " + identity.locationId() + " not found",
                        identity.date(), identity.targetType());
            }
            return location;
        }

        /**
         * Parses the outcome through the routed lane's handler and files a success under its sink.
         *
         * @param routing  the routed identity and lane
         * @param location the response's location
         * @param outcome  the Claude outcome to parse
         */
        private void parseAndSink(Routing routing, LocationEntity location, ClaudeBatchOutcome outcome) {
            ForecastIdentity identity = routing.identity();
            boolean isBluebell = routing.bluebell();
            boolean isWoodland = routing.woodland();
            Optional<BatchSuccess> success;
            if (isBluebell) {
                success = forecastResultHandler.parseBluebellBatchResponse(
                        location, identity, outcome, context);
            } else if (isWoodland) {
                success = forecastResultHandler.parseWoodlandBatchResponse(
                        location, identity, outcome, context);
            } else {
                success = forecastResultHandler.parseBatchResponse(
                        location, identity, outcome, context);
            }
            if (success.isPresent()) {
                BatchSuccess hit = success.get();
                Map<String, List<BriefingEvaluationResult>> sink;
                if (isBluebell) {
                    sink = bluebellByKey;
                    bluebellExposureByLocation.put(
                            location.getName(), location.getBluebellExposure());
                } else if (isWoodland) {
                    sink = woodlandByKey;
                } else {
                    sink = byKey;
                }
                sink.computeIfAbsent(hit.cacheKey(), k -> new ArrayList<>())
                        .add(hit.result());
                succeeded++;
            } else {
                errored++;
            }
        }

        /**
         * Flushes what was parsed before a stream failure, then fails and closes out the batch.
         *
         * @param e the stream failure
         */
        private void failStream(Exception e) {
            // ⚠️ FLUSH BEFORE FAILING. Everything parsed so far is sitting in the three sinks,
            // and every one of those responses was paid for. Returning straight to markFailed
            // threw them away: a stream that reset after 80 of 200 responses discarded all 80,
            // never read the other 120, and marked the batch terminal so nothing polled it again.
            //
            // Flushing here is safe precisely because these writes MERGE rather than replace —
            // the same property that lets coastal, inland, bluebell and woodland buckets share a
            // region key. A partial flush therefore adds what it has and disturbs nothing else.
            int flushed = flushAccumulated(
                    byKey, bluebellByKey, bluebellExposureByLocation, woodlandByKey);
            LOG.error("Forecast batch: failed to stream results for {} after {} succeeded — "
                            + "flushed {} cache key(s) before failing: {}",
                    batch.getAnthropicBatchId(), succeeded, flushed, e.getMessage(), e);
            batch.setSucceededCount(succeeded);
            batch.setErroredCount(errored);
            // Responses streamed before the failure were billed: cost them on the batch so the
            // job run is completed with that cost rather than as free.
            persistTokenUsage(batch, totals.input, totals.output, totals.cacheRead, totals.cacheCreate,
                    totals.cacheCreate1h, totals.firstModelId);
            markFailed(batch, "Failed to stream results after " + succeeded
                    + " succeeded (" + flushed + " cache keys flushed): " + e.getMessage());
            // R7(a): every response streamed before the failure either scored its row (R5) or is
            // still PENDING — close those out now rather than waiting on the 48h backstop.
            evaluationAbandonmentService.abandonPendingForBatch(batch.getAnthropicBatchId());
        }

        /** Logs the per-error-type tally, most frequent first, when any response errored by type. */
        private void logErrorSummary() {
            if (!errorTypeCounts.isEmpty()) {
                String errorSummary = errorTypeCounts.entrySet().stream()
                        .sorted(Map.Entry.<String, Integer>comparingByValue().reversed())
                        .map(e -> e.getKey() + "=" + e.getValue())
                        .collect(Collectors.joining(", "));
                LOG.warn("Forecast batch {}: error summary — [{}]",
                        batch.getAnthropicBatchId(), errorSummary);
            }
        }

        /** Logs the outcome, stamps and saves the batch, completes its job run and closes out pending rows. */
        private void complete() {
            LOG.info("Forecast batch complete: batchId={}, {} succeeded, {} errored, {} cache keys written "
                            + "({} sky + {} bluebell + {} woodland)",
                    batch.getAnthropicBatchId(), succeeded, errored,
                    byKey.size() + bluebellByKey.size() + woodlandByKey.size(),
                    byKey.size(), bluebellByKey.size(), woodlandByKey.size());

            batch.setSucceededCount(succeeded);
            batch.setErroredCount(errored);
            batch.setEndedAt(Instant.now());
            batch.setStatus(succeeded > 0 ? BatchStatus.COMPLETED : BatchStatus.FAILED);

            persistTokenUsage(batch, totals.input, totals.output, totals.cacheRead, totals.cacheCreate,
                    totals.cacheCreate1h, totals.firstModelId);

            batchRepository.save(batch);
            if (batch.getJobRunId() != null) {
                jobRunService.completeBatchRun(batch.getJobRunId(), succeeded,
                        batch.getRequestCount() - succeeded,
                        toMicroDollars(batch.getEstimatedCostUsd()));
            }

            // R7(a): every response that succeeded scored its row in place already (R5); anything
            // still PENDING here failed, errored, expired, or was malformed — close it out now.
            evaluationAbandonmentService.abandonPendingForBatch(batch.getAnthropicBatchId());
        }
    }

    /**
     * A parsed forecast custom id routed to its lane.
     *
     * @param identity the forecast identity
     * @param bluebell true for the bluebell lane
     * @param woodland true for the woodland lane
     */
    private record Routing(ForecastIdentity identity, boolean bluebell, boolean woodland) { }

    /** The batch's token tallies and the first model id seen. */
    private static final class UsageTotals {
        private long input;
        private long output;
        private long cacheRead;
        private long cacheCreate;
        private long cacheCreate1h;
        private String firstModelId;

        /**
         * Notes the first model id, logs the per-response usage line and adds it to the totals.
         *
         * @param customId the request's custom id
         * @param usage    the response's usage
         * @param modelId  the response's model id
         * @return the per-response token usage
         */
        TokenUsage add(String customId, Usage usage, String modelId) {
            // Usage is accumulated BEFORE any stop-reason rejection below: a refused or
            // truncated response was still billed, so its tokens belong in the batch totals
            // and on its api_call_log row.
            if (firstModelId == null) {
                firstModelId = modelId;
            }

            long responseInput = usage.inputTokens();
            long responseOutput = usage.outputTokens();
            long responseCacheRead = usage.cacheReadInputTokens().orElse(0L);
            long responseCacheCreate = usage.cacheCreationInputTokens().orElse(0L);
            long responseCacheCreate1h = TokenUsage.oneHourCacheWrite(usage);
            LOG.info("Batch token usage [{}]: input={}, output={}, cacheRead={}, cacheCreate={}",
                    customId, responseInput, responseOutput, responseCacheRead, responseCacheCreate);
            input += responseInput;
            output += responseOutput;
            cacheRead += responseCacheRead;
            cacheCreate += responseCacheCreate;
            cacheCreate1h += responseCacheCreate1h;
            return new TokenUsage(responseInput, responseOutput, responseCacheCreate, responseCacheRead,
                    responseCacheCreate1h);
        }
    }

    /**
     * Processes a completed AURORA batch via {@link AuroraResultHandler}.
     */
    private void processAuroraBatch(ForecastBatchEntity batch) {
        // Above every early return: the billed-but-rejected path drops its cost row too.
        if (batch.getJobRunId() == null) {
            LOG.warn("Aurora batch {} has no jobRunId: no api_call_log cost rows will be recorded "
                    + "for it because api_call_log.job_run_id is NOT NULL", batch.getAnthropicBatchId());
        }
        String rawResponse = null;
        com.gregochr.goldenhour.entity.AlertLevel level =
                com.gregochr.goldenhour.entity.AlertLevel.QUIET;
        String auroraModelId = null;
        CacheDiagnostics auroraDiagnostics = CacheDiagnostics.EMPTY;
        String customId = null;
        long totalInput = 0;
        long totalOutput = 0;
        long totalCacheRead = 0;
        long totalCacheCreate = 0;
        long totalCacheCreate1h = 0;

        try (var streamResp = anthropicClient.messages().batches()
                .resultsStreaming(batch.getAnthropicBatchId())) {
            for (MessageBatchIndividualResponse response : (Iterable<MessageBatchIndividualResponse>)
                    streamResp.stream()::iterator) {
                customId = response.customId();

                if (!response.result().isSucceeded()) {
                    String[] detail = describeFailedResult(response.result());
                    LOG.warn("Aurora batch: request '{}' {} — {}", customId,
                            detail[0], detail[1]);
                    LOG.info("Aurora batch: error detail — resultObject={}",
                            response.result());
                    markFailed(batch, "Aurora batch request " + detail[0]
                            + ": " + detail[1]);
                    return;
                }

                Message message = extractMessage(response);
                if (message != null) {
                    rawResponse = extractTextFromMessage(message);
                    auroraModelId = message.model().asString();
                    auroraDiagnostics = CacheDiagnostics.from(message);

                    Usage usage = message.usage();
                    totalInput = usage.inputTokens();
                    totalOutput = usage.outputTokens();
                    totalCacheRead = usage.cacheReadInputTokens().orElse(0L);
                    totalCacheCreate = usage.cacheCreationInputTokens().orElse(0L);
                    totalCacheCreate1h = TokenUsage.oneHourCacheWrite(usage);
                    LOG.info("Batch token usage [{}]: input={}, output={}, cacheRead={}, "
                            + "cacheCreate={}", customId, totalInput, totalOutput,
                            totalCacheRead, totalCacheCreate);

                    // A refused or truncated aurora answer was still billed, so its usage is
                    // costed on the batch and logged on a failed row before the batch is
                    // failed. A truncated array must never reach the parser, for any model.
                    StopReason stop = message.stopReason().orElse(null);
                    if (StopReason.REFUSAL.equals(stop) || StopReason.MAX_TOKENS.equals(stop)) {
                        failAuroraRejectedResponse(batch, customId, message, stop,
                                totalInput, totalOutput, totalCacheRead, totalCacheCreate,
                                totalCacheCreate1h);
                        return;
                    }
                }

                String[] parts = customId.split("-", 3);
                if (parts.length >= 2) {
                    try {
                        level = com.gregochr.goldenhour.entity.AlertLevel.valueOf(parts[1]);
                    } catch (IllegalArgumentException e) {
                        LOG.warn("Aurora batch: unrecognised alert level '{}', defaulting to QUIET",
                                parts[1]);
                    }
                }
                break;
            }
        } catch (Exception e) {
            LOG.error("Aurora batch: failed to stream results for {}: {}",
                    batch.getAnthropicBatchId(), e.getMessage(), e);
            markFailed(batch, "Failed to stream results: " + e.getMessage());
            return;
        }

        if (rawResponse == null) {
            markFailed(batch, "Aurora batch returned no text content");
            return;
        }

        ResultContext context = ResultContext.forBatch(
                batch.getJobRunId(), batch.getAnthropicBatchId(), null);
        EvaluationModel model = resolveEvaluationModel(auroraModelId);
        TokenUsage tokens = new TokenUsage(totalInput, totalOutput, totalCacheCreate, totalCacheRead,
                totalCacheCreate1h);
        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                customId, rawResponse, tokens, model, auroraDiagnostics);

        AuroraBatchOutcome handlerResult =
                auroraResultHandler.processBatchResponse(level, outcome, context);
        if (!handlerResult.success()) {
            // The response was billed whatever the handler made of it.
            persistTokenUsage(batch, totalInput, totalOutput, totalCacheRead, totalCacheCreate,
                    totalCacheCreate1h, auroraModelId);
            markFailed(batch, handlerResult.failureReason());
            return;
        }

        LOG.info("Aurora batch complete: batchId={}, {} scores written to state cache",
                batch.getAnthropicBatchId(), handlerResult.scoredCount());

        batch.setSucceededCount(handlerResult.scoredCount());
        batch.setErroredCount(0);
        batch.setEndedAt(Instant.now());
        batch.setStatus(BatchStatus.COMPLETED);

        persistTokenUsage(batch, totalInput, totalOutput, totalCacheRead, totalCacheCreate,
                totalCacheCreate1h, auroraModelId);

        batchRepository.save(batch);
        if (batch.getJobRunId() != null) {
            jobRunService.completeBatchRun(batch.getJobRunId(),
                    handlerResult.scoredCount(), 0,
                    toMicroDollars(batch.getEstimatedCostUsd()));
        }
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
    private Instant resolveSubmissionInstant(ForecastBatchEntity batch) {
        Long pipelineRunId = batch.getPipelineRunId();
        if (pipelineRunId == null) {
            return batch.getSubmittedAt();
        }
        return pipelineRunRepository.findById(pipelineRunId)
                .map(PipelineRunEntity::getTriggerTime)
                .orElse(batch.getSubmittedAt());
    }

    /**
     * Logs an inline (pre-handler) failure where there is no resolved location entity to
     * dispatch through {@link ForecastResultHandler#parseBatchResponse}. Used for SDK-level
     * problems (no message / no text), malformed custom ids, location lookup misses, and
     * cross-type custom ids.
     */
    private void inlineFailureLog(ResultContext context, String customId,
            String errorType, String errorMessage,
            LocalDate targetDate, TargetType targetType) {
        inlineFailureLog(context, customId, errorType, errorMessage,
                targetDate, targetType, null, null, null);
    }

    /**
     * As above, for a response that was billed but rejected (refusal, truncation): the row
     * carries the model and the response's real token usage so the failed call is costed.
     */
    private void inlineFailureLog(ResultContext context, String customId,
            String errorType, String errorMessage,
            LocalDate targetDate, TargetType targetType,
            EvaluationModel model, TokenUsage tokenUsage, CacheDiagnostics cacheDiagnostics) {
        // Deliberately one combined guard, unlike the handlers' two-arm split: every caller passes
        // the per-batch context, so a null context is unreachable here, and not reading
        // context.batchId() keeps this safe regardless. The batch id is named by the per-batch
        // WARN emitted in the same run.
        if (context == null || context.jobRunId() == null) {
            LOG.debug("Inline failure: no api_call_log row for customId={} — jobRunId is absent and "
                    + "api_call_log.job_run_id is NOT NULL", customId);
            return;
        }
        try {
            jobRunService.logBatchResult(
                    context.jobRunId(), context.batchId(), customId,
                    CallOutcome.failed(errorMessage, errorType),
                    ModelUsage.batch(model, tokenUsage, cacheDiagnostics),
                    new TargetEvent(targetDate, targetType), null);
        } catch (Exception e) {
            LOG.warn("Forecast batch: failed to persist api_call_log for customId={}: {}",
                    customId, e.getMessage());
        }
    }

    /**
     * Extracts the {@link Message} from a succeeded batch individual response.
     */
    private Message extractMessage(MessageBatchIndividualResponse response) {
        return response.result().succeeded()
                .map(succeeded -> succeeded.message())
                .orElse(null);
    }

    /**
     * Extracts the text content from a {@link Message}.
     */
    private String extractTextFromMessage(Message message) {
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
    private void persistTokenUsage(ForecastBatchEntity batch, long totalInput, long totalOutput,
            long totalCacheRead, long totalCacheCreate, long totalCacheCreate1h, String modelId) {
        if (totalInput == 0 && totalOutput == 0) {
            return;
        }

        batch.setTotalInputTokens(totalInput);
        batch.setTotalOutputTokens(totalOutput);
        batch.setTotalCacheReadTokens(totalCacheRead);
        batch.setTotalCacheCreationTokens(totalCacheCreate);

        EvaluationModel evalModel = resolveEvaluationModel(modelId);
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
        if (err.isOverloadedError()) {
            return "overloaded_error";
        }
        if (err.isInvalidRequestError()) {
            return "invalid_request_error";
        }
        if (err.isRateLimitError()) {
            return "rate_limit_error";
        }
        if (err.isAuthenticationError()) {
            return "authentication_error";
        }
        if (err.isBillingError()) {
            return "billing_error";
        }
        if (err.isPermissionError()) {
            return "permission_error";
        }
        if (err.isNotFoundError()) {
            return "not_found_error";
        }
        if (err.isTimeoutError()) {
            return "timeout_error";
        }
        if (err.isApiError()) {
            return "api_error";
        }
        return "unknown";
    }

    /**
     * Extracts the error message from an {@link ErrorObject}.
     */
    static String resolveErrorMessage(ErrorObject err) {
        if (err.isOverloadedError()) {
            return err.asOverloadedError().message();
        }
        if (err.isInvalidRequestError()) {
            return err.asInvalidRequestError().message();
        }
        if (err.isRateLimitError()) {
            return err.asRateLimitError().message();
        }
        if (err.isAuthenticationError()) {
            return err.asAuthenticationError().message();
        }
        if (err.isBillingError()) {
            return err.asBillingError().message();
        }
        if (err.isPermissionError()) {
            return err.asPermissionError().message();
        }
        if (err.isNotFoundError()) {
            return err.asNotFoundError().message();
        }
        if (err.isTimeoutError()) {
            return err.asTimeoutError().message();
        }
        if (err.isApiError()) {
            return err.asApiError().message();
        }
        return err.toString();
    }

    /**
     * Converts a USD cost (as {@link BigDecimal}) to micro-dollars.
     *
     * @param costUsd the cost in USD, or null
     * @return cost in micro-dollars, or 0 if null
     */
    private static long toMicroDollars(BigDecimal costUsd) {
        if (costUsd == null) {
            return 0L;
        }
        return costUsd.multiply(BigDecimal.valueOf(1_000_000)).longValue();
    }

    /**
     * Writes every accumulated result to the evaluation cache, and returns how many cache keys
     * were written.
     *
     * <p>Called from <b>both</b> the normal completion path and the stream-failure path, which is
     * the entire point of it being a method: results are accumulated in memory and only become
     * durable here, so a path that skips it silently discards work Anthropic has already billed
     * for. It is safe to call with partial contents because all three writes <b>merge</b> rather
     * than replace — see the caller's comment for why that property exists.
     *
     * @param byKey                     sky results, keyed region|date|event
     * @param bluebellByKey             bluebell results; the merge additionally recombines the
     *                                  rating with a prior sky result for non-WOODLAND sites (C3b)
     * @param bluebellExposureByLocation each bluebell location's actual {@code BluebellExposure},
     *                                  captured at parse time so the recombination decision never
     *                                  has to infer it from the cache
     * @param woodlandByKey             woodland results; merging preserves the region's sky
     *                                  locations, since the mini-batch holds only its canopy sites
     * @return the number of cache keys written across all three sinks
     */
    private int flushAccumulated(
            Map<String, List<BriefingEvaluationResult>> byKey,
            Map<String, List<BriefingEvaluationResult>> bluebellByKey,
            Map<String, BluebellExposure> bluebellExposureByLocation,
            Map<String, List<BriefingEvaluationResult>> woodlandByKey) {
        for (Map.Entry<String, List<BriefingEvaluationResult>> entry : byKey.entrySet()) {
            forecastResultHandler.mergeCacheKey(entry.getKey(), entry.getValue());
        }
        for (Map.Entry<String, List<BriefingEvaluationResult>> entry : bluebellByKey.entrySet()) {
            forecastResultHandler.mergeBluebellCacheKey(
                    entry.getKey(), entry.getValue(), bluebellExposureByLocation);
        }
        for (Map.Entry<String, List<BriefingEvaluationResult>> entry : woodlandByKey.entrySet()) {
            forecastResultHandler.mergeWoodlandCacheKey(entry.getKey(), entry.getValue());
        }
        return byKey.size() + bluebellByKey.size() + woodlandByKey.size();
    }

    /**
     * Fails an aurora batch whose single response was refused or cut off at max_tokens: logs a
     * failed {@code api_call_log} row (error type {@link EvaluationFailure#TYPE_REFUSAL} or
     * {@code truncation_error}) carrying the response's real usage, costs the batch, and marks
     * it FAILED.
     */
    private void failAuroraRejectedResponse(ForecastBatchEntity batch, String customId,
            Message message, StopReason stop, long input, long output, long cacheRead,
            long cacheCreate, long cacheCreate1h) {
        boolean refusal = StopReason.REFUSAL.equals(stop);
        String errorType = refusal ? EvaluationFailure.TYPE_REFUSAL : "truncation_error";
        String reason = refusal
                ? "Claude refused to interpret the aurora conditions (stop_reason=refusal)"
                : "Claude's aurora response was truncated at the max_tokens limit "
                        + "(stop_reason=max_tokens)";
        LOG.warn("Aurora batch: {} for '{}'", refusal ? "Claude refused" : "response truncated",
                customId);
        persistTokenUsage(batch, input, output, cacheRead, cacheCreate, cacheCreate1h,
                message.model().asString());
        // A null jobRunId skips the row silently here: that drop is announced by the per-batch
        // WARN at the top of processAuroraBatch.
        if (batch.getJobRunId() != null) {
            try {
                jobRunService.logBatchResult(batch.getJobRunId(), batch.getAnthropicBatchId(),
                        customId, CallOutcome.failed(reason, errorType),
                        ModelUsage.batch(resolveEvaluationModel(message.model().asString()),
                                TokenUsage.from(message.usage()), CacheDiagnostics.from(message)),
                        TargetEvent.NONE, null);
            } catch (Exception e) {
                LOG.warn("Aurora batch: failed to persist api_call_log for customId={}: {}",
                        customId, e.getMessage());
            }
        }
        markFailed(batch, "Aurora batch request failed: " + reason);
    }

    private void markFailed(ForecastBatchEntity batch, String reason) {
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
