package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ApiCallLogEntity;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.TargetEvent;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.repository.ApiCallLogRepository;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.JobRunRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Optional;

/**
 * Service for tracking scheduled job runs and API call timings for observability and debugging.
 */
@Service
public class JobRunService {

    private static final Logger LOG = LoggerFactory.getLogger(JobRunService.class);

    /** Cap on diagnostic raw response bodies stored in {@code api_call_log.response_body}. */
    private static final int RESPONSE_BODY_MAX_CHARS = 16000;

    /** {@code api_call_log.error_type} is {@code VARCHAR(100)} (V99). */
    private static final int ERROR_TYPE_MAX_CHARS = 100;
    private static final int REQUEST_ID_MAX_CHARS = 100;

    private final JobRunRepository jobRunRepository;
    private final ApiCallLogRepository apiCallLogRepository;
    private final ForecastBatchRepository forecastBatchRepository;
    private final CostCalculator costCalculator;
    private final ExchangeRateService exchangeRateService;
    private final ObjectMapper objectMapper;
    private final String appVersion;

    /**
     * Constructs a {@code JobRunService}.
     *
     * @param jobRunRepository        repository for job run entities
     * @param apiCallLogRepository    repository for API call log entities
     * @param forecastBatchRepository repository for forecast batch entities
     * @param costCalculator          service for calculating API call costs
     * @param exchangeRateService     service for fetching exchange rates
     * @param objectMapper            serialises a call's cache diagnostics for {@code api_call_log}
     * @param appVersion              application version stamped on each run, from {@code APP_VERSION}
     */
    public JobRunService(JobRunRepository jobRunRepository,
            ApiCallLogRepository apiCallLogRepository,
            ForecastBatchRepository forecastBatchRepository,
            CostCalculator costCalculator,
            ExchangeRateService exchangeRateService,
            ObjectMapper objectMapper,
            @Value("${APP_VERSION:dev}") String appVersion) {
        this.jobRunRepository = jobRunRepository;
        this.apiCallLogRepository = apiCallLogRepository;
        this.forecastBatchRepository = forecastBatchRepository;
        this.costCalculator = costCalculator;
        this.exchangeRateService = exchangeRateService;
        this.objectMapper = objectMapper;
        this.appVersion = appVersion;
    }

    /**
     * Starts a new job run with the given run type and optional evaluation model.
     *
     * <p>Fetches today's exchange rate and stores it on the run for historical GBP conversion.
     *
     * @param runType            the type of forecast run
     * @param triggeredManually  whether this run was triggered manually (true) or by scheduler (false)
     * @param evaluationModel    the Claude model used (null for WEATHER/TIDE)
     * @return the newly created job run entity
     */
    public JobRunEntity startRun(RunType runType, boolean triggeredManually,
            EvaluationModel evaluationModel) {
        return startRun(runType, triggeredManually, evaluationModel, null);
    }

    /**
     * Starts a new job run with the given run type, evaluation model, and active strategies.
     *
     * <p>Fetches today's exchange rate and stores it on the run for historical GBP conversion.
     *
     * @param runType            the type of forecast run
     * @param triggeredManually  whether this run was triggered manually (true) or by scheduler (false)
     * @param evaluationModel    the Claude model used (null for WEATHER/TIDE)
     * @param activeStrategies   comma-separated list of enabled strategy names, or null
     * @return the newly created job run entity
     */
    public JobRunEntity startRun(RunType runType, boolean triggeredManually,
            EvaluationModel evaluationModel, String activeStrategies) {
        return startRun(runType, triggeredManually, evaluationModel, activeStrategies, null);
    }

