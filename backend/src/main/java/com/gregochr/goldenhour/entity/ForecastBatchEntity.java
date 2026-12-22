package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.stream.Collectors;

/**
 * Tracks an Anthropic Batch API submission for forecast or aurora evaluations.
 *
 * <p>One row per batch submitted. The polling service updates {@code status},
 * {@code succeededCount}, {@code erroredCount}, and {@code endedAt} once the
 * batch transitions to {@code ENDED}.
 */
@Entity
@Table(name = "forecast_batch")
public class ForecastBatchEntity {

    /**
     * Possible lifecycle states for a submitted batch.
     */
    public enum BatchStatus {
        /** Batch submitted, Anthropic still processing. */
        SUBMITTED,
        /** Batch completed — results fetched and written to cache. */
        COMPLETED,
        /** Batch ended with no successes or a fatal error. */
        FAILED,
        /** Batch expired before completion. */
        EXPIRED,
        /** Batch cancelled — superseded by a real-time SSE evaluation. */
        CANCELLED;

        /**
         * The statuses in which a batch is finished with: {@code BatchPollingService} polls only
         * {@link #SUBMITTED} batches, so every other status is one it has stopped polling and no
         * further result can arrive for.
         */
        public static final java.util.Set<BatchStatus> TERMINAL =
                java.util.Collections.unmodifiableSet(
                        java.util.EnumSet.of(COMPLETED, FAILED, EXPIRED, CANCELLED));
    }

