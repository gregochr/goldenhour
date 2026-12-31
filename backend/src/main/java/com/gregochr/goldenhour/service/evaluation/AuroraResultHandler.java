package com.gregochr.goldenhour.service.evaluation;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.OpenMeteoSource;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.aurora.ClaudeAuroraInterpreter;
import com.gregochr.goldenhour.service.aurora.AuroraNightWindows;
import com.gregochr.goldenhour.service.aurora.WeatherTriageService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.ArrayList;
import java.util.List;

/**
 * {@link ResultHandler} for aurora photography evaluations.
 *
 * <p>Handles both transports:
 * <ul>
 *   <li>{@link #processBatchResponse} — invoked by
 *       {@link com.gregochr.goldenhour.service.batch.BatchResultProcessor} for the single
 *       aurora batch response. Re-runs weather triage at result-processing time (because
 *       cloud cover may have changed since submission), parses the multi-location response,
 *       applies the rejected-1★ fallback, and writes scores to {@link AuroraStateCache}.</li>
 *   <li>{@link #handleSyncResult} — invoked by {@link EvaluationServiceImpl#evaluateNow}
 *       for aurora tasks (real-time path). Parses the response and writes to
 *       {@link AuroraStateCache} with the rejected-1★ fallback applied by the caller
 *       before submission. Records {@code api_call_log} so aurora real-time has the same
 *       observability footprint as forecast.</li>
 * </ul>
 *
 * <p>Closes the Pass 1 §6 observability gap for aurora real-time: prior to Pass 3.2
 * synchronous aurora calls produced no {@code api_call_log} or {@code job_run} rows.
 */
@Component
public class AuroraResultHandler implements ResultHandler<EvaluationTask.Aurora> {

    private static final Logger LOG = LoggerFactory.getLogger(AuroraResultHandler.class);

    private final ClaudeAuroraInterpreter claudeAuroraInterpreter;
    private final AuroraStateCache auroraStateCache;
    private final WeatherTriageService weatherTriageService;
    private final LocationRepository locationRepository;
    private final AuroraProperties auroraProperties;
    private final JobRunService jobRunService;
    private final AuroraNightWindows nightWindows;
    private final Clock clock;

    /**
     * Constructs the handler.
     *
     * @param claudeAuroraInterpreter parses Claude's multi-location aurora JSON
     * @param auroraStateCache        in-memory aurora score cache writer
     * @param weatherTriageService    re-triages locations at result time
     * @param locationRepository      Bortle-filtered candidate lookup
     * @param auroraProperties        Bortle thresholds per alert level
     * @param jobRunService           writer of {@code api_call_log} rows
     * @param nightWindows            the dark hours the re-triage judges cloud over
     * @param clock                   the instant the re-triage is made at
     */
    public AuroraResultHandler(ClaudeAuroraInterpreter claudeAuroraInterpreter,
            AuroraStateCache auroraStateCache,
            WeatherTriageService weatherTriageService,
            LocationRepository locationRepository,
            AuroraProperties auroraProperties,
            JobRunService jobRunService,
            AuroraNightWindows nightWindows,
            Clock clock) {
        this.claudeAuroraInterpreter = claudeAuroraInterpreter;
        this.auroraStateCache = auroraStateCache;
        this.weatherTriageService = weatherTriageService;
        this.locationRepository = locationRepository;
        this.auroraProperties = auroraProperties;
        this.jobRunService = jobRunService;
        this.nightWindows = nightWindows;
        this.clock = clock;
    }

    @Override
    public Class<EvaluationTask.Aurora> taskType() {
        return EvaluationTask.Aurora.class;
    }

    /**
     * Outcome of {@link #processBatchResponse}.
     *
     * @param success      true if the score cache was updated; false if any gate prevented it
     * @param scoredCount  number of scored locations written (0 on failure)
     * @param failureReason short reason on failure, else {@code null}
     */
    public record AuroraBatchOutcome(boolean success, int scoredCount, String failureReason) {
        /**
         * Outcome for a response whose scores reached the cache.
         *
         * @param scoredCount number of scored locations written
         * @return a successful outcome carrying that count and no failure reason
         */
        public static AuroraBatchOutcome ok(int scoredCount) {
            return new AuroraBatchOutcome(true, scoredCount, null);
        }