    /**
     * Starts a new job run that belongs to a cycle: a cycle's BRIEFING run or the ASK_READY run that follows it.
     *
     * <p>The cycle id is stored on the row at insert (the column is never updated afterwards), so the Runs
     * view can show the run under its cycle.
     *
     * @param runType            the type of forecast run
     * @param triggeredManually  whether this run was triggered manually (true) or by scheduler (false)
     * @param evaluationModel    the Claude model used (null for WEATHER/TIDE)
     * @param activeStrategies   comma-separated list of enabled strategy names, or null
     * @param pipelineRunId      the pipeline run (cycle) that started this run, or null when none did
     * @return the newly created job run entity
     */
    public JobRunEntity startRun(RunType runType, boolean triggeredManually,
            EvaluationModel evaluationModel, String activeStrategies, Long pipelineRunId) {
        Double exchangeRate = null;
        try {
            exchangeRate = exchangeRateService.getCurrentRate();
        } catch (Exception e) {
            LOG.warn("Failed to fetch exchange rate for job run: {}", e.getMessage());
        }

        JobRunEntity jobRun = JobRunEntity.builder()
                .runType(runType)
                .evaluationModel(evaluationModel)
                .startedAt(LocalDateTime.now(ZoneOffset.UTC))
                .locationsProcessed(0)
                .succeeded(0)
                .failed(0)
                .triggeredManually(triggeredManually)
                .exchangeRateGbpPerUsd(exchangeRate)
                .activeStrategies(activeStrategies)
                .pipelineRunId(pipelineRunId)
                .appVersion(appVersion)
                .build();
        return jobRunRepository.save(jobRun);
    }

    /**
     * Records an Anthropic Messages API call, with the model, token usage, failure reason and
     * prompt-cache diagnostics, priced from the tokens.
     *
     * <p>{@code statusCode} is the HTTP status Anthropic answered with, or {@code null} when the
     * call failed without one (a connection failure, an unreadable reply, a refusal, a circuit breaker
     * refusing the call); {@code outcome.succeeded()} is what says whether the call failed. The
     * outcome's {@code errorType} is the {@code EvaluationFailure} vocabulary ({@code anthropic_401},
     * {@code circuit_open}, …), capped to the column's 100 characters. The method is always
     * {@code POST} to the Messages URL.
     *
     * @param jobRunId     the job run ID
     * @param durationMs   duration in milliseconds
     * @param statusCode   HTTP status code, or null when the failure carried none
     * @param responseBody the error's response body, or on a success the reply kept for diagnosis (an aurora
     *                     reply that left places unscored), otherwise null; cut to 16,000 characters
     * @param outcome      whether the call succeeded, and the failure message and type if not
     * @param usage        model, token counts, batch-or-live pricing and cache diagnostics
     * @param target       the sunrise or sunset evaluated, or {@link TargetEvent#NONE}
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logAnthropicApiCall(Long jobRunId, long durationMs, Integer statusCode,
            String responseBody, CallOutcome outcome, ModelUsage usage, TargetEvent target) {
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        TokenUsage tokenUsage = usage.tokenUsage();
        long costMicroDollars = costCalculator.calculateCostMicroDollars(
                usage.model(), tokenUsage, usage.batch());

        ApiCallLogEntity log = ApiCallLogEntity.builder()
                .jobRunId(jobRunId)
                .service(ServiceName.ANTHROPIC)
                .calledAt(now)
                .completedAt(now)
                .durationMs(durationMs)
                .requestMethod("POST")
                .requestUrl("https://api.anthropic.com/v1/messages")
                .statusCode(statusCode)
                .responseBody(truncateRaw(responseBody, RESPONSE_BODY_MAX_CHARS))
                .succeeded(outcome.succeeded())
                .errorMessage(truncate(outcome.errorMessage(), 500))
                .createdAt(now)
                .evaluationModel(usage.model())
                .targetDate(target.date())
                .targetType(target.type())
                .inputTokens(tokenUsage.inputTokens())
                .outputTokens(tokenUsage.outputTokens())
                .cacheCreationInputTokens(tokenUsage.cacheCreationInputTokens())
                .cacheReadInputTokens(tokenUsage.cacheReadInputTokens())
                .isBatch(usage.batch())
                .costMicroDollars(costMicroDollars)
                .errorType(truncate(outcome.errorType(), ERROR_TYPE_MAX_CHARS))
                .requestId(truncate(outcome.requestId(), REQUEST_ID_MAX_CHARS))
                .cacheDiagnostics(serialise(usage.cacheDiagnostics()))
                .build();
        return apiCallLogRepository.save(log);
    }

    /**
     * Records a single batch result row in {@code api_call_log}.
     *
     * <p>Called once per request in a completed Anthropic batch, both for succeeded and
     * errored/expired/canceled results. The resulting rows provide durable, queryable
     * forensic data that survives log rotation.
     *
     * <p>The row is a batch row by definition and is priced at the batch rate, so
     * {@code usage.batch()} is not consulted. When the model is unknown but tokens are present, the
     * cost is priced as SONNET.
     *
     * <p>The raw {@code responseBody} is persisted ONLY for diagnostic cases, currently when the JSON
     * regex fallback was used (Bug B capture), where the outcome's {@code errorType} is a findable
     * marker (e.g. {@code "regex_fallback"}) even though {@code succeeded} may be {@code true}.
     * Happy-path calls pass {@code null}, so {@code response_body} stays NULL. The body is capped at
     * {@value #RESPONSE_BODY_MAX_CHARS} chars.
     *
     * @param jobRunId     the linked job run ID
     * @param batchId      the Anthropic batch ID (e.g. {@code "msgbatch_01..."})
     * @param customId     the per-request custom ID (e.g. {@code "fc-42-2026-04-16-SUNRISE"})
     * @param outcome      whether the request succeeded; its error type is Anthropic's (e.g.
     *                     "overloaded_error") or a diagnostic marker, stored as given
     * @param usage        model (or null if unknown), token counts (or null) and the message's cache
     *                     diagnostics
     * @param target       the target date and type decoded from the custom ID, or
     *                     {@link TargetEvent#NONE}
     * @param responseBody raw response text to persist for diagnosis, or null to store nothing
     */
    public void logBatchResult(Long jobRunId, String batchId, String customId,
            CallOutcome outcome, ModelUsage usage, TargetEvent target, String responseBody) {
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        TokenUsage tokenUsage = usage.tokenUsage();

        long costMicroDollars = 0;
        Long inputTokens = null;
        Long outputTokens = null;
        Long cacheCreationTokens = null;
        Long cacheReadTokens = null;

        if (tokenUsage != null) {
            inputTokens = tokenUsage.inputTokens();
            outputTokens = tokenUsage.outputTokens();
            cacheCreationTokens = tokenUsage.cacheCreationInputTokens();
            cacheReadTokens = tokenUsage.cacheReadInputTokens();
            costMicroDollars = costCalculator.calculateCostMicroDollars(
                    usage.model() != null ? usage.model() : EvaluationModel.SONNET, tokenUsage, true);
        }

        ApiCallLogEntity log = ApiCallLogEntity.builder()
                .jobRunId(jobRunId)
                .service(ServiceName.ANTHROPIC)
                .calledAt(now)
                .completedAt(now)
                .succeeded(outcome.succeeded())
                .errorMessage(truncate(outcome.errorMessage(), 2000))
                .responseBody(truncateRaw(responseBody, RESPONSE_BODY_MAX_CHARS))
                .isBatch(true)
                .costMicroDollars(costMicroDollars)
                .evaluationModel(usage.model())
                .targetDate(target.date())
                .targetType(target.type())
                .inputTokens(inputTokens)
                .outputTokens(outputTokens)
                .cacheCreationInputTokens(cacheCreationTokens)
                .cacheReadInputTokens(cacheReadTokens)
                .customId(customId)
                .errorType(outcome.errorType())
                .batchId(batchId)
                .cacheDiagnostics(serialise(usage.cacheDiagnostics()))
                .build();
        apiCallLogRepository.save(log);
    }

