package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.ApiCallLogEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.model.ApiCallErrorGroup;
import com.gregochr.goldenhour.model.ApiCallGroup;
import com.gregochr.goldenhour.model.BatchCallOutcome;
import com.gregochr.goldenhour.model.ApiCallCostRow;
import com.gregochr.goldenhour.model.BatchSummaryCall;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;

/**
 * Spring Data repository for {@link ApiCallLogEntity}.
 */
public interface ApiCallLogRepository extends JpaRepository<ApiCallLogEntity, Long> {

    /**
     * Finds all API calls for a given job run, ordered by call time ascending.
     *
     * @param jobRunId the job run ID to filter by
     * @return list of API call logs
     */
    List<ApiCallLogEntity> findByJobRunIdOrderByCalledAtAsc(Long jobRunId);

    /**
     * Finds recent API calls for a given service, ordered descending.
     *
     * @param service the service name to filter by
     * @param pageable pagination configuration
     * @return list of API call logs
     */
    List<ApiCallLogEntity> findByServiceOrderByCalledAtDesc(ServiceName service, Pageable pageable);

    /**
     * Counts failed API calls for a given service.
     *
     * @param service the service name to filter by
     * @return count of failed calls
     */
    long countByServiceAndSucceededIsFalse(ServiceName service);

    /**
     * Finds the genuinely-failed batch requests across the given Anthropic batch
     * ids — the candidate set for the RETRY_FAILED phase.
     *
     * <p>Selects only rows that were <em>attempted and failed</em>: a batch call
     * ({@code is_batch = true}) that did not succeed ({@code succeeded = false}).
     * Deliberate skips are structurally excluded — a {@code SKIPPED_*} candidate is
     * never sent to the model, so it has no {@code api_call_log} row at all. The
     * caller restricts the batch-id set to the cycle's precursor (non-retry)
     * batches and de-duplicates by {@code custom_id}.
     *
     * @param batchIds Anthropic batch ids ({@code msgbatch_*}) to search within
     * @return failed batch-call rows (any error_type), newest first
     */
    @Query("SELECT a FROM ApiCallLogEntity a "
            + "WHERE a.isBatch = true AND a.succeeded = false "
            + "AND a.batchId IN :batchIds "
            + "ORDER BY a.calledAt DESC")
    List<ApiCallLogEntity> findFailedBatchCalls(@Param("batchIds") Collection<String> batchIds);

    /**
     * Returns every custom_id logged against the given Anthropic batch — succeeded and failed
     * alike. Used by the R7(a) abandonment sweep to identify every request the batch touched, so
     * whichever {@code fc-} ones never reached {@code SCORED} can be closed out.
     *
     * @param batchId the Anthropic batch id ({@code msgbatch_*})
     * @return every custom_id logged against that batch
     */
    @Query("SELECT a.customId FROM ApiCallLogEntity a WHERE a.batchId = :batchId")
    List<String> findCustomIdsByBatchId(@Param("batchId") String batchId);

    /**
     * Returns the outcome of every individual request logged against the given Anthropic batches,
     * succeeded and failed alike, projected to the three columns a caller needs so the (potentially
     * large) response bodies are never loaded.
     *
     * <p>Used by {@code CycleLocationOutcomeResolver} to decide, per place, whether a scheduled
     * cycle's requests got through. Rows without a {@code custom_id} cannot be attributed to a
     * place and are excluded here rather than in every caller.
     *
     * @param batchIds Anthropic batch ids ({@code msgbatch_*}) belonging to one pipeline cycle
     * @return one {@link BatchCallOutcome} per logged request
     */
    @Query("SELECT new com.gregochr.goldenhour.model.BatchCallOutcome("
            + "a.customId, a.succeeded, a.errorType) "
            + "FROM ApiCallLogEntity a "
            + "WHERE a.isBatch = true AND a.batchId IN :batchIds AND a.customId IS NOT NULL")
    List<BatchCallOutcome> findBatchCallOutcomes(@Param("batchIds") Collection<String> batchIds);

    /**
     * Sums the recorded cost of every call logged against runs of one type that started at or after
     * a moment. Ask's typed spend is this over its {@code ASK} runs since UK midnight; the
     * {@code ASK_READY} precompute runs are a different type and never counted. Served by
     * {@code idx_api_call_log_job_run}.
     *
     * @param runType the run type
     * @param since   the earliest run start, inclusive (UTC)
     * @return the total in micro-dollars; zero when nothing was logged
     */
    @Query("SELECT COALESCE(SUM(a.costMicroDollars), 0) FROM ApiCallLogEntity a WHERE a.jobRunId IN "
            + "(SELECT j.id FROM JobRunEntity j WHERE j.runType = :runType AND j.startedAt >= :since)")
    long sumCostMicroDollarsByRunTypeStartedSince(@Param("runType") RunType runType,
            @Param("since") LocalDateTime since);

    /** One run's logged cost, with what is needed to price it in pounds. */
    interface RunSpend {

        /**
         * When the run started.
         *
         * @return the start (UTC)
         */
        LocalDateTime getStartedAt();

        /**
         * The rate the run recorded.
         *
         * @return pounds per dollar, or null when it recorded none
         */
        Double getRate();

