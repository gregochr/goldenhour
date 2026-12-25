package com.gregochr.goldenhour.service.batch;

import com.anthropic.models.messages.batches.BatchCreateParams;
import com.anthropic.models.messages.batches.MessageBatch;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.service.JobRunService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.util.Collection;
import java.util.List;

/**
 * Single entry point for submitting batch requests to the Anthropic Batch API.
 *
 * <p>Previously {@code ScheduledBatchEvaluationService} carried two near-identical
 * submit methods — {@code submitBatch} (void) for scheduled runs and
 * {@code submitBatchWithResult} (returning {@link BatchSubmitResult}) for admin runs —
 * and {@code ForceSubmitBatchService} carried two more inline copies. This service
 * collapses all four into a single {@link #submit} method parameterised by
 * {@link BatchTriggerSource}, returning a result record that scheduled callers can
 * discard.
 *
 * <p>Callers are responsible for constructing the {@link BatchCreateParams.Request}
 * list (typically via {@code BatchRequestFactory}); this service only takes care of
 * the Anthropic call, the {@link ForecastBatchEntity} persistence, and the linked
 * {@link JobRunEntity} bookkeeping.
 */
@Service
public class BatchSubmissionService {

    private static final Logger LOG = LoggerFactory.getLogger(BatchSubmissionService.class);

    private final AnthropicBatchClient anthropicBatchClient;
    private final ForecastBatchRepository batchRepository;
    private final JobRunService jobRunService;

    /**
     * Constructs the submission service.
     *
     * @param anthropicBatchClient retry-hardened batch creation call (see its own javadoc for
     *                             why a second, longer-window retry sits on top of the SDK's own)
     * @param batchRepository      repository for persisting the batch tracking entity
     * @param jobRunService        service for creating the linked job run record
     */
    public BatchSubmissionService(AnthropicBatchClient anthropicBatchClient,
            ForecastBatchRepository batchRepository,
            JobRunService jobRunService) {
        this.anthropicBatchClient = anthropicBatchClient;
        this.batchRepository = batchRepository;
        this.jobRunService = jobRunService;
    }

    /**
     * Submits a batch to the Anthropic API, persists the tracking entity, and creates
     * a linked job run.
     *
     * <p>Existing callers that aren't part of an orchestrated cycle (admin JFDI,
     * force-submit, aurora batch) call this 4-arg overload. The orchestrator
     * calls the 5-arg overload below with a non-null {@code pipelineRunId}.
     *
     * @param requests      the requests to submit; empty list is handled gracefully
     * @param batchType     FORECAST or AURORA
     * @param triggerSource what triggered this submission (SCHEDULED/ADMIN/FORCE/JFDI)
     * @param logPrefix     human-readable label used in log lines
     * @return a result describing the submitted batch, or {@code null} if the batch was
     *         empty or the API call failed
     */
    public BatchSubmitResult submit(List<BatchCreateParams.Request> requests,
            BatchType batchType, BatchTriggerSource triggerSource, String logPrefix) {
        return submit(requests, batchType, triggerSource, logPrefix, null);
    }

    /**
     * Cycle-aware variant — tags the persisted {@link ForecastBatchEntity} with
     * the given {@code pipelineRunId} so the orchestrator can query its
     * batch set later via
     * {@link com.gregochr.goldenhour.repository.ForecastBatchRepository#findByPipelineRunId}.
     *
     * <p>Empty request lists return a null-batch result without contacting Anthropic.
     * Exceptions are caught and logged at ERROR; the caller receives {@code null}.
     *
     * @param requests      the requests to submit; empty list is handled gracefully
     * @param batchType     FORECAST or AURORA
     * @param triggerSource what triggered this submission
     * @param logPrefix     human-readable label used in log lines
     * @param pipelineRunId orchestrated cycle id, or {@code null} for ad-hoc submissions
     * @return a result describing the submitted batch, or {@code null} if the batch was
     *         empty or the API call failed
     */
    public BatchSubmitResult submit(List<BatchCreateParams.Request> requests,
            BatchType batchType, BatchTriggerSource triggerSource, String logPrefix,
            Long pipelineRunId) {
        return submit(requests, batchType, triggerSource, logPrefix, pipelineRunId, false);
    }