    /**
     * Records a metered non-Anthropic API call, priced from the credit count the provider reported.
     *
     * <p>Exists because a flat per-call price cannot describe a service that bills by the size of
     * the request. WorldTides charges one credit per seven days of tide data, so the same endpoint
     * costs 2 credits for a fortnight and 14 for a quarter — and the flat figure logged for both
     * was out by roughly 6x before the fetch horizon changed. The error message is stored as given,
     * untruncated.
     *
     * <p>Written in a transaction of its own: its only caller, the tide fetch, holds a transaction
     * with the newly bought tides in it, and a failed metrics insert must not mark that one for
     * rollback.
     *
     * @param jobRunId the job run ID
     * @param service  the service name
     * @param exchange the request and what came back (its bodies are not stored)
     * @param outcome  whether the call succeeded, and the error message if not
     * @param credits  credits the provider reported, or null to fall back to the flat estimate
     * @return the newly created API call log entity
     */
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public ApiCallLogEntity logMeteredApiCall(Long jobRunId, ServiceName service,
            HttpExchange exchange, CallOutcome outcome, Integer credits) {
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        ApiCallLogEntity log = ApiCallLogEntity.builder()
                .jobRunId(jobRunId)
                .service(service)
                .calledAt(now)
                .completedAt(now)
                .durationMs(exchange.durationMs())
                .requestMethod(exchange.requestMethod())
                .requestUrl(exchange.requestUrl())
                .statusCode(exchange.statusCode())
                .succeeded(outcome.succeeded())
                .errorMessage(outcome.errorMessage())
                .costMicroDollars(
                        costCalculator.calculateMeteredCostMicroDollars(service, credits))
                .build();
        return apiCallLogRepository.save(log);
    }