        /**
         * Outcome for a response that a gate stopped from updating the cache.
         *
         * @param reason short description of why nothing was written
         * @return an unsuccessful outcome with zero scored locations and that reason
         */
        public static AuroraBatchOutcome failure(String reason) {
            return new AuroraBatchOutcome(false, 0, reason);
        }
    }

    /**
     * Processes the single aurora batch response.
     *
     * <p>Re-runs Bortle filtering and weather triage at result-processing time (cloud
     * cover may have changed since submission), over the dark hours left of the current or next
     * night, parses Claude's multi-location response, and writes scores to {@link AuroraStateCache}.
     * Rejected locations get a 1★ fallback.
     *
     * @param parsedAlertLevel alert level decoded from the custom id
     * @param outcome          drained-of-SDK-types view of the aurora response
     * @param context          per-batch observability context
     * @return whether the score cache was updated
     */
    public AuroraBatchOutcome processBatchResponse(AlertLevel parsedAlertLevel,
            ClaudeBatchOutcome outcome, ResultContext context) {

        persistBatchLog(context, outcome, outcome.model());

        if (!outcome.succeeded()) {
            return AuroraBatchOutcome.failure(
                    outcome.errorType() != null ? outcome.errorType() : outcome.status());
        }

        AlertLevel level = parsedAlertLevel != null ? parsedAlertLevel : AlertLevel.QUIET;

        List<LocationEntity> candidates = candidatesFor(level);
        if (candidates.isEmpty()) {
            LOG.info("Aurora batch result: no Bortle-eligible locations for re-triage");
            return AuroraBatchOutcome.failure("No Bortle-eligible locations at result processing time");
        }

        WeatherTriageService.TriageResult triage;
        try {
            triage = OpenMeteoSource.AURORA.call(
                    () -> weatherTriageService.triage(candidates, nightWindows.restOfNight(clock.instant())));
        } catch (Exception e) {
            LOG.warn("Aurora batch result: weather re-triage failed: {}", e.getMessage());
            return AuroraBatchOutcome.failure("Weather re-triage failed: " + e.getMessage());
        }

        if (triage.viable().isEmpty()) {
            LOG.info("Aurora batch result: no viable locations after re-triage");
            return AuroraBatchOutcome.failure("No viable locations after re-triage");
        }

        return scoreAndCache(outcome.rawText(), level, triage);
    }

    /** The enabled locations dark enough (by Bortle class) for this alert level. */
    private List<LocationEntity> candidatesFor(AlertLevel level) {
        int threshold = (level == AlertLevel.STRONG)
                ? auroraProperties.getBortleThreshold().getStrong()
                : auroraProperties.getBortleThreshold().getModerate();

        return locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(threshold);
    }

    /**
     * Scores the viable places from Claude's response, adds the 1★ fallback for the rejected ones
     * and writes both to {@link AuroraStateCache}.
     */
    private AuroraBatchOutcome scoreAndCache(String rawText, AlertLevel level,
            WeatherTriageService.TriageResult triage) {
        try {
            List<AuroraForecastScore> scores = claudeAuroraInterpreter.parseBatchResponse(
                    rawText, level, triage.viable(), triage.cloudByLocation());

            List<AuroraForecastScore> allScores = new ArrayList<>(scores);
            for (LocationEntity rejected : triage.rejected()) {
                int cloud = triage.cloudByLocation().getOrDefault(rejected, 100);
                allScores.add(new AuroraForecastScore(rejected, 1, level, cloud,
                        "Overcast at time of evaluation", "✗ Cloud cover: Overcast"));
            }

            auroraStateCache.updateScores(allScores);
            return AuroraBatchOutcome.ok(allScores.size());
        } catch (Exception e) {
            LOG.error("Aurora batch result: score parsing/caching failed: {}",
                    e.getMessage(), e);
            return AuroraBatchOutcome.failure("Score parsing failed: " + e.getMessage());
        }
    }

