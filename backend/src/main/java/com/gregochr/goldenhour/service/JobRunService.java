package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ApiCallLogEntity;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.PrefetchCall;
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
     * Records an Anthropic API call with token usage for accurate cost calculation.
     *
     * @param jobRunId       the job run ID
     * @param durationMs     duration in milliseconds
     * @param statusCode     HTTP status code
     * @param responseBody   response body on error, or null on success
     * @param succeeded      true if the call succeeded
     * @param errorMessage   brief error message if failed, or null
     * @param model          evaluation model (HAIKU, SONNET, or OPUS)
     * @param tokenUsage     token counts from the API response
     * @param isBatch        whether this was a batch API call
     * @param targetDate     target date for forecast evaluations, or null
     * @param targetType     target type (SUNRISE/SUNSET), or null
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logAnthropicApiCall(Long jobRunId,
            long durationMs, Integer statusCode, String responseBody,
            boolean succeeded, String errorMessage, EvaluationModel model,
            TokenUsage tokenUsage, boolean isBatch,
            LocalDate targetDate, TargetType targetType) {
        return logAnthropicApiCall(jobRunId, durationMs, statusCode, responseBody, succeeded,
                errorMessage, model, tokenUsage, isBatch, targetDate, targetType, null);
    }

    /**
     * Records an Anthropic API call with token usage and, for a failure, why it failed.
     *
     * <p>{@code statusCode} is the HTTP status Anthropic answered with, or {@code null} when the
     * call failed without one (a connection failure, an unreadable reply, a refusal, a circuit breaker
     * refusing the call); {@code succeeded} is what says whether the call failed. {@code errorType} is
     * the {@code EvaluationFailure} vocabulary ({@code anthropic_401}, {@code circuit_open}, …),
     * capped to the column's 100 characters.
     *
     * @param jobRunId       the job run ID
     * @param durationMs     duration in milliseconds
     * @param statusCode     HTTP status code, or null when the failure carried none
     * @param responseBody   response body on error, or null on success
     * @param succeeded      true if the call succeeded
     * @param errorMessage   brief error message if failed, or null
     * @param model          evaluation model (HAIKU, SONNET, or OPUS)
     * @param tokenUsage     token counts from the API response
     * @param isBatch        whether this was a batch API call
     * @param targetDate     target date for forecast evaluations, or null
     * @param targetType     target type (SUNRISE/SUNSET), or null
     * @param errorType      short classification of the failure, or null on success
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logAnthropicApiCall(Long jobRunId,
            long durationMs, Integer statusCode, String responseBody,
            boolean succeeded, String errorMessage, EvaluationModel model,
            TokenUsage tokenUsage, boolean isBatch,
            LocalDate targetDate, TargetType targetType, String errorType) {
        return logAnthropicApiCall(jobRunId, durationMs, statusCode, responseBody, succeeded,
                errorMessage, model, tokenUsage, isBatch, targetDate, targetType, errorType,
                CacheDiagnostics.EMPTY);
    }

    /**
     * Records an Anthropic API call with token usage, the failure reason when it failed, and the
     * prompt-cache diagnostics the response carried.
     *
     * @param jobRunId         the job run ID
     * @param durationMs       duration in milliseconds
     * @param statusCode       HTTP status code, or null when the failure carried none
     * @param responseBody     response body on error, or null on success
     * @param succeeded        true if the call succeeded
     * @param errorMessage     brief error message if failed, or null
     * @param model            evaluation model (HAIKU, SONNET, or OPUS)
     * @param tokenUsage       token counts from the API response
     * @param isBatch          whether this was a batch API call
     * @param targetDate       target date for forecast evaluations, or null
     * @param targetType       target type (SUNRISE/SUNSET), or null
     * @param errorType        short classification of the failure, or null on success
     * @param cacheDiagnostics the response's cache diagnostics; null or empty stores nothing
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logAnthropicApiCall(Long jobRunId,
            long durationMs, Integer statusCode, String responseBody,
            boolean succeeded, String errorMessage, EvaluationModel model,
            TokenUsage tokenUsage, boolean isBatch,
            LocalDate targetDate, TargetType targetType, String errorType,
            CacheDiagnostics cacheDiagnostics) {
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        long costMicroDollars = costCalculator.calculateCostMicroDollars(model, tokenUsage, isBatch);

        ApiCallLogEntity log = ApiCallLogEntity.builder()
                .jobRunId(jobRunId)
                .service(ServiceName.ANTHROPIC)
                .calledAt(now)
                .completedAt(now)
                .durationMs(durationMs)
                .requestMethod("POST")
                .requestUrl("https://api.anthropic.com/v1/messages")
                .statusCode(statusCode)
                .responseBody(responseBody)
                .succeeded(succeeded)
                .errorMessage(truncate(errorMessage, 500))
                .createdAt(now)
                .evaluationModel(model)
                .targetDate(targetDate)
                .targetType(targetType)
                .inputTokens(tokenUsage.inputTokens())
                .outputTokens(tokenUsage.outputTokens())
                .cacheCreationInputTokens(tokenUsage.cacheCreationInputTokens())
                .cacheReadInputTokens(tokenUsage.cacheReadInputTokens())
                .isBatch(isBatch)
                .costMicroDollars(costMicroDollars)
                .errorType(truncate(errorType, ERROR_TYPE_MAX_CHARS))
                .cacheDiagnostics(serialise(cacheDiagnostics))
                .build();
        return apiCallLogRepository.save(log);
    }

    /**
     * Records a single batch result row in {@code api_call_log}.
     *
     * <p>Called once per request in a completed Anthropic batch — both for succeeded and
     * errored/expired/canceled results. The resulting rows provide durable, queryable
     * forensic data that survives log rotation.
     *
     * @param jobRunId      the linked job run ID
     * @param batchId       the Anthropic batch ID (e.g. {@code "msgbatch_01..."})
     * @param customId      the per-request custom ID (e.g. {@code "fc-42-2026-04-16-SUNRISE"})
     * @param succeeded     true if the request succeeded, false otherwise
     * @param errorType     Anthropic error type (e.g. "overloaded_error"), or null on success
     * @param errorMessage  Anthropic error message, or null on success
     * @param model         evaluation model, or null if unknown
     * @param tokenUsage    token counts, or null for failed requests
     * @param targetDate    target date decoded from customId, or null
     * @param targetType    target type decoded from customId, or null
     */
    public void logBatchResult(Long jobRunId, String batchId, String customId,
            boolean succeeded,
            String errorType, String errorMessage,
            EvaluationModel model, TokenUsage tokenUsage,
            LocalDate targetDate, TargetType targetType) {
        logBatchResult(jobRunId, batchId, customId, succeeded, errorType, errorMessage,
                model, tokenUsage, targetDate, targetType, null);
    }

    /**
     * Records a batch result with an optional raw {@code response_body}.
     *
     * <p>The raw response is persisted ONLY for diagnostic cases — currently when the JSON
     * regex fallback was used (Bug B capture), where {@code errorType} is set to a findable
     * marker (e.g. {@code "regex_fallback"}) even though {@code succeeded} may be {@code true}.
     * Happy-path calls pass {@code responseBody == null}, so {@code response_body} stays NULL and
     * storage remains trivial. The body is capped at {@value #RESPONSE_BODY_MAX_CHARS} chars.
     *
     * @param jobRunId      the linked job run ID
     * @param batchId       the Anthropic batch ID
     * @param customId      the per-request custom ID
     * @param succeeded     true if the request succeeded
     * @param errorType     error type / diagnostic marker, or null
     * @param errorMessage  error message, or null
     * @param model         evaluation model, or null if unknown
     * @param tokenUsage    token counts, or null
     * @param targetDate    target date decoded from customId, or null
     * @param targetType    target type decoded from customId, or null
     * @param responseBody  raw response text to persist for diagnosis, or null to store nothing
     */
    public void logBatchResult(Long jobRunId, String batchId, String customId,
            boolean succeeded,
            String errorType, String errorMessage,
            EvaluationModel model, TokenUsage tokenUsage,
            LocalDate targetDate, TargetType targetType, String responseBody) {
        logBatchResult(jobRunId, batchId, customId, succeeded, errorType, errorMessage,
                model, tokenUsage, targetDate, targetType, responseBody, CacheDiagnostics.EMPTY);
    }

    /**
     * Records a batch result with an optional raw {@code response_body} and the prompt-cache
     * diagnostics the succeeded message carried.
     *
     * @param jobRunId         the linked job run ID
     * @param batchId          the Anthropic batch ID
     * @param customId         the per-request custom ID
     * @param succeeded        true if the request succeeded
     * @param errorType        error type / diagnostic marker, or null
     * @param errorMessage     error message, or null
     * @param model            evaluation model, or null if unknown
     * @param tokenUsage       token counts, or null
     * @param targetDate       target date decoded from customId, or null
     * @param targetType       target type decoded from customId, or null
     * @param responseBody     raw response text to persist for diagnosis, or null to store nothing
     * @param cacheDiagnostics the message's cache diagnostics; null or empty stores nothing
     */
    public void logBatchResult(Long jobRunId, String batchId, String customId,
            boolean succeeded,
            String errorType, String errorMessage,
            EvaluationModel model, TokenUsage tokenUsage,
            LocalDate targetDate, TargetType targetType, String responseBody,
            CacheDiagnostics cacheDiagnostics) {
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);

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
                    model != null ? model : EvaluationModel.SONNET, tokenUsage, true);
        }

        ApiCallLogEntity log = ApiCallLogEntity.builder()
                .jobRunId(jobRunId)
                .service(ServiceName.ANTHROPIC)
                .calledAt(now)
                .completedAt(now)
                .succeeded(succeeded)
                .errorMessage(truncate(errorMessage, 2000))
                .responseBody(truncateRaw(responseBody, RESPONSE_BODY_MAX_CHARS))
                .isBatch(true)
                .costMicroDollars(costMicroDollars)
                .evaluationModel(model)
                .targetDate(targetDate)
                .targetType(targetType)
                .inputTokens(inputTokens)
                .outputTokens(outputTokens)
                .cacheCreationInputTokens(cacheCreationTokens)
                .cacheReadInputTokens(cacheReadTokens)
                .customId(customId)
                .errorType(errorType)
                .batchId(batchId)
                .cacheDiagnostics(serialise(cacheDiagnostics))
                .build();
        apiCallLogRepository.save(log);
    }

    /**
     * Records a metered non-Anthropic API call, priced from the credit count the provider reported.
     *
     * <p>Exists because a flat per-call price cannot describe a service that bills by the size of
     * the request. WorldTides charges one credit per seven days of tide data, so the same endpoint
     * costs 2 credits for a fortnight and 14 for a quarter — and the flat figure logged for both
     * was out by roughly 6x before the fetch horizon changed.
     *
     * @param jobRunId      the job run ID
     * @param service       the service name
     * @param requestMethod HTTP method, or null
     * @param requestUrl    full request URL
     * @param durationMs    duration in milliseconds
     * @param statusCode    HTTP status code, or null
     * @param succeeded     true if the call succeeded
     * @param errorMessage  brief error message if failed, or null
     * @param credits       credits the provider reported, or null to fall back to the flat estimate
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logMeteredApiCall(Long jobRunId, ServiceName service,
            String requestMethod, String requestUrl, long durationMs, Integer statusCode,
            boolean succeeded, String errorMessage, Integer credits) {
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        ApiCallLogEntity log = ApiCallLogEntity.builder()
                .jobRunId(jobRunId)
                .service(service)
                .calledAt(now)
                .completedAt(now)
                .durationMs(durationMs)
                .requestMethod(requestMethod)
                .requestUrl(requestUrl)
                .statusCode(statusCode)
                .succeeded(succeeded)
                .errorMessage(errorMessage)
                .costMicroDollars(
                        costCalculator.calculateMeteredCostMicroDollars(service, credits))
                .build();
        return apiCallLogRepository.save(log);
    }

    /**
     * Records a single API call made during a job run (legacy method, for non-Anthropic services).
     *
     * @param jobRunId       the job run ID
     * @param service        the service name
     * @param requestMethod  HTTP method (GET, POST, etc.) or null
     * @param requestUrl     full request URL
     * @param requestBody    request body (JSON) or null
     * @param durationMs     duration in milliseconds
     * @param statusCode     HTTP status code or null
     * @param responseBody   response body on error, or null on success
     * @param succeeded      true if the call succeeded
     * @param errorMessage   brief error message if failed, or null
     * @param model          evaluation model for Anthropic calls, or null
     * @param targetDate     target date for forecast evaluations, or null
     * @param targetType     target type (SUNRISE/SUNSET) for forecast evaluations, or null
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logApiCall(Long jobRunId, ServiceName service,
            String requestMethod, String requestUrl, String requestBody,
            long durationMs, Integer statusCode, String responseBody,
            boolean succeeded, String errorMessage, EvaluationModel model,
            LocalDate targetDate, TargetType targetType) {
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        long costMicroDollars = (service == ServiceName.ANTHROPIC)
                ? 0 : costCalculator.calculateFlatCostMicroDollars(service);

        ApiCallLogEntity log = ApiCallLogEntity.builder()
                .jobRunId(jobRunId)
                .service(service)
                .calledAt(now)
                .completedAt(now)
                .durationMs(durationMs)
                .requestMethod(requestMethod)
                .requestUrl(requestUrl)
                .requestBody(requestBody)
                .statusCode(statusCode)
                .responseBody(responseBody)
                .succeeded(succeeded)
                .errorMessage(truncate(errorMessage, 500))
                .createdAt(now)
                .evaluationModel(model)
                .targetDate(targetDate)
                .targetType(targetType)
                .costMicroDollars(costMicroDollars)
                .build();
        return apiCallLogRepository.save(log);
    }

    /**
     * Records a single API call made during a job run (overload without target date/type).
     *
     * @param jobRunId       the job run ID
     * @param service        the service name
     * @param requestMethod  HTTP method (GET, POST, etc.) or null
     * @param requestUrl     full request URL
     * @param requestBody    request body (JSON) or null
     * @param durationMs     duration in milliseconds
     * @param statusCode     HTTP status code or null
     * @param responseBody   response body on error, or null on success
     * @param succeeded      true if the call succeeded
     * @param errorMessage   brief error message if failed, or null
     * @param model          evaluation model for Anthropic calls, or null
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logApiCall(Long jobRunId, ServiceName service,
            String requestMethod, String requestUrl, String requestBody,
            long durationMs, Integer statusCode, String responseBody,
            boolean succeeded, String errorMessage, EvaluationModel model) {
        return logApiCall(jobRunId, service, requestMethod, requestUrl, requestBody,
                durationMs, statusCode, responseBody, succeeded, errorMessage, model,
                (LocalDate) null, (TargetType) null);
    }

    /**
     * Records a single API call made during a job run, computing the real token-based cost when
     * the call is an Anthropic call carrying usage.
     *
     * <p>Callers that must persist a custom request URL and request body (for the replay harness)
     * cannot use {@link #logAnthropicApiCall}; this overload lets them keep that flexibility while
     * still recording the true micro-dollar cost and token columns from {@code tokenUsage}. When
     * {@code tokenUsage} is {@code null}, the cost is {@code 0} for Anthropic and the token columns
     * are left null (parity with the failed-call path); non-Anthropic services use the flat rate.
     *
     * @param jobRunId       the job run ID
     * @param service        the service name
     * @param requestMethod  HTTP method (GET, POST, etc.) or null
     * @param requestUrl     full request URL
     * @param requestBody    request body (JSON) or null
     * @param durationMs     duration in milliseconds
     * @param statusCode     HTTP status code or null
     * @param responseBody   response body on error, or null on success
     * @param succeeded      true if the call succeeded
     * @param errorMessage   brief error message if failed, or null
     * @param model          evaluation model for Anthropic calls, or null
     * @param tokenUsage     token counts from the Anthropic response, or null
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logApiCall(Long jobRunId, ServiceName service,
            String requestMethod, String requestUrl, String requestBody,
            long durationMs, Integer statusCode, String responseBody,
            boolean succeeded, String errorMessage, EvaluationModel model,
            TokenUsage tokenUsage) {
        return logApiCall(jobRunId, service, requestMethod, requestUrl, requestBody, durationMs,
                statusCode, responseBody, succeeded, errorMessage, model, tokenUsage,
                CacheDiagnostics.EMPTY, null);
    }

    /**
     * As the overload taking a {@link TokenUsage}, also recording the prompt-cache diagnostics the
     * Anthropic response carried.
     *
     * @param jobRunId         the job run ID
     * @param service          the service name
     * @param requestMethod    HTTP method (GET, POST, etc.) or null
     * @param requestUrl       full request URL
     * @param requestBody      request body (JSON) or null
     * @param durationMs       duration in milliseconds
     * @param statusCode       HTTP status code or null
     * @param responseBody     response body on error, or null on success
     * @param succeeded        true if the call succeeded
     * @param errorMessage     brief error message if failed, or null
     * @param model            evaluation model for Anthropic calls, or null
     * @param tokenUsage       token counts from the Anthropic response, or null
     * @param cacheDiagnostics the response's cache diagnostics; null or empty stores nothing
     * @param errorType        short classification of the failure (for example
     *                         {@code anthropic_400_contract_spend_limit_reached}), clipped to
     *                         {@value #ERROR_TYPE_MAX_CHARS} characters, or null on success
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logApiCall(Long jobRunId, ServiceName service,
            String requestMethod, String requestUrl, String requestBody,
            long durationMs, Integer statusCode, String responseBody,
            boolean succeeded, String errorMessage, EvaluationModel model,
            TokenUsage tokenUsage, CacheDiagnostics cacheDiagnostics, String errorType) {
        LocalDateTime now = LocalDateTime.now(ZoneOffset.UTC);
        long costMicroDollars = (service == ServiceName.ANTHROPIC)
                ? (tokenUsage != null
                        ? costCalculator.calculateCostMicroDollars(model, tokenUsage, false) : 0L)
                : costCalculator.calculateFlatCostMicroDollars(service);

        ApiCallLogEntity log = ApiCallLogEntity.builder()
                .jobRunId(jobRunId)
                .service(service)
                .calledAt(now)
                .completedAt(now)
                .durationMs(durationMs)
                .requestMethod(requestMethod)
                .requestUrl(requestUrl)
                .requestBody(requestBody)
                .statusCode(statusCode)
                .responseBody(responseBody)
                .succeeded(succeeded)
                .errorMessage(truncate(errorMessage, 500))
                .errorType(truncate(errorType, ERROR_TYPE_MAX_CHARS))
                .createdAt(now)
                .evaluationModel(model)
                .inputTokens(tokenUsage != null ? tokenUsage.inputTokens() : null)
                .outputTokens(tokenUsage != null ? tokenUsage.outputTokens() : null)
                .cacheCreationInputTokens(
                        tokenUsage != null ? tokenUsage.cacheCreationInputTokens() : null)
                .cacheReadInputTokens(tokenUsage != null ? tokenUsage.cacheReadInputTokens() : null)
                .costMicroDollars(costMicroDollars)
                .cacheDiagnostics(serialise(cacheDiagnostics))
                .build();
        return apiCallLogRepository.save(log);
    }

    /**
     * Records a single API call made during a job run (for non-Anthropic services).
     *
     * @param jobRunId       the job run ID
     * @param service        the service name
     * @param requestMethod  HTTP method (GET, POST, etc.) or null
     * @param requestUrl     full request URL
     * @param requestBody    request body (JSON) or null
     * @param durationMs     duration in milliseconds
     * @param statusCode     HTTP status code or null
     * @param responseBody   response body on error, or null on success
     * @param succeeded      true if the call succeeded
     * @param errorMessage   brief error message if failed, or null
     * @return the newly created API call log entity
     */
    public ApiCallLogEntity logApiCall(Long jobRunId, ServiceName service,
            String requestMethod, String requestUrl, String requestBody,
            long durationMs, Integer statusCode, String responseBody,
            boolean succeeded, String errorMessage) {
        return logApiCall(jobRunId, service, requestMethod, requestUrl, requestBody,
                durationMs, statusCode, responseBody, succeeded, errorMessage, null);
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