    /**
     * Records a single API call made during a job run that used no Claude model: the flat rate
     * for a non-Anthropic service, and {@code 0} for an Anthropic call (which has no tokens to
     * price).
     *
     * @param jobRunId the job run ID
     * @param service  the service name
     * @param exchange the request and what came back
     * @param outcome  whether the call succeeded, and the error message if not
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logApiCall(Long jobRunId, ServiceName service,
            HttpExchange exchange, CallOutcome outcome) {
        return logApiCall(jobRunId, service, exchange, outcome, ModelUsage.NONE);
    }

    /**
     * Records a single API call made during a job run, computing the real token-based cost when
     * the call is an Anthropic call carrying usage.
     *
     * <p>Callers that must persist a custom request URL and request body (for the replay harness)
     * cannot use {@link #logAnthropicApiCall}; this method lets them keep that flexibility while
     * still recording the true micro-dollar cost and token columns from {@code usage}. When the
     * usage carries no tokens, the cost is {@code 0} for Anthropic and the token columns are left
     * null (parity with the failed-call path); non-Anthropic services use the flat rate. The
     * outcome's error message is truncated to 500 characters; its error type is truncated to 100.
     *
     * @param jobRunId the job run ID
     * @param service  the service name
     * @param exchange the request and what came back
     * @param outcome  whether the call succeeded, and the error message if not
     * @param usage    model, token counts (priced at the live rate unless {@code batch}) and the
     *                 response's cache diagnostics; an empty diagnostic stores nothing
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logApiCall(Long jobRunId, ServiceName service,
            HttpExchange exchange, CallOutcome outcome, ModelUsage usage) {
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        TokenUsage tokenUsage = usage.tokenUsage();
        long costMicroDollars = (service == ServiceName.ANTHROPIC)
                ? (tokenUsage != null
                        ? costCalculator.calculateCostMicroDollars(
                                usage.model(), tokenUsage, usage.batch()) : 0L)
                : costCalculator.calculateFlatCostMicroDollars(service);

        ApiCallLogEntity log = ApiCallLogEntity.builder()
                .jobRunId(jobRunId)
                .service(service)
                .calledAt(now)
                .completedAt(now)
                .durationMs(exchange.durationMs())
                .requestMethod(exchange.requestMethod())
                .requestUrl(exchange.requestUrl())
                .requestBody(exchange.requestBody())
                .statusCode(exchange.statusCode())
                .responseBody(exchange.responseBody())
                .succeeded(outcome.succeeded())
                .errorMessage(truncate(outcome.errorMessage(), 500))
                .errorType(truncate(outcome.errorType(), ERROR_TYPE_MAX_CHARS))
                .requestId(truncate(outcome.requestId(), REQUEST_ID_MAX_CHARS))
                .createdAt(now)
                .evaluationModel(usage.model())
                .inputTokens(tokenUsage != null ? tokenUsage.inputTokens() : null)
                .outputTokens(tokenUsage != null ? tokenUsage.outputTokens() : null)
                .cacheCreationInputTokens(
                        tokenUsage != null ? tokenUsage.cacheCreationInputTokens() : null)
                .cacheReadInputTokens(tokenUsage != null ? tokenUsage.cacheReadInputTokens() : null)
                .costMicroDollars(costMicroDollars)
                .cacheDiagnostics(serialise(usage.cacheDiagnostics()))
                .build();
        return apiCallLogRepository.save(log);
    }

    /**
     * Completes a job run with success and failure counts.
     *
     * <p>Aggregates the token-based cost (micro-dollars) across all API calls in the run.
     *
     * @param jobRun   the job run to complete
     * @param succeeded number of successful evaluations
     * @param failed   number of failed evaluations
     * @param dates    list of target dates evaluated in this run (for date range tracking)
     */
    public void completeRun(JobRunEntity jobRun, int succeeded, int failed, List<LocalDate> dates) {
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        long durationMs = ChronoUnit.MILLIS.between(jobRun.getStartedAt(), now);

        // Total cost of all API calls, summed in SQL so the rows (and their text bodies) are not loaded
        long totalCostMicroDollars = apiCallLogRepository.sumCostMicroDollarsByJobRunId(jobRun.getId());

        // Set date range if dates are provided
        if (dates != null && !dates.isEmpty()) {
            LocalDate minDate = dates.stream().min(LocalDate::compareTo).orElse(null);
            LocalDate maxDate = dates.stream().max(LocalDate::compareTo).orElse(null);
            jobRun.setMinTargetDate(minDate);
            jobRun.setMaxTargetDate(maxDate);
        }

        jobRun.setCompletedAt(now);
        jobRun.setDurationMs(durationMs);
        jobRun.setSucceeded(succeeded);
        jobRun.setFailed(failed);
        jobRun.setTotalCostMicroDollars(totalCostMicroDollars);
        jobRunRepository.save(jobRun);
    }