    @Override
    public EvaluationResult handleSyncResult(EvaluationTask.Aurora task,
            ClaudeSyncOutcome outcome, ResultContext context) {

        if (!outcome.succeeded()) {
            persistSyncLog(context, outcome, task, null);
            return new EvaluationResult.Errored(
                    outcome.errorType() != null ? outcome.errorType() : "unknown",
                    outcome.errorMessage());
        }

        try {
            List<AuroraForecastScore> claudeScores = parseAndLog(task, outcome, context);

            // Sync path: the orchestrator (AuroraOrchestrator) holds the rejected
            // locations and merges scored + 1★ fallback before calling
            // {@link AuroraStateCache#updateScores}. The handler intentionally
            // does NOT touch the state cache here; we only return the parsed
            // scored results so the caller can merge.
            return new EvaluationResult.Scored(claudeScores);
        } catch (Exception e) {
            LOG.warn("Aurora sync evaluation: parse/cache failed for {}: {}",
                    task.taskKey(), e.getMessage());
            return new EvaluationResult.Errored("parse_error", e.getMessage());
        }
    }

    /**
     * Parses the reply and then writes its log row, keeping the raw reply on the row when any place sent
     * came back without a real score, so it can be explained. A parse failure still writes the row, and
     * is rethrown.
     */
    private List<AuroraForecastScore> parseAndLog(EvaluationTask.Aurora task, ClaudeSyncOutcome outcome,
            ResultContext context) {
        List<AuroraForecastScore> scores = null;
        try {
            scores = claudeAuroraInterpreter.parseSentListResponse(
                    outcome.rawText(), task.alertLevel(),
                    task.viableLocations(), task.cloudByLocation());
            return scores;
        } finally {
            boolean complete = scores != null && scores.size() >= task.viableLocations().size()
                    && scores.stream().noneMatch(ClaudeAuroraInterpreter::isNotAssessed);
            persistSyncLog(context, outcome, task, complete ? null : outcome.rawText());
        }
    }

    private void persistBatchLog(ResultContext context, ClaudeBatchOutcome outcome,
            com.gregochr.goldenhour.entity.EvaluationModel model) {
        if (context == null) {
            LOG.debug("Aurora batch: no api_call_log row for customId={} — no ResultContext was supplied",
                    outcome.customId());
            return;
        }
        if (context.jobRunId() == null) {
            LOG.debug("Aurora batch: no api_call_log row for customId={} batchId={} — jobRunId is absent "
                    + "and api_call_log.job_run_id is NOT NULL",
                    outcome.customId(), context.batchId());
            return;
        }
        try {
            jobRunService.logBatchResult(
                    context.jobRunId(), context.batchId(), outcome.customId(),
                    new CallOutcome(outcome.succeeded(), outcome.errorMessage(), outcome.errorType()),
                    ModelUsage.batch(model, outcome.tokenUsage(), outcome.cacheDiagnostics()),
                    TargetEvent.NONE, null);
        } catch (Exception e) {
            LOG.warn("Aurora batch: failed to persist api_call_log for customId={}: {}",
                    outcome.customId(), e.getMessage());
        }
    }

    /**
     * Writes the call's {@code api_call_log} row. {@code reply} is the raw reply to keep on it, or
     * {@code null}; a failed call stores its error message instead.
     */
    private void persistSyncLog(ResultContext context, ClaudeSyncOutcome outcome,
            EvaluationTask.Aurora task, String reply) {
        if (context == null) {
            LOG.debug("Aurora sync: no api_call_log row for customId={} — no ResultContext was supplied",
                    task.taskKey());
            return;
        }
        if (context.jobRunId() == null) {
            LOG.debug("Aurora sync: no api_call_log row for customId={} — jobRunId is absent "
                    + "and api_call_log.job_run_id is NOT NULL",
                    task.taskKey());
            return;
        }
        try {
            TokenUsage tokens = outcome.tokenUsage() != null
                    ? outcome.tokenUsage() : TokenUsage.EMPTY;
            jobRunService.logAnthropicApiCall(
                    context.jobRunId(), outcome.durationMs(),
                    outcome.loggedStatusCode(),
                    outcome.succeeded() ? reply : outcome.errorMessage(),
                    new CallOutcome(outcome.succeeded(), outcome.errorMessage(), outcome.errorType(),
                            outcome.requestId()),
                    ModelUsage.live(task.model(), tokens, outcome.cacheDiagnostics()),
                    TargetEvent.NONE);
        } catch (Exception e) {
            LOG.warn("Aurora sync: failed to persist api_call_log for {}: {}",
                    task.taskKey(), e.getMessage());
        }
    }
}
