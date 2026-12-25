package com.gregochr.goldenhour.service.batch;

import com.anthropic.client.AnthropicClient;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.StopReason;
import com.anthropic.models.messages.Usage;
import com.anthropic.models.messages.batches.MessageBatchIndividualResponse;
import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.EvaluationFailure;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.EvaluationAbandonmentService;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler.BatchSuccess;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler.ForecastIdentity;
import com.gregochr.goldenhour.service.evaluation.ParsedCustomId;
import com.gregochr.goldenhour.service.evaluation.ResultContext;
import org.slf4j.Logger;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;

/**
 * One FORECAST batch's result pass: the three sinks, the tallies and the per-response handling.
 * Mirrors {@link AuroraBatchPass}; log lines go through {@link BatchResultProcessor}'s logger.
 */
final class ForecastBatchPass {

    /**
     * The collaborators every forecast pass shares, gathered once by the processor.
     *
     * @param anthropicClient              raw SDK client for downloading batch results
     * @param router                       parses, routes and places each response
     * @param forecastResultHandler        per-response forecast result handler
     * @param batchRepository              repository for updating batch status
     * @param jobRunService                completes the linked job run record
     * @param evaluationAbandonmentService stamps the batch's still-PENDING rows ABANDONED
     */
    record Deps(AnthropicClient anthropicClient,
            BatchResultRouter router,
            ForecastResultHandler forecastResultHandler,
            ForecastBatchRepository batchRepository,
            JobRunService jobRunService,
            EvaluationAbandonmentService evaluationAbandonmentService) { }

    private static final Logger LOG = BatchResultProcessor.LOG;

    private final BatchResultProcessor owner;
    private final AnthropicClient anthropicClient;
    private final BatchResultRouter router;
    private final ForecastResultHandler forecastResultHandler;
    private final ForecastBatchRepository batchRepository;
    private final JobRunService jobRunService;
    private final EvaluationAbandonmentService evaluationAbandonmentService;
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
     * @param owner the processor: batch failure, token persistence and the submission instant
     * @param deps  the shared collaborators
     * @param batch the ended forecast batch
     */
    ForecastBatchPass(BatchResultProcessor owner, Deps deps, ForecastBatchEntity batch) {
        this.owner = owner;
        this.anthropicClient = deps.anthropicClient();
        this.router = deps.router();
        this.forecastResultHandler = deps.forecastResultHandler();
        this.batchRepository = deps.batchRepository();
        this.jobRunService = deps.jobRunService();
        this.evaluationAbandonmentService = deps.evaluationAbandonmentService();
        this.batch = batch;
        this.context = ResultContext.forBatch(
                batch.getJobRunId(), batch.getAnthropicBatchId(),
                batch.getPipelineRunId(), owner.resolveSubmissionInstant(batch), null);
        if (batch.getJobRunId() == null) {
            LOG.warn("Forecast batch {} has no jobRunId: no api_call_log cost rows will be recorded "
                    + "for it because api_call_log.job_run_id is NOT NULL", batch.getAnthropicBatchId());
        }
    }