    /**
     * Distinguishes forecast-evaluation batches from aurora-evaluation batches.
     */
    public enum BatchType {
        /** Short-term forecast evaluation across colour locations. */
        FORECAST,
        /** Aurora photography location evaluation. */
        AURORA
    }

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "anthropic_batch_id", nullable = false, unique = true, length = 100)
    private String anthropicBatchId;

    @Enumerated(EnumType.STRING)
    @Column(name = "batch_type", nullable = false, length = 30)
    private BatchType batchType;

    @Enumerated(EnumType.STRING)
    @Column(name = "status", nullable = false, length = 30)
    private BatchStatus status = BatchStatus.SUBMITTED;

    @Column(name = "request_count", nullable = false)
    private int requestCount;

    @Column(name = "succeeded_count")
    private Integer succeededCount;

    @Column(name = "errored_count")
    private Integer erroredCount;

    @Column(name = "submitted_at", nullable = false)
    private Instant submittedAt = Instant.now();

    @Column(name = "ended_at")
    private Instant endedAt;

    @Column(name = "expires_at")
    private Instant expiresAt;

    @Column(name = "last_polled_at")
    private Instant lastPolledAt;

    @Column(name = "error_message", length = 1000)
    private String errorMessage;

    /**
     * ID of the {@link com.gregochr.goldenhour.entity.JobRunEntity} tracking this batch
     * in the Job Runs screen. Null for batches submitted before V85.
     */
    @Column(name = "job_run_id")
    private Long jobRunId;

    /**
     * ID of the {@link com.gregochr.goldenhour.entity.PipelineRunEntity} that submitted
     * this batch as part of an orchestrated cycle (V102). Null for ad-hoc admin batch
     * submissions outside any cycle (JFDI, force-submit, region-filtered admin runs).
     */
    @Column(name = "pipeline_run_id")
    private Long pipelineRunId;

    /**
     * {@code true} when this batch is a retry of genuinely-failed requests
     * (parse failures / API errors) from one or more precursor batches in the
     * same {@code pipeline_run_id} (V106). The precursor set is the
     * {@code is_retry = false} forecast batches sharing the cycle id; the retry
     * carries the same {@code pipeline_run_id} so the Pipeline Run view ties the
     * two together. Failure selection reads only {@code is_retry = false}
     * batches, and at most one retry batch is submitted per cycle — so a retry's
     * own failures are never themselves retried (single-retry guarantee).
     */
    @Column(name = "is_retry", nullable = false)
    private boolean retry = false;

    /**
     * The distinct {@link EvaluationModel} names this batch asked for, comma-separated (V240), so a
     * result whose model id two constants share can be recorded under the one that was requested.
     * Written only when the row is created. Null for batches that do not record it (aurora, and rows
     * from before V240).
     */
    @Column(name = "request_models", length = 100, updatable = false)
    private String requestModels;

    /** Sum of input tokens across all requests in this batch. */
    @Column(name = "total_input_tokens")
    private Long totalInputTokens;

    /** Sum of output tokens generated across all requests. */
    @Column(name = "total_output_tokens")
    private Long totalOutputTokens;

    /** Sum of cached input tokens read (90% cost saving applies). */
    @Column(name = "total_cache_read_tokens")
    private Long totalCacheReadTokens;

    /** Sum of tokens written to cache (1.25x base rate applies). */
    @Column(name = "total_cache_creation_tokens")
    private Long totalCacheCreationTokens;

    /** Estimated USD cost for the entire batch (post-discounts). */
    @Column(name = "estimated_cost_usd", precision = 10, scale = 6)
    private BigDecimal estimatedCostUsd;

    /** Default constructor for JPA. */
    public ForecastBatchEntity() {
    }

    /**
     * Convenience constructor for a newly submitted batch.
     *
     * @param anthropicBatchId the batch ID returned by the Anthropic API
     * @param batchType        FORECAST or AURORA
     * @param requestCount     number of individual requests in this batch
     * @param expiresAt        when Anthropic will expire the batch
     */
    public ForecastBatchEntity(String anthropicBatchId, BatchType batchType,
            int requestCount, Instant expiresAt) {
        this.anthropicBatchId = anthropicBatchId;
        this.batchType = batchType;
        this.requestCount = requestCount;
        this.expiresAt = expiresAt;
    }

    public Long getId() {
        return id;
    }

    public String getAnthropicBatchId() {
        return anthropicBatchId;
    }

    public BatchType getBatchType() {
        return batchType;
    }

    public BatchStatus getStatus() {
        return status;
    }

    public void setStatus(BatchStatus status) {
        this.status = status;
    }

    public int getRequestCount() {
        return requestCount;
    }

    public Integer getSucceededCount() {
        return succeededCount;
    }

    public void setSucceededCount(Integer succeededCount) {
        this.succeededCount = succeededCount;
    }

    public Integer getErroredCount() {
        return erroredCount;
    }

    public void setErroredCount(Integer erroredCount) {
        this.erroredCount = erroredCount;
    }

    public Instant getSubmittedAt() {
        return submittedAt;
    }

    /**
     * Sets when the batch was submitted. Production code relies on the constructor's default
     * (the creation instant); this exists so tests and recovery paths can state it.
     *
     * @param submittedAt the submission instant
     */
    public void setSubmittedAt(Instant submittedAt) {
        this.submittedAt = submittedAt;
    }

    public Instant getEndedAt() {
        return endedAt;
    }

    public void setEndedAt(Instant endedAt) {
        this.endedAt = endedAt;
    }

    public Instant getExpiresAt() {
        return expiresAt;
    }

    public Instant getLastPolledAt() {
        return lastPolledAt;
    }

    public void setLastPolledAt(Instant lastPolledAt) {
        this.lastPolledAt = lastPolledAt;
    }

    public String getErrorMessage() {
        return errorMessage;
    }

    public void setErrorMessage(String errorMessage) {
        this.errorMessage = errorMessage;
    }

    public Long getJobRunId() {
        return jobRunId;
    }

    public void setJobRunId(Long jobRunId) {
        this.jobRunId = jobRunId;
    }

    /**
     * Returns the pipeline run that submitted this batch, or {@code null}
     * if this was an ad-hoc admin submission outside an orchestrated cycle.
     *
     * @return pipeline run id or null
     */
    public Long getPipelineRunId() {
        return pipelineRunId;
    }

    /**
     * Tags this batch with the orchestrated cycle that submitted it.
     *
     * @param pipelineRunId pipeline run id; may be null for ad-hoc submissions
     */
    public void setPipelineRunId(Long pipelineRunId) {
        this.pipelineRunId = pipelineRunId;
    }

    /**
     * Returns whether this batch is a retry of failed requests from a precursor
     * batch in the same cycle.
     *
     * @return {@code true} for a RETRY_FAILED-phase batch, {@code false} otherwise
     */
    public boolean isRetry() {
        return retry;
    }

    /**
     * Marks this batch as a retry of failed requests from a precursor batch.
     *
     * @param retry {@code true} for a retry batch
     */
    public void setRetry(boolean retry) {
        this.retry = retry;
    }

    public Long getTotalInputTokens() {
        return totalInputTokens;
    }

    public void setTotalInputTokens(Long totalInputTokens) {
        this.totalInputTokens = totalInputTokens;
    }

    public Long getTotalOutputTokens() {
        return totalOutputTokens;
    }

    public void setTotalOutputTokens(Long totalOutputTokens) {
        this.totalOutputTokens = totalOutputTokens;
    }

    public Long getTotalCacheReadTokens() {
        return totalCacheReadTokens;
    }

    public void setTotalCacheReadTokens(Long totalCacheReadTokens) {
        this.totalCacheReadTokens = totalCacheReadTokens;
    }

    public Long getTotalCacheCreationTokens() {
        return totalCacheCreationTokens;
    }

    public void setTotalCacheCreationTokens(Long totalCacheCreationTokens) {
        this.totalCacheCreationTokens = totalCacheCreationTokens;
    }

    public BigDecimal getEstimatedCostUsd() {
        return estimatedCostUsd;
    }

    public void setEstimatedCostUsd(BigDecimal estimatedCostUsd) {
        this.estimatedCostUsd = estimatedCostUsd;
    }

    /**
     * Records the models this batch asks for, distinct and in declaration order. An empty collection
     * leaves the column null. Call before the row's first save: the column is never updated.
     *
     * @param models the requested models
     */
    public void setRequestModels(Collection<EvaluationModel> models) {
        this.requestModels = models.isEmpty() ? null : models.stream()
                .distinct()
                .sorted()
                .map(Enum::name)
                .collect(Collectors.joining(","));
    }

    /**
     * Returns the stored comma-separated model names.
     *
     * @return the column value, or null
     */
    public String getRequestModels() {
        return requestModels;
    }

    /**
     * Returns the models this batch recorded asking for. Blank entries and names that are not an
     * {@link EvaluationModel} are left out.
     *
     * @return the recorded models; empty when none are recorded
     */
    public List<EvaluationModel> requestedModels() {
        if (requestModels == null) {
            return List.of();
        }
        return Arrays.stream(requestModels.split(","))
                .map(String::trim)
                .flatMap(name -> Arrays.stream(EvaluationModel.values())
                        .filter(model -> model.name().equals(name)))
                .toList();
    }
}
