package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.EvaluationFailure;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.evaluation.CustomIdFactory;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler;
import com.gregochr.goldenhour.service.evaluation.ForecastResultHandler.ForecastIdentity;
import com.gregochr.goldenhour.service.evaluation.ParsedCustomId;
import com.gregochr.goldenhour.service.evaluation.ResultContext;
import org.slf4j.Logger;

import java.time.LocalDate;
import java.util.HashMap;
import java.util.Map;

/**
 * Takes one forecast batch response from its custom id to its place: parses the id, routes it to a
 * lane and finds the location. A response that cannot be placed is logged and gets its failure row
 * here; the pass counts it. Log lines go through {@link BatchResultProcessor}'s logger.
 */
final class BatchResultRouter {

    /**
     * A parsed forecast custom id routed to its lane.
     *
     * @param identity the forecast identity
     * @param woodland true for the woodland lane
     */
    record Routing(ForecastIdentity identity, boolean woodland) { }

    private static final Logger LOG = BatchResultProcessor.LOG;

    private final JobRunService jobRunService;
    private final LocationRepository locationRepository;

    /**
     * Constructs the router.
     *
     * @param jobRunService      records inline failures (malformed id, missing location) where no
     *                           handler can act
     * @param locationRepository for {@code locationId → LocationEntity} resolution
     */
    BatchResultRouter(JobRunService jobRunService, LocationRepository locationRepository) {
        this.jobRunService = jobRunService;
        this.locationRepository = locationRepository;
    }

    /**
     * Loads every location, keyed by id, for one pass.
     *
     * @return the locations by id
     */
    Map<Long, LocationEntity> loadLocations() {
        // Results are streamed and iterated once, so their location ids cannot be collected
        // first: one findAll() (a few hundred rows) replaces a findById per result.
        Map<Long, LocationEntity> locationsById = new HashMap<>();
        for (LocationEntity loaded : locationRepository.findAll()) {
            locationsById.put(loaded.getId(), loaded);
        }
        return locationsById;
    }

    /**
     * Parses a custom id, failing the response when it is malformed.
     *
     * @param context  the batch's result context
     * @param customId the request's custom id
     * @return the parsed id, or null after logging a malformed one and writing its failure row
     */
    ParsedCustomId parseCustomId(ResultContext context, String customId) {
        try {
            return CustomIdFactory.parse(customId);
        } catch (IllegalArgumentException e) {
            LOG.warn("Forecast batch: malformed customId '{}', skipping", customId);
            inlineFailureLog(context, customId,
                    EvaluationFailure.TYPE_PARSE_ERROR, "malformed customId", null, null);
            return null;
        }
    }

    /**
     * Routes a parsed custom id to its forecast identity and lane.
     *
     * @param context  the batch's result context
     * @param parsed   the parsed custom id
     * @param customId the request's custom id
     * @return the routing, or null after logging an aurora or retired bluebell id and writing its failure row
     */
    Routing route(ResultContext context, ParsedCustomId parsed, String customId) {
        ForecastIdentity identity;
        boolean isWoodland = false;
        switch (parsed) {
            case ParsedCustomId.Forecast f ->
                identity = new ForecastIdentity(
                        f.locationId(), f.date(), f.targetType(), f.evalRowId(),
                        f.forced());
            case ParsedCustomId.Bluebell ignored -> {
                // The bluebell lane is retired; its ids still parse for history. A response from a
                // batch submitted before that cannot be read by the sky or woodland parser.
                LOG.warn("Forecast batch: retired bluebell customId '{}', skipping", customId);
                inlineFailureLog(context, customId,
                        EvaluationFailure.TYPE_PARSE_ERROR, "retired bluebell customId",
                        null, null);
                return null;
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
                inlineFailureLog(context, customId,
                        EvaluationFailure.TYPE_PARSE_ERROR, "aurora customId in forecast batch",
                        null, null);
                return null;
            }
            default -> throw new IllegalStateException(
                    "Unhandled parsed custom id: " + parsed);
        }
        return new Routing(identity, isWoodland);
    }

    /**
     * Looks up the identity's location, failing the response when it is unknown.
     *
     * @param context       the batch's result context
     * @param locationsById the locations loaded for this pass
     * @param identity      the routed forecast identity
     * @param customId      the request's custom id
     * @return the location, or null after logging a missing one and writing its failure row
     */
    LocationEntity locationOf(ResultContext context, Map<Long, LocationEntity> locationsById,
            ForecastIdentity identity, String customId) {
        LocationEntity location = locationsById.get(identity.locationId());
        if (location == null) {
            LOG.warn("Forecast batch: location {} not found for customId '{}', skipping",
                    identity.locationId(), customId);
            inlineFailureLog(context, customId,
                    "lookup_error",
                    "location " + identity.locationId() + " not found",
                    identity.date(), identity.targetType());
        }
        return location;
    }

    /**
     * Logs an inline (pre-handler) failure where there is no resolved location entity to
     * dispatch through {@link ForecastResultHandler#parseBatchResponse}. Used for SDK-level
     * problems (no message / no text), malformed custom ids, location lookup misses, and
     * cross-type custom ids.
     */
    void inlineFailureLog(ResultContext context, String customId,
            String errorType, String errorMessage,
            LocalDate targetDate, TargetType targetType) {
        inlineFailureLog(context, customId, errorType, errorMessage,
                targetDate, targetType, ModelUsage.batch(null, null, null));
    }

    /**
     * As above, for a response that was billed but rejected (refusal, truncation): the row
     * carries the model and the response's real token usage so the failed call is costed.
     */
    void inlineFailureLog(ResultContext context, String customId,
            String errorType, String errorMessage,
            LocalDate targetDate, TargetType targetType, ModelUsage usage) {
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
                    usage,
                    new TargetEvent(targetDate, targetType), null);
        } catch (Exception e) {
            LOG.warn("Forecast batch: failed to persist api_call_log for customId={}: {}",
                    customId, e.getMessage());
        }
    }
}