    /**
     * Retry-aware variant — additionally stamps {@code forecast_batch.is_retry} so a
     * RETRY_FAILED-phase batch is distinguishable from its precursor(s) sharing the
     * same {@code pipelineRunId}.
     *
     * <p>The flag is set at row creation (not patched afterwards) so it is visible
     * the instant the batch becomes pollable — closing the window in which the 60s
     * {@code BatchPollingService} could otherwise process a retry batch as a
     * non-retry and route its results through the destructive (replace) cache write
     * rather than the merge.
     *
     * @param requests      the requests to submit; empty list is handled gracefully
     * @param batchType     FORECAST or AURORA
     * @param triggerSource what triggered this submission
     * @param logPrefix     human-readable label used in log lines
     * @param pipelineRunId orchestrated cycle id, or {@code null} for ad-hoc submissions
     * @param isRetry       {@code true} to mark the persisted batch as a retry
     * @return a result describing the submitted batch, or {@code null} if the batch was
     *         empty or the API call failed
     */
    public BatchSubmitResult submit(List<BatchCreateParams.Request> requests,
            BatchType batchType, BatchTriggerSource triggerSource, String logPrefix,
            Long pipelineRunId, boolean isRetry) {
        return submit(requests, batchType, triggerSource, logPrefix, pipelineRunId, isRetry, List.of());
    }

    /**
     * As the retry-aware variant, additionally stamping {@code forecast_batch.request_models} with the
     * models the requests ask for, at row creation so the value is there the instant the batch is
     * pollable.
     *
     * @param requests      the requests to submit; empty list is handled gracefully
     * @param batchType     FORECAST or AURORA
     * @param triggerSource what triggered this submission
     * @param logPrefix     human-readable label used in log lines
     * @param pipelineRunId orchestrated cycle id, or {@code null} for ad-hoc submissions
     * @param isRetry       {@code true} to mark the persisted batch as a retry
     * @param requestModels the models the requests ask for; duplicates are ignored, empty leaves the
     *                      column null
     * @return a result describing the submitted batch, or {@code null} if the batch was
     *         empty or the API call failed
     */
    public BatchSubmitResult submit(List<BatchCreateParams.Request> requests,
            BatchType batchType, BatchTriggerSource triggerSource, String logPrefix,
            Long pipelineRunId, boolean isRetry, Collection<EvaluationModel> requestModels) {
        if (requests.isEmpty()) {
            LOG.info("{} skipped: no requests (trigger={})", logPrefix, triggerSource);
            return null;
        }

        try {
            if (LOG.isDebugEnabled()) {
                LOG.debug("[BATCH DIAG] Output config schema: {}",
                        requests.get(0).params().outputConfig());
            }

            BatchCreateParams params = BatchCreateParams.builder()
                    .requests(requests)
                    .build();

            // ⚠️ Everything below this line runs AFTER money has been spent. The batch now exists
            // at Anthropic and cannot be recalled, so the ordering of what follows is the whole
            // recovery story. createBatch() itself already retries transient failures (with a
            // duplicate-batch adoption guard) over a multi-minute window — see AnthropicBatchClient.
            MessageBatch batch = anthropicBatchClient.createBatch(params);
            Instant expiresAt = batch.expiresAt().toInstant();

            // The forecast_batch row is persisted FIRST, before any job-run bookkeeping, because
            // it is the ONLY thing that makes the paid batch discoverable: BatchPollingService
            // finds work exclusively through locally persisted SUBMITTED rows. This used to run
            // after startBatchRun, so a failure in job-run bookkeeping — a table this batch's
            // results do not depend on — was enough to strand it forever.
            ForecastBatchEntity entity = new ForecastBatchEntity(
                    batch.id(), batchType, requests.size(), expiresAt);
            if (pipelineRunId != null) {
                entity.setPipelineRunId(pipelineRunId);
            }
            entity.setRetry(isRetry);
            entity.setRequestModels(requestModels);
            entity = saveTrackingRow(batch, entity, requests.size(), triggerSource, expiresAt);

            Long jobRunId = linkJobRun(batch, entity, requests.size(), logPrefix);
            LOG.info("{} submitted: batchId={}, {} request(s), expires={}, jobRunId={}, "
                            + "pipelineRunId={}, trigger={}",
                    logPrefix, batch.id(), requests.size(), expiresAt,
                    jobRunId, pipelineRunId, triggerSource);

            return new BatchSubmitResult(jobRunId, batch.id(), requests.size());
        } catch (OrphanedBatchException e) {
            throw e;
        } catch (BatchRetryExhaustedException e) {
            // The 2026-09-29 incident (three HTTP 500s, one per bucket) failed here every time:
            // AnthropicBatchClient's own retry window was exhausted (or the first attempt was a
            // non-retryable error), so nothing was ever submitted for this bucket.
            LOG.error("{} submission failed after {} attempt(s) (trigger={}): {}",
                    logPrefix, e.getAttempts(), triggerSource, e.getMessage(), e);
            return null;
        } catch (Exception e) {
            LOG.error("{} submission failed (trigger={}): {}",
                    logPrefix, triggerSource, e.getMessage(), e);
            return null;
        }
    }