    /**
     * Completes a job run with success and failure counts (overload without date tracking).
     *
     * @param jobRun   the job run to complete
     * @param succeeded number of successful evaluations
     * @param failed   number of failed evaluations
     */
    public void completeRun(JobRunEntity jobRun, int succeeded, int failed) {
        completeRun(jobRun, succeeded, failed, null);
    }

    /**
     * Creates a job run for an Anthropic Batch API submission.
     *
     * <p>The returned entity has {@code completedAt = null} (in progress).
     * Call {@link #updateBatchRunProgress} on each poll and {@link #completeBatchRun}
     * when the batch reaches a terminal state.
     *
     * @param requestCount total number of requests submitted in this batch
     * @param batchId      the Anthropic batch ID (e.g. {@code "msgbatch_01..."})
     * @return the newly created job run entity
     */
    public JobRunEntity startBatchRun(int requestCount, String batchId) {
        Double exchangeRate = null;
        try {
            exchangeRate = exchangeRateService.getCurrentRate();
        } catch (Exception e) {
            LOG.warn("Failed to fetch exchange rate for batch job run: {}", e.getMessage());
        }

        JobRunEntity jobRun = JobRunEntity.builder()
                .runType(RunType.SCHEDULED_BATCH)
                .startedAt(LocalDateTime.now(ZoneOffset.UTC))
                .locationsProcessed(requestCount)
                .succeeded(0)
                .failed(0)
                .triggeredManually(false)
                .exchangeRateGbpPerUsd(exchangeRate)
                .notes("Anthropic batch: " + batchId)
                .appVersion(appVersion)
                .build();
        return jobRunRepository.save(jobRun);
    }

    /**
     * Creates and immediately completes a job run that exists solely to anchor a
     * cycle's per-candidate disposition rows when that cycle submitted no batch.
     *
     * <p>An overnight cycle where every candidate is cached/skipped/triaged
     * submits zero Anthropic batches, so no {@link #startBatchRun} job run is
     * created — yet the collector still recorded a disposition for every
     * candidate (e.g. all {@code SKIPPED_CACHED}). Those rows are exactly the
     * accounting an operator needs to answer "why was nothing evaluated this
     * cycle?", so they must still be persisted and surfaced. This run is their
     * anchor: it shows up in the Job Run list as a zero-cost batch run whose
     * Disposition Breakdown explains the cycle.
     *
     * <p>Completed immediately (no batch to poll), with a distinguishing note so
     * it is not mistaken for a real submission.
     *
     * @param candidateCount number of candidates considered this cycle (for display)
     * @return the id of the newly created, already-completed job run
     */
    public Long startDispositionAnchorRun(int candidateCount) {
        return startDispositionAnchorRun(candidateCount,
                "Disposition-only cycle — no batch submitted (all candidates cached/skipped)");
    }