        /**
         * The run's logged cost.
         *
         * @return micro-dollars
         */
        long getMicro();
    }

    /**
     * The logged cost of each run of a type that started since an instant.
     *
     * @param runType the run type
     * @param since   the earliest run start, inclusive (UTC)
     * @return one row per run with a logged cost
     */
    @Query("SELECT j.startedAt AS startedAt, j.exchangeRateGbpPerUsd AS rate, "
            + "COALESCE(SUM(a.costMicroDollars), 0) AS micro FROM ApiCallLogEntity a, JobRunEntity j "
            + "WHERE a.jobRunId = j.id AND j.runType = :runType AND j.startedAt >= :since "
            + "GROUP BY j.id, j.startedAt, j.exchangeRateGbpPerUsd")
    List<RunSpend> spendPerRunByRunTypeStartedSince(@Param("runType") RunType runType,
            @Param("since") LocalDateTime since);

    /**
     * Sums the recorded cost of every call logged against one job run, in the database, so
     * completing a run never loads the rows (and their large text columns). Null costs are ignored.
     *
     * @param jobRunId the job run id
     * @return the total in micro-dollars; zero when nothing was logged
     */
    @Query("SELECT COALESCE(SUM(c.costMicroDollars), 0) FROM ApiCallLogEntity c WHERE c.jobRunId = :id")
    long sumCostMicroDollarsByJobRunId(@Param("id") Long jobRunId);

    /**
     * Returns the columns {@code BatchSummaryDeriver} reads for one job run, oldest call first,
     * without the request and response body columns.
     *
     * @param jobRunId the job run id
     * @return one {@link BatchSummaryCall} per logged call
     */
    @Query("SELECT new com.gregochr.goldenhour.model.BatchSummaryCall("
            + "c.service, c.targetDate, c.targetType, c.evaluationModel, c.customId) "
            + "FROM ApiCallLogEntity c WHERE c.jobRunId = :id ORDER BY c.calledAt ASC")
    List<BatchSummaryCall> findBatchSummaryCallsByJobRunId(@Param("id") Long jobRunId);

    /**
     * Returns the columns the Run Config cost profile needs for every Anthropic call logged since a
     * moment, joined to the owning job run and (left) to the batch's pipeline cycle. The request and
     * response body columns are never selected. Classification, day bucketing and aggregation happen
     * in Java, because H2 and Postgres disagree on date arithmetic.
     *
     * @param since the earliest {@code called_at}, inclusive (UTC)
     * @return one {@link ApiCallCostRow} per call
     */
    @Query("SELECT new com.gregochr.goldenhour.model.ApiCallCostRow("
            + "j.runType, j.startedAt, a.customId, a.isBatch, a.succeeded, "
            + "a.evaluationModel, a.targetDate, a.inputTokens, a.outputTokens, "
            + "a.cacheCreationInputTokens, a.cacheReadInputTokens, a.costMicroDollars, "
            + "a.jobRunId, b.pipelineRunId, p.triggerTime) "
            + "FROM ApiCallLogEntity a JOIN JobRunEntity j ON j.id = a.jobRunId "
            + "LEFT JOIN ForecastBatchEntity b ON b.anthropicBatchId = a.batchId "
            + "LEFT JOIN PipelineRunEntity p ON p.id = b.pipelineRunId "
            + "WHERE a.service = com.gregochr.goldenhour.entity.ServiceName.ANTHROPIC "
            + "AND a.calledAt >= :since")
    List<ApiCallCostRow> findCostRowsSince(@Param("since") LocalDateTime since);

    /**
     * The calls of some job runs summed per service and per batch/synchronous kind, by SQL on the indexed
     * {@code job_run_id}. Backs the Runs "external calls" table; never loads a call row.
     *
     * @param jobRunIds the job runs
     * @return one group per service and kind
     */
    @Query("SELECT new com.gregochr.goldenhour.model.ApiCallGroup("
            + "a.service, a.isBatch, COUNT(a), SUM(a.durationMs), SUM(a.costMicroDollars), "
            + "COUNT(CASE WHEN a.succeeded = false THEN 1 END)) "
            + "FROM ApiCallLogEntity a WHERE a.jobRunId IN :jobRunIds GROUP BY a.service, a.isBatch")
    List<ApiCallGroup> groupCallsByJobRuns(@Param("jobRunIds") Collection<Long> jobRunIds);

    /**
     * The failed calls of some job runs grouped by service, kind and error message (cut to 120 characters in SQL),
     * commonest first.
     *
     * @param jobRunIds the job runs
     * @return one group per distinct error
     */
    @Query("SELECT new com.gregochr.goldenhour.model.ApiCallErrorGroup("
            + "a.service, a.isBatch, SUBSTRING(a.errorMessage, 1, 120), COUNT(a)) "
            + "FROM ApiCallLogEntity a WHERE a.jobRunId IN :jobRunIds AND a.succeeded = false "
            + "AND a.errorMessage IS NOT NULL "
            + "GROUP BY a.service, a.isBatch, SUBSTRING(a.errorMessage, 1, 120) "
            + "ORDER BY COUNT(a) DESC")
    List<ApiCallErrorGroup> groupErrorsByJobRuns(@Param("jobRunIds") Collection<Long> jobRunIds);
}