    /**
     * Persists the tracking row for a batch Anthropic has already accepted.
     *
     * @return the saved row
     * @throws OrphanedBatchException if the row cannot be saved, so the paid batch is never reported
     *                                as "nothing submitted"
     */
    private ForecastBatchEntity saveTrackingRow(MessageBatch batch, ForecastBatchEntity entity,
            int requestCount, BatchTriggerSource triggerSource, Instant expiresAt) {
        // Read before the save, so the recovery line below can name the models if it fails.
        String recordedModels = entity.getRequestModels();
        try {
            return batchRepository.save(entity);
        } catch (Exception persistFailure) {
            // ⚠️ Do NOT fall through to the null return. `null` means "nothing was submitted",
            // and every caller reads it that way — EvaluationServiceImpl maps it to
            // EvaluationHandle.empty(), from which the orchestrator concludes it has a
            // zero-batch cycle, treats that as terminal, and briefs from stale cache while
            // paid work is still running. An ambiguous "the remote call may have succeeded and
            // we lost the record" must never be reported as an ordinary empty submission.
            LOG.error("ORPHANED BATCH {}: submitted to Anthropic but the tracking row could "
                            + "not be persisted, so polling will never discover it. "
                            + "{} request(s), trigger={}, expires={}, request_models={}. Recover by "
                            + "inserting a forecast_batch row for this id.",
                    batch.id(), requestCount, triggerSource, expiresAt, recordedModels,
                    persistFailure);
            throw new OrphanedBatchException(batch.id(), persistFailure);
        }
    }

    /**
     * Starts the batch's job run and links it to the saved row, best-effort.
     *
     * @return the linked job run id, or {@code null} if none was created or the bookkeeping failed
     */
    private Long linkJobRun(MessageBatch batch, ForecastBatchEntity entity, int requestCount,
            String logPrefix) {
        // Job-run bookkeeping is deliberately best-effort and AFTER the tracking row: it feeds
        // metrics, not result processing, so losing it costs a dashboard line rather than a
        // batch. ⚠️ It has its OWN try/catch, separate from submit's, because that
        // catch-all returns null — "nothing was submitted" — and by this point a batch
        // genuinely WAS submitted and its forecast_batch row genuinely WAS persisted (it is
        // already pollable). A transient job_run insert failure here must cost only this
        // dashboard line, never make a real submission read as SUBMISSION_FAILED, a false
        // DEGRADED run, and a false admin alert.
        //
        // ⚠️ Linked by targeted UPDATE, never by re-saving `entity`. The row is already
        // pollable by this point — that is the whole reason it was written first — so merging
        // the in-memory instance back would overwrite every column with its construction-time
        // state, reverting a batch the poller had just COMPLETED to SUBMITTED and putting its
        // processed results back in the polling set. See ForecastBatchRepository.linkJobRun.
        Long jobRunId = null;
        try {
            JobRunEntity jobRun = jobRunService.startBatchRun(requestCount, batch.id());
            if (jobRun != null) {
                entity.setJobRunId(jobRun.getId());
                batchRepository.linkJobRun(entity.getId(), jobRun.getId());
                jobRunId = jobRun.getId();
            }
        } catch (Exception jobRunFailure) {
            LOG.warn("{} batchId={}: job-run bookkeeping failed (best-effort, batch is still "
                            + "submitted and pollable) — {}",
                    logPrefix, batch.id(), jobRunFailure.getMessage(), jobRunFailure);
        }
        return jobRunId;
    }
}
