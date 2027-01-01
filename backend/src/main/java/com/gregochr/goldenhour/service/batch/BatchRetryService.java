package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.ApiCallLogEntity;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.repository.ApiCallLogRepository;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.PrefetchedInputs;
import com.gregochr.goldenhour.util.ForecastHorizon;
import com.gregochr.goldenhour.service.evaluation.CustomIdFactory;
import com.gregochr.goldenhour.service.evaluation.EvaluationHandle;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import com.gregochr.goldenhour.service.evaluation.ParsedCustomId;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Selects (and, from commit 2, re-submits) a cycle's genuinely-failed forecast
 * requests for the RETRY_FAILED phase.
 *
 * <p><b>Lanes.</b> Sky ({@code fc-}) and woodland ({@code wd-}) failures are retried, together, in
 * one retry batch and under one cap. A woodland retry is
 * the same request the first pass sends: the woodland prompt, no pending
 * {@code forecast_evaluation} row, and no sky triage (a wood is exempt from it, because the
 * triage rules stand down the heavy cloud that is good woodland light).
 *
 * <p><b>What counts as retryable.</b> A failure is a request that was
 * <em>attempted and came back unusable</em> — a parse failure
 * ("Failed to parse evaluation response") or an API error on the request. These
 * are recorded as {@code api_call_log} rows with {@code is_batch = true} and
 * {@code succeeded = false}. A transient model hiccup (garbled JSON) almost
 * always returns valid JSON on a second ask, so a single retry recovers it
 * cheaply.
 *
 * <p><b>What is never retryable.</b> Every deliberate skip
 * ({@code SKIPPED_STABILITY}, {@code SKIPPED_TRIAGED}, {@code SKIPPED_PAST_DATE},
 * {@code SKIPPED_HARD_CONSTRAINT} (historical), {@code SKIPPED_CACHED}, ...). These were
 * intentional non-evaluations recorded in {@code forecast_run_disposition}; they
 * are never sent to the model and therefore have <em>no {@code api_call_log}
 * row</em>. The retry set is derived purely from {@code api_call_log} failures,
 * so a skip cannot enter it — the cost-safety guarantee is structural, not a
 * filter that could drift.
 *
 * <p><b>The cap is budget and tripwire.</b> A handful of failures is transient
 * noise; retry them. More than {@link #failureCap} failures is not noise — it is
 * a systematic problem (prompt regression, model issue, bad input) that would
 * fail again on retry and cost far more, so the phase records it loudly and does
 * NOT retry. The retry is a single pass: each failed request is retried at most
 * once (no retry loops), bounding the per-cycle cost to
 * {@code <= cap requests x 1 retry}.
 *
 * <p><b>A retry never undoes a rescue.</b> A sky slot whose first request used the low-cloud blend is
 * reconstructed from the four-model prefetch ({@link RescueRetryPrefetch}); when the blend cannot be
 * read for it now, it is left failed, with no stand-down row and no disposition.
 *
 * <p><b>The retry-triage disposition write is not best-effort.</b> A retried sky slot that triages
 * away records a {@code SKIPPED_TRIAGED} disposition so the location auto-disable sees the place
 * was answered; if that insert fails it escapes {@link #submitRetry} as a
 * {@link RetryEvidenceException}, the orchestrator fails the RETRY_FAILED phase and the run before
 * the tail settle, and the cycle (unclaimed) is settled later by the sweep, RESETS_ONLY, rather
 * than being counted failed on the precursor's failed row alone.
 */
@Service
public class BatchRetryService {

    private static final Logger LOG = LoggerFactory.getLogger(BatchRetryService.class);

    private final ForecastBatchRepository forecastBatchRepository;
    private final ApiCallLogRepository apiCallLogRepository;
    private final LocationRepository locationRepository;
    private final ForecastService forecastService;
    private final ModelSelectionService modelSelectionService;
    private final EvaluationService evaluationService;
    private final ForecastDispositionService dispositionService;
    private final RescueRetryPrefetch rescuePrefetch;

    /**
     * Per-cycle retry cap — both the budget ceiling and the systematic-failure
     * tripwire. Default 5: at Haiku batch rates the worst case (every cycle hits
     * the cap) is a few pence against ~£2.50/night — bounded by construction.
     */
    private final int failureCap;
    private final java.time.Clock clock;

    /**
     * Constructs the retry service.
     *
     * @param forecastBatchRepository batch repository (precursor / retry lookups)
     * @param apiCallLogRepository    api-call-log repository (failure rows)
     * @param locationRepository      resolves a failed request's location for reconstruction
     * @param forecastService         re-assembles atmospheric data for a single retried request
     * @param modelSelectionService   resolves the model tier (near/far) for a retried request
     * @param evaluationService       submits the reconstructed requests as one retry batch
     * @param dispositionService      records a {@code SKIPPED_TRIAGED} disposition for a retried
     *                                slot whose fresh weather stands it down
     * @param rescuePrefetch          prefetches for the slots the low-cloud blend rescued
     * @param failureCap              per-cycle retry cap
     * @param clock                   supplies "today" for the retried request's model-tier
     *                                horizon, resolved in {@code Europe/London} by {@link ForecastHorizon}
     */
    public BatchRetryService(ForecastBatchRepository forecastBatchRepository,
            ApiCallLogRepository apiCallLogRepository,
            LocationRepository locationRepository,
            ForecastService forecastService,
            ModelSelectionService modelSelectionService,
            EvaluationService evaluationService,
            ForecastDispositionService dispositionService,
            RescueRetryPrefetch rescuePrefetch,
            @Value("${photocast.batch.retry-failure-cap:5}") int failureCap,
            java.time.Clock clock) {
        this.forecastBatchRepository = forecastBatchRepository;
        this.apiCallLogRepository = apiCallLogRepository;
        this.locationRepository = locationRepository;
        this.forecastService = forecastService;
        this.modelSelectionService = modelSelectionService;
        this.evaluationService = evaluationService;
        this.dispositionService = dispositionService;
        this.rescuePrefetch = rescuePrefetch;
        this.failureCap = failureCap;
        this.clock = clock;
    }

    /**
     * Selects the cycle's retryable forecast failures and applies the cap policy.
     *
     * <p>Reads failures only from the cycle's <em>precursor</em> (non-retry)
     * FORECAST batches — never from a retry batch — so a retry's own failures can
     * never be re-selected (single-retry guarantee). Failures are de-duplicated by
     * {@code custom_id}; only parseable sky and woodland custom ids are retained (a
     * malformed id cannot be reconstructed and is dropped from the set rather than
     * retried blindly).
     *
     * @param pipelineRunId the orchestrated cycle id
     * @return the selection + cap decision (NONE / RETRY / SYSTEMATIC)
     */
    public RetrySelection selectFailures(Long pipelineRunId) {
        List<ForecastBatchEntity> precursors =
                forecastBatchRepository.findByPipelineRunIdAndRetryFalse(pipelineRunId);
        List<String> batchIds = precursors.stream()
                .filter(b -> b.getBatchType() == BatchType.FORECAST)
                .map(ForecastBatchEntity::getAnthropicBatchId)
                .toList();
        if (batchIds.isEmpty()) {
            return RetrySelection.none(failureCap);
        }

        List<ApiCallLogEntity> failedRows = apiCallLogRepository.findFailedBatchCalls(batchIds);

        // De-duplicate by custom_id (a request has one failure row per precursor
        // batch; defend against any double-write). Keep only parseable sky and woodland
        // ids — anything else is not retried.
        Map<String, RetrySelection.RetryFailure> byCustomId = new LinkedHashMap<>();
        for (ApiCallLogEntity row : failedRows) {
            String customId = row.getCustomId();
            if (customId == null || byCustomId.containsKey(customId)) {
                continue;
            }
            RetrySelection.RetryFailure failure = retryable(customId, pipelineRunId);
            if (failure != null) {
                byCustomId.put(customId, failure);
            }
        }

        int failureCount = byCustomId.size();
        if (failureCount == 0) {
            return RetrySelection.none(failureCap);
        }
        if (failureCount > failureCap) {
            LOG.error("RETRY_FAILED: {} genuine failures in pipelineRunId={} EXCEEDS cap {} "
                    + "— NOT retrying. This is a systematic failure (prompt regression, model "
                    + "issue, or bad input), not transient noise — investigate.",
                    failureCount, pipelineRunId, failureCap);
            return RetrySelection.systematic(failureCount, failureCap);
        }
        LOG.info("RETRY_FAILED: {} genuine failure(s) within cap {} for pipelineRunId={} "
                + "— will retry once", failureCount, failureCap, pipelineRunId);
        return RetrySelection.retry(new ArrayList<>(byCustomId.values()), failureCap);
    }

    /** The failure to retry for a failed request's custom id, or {@code null} if it is not retried. */
    private static RetrySelection.RetryFailure retryable(String customId, Long pipelineRunId) {
        ParsedCustomId parsed;
        try {
            parsed = CustomIdFactory.parse(customId);
        } catch (IllegalArgumentException e) {
            LOG.warn("RETRY_FAILED: dropping unparseable failed custom_id '{}' "
                    + "(pipelineRunId={})", customId, pipelineRunId);
            return null;
        }
        if (parsed instanceof ParsedCustomId.Forecast f) {
            return new RetrySelection.RetryFailure(customId, f.locationId(), f.date(),
                    f.targetType(), f.evalRowId(), f.forced());
        }
        if (parsed instanceof ParsedCustomId.Woodland w) {
            return new RetrySelection.RetryFailure(customId, w.locationId(), w.date(),
                    w.targetType(), null, w.forced(), EvaluationTask.Forecast.PromptKind.WOODLAND);
        }
        LOG.warn("RETRY_FAILED: dropping failed custom_id '{}', its lane is not retried "
                + "(pipelineRunId={})", customId, pipelineRunId);
        return null;
    }

    /**
     * Reconstructs the selected failures into the SAME (location, date, event)
     * requests the precursor batch sent and submits them as a single retry batch
     * tagged with the cycle's {@code pipelineRunId} and {@code is_retry = true}.
     *
     * <p>Reconstruction re-loads the location, re-derives the model tier (near/far
     * by horizon — the cheap, deterministic re-derivation; the retry runs minutes
     * after the original so the tier is the same in practice), and re-assembles the
     * atmospheric data via the same {@link ForecastService} path the original used.
     * A request that cannot be reconstructed (location deleted, assembly failed, or, for a
     * sky request only, weather has since turned unsuitable so assembly triages it away) is
     * logged and left failed — it falls back to the next cycle.
     *
     * <p><b>Idempotent and single-pass.</b> If a retry batch already exists for the
     * cycle (a process restart re-entered the phase), submission is skipped — the
     * existing batch is waited on instead. This, with selection reading only
     * precursor batches, guarantees at most one retry per cycle.
     *
     * @param pipelineRunId the orchestrated cycle id
     * @param selection     a {@link RetrySelection.Decision#RETRY} selection
     * @return {@link RetrySubmitResult#none()} if the selection was not RETRY, a retry batch
     *         already existed for the cycle, or nothing could be reconstructed; otherwise the
     *         real submitted count, task count and batch id — see {@link
     *         RetrySubmitResult#submissionFailed()} for how the caller tells "nothing to retry"
     *         apart from "tried and failed"
     */
    public RetrySubmitResult submitRetry(Long pipelineRunId, RetrySelection selection) {
        if (selection.decision() != RetrySelection.Decision.RETRY) {
            return RetrySubmitResult.none();
        }
        if (!forecastBatchRepository.findByPipelineRunIdAndRetryTrue(pipelineRunId).isEmpty()) {
            LOG.info("RETRY_FAILED: a retry batch already exists for pipelineRunId={} "
                    + "— skipping submission (idempotent re-entry)", pipelineRunId);
            return RetrySubmitResult.none();
        }

        Long dispositionJobRunId = forecastBatchRepository
                .findByPipelineRunIdAndRetryFalse(pipelineRunId).stream()
                .map(ForecastBatchEntity::getJobRunId)
                .filter(Objects::nonNull)
                .findFirst().orElse(null);
        RescueRetryPrefetch.Prepared prepared =
                rescuePrefetch.prepare(selection.failures(), dispositionJobRunId);
        List<EvaluationTask.Forecast> tasks = new ArrayList<>();
        for (RetrySelection.RetryFailure failure : selection.failures()) {
            EvaluationTask.Forecast task = reconstruct(failure, dispositionJobRunId, prepared);
            if (task != null) {
                tasks.add(task);
            }
        }
        if (tasks.isEmpty()) {
            LOG.warn("RETRY_FAILED: no requests could be reconstructed for pipelineRunId={} "
                    + "— no retry batch submitted", pipelineRunId);
            return RetrySubmitResult.none();
        }

        EvaluationHandle handle = evaluationService.submit(
                tasks, BatchTriggerSource.RETRY, pipelineRunId, true);
        RetrySubmitResult result =
                new RetrySubmitResult(handle.submittedCount(), tasks.size(), handle.batchId());
        if (result.submissionFailed()) {
            // ERROR, not INFO — a real, reconstructed retry batch failed to reach Anthropic at
            // all, which is what makes it visible to the orchestrator's DEGRADED decision (see
            // RetrySubmitResult's own javadoc for why "nothing to retry" must not read the same).
            LOG.error("RETRY_FAILED: retry batch submission FAILED for pipelineRunId={} — {} "
                    + "request(s) reconstructed but none reached Anthropic", pipelineRunId,
                    tasks.size());
        } else {
            LOG.info("RETRY_FAILED: submitted retry batch for pipelineRunId={} — {} request(s), "
                    + "batchId={}", pipelineRunId, handle.submittedCount(), handle.batchId());
        }
        return result;
    }

    /**
     * Reconstructs a single failed request, or returns {@code null} if it cannot be
     * rebuilt (location gone, any assembly error, or, for sky only, assembly triaged it away).
     *
     * <p>A woodland request ignores the triage verdict, as {@code ScheduledBatchPass} does, and
     * writes and abandons no pending row.
     *
     * <p>R6 (sky): the retry re-fetches weather, so its rating belongs to a NEW pending row — never
     * stapled onto the precursor's now-stale snapshot. A new row is persisted only once we know
     * this retry will actually be submitted (i.e. past the triage/null-data check below); a slot
     * that triages away on retry adds its own triage row via {@code fetchWeatherAndTriage} and
     * leaves the precursor for the R7 backstop sweep, exactly as the "cannot be reconstructed"
     * case already did before this change.
     */
    private EvaluationTask.Forecast reconstruct(RetrySelection.RetryFailure failure,
            Long dispositionJobRunId, RescueRetryPrefetch.Prepared prepared) {
        try {
            LocationEntity location = locationRepository.findById(failure.locationId()).orElse(null);
            if (location == null) {
                LOG.warn("RETRY_FAILED: location {} no longer exists — cannot reconstruct {} "
                        + "(stays failed)", failure.locationId(), failure.customId());
                return null;
            }
            EvaluationModel model = modelFor(failure.date());
            ForecastPreEvalResult pre = prepared.rescued().contains(failure.customId())
                    ? rescuedPreEval(location, failure, model, prepared.inputs())
                    : forecastService.fetchWeatherAndTriage(location, failure.date(),
                            failure.targetType(), location.getTideType(), model, null);
            if (pre == null) {
                return null;
            }
            boolean woodland =
                    failure.promptKind() == EvaluationTask.Forecast.PromptKind.WOODLAND;
            if (pre.atmosphericData() == null || (pre.triaged() && !woodland)) {
                LOG.warn("RETRY_FAILED: {} could not be reconstructed (triaged={}) "
                        + "— stays failed", failure.customId(), pre.triaged());
                if (pre.triaged()) {
                    recordRetryTriage(location, failure, pre, dispositionJobRunId);
                }
                return null;
            }
            if (woodland) {
                return new EvaluationTask.Forecast(location, failure.date(), failure.targetType(),
                        model, pre.atmosphericData(), failure.promptKind(), null, failure.forced());
            }
            Long newRowId = forecastService.persistPendingEvaluation(pre);
            if (failure.precursorRowId() != null) {
                forecastService.markAbandoned(failure.precursorRowId());
            } else {
                LOG.info("RETRY_FAILED: precursor custom_id '{}' carries no embedded row id "
                        + "(pre-deploy format) — cannot stamp the precursor ABANDONED here; "
                        + "the R7 backstop sweep will close it out", failure.customId());
            }
            return new EvaluationTask.Forecast(location, failure.date(), failure.targetType(),
                    model, pre.atmosphericData(),
                    failure.promptKind(), newRowId, failure.forced());
        } catch (RetryEvidenceException e) {
            throw e;
        } catch (Exception e) {
            LOG.warn("RETRY_FAILED: could not reconstruct request {} — stays failed: {}",
                    failure.customId(), e.getMessage());
            return null;
        }
    }

    /**
     * Reconstructs a rescued slot from the prefetch, or {@code null} to leave it failed because the
     * blend could not answer for it.
     */
    private ForecastPreEvalResult rescuedPreEval(LocationEntity location,
            RetrySelection.RetryFailure failure, EvaluationModel model, PrefetchedInputs inputs) {
        ForecastPreEvalResult pre = inputs == null ? null : forecastService.fetchWeatherAndTriageRescued(
                location, failure.date(), failure.targetType(), location.getTideType(), model, inputs)
                .orElse(null);
        if (pre == null) {
            LOG.warn("RETRY_FAILED: {} used the low-cloud blend and there is none for it now "
                    + "— stays failed, not stood down", failure.customId());
        }
        return pre;
    }

    /**
     * Thrown when the retry's evidence for the cycle cannot be recorded (the
     * {@code SKIPPED_TRIAGED} disposition insert failed). It deliberately escapes
     * {@link #submitRetry}: the orchestrator fails the RETRY_FAILED phase and the run, so the tail
     * settle never runs on a cycle whose retry evidence is incomplete, and the sweep settles it
     * later, RESETS_ONLY.
     */
    public static final class RetryEvidenceException extends RuntimeException {

        private static final long serialVersionUID = 1L;

        /**
         * Creates the exception.
         *
         * @param message what could not be recorded
         * @param cause   the underlying write failure
         */
        public RetryEvidenceException(String message, Throwable cause) {
            super(message, cause);
        }
    }

    /**
     * Records a {@code SKIPPED_TRIAGED} disposition for a retried slot whose fresh weather stands
     * it down, in the same shape the collector writes, on the job run of the cycle's first
     * precursor batch (where the cycle's other dispositions live).
     *
     * <p>Without it the retry's triage leaves no trace in {@code forecast_run_disposition}, so the
     * precursor's failed {@code api_call_log} row would stand and the location auto-disable rule
     * would count the place as failed although the pipeline has now looked at it and answered.
     * <b>Not best-effort:</b> if the disposition cannot be written, the precursor's failed
     * {@code api_call_log} row would stand as the only evidence and the place would be counted
     * failed although it was answered on retry, so the failure propagates as a
     * {@link RetryEvidenceException} (out of {@link #submitRetry}, failing the run before its tail
     * settle) rather than being swallowed.
     */
    private void recordRetryTriage(LocationEntity location, RetrySelection.RetryFailure failure,
            ForecastPreEvalResult pre, Long jobRunId) {
        if (jobRunId == null) {
            LOG.warn("RETRY_FAILED: {} triaged away on retry but the cycle has no precursor job "
                    + "run to record the disposition on", failure.customId());
            return;
        }
        try {
            dispositionService.persist(jobRunId, List.of(new CandidateDisposition(
                    location.getId(), location.getName(), failure.date(), failure.targetType(),
                    pre.daysAhead(), DispositionCategory.SKIPPED_TRIAGED, pre.triageReason()).withTriageInputs(pre)));
        } catch (RuntimeException e) {
            throw new RetryEvidenceException("RETRY_FAILED: could not record the retry triage "
                    + "disposition for " + failure.customId() + ": " + e.getMessage(), e);
        }
    }

    /**
     * Builds the RETRY_FAILED phase detail summary from the cycle's retry batch
     * outcome, in the form {@code "N failed, M retried, K recovered, J still-failed"}.
     *
     * <p>Read from the persisted retry batch counts (set by the result processor when
     * the batch reached terminal status), so it is correct whether the phase ran
     * straight through or resumed after a restart. {@code M} (retried) is the retry
     * batch's request count — failures that could not be reconstructed are counted in
     * {@code N} but not {@code M}.
     *
     * @param pipelineRunId the orchestrated cycle id
     * @param failedCount   the genuine failure count selection found ({@code N})
     * @return the phase detail summary
     */
    public String summariseRecovery(Long pipelineRunId, int failedCount) {
        List<ForecastBatchEntity> retryBatches =
                forecastBatchRepository.findByPipelineRunIdAndRetryTrue(pipelineRunId);
        int retried = retryBatches.stream()
                .mapToInt(ForecastBatchEntity::getRequestCount).sum();
        int recovered = retryBatches.stream()
                .mapToInt(b -> b.getSucceededCount() != null ? b.getSucceededCount() : 0).sum();
        int stillFailed = retryBatches.stream()
                .mapToInt(b -> b.getErroredCount() != null ? b.getErroredCount() : 0).sum();
        return String.format("%d failed, %d retried, %d recovered, %d still-failed",
                failedCount, retried, recovered, stillFailed);
    }

    /**
     * Resolves the model tier for a retried request from its horizon, mirroring the
     * near/far split the collector applied originally: T+0/T+1 → near-term model,
     * T+2+ → far-term model.
     */
    private EvaluationModel modelFor(LocalDate date) {
        int daysAhead = ForecastHorizon.daysAhead(date, clock);
        RunType runType = daysAhead <= ForecastTaskCollector.NEAR_TERM_MAX_DAYS
                ? RunType.BATCH_NEAR_TERM
                : RunType.BATCH_FAR_TERM;
        return modelSelectionService.getActiveModel(runType);
    }

    /**
     * Returns the configured per-cycle retry cap.
     *
     * @return the failure cap
     */
    public int failureCap() {
        return failureCap;
    }
}