    /**
     * As {@link #startDispositionAnchorRun(int)}, with the run's note supplied by the caller. Used
     * when the cycle submitted nothing for a reason other than "all cached/skipped", such as the
     * Open-Meteo weather pre-fetch aborting it.
     *
     * @param candidateCount number of candidates considered this cycle (for display)
     * @param notes          the run's note, saying why no batch was submitted
     * @return the id of the newly created, already-completed job run
     */
    public Long startDispositionAnchorRun(int candidateCount, String notes) {
        Double exchangeRate = null;
        try {
            exchangeRate = exchangeRateService.getCurrentRate();
        } catch (Exception e) {
            LOG.warn("Failed to fetch exchange rate for disposition anchor run: {}",
                    e.getMessage());
        }

        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        JobRunEntity jobRun = JobRunEntity.builder()
                .runType(RunType.SCHEDULED_BATCH)
                .startedAt(now)
                .completedAt(now)
                .durationMs(0L)
                .locationsProcessed(candidateCount)
                .succeeded(0)
                .failed(0)
                .totalCostMicroDollars(0L)
                .triggeredManually(false)
                .exchangeRateGbpPerUsd(exchangeRate)
                .notes(notes)
                .appVersion(appVersion)
                .build();
        return jobRunRepository.save(jobRun).getId();
    }

    /**
     * Records the Open-Meteo calls of a batch weather pre-fetch against a job run.
     *
     * <p>The calls were captured as values while the pre-fetch ran, before the run existed. Each
     * becomes one {@code api_call_log} row stamped with its own start time and duration (not the
     * time of writing), so the run's API Call Breakdown shows whether Open-Meteo answered, partly
     * answered, or refused. A failed row's {@code errorMessage} carries the whole story, because the
     * API call DTO does not expose the request URL.
     *
     * @param jobRunId the run the rows are written to
     * @param calls    the pre-fetch calls, in order; null or empty writes nothing
     */
    public void logPrefetchCalls(Long jobRunId, List<PrefetchCall> calls) {
        if (calls == null || calls.isEmpty()) {
            return;
        }
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        List<ApiCallLogEntity> rows = calls.stream().map(call -> ApiCallLogEntity.builder()
                .jobRunId(jobRunId)
                .service(call.service())
                .calledAt(call.calledAt())
                .completedAt(call.calledAt().plus(call.durationMs(), ChronoUnit.MILLIS))
                .durationMs(call.durationMs())
                .requestMethod("GET")
                .requestUrl(call.label())
                .statusCode(call.statusCode())
                .succeeded(call.succeeded())
                .isBatch(false)
                .errorMessage(call.succeeded() ? null : truncate(prefetchFailureText(call), 500))
                .createdAt(now)
                .costMicroDollars(costCalculator.calculateFlatCostMicroDollars(call.service()))
                .build()).toList();
        apiCallLogRepository.saveAll(rows);
    }

    private static String prefetchFailureText(PrefetchCall call) {
        String chunk = call.label().contains("chunk ")
                ? call.label().substring(call.label().indexOf("chunk ") + "chunk ".length()) + ": "
                : "";
        String error = call.error() != null ? call.error() : "failed";
        return chunk + call.coordsRequested() + " coords, " + call.coordsReturned() + " returned, "
                + call.attempts() + (call.attempts() == 1 ? " attempt" : " attempts") + " — " + error;
    }

    /**
     * Updates the progress counters on an in-progress batch job run.
     *
     * <p>Called on each poll while the batch is still processing.
     *
     * @param jobRunId  the job run ID
     * @param succeeded number of requests that have succeeded so far
     * @param failed    number of requests that have errored so far
     */
    public void updateBatchRunProgress(Long jobRunId, int succeeded, int failed) {
        jobRunRepository.findById(jobRunId).ifPresent(jobRun -> {
            jobRun.setSucceeded(succeeded);
            jobRun.setFailed(failed);
            jobRunRepository.save(jobRun);
        });
    }

    /**
     * Completes a batch job run with final success and failure counts.
     *
     * <p>Sets {@code completedAt} and {@code durationMs}. Does not query
     * {@code api_call_log} — batch runs do not log individual API calls.
     *
     * @param jobRunId  the job run ID
     * @param succeeded number of requests that succeeded
     * @param failed    number of requests that errored or were skipped
     */
    public void completeBatchRun(Long jobRunId, int succeeded, int failed) {
        completeBatchRun(jobRunId, succeeded, failed, 0L);
    }