    /** Streams every response through {@link #handle}, then flushes and completes, or fails the batch. */
    void run() {
        try (var streamResp = anthropicClient.messages().batches()
                .resultsStreaming(batch.getAnthropicBatchId())) {
            locationsById = router.loadLocations();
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

        Message message = BatchResultProcessor.extractMessage(response);
        if (message == null) {
            LOG.warn("Forecast batch: no message for '{}'", customId);
            errored++;
            router.inlineFailureLog(context, customId,
                    "extraction_error", "succeeded but no message", null, null);
            return;
        }

        TokenUsage tokens = totals.add(customId, message.usage(), message.model().asString());
        EvaluationModel responseModel = BatchResultProcessor.resolveEvaluationModel(
                message.model().asString(), batch.requestedModels());
        TokenUsage responseUsage = TokenUsage.from(message.usage());

        if (rejectedStopReason(customId, message, responseModel, responseUsage)) {
            return;
        }

        String text = BatchResultProcessor.extractTextFromMessage(message);
        if (text == null) {
            LOG.warn("Forecast batch: no text content for '{}'", customId);
            errored++;
            router.inlineFailureLog(context, customId,
                    "extraction_error", "no text content blocks", null, null);
            return;
        }

        ParsedCustomId parsed = router.parseCustomId(context, customId);
        if (parsed == null) {
            errored++;
            return;
        }

        BatchResultRouter.Routing routing = router.route(context, parsed, customId);
        if (routing == null) {
            errored++;
            return;
        }

        LocationEntity location = router.locationOf(context, locationsById, routing.identity(), customId);
        if (location == null) {
            errored++;
            return;
        }

        ClaudeBatchOutcome outcome = ClaudeBatchOutcome.success(
                customId, text, tokens, responseModel, CacheDiagnostics.from(message));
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
            detail = BatchResultProcessor.describeFailedResult(response.result());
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
        router.inlineFailureLog(context, customId, detail[0], detail[1], null, null);
    }

    /**
     * Fails a response whose stop reason is {@code max_tokens}, {@code refusal} or
     * {@code schema_enforcement_failed}.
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
            router.inlineFailureLog(context, customId,
                    "truncation_error",
                    "Claude's response was truncated at the max_tokens limit "
                            + "(stop_reason=max_tokens)", null, null,
                    ModelUsage.batch(responseModel, responseUsage, CacheDiagnostics.from(message)));
            return true;
        }

        // Output that does not match the schema arrives as a succeeded, billed result: it is
        // never parsed.
        if (StopReason.SCHEMA_ENFORCEMENT_FAILED.equals(message.stopReason().orElse(null))) {
            LOG.warn("Forecast batch: schema enforcement failed for '{}'", customId);
            errored++;
            router.inlineFailureLog(context, customId,
                    EvaluationFailure.TYPE_REPLY_UNREADABLE,
                    "Claude's response did not match the requested output schema "
                            + "(stop_reason=schema_enforcement_failed)", null, null,
                    ModelUsage.batch(responseModel, responseUsage, CacheDiagnostics.from(message)));
            return true;
        }

        // A refusal arrives as a succeeded batch result (stop_reason=refusal), so it
        // is failed here under its own recognisable error type instead of reaching
        // the parser as an empty or partial reply.
        if (StopReason.REFUSAL.equals(message.stopReason().orElse(null))) {
            LOG.warn("Forecast batch: Claude refused '{}'", customId);
            errored++;
            router.inlineFailureLog(context, customId,
                    EvaluationFailure.TYPE_REFUSAL,
                    "Claude refused to evaluate this forecast (stop_reason=refusal)",
                    null, null,
                    ModelUsage.batch(responseModel, responseUsage, CacheDiagnostics.from(message)));
            return true;
        }
        return false;
    }

    /**
     * Parses the outcome through the routed lane's handler and files a success under its sink.
     *
     * @param routing  the routed identity and lane
     * @param location the response's location
     * @param outcome  the Claude outcome to parse
     */
    private void parseAndSink(BatchResultRouter.Routing routing, LocationEntity location,
            ClaudeBatchOutcome outcome) {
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
        owner.persistTokenUsage(batch, totals.input, totals.output, totals.cacheRead, totals.cacheCreate,
                totals.cacheCreate1h, totals.firstModelId);
        owner.markFailed(batch, "Failed to stream results after " + succeeded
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

        owner.persistTokenUsage(batch, totals.input, totals.output, totals.cacheRead, totals.cacheCreate,
                totals.cacheCreate1h, totals.firstModelId);

        batchRepository.save(batch);
        if (batch.getJobRunId() != null) {
            jobRunService.completeBatchRun(batch.getJobRunId(), succeeded,
                    batch.getRequestCount() - succeeded,
                    BatchResultProcessor.toMicroDollars(batch.getEstimatedCostUsd()));
        }

        // R7(a): every response that succeeded scored its row in place already (R5); anything
        // still PENDING here failed, errored, expired, or was malformed — close it out now.
        evaluationAbandonmentService.abandonPendingForBatch(batch.getAnthropicBatchId());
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
}
