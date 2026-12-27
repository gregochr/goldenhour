package com.gregochr.goldenhour.service.evaluation;

import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.TextBlockParam;
import com.anthropic.models.messages.batches.BatchCreateParams;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.exception.ClaudeReplyUnreadableException;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.aurora.ClaudeAuroraInterpreter;
import com.gregochr.goldenhour.service.batch.BatchSubmissionService;
import com.gregochr.goldenhour.service.batch.BatchSubmitResult;
import com.gregochr.goldenhour.service.batch.BatchTriggerSource;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Production {@link EvaluationService}.
 *
 * <p>Wires the Anthropic transports to the per-task-type
 * {@link ResultHandler}s built in Pass 3.2.
 *
 * <p>For the batch path: builds requests via {@link BatchRequestFactory} (forecast)
 * or inline (aurora — different prompt builder), then delegates to
 * {@link BatchSubmissionService#submit}. Result processing happens later via
 * {@link com.gregochr.goldenhour.service.batch.BatchPollingService} → {@link
 * com.gregochr.goldenhour.service.batch.BatchResultProcessor}, which dispatches to the
 * same handlers — so the engine doesn't poll itself.
 *
 * <p>For the synchronous path (Aurora only; forecasts evaluate through the batch path, and
 * {@link #evaluateNow} refuses a forecast task): builds the prompt, calls
 * {@link AnthropicApiClient#createMessage}, drains the SDK response into a
 * {@link ClaudeSyncOutcome}, and dispatches to the Aurora handler in one method call.
 */
@Service
public class EvaluationServiceImpl implements EvaluationService {

    private static final Logger LOG = LoggerFactory.getLogger(EvaluationServiceImpl.class);

    private final BatchSubmissionService batchSubmissionService;
    private final BatchRequestFactory batchRequestFactory;
    private final AnthropicApiClient anthropicApiClient;
    private final ClaudeAuroraInterpreter claudeAuroraInterpreter;
    private final JobRunService jobRunService;
    private final ForecastPromptStore forecastPromptStore;
    private final Map<Class<? extends EvaluationTask>, ResultHandler<?>> handlersByType;
    private final Clock clock;

    /**
     * Constructs the engine.
     *
     * @param batchSubmissionService     unified Anthropic batch submitter
     * @param batchRequestFactory        builds forecast batch requests
     * @param anthropicApiClient         resilient sync Anthropic client
     * @param claudeAuroraInterpreter    aurora system prompt + user message + parser
     * @param jobRunService              creates job runs for the sync path
     * @param resultHandlers             all available {@link ResultHandler} beans;
     *                                   indexed by {@link ResultHandler#taskType}
     * @param forecastPromptStore        records each batch sky request's user message against its
     *                                   pending {@code forecast_evaluation} row
     */
    public EvaluationServiceImpl(BatchSubmissionService batchSubmissionService,
            BatchRequestFactory batchRequestFactory,
            AnthropicApiClient anthropicApiClient,
            ClaudeAuroraInterpreter claudeAuroraInterpreter,
            JobRunService jobRunService,
            List<ResultHandler<?>> resultHandlers,
            ForecastPromptStore forecastPromptStore) {
        this(batchSubmissionService, batchRequestFactory, anthropicApiClient,
                claudeAuroraInterpreter, jobRunService, resultHandlers, forecastPromptStore,
                Clock.systemUTC());
    }

    /**
     * Constructs the engine with an explicit clock (used only for the {@code [BATCH SHARE]}
     * near/far bucket label).
     *
     * @param batchSubmissionService     unified Anthropic batch submitter
     * @param batchRequestFactory        builds forecast batch requests
     * @param anthropicApiClient         resilient sync Anthropic client
     * @param claudeAuroraInterpreter    aurora system prompt + user message + parser
     * @param jobRunService              creates job runs for the sync path
     * @param resultHandlers             all available {@link ResultHandler} beans
     * @param forecastPromptStore        records each batch sky request's user message
     * @param clock                      supplies "today" for the horizon bucket
     */
    @Autowired
    public EvaluationServiceImpl(BatchSubmissionService batchSubmissionService,
            BatchRequestFactory batchRequestFactory,
            AnthropicApiClient anthropicApiClient,
            ClaudeAuroraInterpreter claudeAuroraInterpreter,
            JobRunService jobRunService,
            List<ResultHandler<?>> resultHandlers,
            ForecastPromptStore forecastPromptStore,
            Clock clock) {
        this.clock = clock;
        this.forecastPromptStore = forecastPromptStore;
        this.batchSubmissionService = batchSubmissionService;
        this.batchRequestFactory = batchRequestFactory;
        this.anthropicApiClient = anthropicApiClient;
        this.claudeAuroraInterpreter = claudeAuroraInterpreter;
        this.jobRunService = jobRunService;
        this.handlersByType = new java.util.HashMap<>();
        for (ResultHandler<?> handler : resultHandlers) {
            handlersByType.put(handler.taskType(), handler);
        }
    }

    @Override
    public EvaluationHandle submit(List<? extends EvaluationTask> tasks,
            BatchTriggerSource trigger) {
        return submit(tasks, trigger, null);
    }

    @Override
    public EvaluationHandle submit(List<? extends EvaluationTask> tasks,
            BatchTriggerSource trigger, Long pipelineRunId) {
        return submit(tasks, trigger, pipelineRunId, false);
    }

    @Override
    public EvaluationHandle submit(List<? extends EvaluationTask> tasks,
            BatchTriggerSource trigger, Long pipelineRunId, boolean isRetry) {
        return submitInternal(tasks, trigger, pipelineRunId, isRetry, Set.of());
    }

    @Override
    public EvaluationHandle submitWarmed(List<? extends EvaluationTask> tasks,
            BatchTriggerSource trigger, Long pipelineRunId, Set<String> warmedPrefixes) {
        return submitInternal(tasks, trigger, pipelineRunId, false, warmedPrefixes);
    }

    private EvaluationHandle submitInternal(List<? extends EvaluationTask> tasks,
            BatchTriggerSource trigger, Long pipelineRunId, boolean isRetry,
            Set<String> warmedPrefixes) {
        if (tasks == null || tasks.isEmpty()) {
            return EvaluationHandle.empty();
        }
        java.util.Objects.requireNonNull(trigger, "trigger");

        Class<? extends EvaluationTask> firstType = tasks.get(0).getClass();
        for (EvaluationTask t : tasks) {
            if (!firstType.equals(t.getClass())) {
                throw new IllegalArgumentException(
                        "Mixed-type submit not supported; first=" + firstType.getSimpleName()
                                + " other=" + t.getClass().getSimpleName());
            }
        }

        if (firstType == EvaluationTask.Forecast.class) {
            return submitForecast(castList(tasks, EvaluationTask.Forecast.class), trigger,
                    pipelineRunId, isRetry, warmedPrefixes);
        }
        if (firstType == EvaluationTask.Aurora.class) {
            if (isRetry) {
                throw new IllegalArgumentException("Aurora retry batches are not supported");
            }
            // Aurora batches are not part of an orchestrated cycle today — pass null.
            return submitAurora(castList(tasks, EvaluationTask.Aurora.class), trigger);
        }
        throw new IllegalStateException("Unhandled task type: " + firstType);
    }

    @Override
    public EvaluationResult evaluateNow(EvaluationTask task, BatchTriggerSource trigger) {
        java.util.Objects.requireNonNull(task, "task");
        java.util.Objects.requireNonNull(trigger, "trigger");

        return switch (task) {
            case EvaluationTask.Forecast forecast -> throw new UnsupportedOperationException(
                    "forecasts evaluate through the batch path only (task " + forecast.taskKey() + ")");
            case EvaluationTask.Aurora aurora -> evaluateNowAurora(aurora, trigger);
        };
    }

    private EvaluationHandle submitForecast(List<EvaluationTask.Forecast> tasks,
            BatchTriggerSource trigger, Long pipelineRunId, boolean isRetry,
            Set<String> warmedPrefixes) {
        List<BatchCreateParams.Request> requests = new ArrayList<>(tasks.size());
        // evalRowId -> the sky user message that went into that row's request (batch SKY lane only).
        Map<Long, String> skyPrompts = new java.util.LinkedHashMap<>();
        // system-prompt hash -> the evalRowIds whose request carried that prompt (V182).
        Map<String, List<Long>> skyPromptHashes = new java.util.LinkedHashMap<>();
        // [BATCH SHARE] shadow measurement only: bucket label -> sky tasks with their keys.
        Map<String, List<BatchShareKeys.Candidate>> shareBuckets = new java.util.LinkedHashMap<>();
        for (EvaluationTask.Forecast task : tasks) {
            Long locationId = task.location().getId();
            switch (task.promptKind()) {
                case BLUEBELL -> requests.add(batchRequestFactory.buildBluebellRequest(
                        CustomIdFactory.forBluebell(locationId, task.date(), task.targetType(),
                                task.forced()),
                        task.model(), task.data(), task.model().getMaxTokens()));
                case WOODLAND -> requests.add(batchRequestFactory.buildWoodlandRequest(
                        CustomIdFactory.forWoodland(locationId, task.date(), task.targetType(),
                                task.forced()),
                        task.model(), task.data(), task.model().getMaxTokens()));
                case SKY -> {
                    String customId = CustomIdFactory.forForecast(locationId, task.date(),
                            task.targetType(), task.evalRowId(), task.forced());
                    // No warmed prefix (every path but a scheduled cycle whose primer succeeded)
                    // takes the plain overload, so those requests are untouched by the primer.
                    BatchRequestFactory.ForecastRequest built = warmedPrefixes.isEmpty()
                            ? batchRequestFactory.buildForecastRequestAndPrompt(customId,
                                    task.model(), task.data(), task.model().getMaxTokens())
                            : batchRequestFactory.buildForecastRequestAndPrompt(customId,
                                    task.model(), task.data(), task.model().getMaxTokens(),
                                    warmedPrefixes);
                    requests.add(built.request());
                    recordShareCandidate(shareBuckets, task, built);
                    if (task.evalRowId() != null) {
                        skyPrompts.put(task.evalRowId(), built.userMessage());
                        skyPromptHashes.computeIfAbsent(built.promptHash(), k -> new ArrayList<>())
                                .add(task.evalRowId());
                    }
                }
            }
        }
        logBatchShare(shareBuckets, trigger, isRetry);
        // V182: stamped BEFORE the batch exists. submit() publishes its SUBMITTED row before it
        // returns, so a batch that completes quickly (or an adopted one that already has) can be
        // polled and its row scored by ForecastResultHandler (a full-entity save) before any
        // post-submit stamp ran, which would then write the stale null back. A submission that then
        // fails leaves a hash on rows that were never scored, which no reader looks at.
        forecastPromptStore.stampPromptHashes(skyPromptHashes);
        BatchSubmitResult result = batchSubmissionService.submit(
                requests, BatchType.FORECAST, trigger,
                "EvaluationService forecast (" + trigger + ")",
                pipelineRunId, isRetry,
                tasks.stream().map(EvaluationTask.Forecast::model).distinct().toList());
        if (result != null) {
            // Best-effort and never fails the submission: the store catches its own failures.
            forecastPromptStore.store(skyPrompts);
        }
        return result == null
                ? EvaluationHandle.empty()
                : new EvaluationHandle(result.jobRunId(), result.batchId(),
                        result.requestCount());
    }

    /**
     * Records one sky task's equivalence keys for the {@code [BATCH SHARE]} line. Measurement only:
     * any failure is logged and swallowed, and nothing it touches reaches a request.
     */
    private void recordShareCandidate(Map<String, List<BatchShareKeys.Candidate>> buckets,
            EvaluationTask.Forecast task, BatchRequestFactory.ForecastRequest built) {
        try {
            String prefixKey = batchRequestFactory.cachePrefixKey(task.model(), task.data());
            int maxTokens = task.model().getMaxTokens();
            String settings = ModelRequestSupport.effort(task.model())
                    .map(Object::toString).orElse("default") + "|"
                    + ModelRequestSupport.disablesThinking(task.model()) + "|"
                    + ModelRequestSupport.thinksAdaptively(task.model());
            BatchShareKeys.Keys keys = BatchShareKeys.keysFor(new BatchShareKeys.Input(
                    task.promptKind(), task.forced(), task.evalRowId(), task.data().locationName(),
                    task.date(), task.targetType(), task.data().solarEventTime(),
                    task.model().getModelId(), maxTokens, settings, prefixKey,
                    built.userMessage())).orElse(null);
            String bucket = (prefixKey != null && prefixKey.endsWith("|coastal")
                    ? "coastal" : "inland")
                    + (ForecastHorizon.daysAhead(task.date(), clock) <= 1 ? "-near" : "-far");
            buckets.computeIfAbsent(bucket, k -> new ArrayList<>()).add(
                    new BatchShareKeys.Candidate(task.location().getId(),
                            task.location().getName(), keys));
        } catch (RuntimeException e) {
            LOG.warn("[BATCH SHARE] key computation failed for task {}; submission unaffected",
                    task.taskKey(), e);
        }
    }

    /** Logs one {@code [BATCH SHARE]} INFO line per bucket; never throws. */
    private void logBatchShare(Map<String, List<BatchShareKeys.Candidate>> buckets,
            BatchTriggerSource trigger, boolean isRetry) {
        try {
            buckets.forEach((bucket, candidates) -> {
                BatchShareKeys.Summary s = BatchShareKeys.summarise(candidates);
                LOG.info("[BATCH SHARE] trigger={} retry={} bucket={} tasks={} eligible={} "
                                + "strictShareable={} minuteShareable={} strictGroups={} "
                                + "minuteGroups={}",
                        trigger, isRetry, bucket, s.tasks(), s.eligible(), s.strictShareable(),
                        s.minuteShareable(), s.strictGroups().size(), s.minuteGroups().size());
                s.strictGroups().forEach(g -> LOG.debug("[BATCH SHARE] bucket={} strict group {}",
                        bucket, describe(g)));
                s.minuteGroups().forEach(g -> LOG.debug("[BATCH SHARE] bucket={} minute group {}",
                        bucket, describe(g)));
            });
        } catch (RuntimeException e) {
            LOG.warn("[BATCH SHARE] summary failed; submission unaffected", e);
        }
    }

    private static String describe(List<BatchShareKeys.Candidate> group) {
        return group.stream().map(c -> c.locationId() + "=" + c.locationName())
                .collect(java.util.stream.Collectors.joining(", ", "[", "]"));
    }

    private EvaluationHandle submitAurora(List<EvaluationTask.Aurora> tasks,
            BatchTriggerSource trigger) {
        // Aurora submission is "one task = one batch request listing all locations" by
        // design — see EvaluationTask.Aurora javadoc. We build N independent requests if
        // the caller hands us N tasks, but in practice production always passes a single
        // task because the batch entity is single-row per cron firing.
        List<BatchCreateParams.Request> requests = new ArrayList<>(tasks.size());
        for (EvaluationTask.Aurora task : tasks) {
            String customId = CustomIdFactory.forAurora(task.alertLevel(), task.date());
            String userMessage = claudeAuroraInterpreter.buildUserMessage(
                    task.alertLevel(), task.viableLocations(), task.cloudByLocation(),
                    task.spaceWeather(), task.triggerType(), task.tonightWindow());
            requests.add(BatchCreateParams.Request.builder()
                    .customId(customId)
                    .params(ModelRequestSupport.tune(
                                    BatchCreateParams.Request.Params.builder()
                            .model(task.model().getModelId())
                            .maxTokens(ModelRequestSupport.maxTokens(task.model(),
                                    ClaudeAuroraInterpreter.maxTokensFor(
                                            task.viableLocations().size())))
                            // The JSON contract the parser depends on — see
                            // ClaudeAuroraInterpreter.systemPrompt() for what its absence did.
                            .systemOfTextBlockParams(List.of(TextBlockParam.builder()
                                    .text(ClaudeAuroraInterpreter.systemPrompt()).build()))
                            .addUserMessage(userMessage), task.model())
                            .build())
                    .build());
        }
        BatchSubmitResult result = batchSubmissionService.submit(
                requests, BatchType.AURORA, trigger,
                "EvaluationService aurora (" + trigger + ")");
        return result == null
                ? EvaluationHandle.empty()
                : new EvaluationHandle(result.jobRunId(), result.batchId(),
                        result.requestCount());
    }

    private EvaluationResult evaluateNowAurora(EvaluationTask.Aurora task,
            BatchTriggerSource trigger) {
        AuroraResultHandler handler = (AuroraResultHandler)
                handlersByType.get(EvaluationTask.Aurora.class);
        if (handler == null) {
            throw new IllegalStateException("No AuroraResultHandler registered");
        }
        JobRunEntity jobRun = startSyncJobRun(RunType.AURORA_EVALUATION, task.model());
        ResultContext context = ResultContext.forSync(
                jobRun != null ? jobRun.getId() : null, trigger);

        long start = System.currentTimeMillis();
        ClaudeSyncOutcome outcome;
        try {
            String userMessage = claudeAuroraInterpreter.buildUserMessage(
                    task.alertLevel(), task.viableLocations(), task.cloudByLocation(),
                    task.spaceWeather(), task.triggerType(), task.tonightWindow());
            Message response = anthropicApiClient.createMessage(
                    ModelRequestSupport.tune(MessageCreateParams.builder()
                            .model(task.model().getModelId())
                            .maxTokens(ModelRequestSupport.maxTokens(task.model(),
                                    ClaudeAuroraInterpreter.maxTokensFor(
                                            task.viableLocations().size())))
                            // The JSON contract the parser depends on — see
                            // ClaudeAuroraInterpreter.systemPrompt() for what its absence did.
                            .systemOfTextBlockParams(List.of(TextBlockParam.builder()
                                    .text(ClaudeAuroraInterpreter.systemPrompt()).build()))
                            .addUserMessage(userMessage), task.model())
                            .build());
            ModelRequestSupport.checkStopReason(response);
            String text = response.content().stream()
                    .filter(ContentBlock::isText)
                    .map(ContentBlock::asText)
                    .map(TextBlock::text)
                    .findFirst()
                    .orElseThrow(() -> new ClaudeReplyUnreadableException("Claude returned no text"));
            outcome = ClaudeSyncOutcome.success(text, extractTokens(response),
                    task.model(), System.currentTimeMillis() - start,
                    CacheDiagnostics.from(response));
        } catch (Exception e) {
            LOG.warn("evaluateNow aurora {} failed: {}", task.taskKey(), e.getMessage());
            outcome = ClaudeSyncOutcome.failure(e, task.model(), System.currentTimeMillis() - start);
        }

        EvaluationResult result = handler.handleSyncResult(task, outcome, context);
        completeSyncJobRun(jobRun, outcome.succeeded());
        return result;
    }

    private JobRunEntity startSyncJobRun(RunType runType,
            com.gregochr.goldenhour.entity.EvaluationModel model) {
        try {
            return jobRunService.startRun(runType, false, model);
        } catch (Exception e) {
            LOG.warn("evaluateNow: failed to start job run: {}", e.getMessage());
            return null;
        }
    }

    private void completeSyncJobRun(JobRunEntity jobRun, boolean succeeded) {
        if (jobRun == null) {
            return;
        }
        try {
            jobRunService.completeRun(jobRun, succeeded ? 1 : 0, succeeded ? 0 : 1);
        } catch (Exception e) {
            LOG.warn("evaluateNow: failed to complete job run {}: {}",
                    jobRun.getId(), e.getMessage());
        }
    }

    private TokenUsage extractTokens(Message response) {
        var u = response.usage();
        return TokenUsage.from(u);
    }

    // Narrows a homogeneous task list to its concrete type. submit() has already proven every
    // element has exactly that class, so casting per element can never throw — it just makes the
    // narrowing checked instead of an unchecked blind cast that ignores the witness it was handed.
    private static <T extends EvaluationTask> List<T> castList(
            List<? extends EvaluationTask> tasks, Class<T> type) {
        return tasks.stream().map(type::cast).toList();
    }
}