    /**
     * Completes a batch job run with final success/failure counts and cost.
     *
     * <p>Sets {@code completedAt}, {@code durationMs}, and {@code totalCostMicroDollars}.
     * Does not query {@code api_call_log} — batch runs do not log individual API calls.
     *
     * @param jobRunId          the job run ID
     * @param succeeded         number of requests that succeeded
     * @param failed            number of requests that errored or were skipped
     * @param costMicroDollars  total cost in micro-dollars from the batch
     */
    public void completeBatchRun(Long jobRunId, int succeeded, int failed, long costMicroDollars) {
        jobRunRepository.findById(jobRunId).ifPresent(jobRun -> {
            LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
            jobRun.setCompletedAt(now);
            jobRun.setDurationMs(ChronoUnit.MILLIS.between(jobRun.getStartedAt(), now));
            jobRun.setSucceeded(succeeded);
            jobRun.setFailed(failed);
            jobRun.setTotalCostMicroDollars(costMicroDollars);
            jobRunRepository.save(jobRun);
        });
    }

    /**
     * Returns the batch entity linked to a given job run, if any.
     *
     * @param jobRunId the job run ID
     * @return the batch entity if found
     */
    public Optional<ForecastBatchEntity> getBatchForJobRun(Long jobRunId) {
        return forecastBatchRepository.findByJobRunId(jobRunId);
    }

    /**
     * Retrieves recent job runs for a given run type, ordered by start time descending.
     *
     * @param runType the run type to filter by
     * @param limit   maximum number of runs to return
     * @return list of recent job runs
     */
    public List<JobRunEntity> getRecentRuns(RunType runType, int limit) {
        return jobRunRepository.findByRunTypeOrderByStartedAtDescIdDesc(runType,
                PageRequest.of(0, Math.max(limit, 1)));
    }

    /**
     * Retrieves all API calls for a given job run.
     *
     * @param jobRunId the job run ID
     * @return list of API call logs ordered by call time
     */
    public List<ApiCallLogEntity> getApiCallsForRun(Long jobRunId) {
        return apiCallLogRepository.findByJobRunIdOrderByCalledAtAsc(jobRunId);
    }

    /**
     * Retrieves recent job runs by all run types from the last seven days, newest first (id
     * descending breaks start-time ties). The limit is applied in the database.
     *
     * @param limit maximum number of runs to return (across all run types)
     * @return list of recent job runs
     */
    public List<JobRunEntity> getRecentRunsAllTypes(int limit) {
        LocalDateTime since = LocalDateTime.now(ZoneOffset.UTC).minusDays(7);
        return jobRunRepository.findByStartedAtAfterOrderByStartedAtDescIdDesc(since,
                PageRequest.of(0, Math.max(limit, 1)));
    }

    /**
     * Serialises a call's cache diagnostics for {@code api_call_log.cache_diagnostics}: compact JSON,
     * or null when the response carried none. Never fails a log write; a diagnostics value that
     * cannot be written is dropped with a warning.
     */
    private String serialise(CacheDiagnostics diagnostics) {
        if (diagnostics == null || !diagnostics.isPresent()) {
            return null;
        }
        try {
            return objectMapper.writeValueAsString(diagnostics);
        } catch (JsonProcessingException e) {
            LOG.warn("Could not serialise cache diagnostics {}: {}", diagnostics.summary(), e.getMessage());
            return null;
        }
    }

    private static String truncate(String value, int maxLength) {
        if (value == null || value.length() <= maxLength) {
            return value;
        }
        return value.substring(0, maxLength);
    }

    /**
     * Truncates a raw response body for diagnostic storage, appending a visible marker when
     * clipped so a reviewer knows the sample was cut. Null passes through (happy-path calls
     * store no body). The cap is high ({@value #RESPONSE_BODY_MAX_CHARS}) because malformations
     * can appear after a long summary — a tight cap risks clipping the very artifact we capture.
     *
     * @param value     the raw response text, or null
     * @param maxLength the maximum stored length before truncation
     * @return the value unchanged, or truncated with a {@code …[truncated]} marker, or null
     */
    private static String truncateRaw(String value, int maxLength) {
        if (value == null || value.length() <= maxLength) {
            return value;
        }
        return value.substring(0, maxLength) + "…[truncated " + value.length() + " chars]";
    }
}
