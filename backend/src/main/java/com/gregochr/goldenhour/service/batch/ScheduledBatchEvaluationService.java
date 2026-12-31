package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.OpenMeteoSource;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import com.gregochr.goldenhour.service.aurora.AuroraOrchestrator;
import com.gregochr.goldenhour.service.aurora.TriggerType;
import com.gregochr.goldenhour.service.aurora.AuroraNightWindows;
import com.gregochr.goldenhour.service.aurora.WeatherTriageService;
import com.gregochr.goldenhour.service.evaluation.EvaluationHandle;
import com.gregochr.goldenhour.service.evaluation.EvaluationService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import com.gregochr.goldenhour.service.batch.ScheduledBuckets.BucketOutcome;
import com.gregochr.goldenhour.service.batch.ScheduledBuckets.LabeledBucket;
import com.gregochr.goldenhour.util.ForecastHorizon;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;
import java.util.function.Supplier;

/**
 * Submits forecast and aurora evaluations to the Anthropic Batch API for cost-efficient
 * asynchronous processing.
 *
 * <p>FORECAST batch: one request per GO/MARGINAL location in the current daily briefing.
 * The {@code customId} uses the safe format {@code "fc-{locationId}-{date}-{targetType}"}
 * (e.g. {@code "fc-42-2026-04-16-SUNRISE"}) so {@link BatchResultProcessor} can look up
 * the location by ID and route results to the correct evaluation cache entry.
 *
 * <p>AURORA batch: a single request containing the full multi-location aurora prompt
 * (identical structure to the real-time path). The {@code customId} uses the format
 * {@code "au-{alertLevel}-{date}"} (e.g. {@code "au-MODERATE-2026-04-16"}).
 *
 * <p>Both jobs are registered with {@link DynamicSchedulerService} and controlled via
 * the Scheduler admin UI.
 */
@Service
public class ScheduledBatchEvaluationService {

    private static final Logger LOG = LoggerFactory.getLogger(ScheduledBatchEvaluationService.class);

    private final ModelSelectionService modelSelectionService;
    private final NoaaSwpcClient noaaSwpcClient;
    private final WeatherTriageService weatherTriageService;
    private final AuroraOrchestrator auroraOrchestrator;
    private final LocationRepository locationRepository;
    private final AuroraProperties auroraProperties;
    private final DynamicSchedulerService dynamicSchedulerService;
    private final EvaluationService evaluationService;
    private final ForecastTaskCollector forecastTaskCollector;
    private final SubmissionDispositions dispositions;
    private final ScheduledBuckets buckets;
    private final java.time.Clock clock;
    private final BatchCachePrimer batchCachePrimer;
    private final AuroraNightWindows nightWindows;

    /**
     * No-op between-steps hook for paths that do not split the submit into
     * distinct {@code STABILITY_RECLASSIFY} + {@code FORECAST_BATCH_SUBMIT}
     * phases (legacy admin submit, nightly's single SUBMIT phase).
     */
    private static final Consumer<ReclassSummary> NO_OP_BETWEEN_STEPS = s -> { };

    /** Prevents concurrent forecast batch submissions. */
    private final AtomicBoolean forecastBatchRunning = new AtomicBoolean(false);

    /** Prevents concurrent aurora batch submissions. */
    private final AtomicBoolean auroraBatchRunning = new AtomicBoolean(false);

    /**
     * Constructs the batch evaluation service.
     *
     * @param modelSelectionService       resolves the active Claude model for aurora
     * @param noaaSwpcClient              NOAA SWPC space weather data client
     * @param weatherTriageService        aurora weather triage
     * @param auroraOrchestrator          derives alert level from space weather data
     * @param locationRepository          location JPA repository for Bortle-filtered candidates
     * @param auroraProperties            aurora configuration (Bortle thresholds)
     * @param dynamicSchedulerService     scheduler to register job targets
     * @param evaluationService           Pass 3.2 engine — builds requests + submits + processes
     * @param forecastTaskCollector       Pass 3.2.1 collector — task construction + triage + bucketing
     * @param dispositionService          persists per-candidate disposition rows tied to the cycle's first job_run
     * @param jobRunService               creates the disposition-anchor run for zero-batch cycles
     * @param clock                       supplies "today" for the batch-breakdown log line,
     *                                    resolved in {@code Europe/London} by {@link ForecastHorizon}
     * @param batchCachePrimer            warms the sky prompt cache before the buckets submit;
     *                                    fail-open, never throws
     * @param pipelineRunRepository       links a report-only anchor run to its pipeline cycle
     * @param nightWindows                the dark hours the aurora batch judges cloud over
     */
    public ScheduledBatchEvaluationService(
            ModelSelectionService modelSelectionService,
            NoaaSwpcClient noaaSwpcClient,
            WeatherTriageService weatherTriageService,
            AuroraOrchestrator auroraOrchestrator,
            LocationRepository locationRepository,
            AuroraProperties auroraProperties,
            DynamicSchedulerService dynamicSchedulerService,
            EvaluationService evaluationService,
            ForecastTaskCollector forecastTaskCollector,
            ForecastDispositionService dispositionService,
            JobRunService jobRunService,
            java.time.Clock clock,
            BatchCachePrimer batchCachePrimer,
            PipelineRunRepository pipelineRunRepository,
            AuroraNightWindows nightWindows) {
        this.batchCachePrimer = batchCachePrimer;
        this.nightWindows = nightWindows;
        this.modelSelectionService = modelSelectionService;
        this.noaaSwpcClient = noaaSwpcClient;
        this.weatherTriageService = weatherTriageService;
        this.auroraOrchestrator = auroraOrchestrator;
        this.locationRepository = locationRepository;
        this.auroraProperties = auroraProperties;
        this.dynamicSchedulerService = dynamicSchedulerService;
        this.evaluationService = evaluationService;
        this.forecastTaskCollector = forecastTaskCollector;
        this.dispositions = new SubmissionDispositions(dispositionService, jobRunService,
                pipelineRunRepository);
        this.buckets = new ScheduledBuckets(clock);
        this.clock = clock;
    }

    /**
     * Registers the aurora batch job target with the dynamic scheduler.
     *
     * <p>The {@code near_term_batch_evaluation} target is registered by
     * {@code PipelineOrchestrator} since V102 — the cron now invokes
     * the orchestrator's {@code runNightlyCycle()} rather than this service's
     * {@code submitForecastBatch()} directly. The orchestrator calls
     * {@link #submitForecastBatchForPipelineRun(Long)} as its first phase so
     * batches are tagged with the cycle id.
     */
    @PostConstruct
    public void registerJobTargets() {
        dynamicSchedulerService.registerJobTarget(
                "aurora_batch_evaluation", this::submitAuroraBatch);
    }

    /**
     * Forcibly resets both batch-running guards to {@code false}.
     *
     * <p>Under normal operation the {@code finally} block of each submission method always
     * clears its guard, so this method should never need to be called. It exists as an admin
     * escape hatch in case a guard somehow becomes stuck (e.g. during in-process debugging or an
     * unrecoverable JVM-level failure that bypassed the finally block).
     */
    public void resetBatchGuards() {
        LOG.warn("Batch guards manually reset by admin");
        forecastBatchRunning.set(false);
        auroraBatchRunning.set(false);
    }

    /**
     * Cycle-aware variant called by {@code PipelineOrchestrator}: every
     * {@code forecast_batch} row it produces is tagged with the given {@code pipelineRunId}
     * so the orchestrator can detect cycle completion later via a single DB query.
     *
     * <p>Defaults to the nightly cycle's candidate strategy + eligibility policy.
     * Callers that need a different cycle's behaviour use
     * {@link #submitForecastBatchForPipelineRun(Long, CandidateCollectionStrategy,
     * EligibilityPolicy)} directly.
     *
     * @param pipelineRunId orchestrated cycle id
     * @return {@code true} if this call submitted the cycle's batches; {@code false}
     *         if the submission guard was already held and this call was dropped
     */
    public boolean submitForecastBatchForPipelineRun(Long pipelineRunId) {
        return submitForecastBatchForPipelineRun(pipelineRunId,
                NightlyCandidateCollectionStrategy.INSTANCE,
                NightlyEligibilityPolicy.INSTANCE);
    }

    /**
     * Cycle-aware variant with default (non-ephemeral, single-phase) semantics.
     * Delegates to {@link #submitForecastBatchForPipelineRun(Long,
     * CandidateCollectionStrategy, EligibilityPolicy, boolean, Consumer)} with
     * {@code ephemeral=false} and a no-op between-steps hook — i.e. the nightly
     * behaviour: classify-and-publish, one combined submit step.
     *
     * @param pipelineRunId        orchestrated cycle id
     * @param candidateStrategy    filter deciding which event slots enter the candidate set
     * @param eligibilityPolicy    per-candidate include/skip decision function
     * @return {@code true} if this call submitted the cycle's batches; {@code false}
     *         if the submission guard was already held and this call was dropped
     */
    public boolean submitForecastBatchForPipelineRun(Long pipelineRunId,
            CandidateCollectionStrategy candidateStrategy,
            EligibilityPolicy eligibilityPolicy) {
        return submitForecastBatchForPipelineRun(pipelineRunId, candidateStrategy, eligibilityPolicy,
                false, NO_OP_BETWEEN_STEPS)
                .submitted();
    }

    /**
     * Fully-parameterised cycle-aware variant. The strategy + policy are the only
     * difference between cycles; the rest of the submit pipeline (briefing read,
     * weather pre-fetch, cloud pre-fetch, triage, bucketing, submission, disposition
     * persistence) is one shared code path. Used by the orchestrator for any cycle
     * type.
     *
     * <p><b>The collect→submit seam is one guarded critical section.</b> The
     * {@code betweenCollectAndSubmit} hook fires after collection (which includes
     * the stability re-classification + cost-gate) and before the batches are
     * submitted, while the concurrency guard is still held — so a concurrent
     * trigger cannot interleave between the two steps. This is how the orchestrator
     * records intraday's {@code STABILITY_RECLASSIFY} phase around collection and
     * {@code FORECAST_BATCH_SUBMIT} around submission without splitting the logic
     * into two divergent paths: nightly passes a no-op hook (one SUBMIT phase),
     * intraday passes a hook that closes RECLASSIFY and opens SUBMIT.
     *
     * @param pipelineRunId          orchestrated cycle id
     * @param candidateStrategy      filter deciding which event slots enter the candidate set
     * @param eligibilityPolicy      per-candidate include/skip decision function
     * @param ephemeral              when {@code true}, the stability re-classification
     *                               is computed for gating but the snapshot is NOT
     *                               published (intraday); nightly passes {@code false}
     * @param betweenCollectAndSubmit hook invoked with the cost-gate summary after
     *                               collection and before submission (used for
     *                               cycle-specific phase recording)
     * @return {@link ForecastBatchSubmissionOutcome#submitted()} is {@code true} if this call
     *         acquired the submission guard and ran the submission; {@code false} if another
     *         submission was already in progress and this call was dropped without submitting
     *         anything. A caller that creates a pipeline run for this call (the orchestrator)
     *         MUST NOT treat {@code false} as success — the cycle submitted no
     *         batches of its own and must not proceed to wait-for-completion or
     *         briefing, which would otherwise brief from the other run's
     *         in-flight (or stale cached) state. When {@code submitted()} is {@code true}, the
     *         outcome's {@link ForecastBatchSubmissionOutcome#summary() summary} tells the
     *         caller whether every bucket this call attempted actually reached Anthropic —
     *         see {@link BatchSubmissionSummary#allSucceeded()}.
     */
    public ForecastBatchSubmissionOutcome submitForecastBatchForPipelineRun(Long pipelineRunId,
            CandidateCollectionStrategy candidateStrategy,
            EligibilityPolicy eligibilityPolicy,
            boolean ephemeral,
            Consumer<ReclassSummary> betweenCollectAndSubmit) {
        java.util.Objects.requireNonNull(pipelineRunId, "pipelineRunId");
        java.util.Objects.requireNonNull(candidateStrategy, "candidateStrategy");
        java.util.Objects.requireNonNull(eligibilityPolicy, "eligibilityPolicy");
        java.util.Objects.requireNonNull(betweenCollectAndSubmit, "betweenCollectAndSubmit");
        if (!forecastBatchRunning.compareAndSet(false, true)) {
            LOG.warn("Forecast batch already running — orchestrator trigger dropped "
                    + "(pipelineRunId={})", pipelineRunId);
            return ForecastBatchSubmissionOutcome.dropped();
        }
        try {
            return doSubmitForecastBatch(pipelineRunId, candidateStrategy,
                    eligibilityPolicy, ephemeral, betweenCollectAndSubmit);
        } finally {
            forecastBatchRunning.set(false);
        }
    }

    /**
     * Whether a forecast submission holds the guard now. Only a hint: the guard may be taken or freed at once.
     *
     * @return {@code true} while a forecast submission is running
     */
    public boolean isForecastSubmissionRunning() {
        return forecastBatchRunning.get();
    }

    /**
     * Submits a forecast batch filtered to the given region IDs, using the same triage
     * and stability gates as the overnight scheduled job.
     *
     * @param regionIds region IDs to include — null or empty means all regions
     * @return submission result, or null if no requests were built
     */
    public BatchSubmitResult submitScheduledBatchForRegions(List<Long> regionIds) {
        if (!forecastBatchRunning.compareAndSet(false, true)) {
            LOG.warn("Forecast batch already running — skipping concurrent trigger");
            return null;
        }
        try {
            return doSubmitForecastBatchForRegions(regionIds);
        } finally {
            forecastBatchRunning.set(false);
        }
    }

    /**
     * Builds and submits an aurora evaluation batch to the Anthropic Batch API.
     *
     * <p>Guards against concurrent submissions with an {@link AtomicBoolean}. The
     * {@code finally} block guarantees the guard is always cleared, even if
     * {@link #doSubmitAuroraBatch()} throws.
     *
     * <p>Fetches current NOAA SWPC data, derives the alert level, and runs weather triage.
     * Submits a single batch request if any locations pass triage. Skips submission if the
     * alert level is QUIET or no locations are viable.
     */
    public void submitAuroraBatch() {
        if (!auroraBatchRunning.compareAndSet(false, true)) {
            LOG.warn("Aurora batch already running — skipping concurrent trigger");
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Already running — skipped");
            return;
        }
        try {
            doSubmitAuroraBatch();
        } finally {
            auroraBatchRunning.set(false);
        }
    }

    /**
     * The days-ahead threshold separating near-term from far-term batches.
     * Tasks with {@code daysAhead <= NEAR_TERM_MAX_DAYS} go to the near-term batch;
     * tasks with {@code daysAhead > NEAR_TERM_MAX_DAYS} go to the far-term batch
     * (subject to stability gating).
     */
    static final int NEAR_TERM_MAX_DAYS = 1;

    /**
     * Core forecast batch logic, split into two steps around a hook. Step 1
     * (collect) delegates briefing read, weather + cloud pre-fetch, triage,
     * stability re-classification + cost-gate, and bucketing to
     * {@link ForecastTaskCollector}. The {@code betweenCollectAndSubmit} hook
     * then fires with the cost-gate summary (this is the seam the orchestrator
     * uses to record intraday's RECLASSIFY→SUBMIT phase boundary). Step 2
     * (submit) sends each non-empty bucket via {@link EvaluationService} and
     * persists the cycle's dispositions.
     *
     * <p>Both nightly and intraday run these same two steps; only the hook
     * differs (no-op for nightly, phase-transition for intraday).
     *
     * @param pipelineRunId            orchestrated cycle id to tag the submitted batches
     *                                 with, or {@code null} for legacy cron-direct invocations
     * @param candidateStrategy        cycle-specific event-window filter
     * @param eligibilityPolicy        cycle-specific stability decision function
     * @param ephemeral                whether the stability snapshot write-through is suppressed
     * @param betweenCollectAndSubmit  hook invoked with the cost-gate summary between steps
     */
    private ForecastBatchSubmissionOutcome doSubmitForecastBatch(Long pipelineRunId,
            CandidateCollectionStrategy candidateStrategy,
            EligibilityPolicy eligibilityPolicy,
            boolean ephemeral,
            Consumer<ReclassSummary> betweenCollectAndSubmit) {
        ScheduledBatchTasks tasks = forecastTaskCollector.collectScheduledBatches(
                candidateStrategy, eligibilityPolicy, ephemeral);

        // Hook fires between collect and submit, inside the concurrency guard.
        // Nightly: no-op. Intraday: closes STABILITY_RECLASSIFY, opens
        // FORECAST_BATCH_SUBMIT — so the cost-gate decision is a truthfully-timed
        // phase of its own. Fires with the ORIGINAL dispositions (before any
        // submission-failure rewrite below) — the cost-gate summary is about
        // collection's decisions, made before submission is even attempted, and
        // must reflect them exactly as collected.
        betweenCollectAndSubmit.accept(ReclassSummary.from(tasks.dispositions()));

        BatchSubmissionSummary summary = submitBuckets(pipelineRunId, tasks);
        WeatherPrefetchReport prefetch = tasks.weatherPrefetch();
        return ForecastBatchSubmissionOutcome.ran(summary,
                prefetch != null && prefetch.aborted() ? prefetch : null);
    }

    /**
     * The Open-Meteo cool-off in force right now, for a cycle retry's guard (it must not run into a new pause).
     *
     * @return the in-force cool-off, or empty when none is
     */
    public java.util.Optional<OpenMeteoClient.CoolOffState> currentOpenMeteoCoolOff() {
        return forecastTaskCollector.currentOpenMeteoCoolOff();
    }

    /**
     * Runs the cache primer for the cycle's four SKY buckets and returns the prefixes it warmed
     * (empty on any failure, so every request is then built exactly as before the primer existed).
     * The primer never throws; the catch is a second line of defence.
     */
    private Set<String> primeCacheSafely(ScheduledBatchTasks tasks) {
        try {
            BatchCachePrimer.PrimeResult result = batchCachePrimer.prime(List.of(tasks.nearInland(),
                    tasks.nearCoastal(), tasks.farInland(), tasks.farCoastal()));
            return result == null ? Set.of() : result.warmedPrefixes();
        } catch (RuntimeException e) {
            LOG.warn("[BATCH PRIMER] Primer threw despite its fail-open contract - submitting the "
                    + "buckets regardless: {}", e.toString());
            return Set.of();
        }
    }

    /**
     * Submission step: sends each non-empty bucket to the Batch API and persists
     * the cycle's dispositions. Shared by every cycle type.
     *
     * @param pipelineRunId orchestrated cycle id to tag batches with, or {@code null}
     * @param tasks         the bucketed tasks + dispositions from collection
     * @return per-bucket submission accounting for this cycle
     */
    private BatchSubmissionSummary submitBuckets(Long pipelineRunId, ScheduledBatchTasks tasks) {
        // NOTE: deliberately no `if (tasks.isEmpty()) return;` here. PR #112
        // removed that early-return so the cycle's dispositions persist
        // unconditionally (the all-cached / all-skipped cycle still produced a
        // full disposition list that the guard used to drop). The strategy +
        // policy parameters from the orchestrator-extraction change thread
        // through unchanged.

        // Submit each non-empty bucket; capture the first non-null jobRunId so
        // every disposition the collector accumulated (across all four buckets,
        // plus skips) can be persisted against the cycle's representative
        // job_run. The other buckets create their own job_runs for cost/API
        // tracking but do not re-persist dispositions.
        //
        // cycleJobRunId stays null when no bucket is submitted — the all-cached /
        // all-skipped / all-triaged cycle. That is exactly the case where the
        // earlier `if (tasks.isEmpty()) return;` guard silently dropped the
        // collector's dispositions before persistence. Persistence is now
        // unconditional (see SubmissionDispositions) and the empty case
        // gets a disposition-anchor run instead of being discarded.
        Long cycleJobRunId = null;
        // Per-bucket outcome, in submission order — the input to the disposition
        // rewrite below and to the BatchSubmissionSummary this method returns.
        List<BucketOutcome> bucketOutcomes = new ArrayList<>();
        // Every non-empty bucket this cycle WOULD submit, in submission order, built before any
        // of them is actually attempted — so if one orphans, persistOnOrphan can find every
        // bucket queued AFTER it (never attempted at all) from the same list this loop walks.
        List<LabeledBucket> allNonEmptyBuckets = ScheduledBuckets.buildNonEmptyBuckets(tasks);

        // Warm the sky system-prompt cache first (one one-request primer batch per distinct
        // prefix) so the buckets below read it instead of each writing it. Fail-open: the primer
        // catches everything itself and waits at most its own cap, so nothing it does can change
        // which buckets are submitted below, or their arguments.
        Set<String> warmedPrefixes = primeCacheSafely(tasks);

        for (LabeledBucket bucket : allNonEmptyBuckets) {
            EvaluationHandle h;
            try {
                h = submitBucketSafely(bucket.tasks(), pipelineRunId, bucket.label(),
                        bucket.skyPrompt() ? warmedPrefixes : Set.of());
            } catch (OrphanedBatchException e) {
                dispositions.persistOnOrphan(pipelineRunId, cycleJobRunId, tasks, bucketOutcomes,
                        allNonEmptyBuckets, bucket.label(), e);
                throw e;
            }
            cycleJobRunId = firstNonNull(cycleJobRunId, h.jobRunId());
            buckets.logBatchBreakdown(bucket.tasks(), bucket.label(), h);
            bucketOutcomes.add(new BucketOutcome(bucket.label(), bucket.tasks(), h.batchId() != null));
        }

        dispositions.persistCycle(pipelineRunId, cycleJobRunId, tasks, bucketOutcomes);

        // Attempted vs actually submitted: the 2026-09-29 honesty fix (see logForecastSplit).
        int bucketsAttempted = allNonEmptyBuckets.size();
        int bucketsSubmitted = (int) bucketOutcomes.stream().filter(BucketOutcome::success).count();
        ScheduledBuckets.logForecastSplit(tasks, bucketsSubmitted, bucketsAttempted, pipelineRunId);
        return ScheduledBuckets.toSummary(bucketOutcomes, bucketsAttempted, bucketsSubmitted);
    }

    /**
     * Submits one bucket, converting most failures into the ordinary "this bucket failed" shape
     * the rest of {@link #submitBuckets} already handles ({@link EvaluationHandle#empty()}) —
     * except {@link OrphanedBatchException}, which is deliberately let through rather than
     * swallowed here.
     *
     * <p><b>Why request-building exceptions need this at all.</b> {@code
     * EvaluationServiceImpl#submitForecast} builds each request ({@code BatchRequestFactory}'s
     * builders, {@code CustomIdFactory}) OUTSIDE {@code BatchSubmissionService}'s own try/catch —
     * only the Anthropic call and persistence are guarded there. Before this method existed, an
     * exception thrown while building requests for one bucket propagated straight out of {@link
     * #submitBuckets}, aborting it before {@code SubmissionDispositions} ever ran — losing the
     * WHOLE cycle's disposition audit trail, not just the one bucket's.
     *
     * <p>{@link OrphanedBatchException} means a batch genuinely reached Anthropic (money spent,
     * a real request in flight) and only local bookkeeping failed — that is not "this bucket
     * failed to submit", it is "the whole cycle's accounting is now unreliable enough that the run
     * itself must be failed", so it is rethrown for the caller to handle via {@link
     * SubmissionDispositions#persistOnOrphan}, not converted into a bucket failure here.
     *
     * @param tasks          the bucket's tasks
     * @param pipelineRunId  orchestrated cycle id, or {@code null}
     * @param label          the bucket's human label, for the log line
     * @param warmedPrefixes the sky cache prefixes the primer warmed, or empty for a bucket that is
     *                       never primed (bluebell, woodland) or when nothing was warmed
     * @return the real handle on success; {@link EvaluationHandle#empty()} for any failure other
     *         than {@link OrphanedBatchException}
     * @throws OrphanedBatchException when a batch was created at Anthropic but its tracking row
     *                                could not be persisted — propagated to the caller unconverted
     */
    private EvaluationHandle submitBucketSafely(List<EvaluationTask.Forecast> tasks,
            Long pipelineRunId, String label, Set<String> warmedPrefixes) {
        return submitSafely(tasks.size(), label, () -> warmedPrefixes.isEmpty()
                ? evaluationService.submit(tasks, BatchTriggerSource.SCHEDULED, pipelineRunId)
                : evaluationService.submitWarmed(tasks, BatchTriggerSource.SCHEDULED, pipelineRunId,
                        warmedPrefixes));
    }

    /**
     * Runs one bucket's submission under the rule {@link #submitBucketSafely} describes, for the scheduled cycle
     * and the admin region batch alike.
     */
    private EvaluationHandle submitSafely(int candidates, String label, Supplier<EvaluationHandle> submission) {
        try {
            return submission.get();
        } catch (OrphanedBatchException e) {
            throw e;
        } catch (RuntimeException e) {
            LOG.error("[BATCH DIAG] {} bucket submission threw before an outcome could be read "
                            + "(request building or another unexpected failure, not an ordinary "
                            + "Anthropic API failure — those already return an empty handle) — "
                            + "treating its {} candidate(s) as failed and continuing with the "
                            + "rest of the cycle: {}",
                    label, candidates, e.getMessage(), e);
            return EvaluationHandle.empty();
        }
    }

    private static Long firstNonNull(Long current, Long candidate) {
        return current != null ? current : candidate;
    }

    /**
     * Region-filtered variant of the forecast batch. Delegates collection to
     * {@link ForecastTaskCollector} and submits the inland and coastal buckets
     * via the engine. Returns the first bucket Anthropic actually accepted
     * (inland preferred), or null if neither was accepted or nothing was built.
     * A bucket whose submission throws is that bucket failed and the other is still sent, except
     * {@link OrphanedBatchException}, which is thrown on once the pre-fetch is recorded.
     */
    private BatchSubmitResult doSubmitForecastBatchForRegions(List<Long> regionIds) {
        RegionFilteredBatchTasks tasks =
                forecastTaskCollector.collectRegionFilteredBatches(regionIds);
        if (tasks.isEmpty()) {
            // An admin-path abort is logged only: the anchor run is SCHEDULED_BATCH-shaped.
            if (tasks.weatherPrefetch().aborted()) {
                LOG.warn("[BATCH] Admin region batch: weather pre-fetch aborted — {} (Open-Meteo)",
                        tasks.weatherPrefetch().abortReason());
            }
            return null;
        }

        EvaluationHandle inlandHandle = null;
        EvaluationHandle coastalHandle = null;
        try {
            inlandHandle = submitAdminBucket(tasks.inland(), "Admin inland");
            coastalHandle = submitAdminBucket(tasks.coastal(), "Admin coastal");
        } finally {
            // Also when a bucket orphaned: the calls were made, and a run already created must carry them.
            recordAdminPrefetch(tasks.weatherPrefetch(), inlandHandle, coastalHandle);
        }

        LOG.info("[BATCH DIAG] Admin batch split: {} inland in {}, {} coastal in {}",
                tasks.inland().size(), describeAdminBucket(tasks.inland(), inlandHandle),
                tasks.coastal().size(), describeAdminBucket(tasks.coastal(), coastalHandle));

        // Return whichever bucket Anthropic actually accepted — a null check alone
        // is not enough here, because a failed submission still returns a non-null
        // EvaluationHandle.empty() (batchId=null), so a plain null-coalescing ternary
        // would pick a failed inland handle over a genuinely submitted coastal one.
        BatchSubmitResult result = handleToResult(firstSubmitted(inlandHandle, coastalHandle));
        String failedHalf = failedHalf(inlandHandle, coastalHandle);
        if (result == null || failedHalf == null) {
            return result;
        }
        return new BatchSubmitResult(result.jobRunId(), result.batchId(), result.requestCount(), failedHalf);
    }

    /** Names the bucket that was sent but not accepted, or {@code null} when none was. */
    private static String failedHalf(EvaluationHandle inland, EvaluationHandle coastal) {
        if (inland != null && inland.batchId() == null) {
            return "inland";
        }
        return coastal != null && coastal.batchId() == null ? "coastal" : null;
    }

    /** Sends one admin bucket, or returns {@code null} when it has no tasks. */
    private EvaluationHandle submitAdminBucket(List<EvaluationTask.Forecast> tasks, String label) {
        return tasks.isEmpty() ? null
                : submitSafely(tasks.size(), label,
                        () -> evaluationService.submit(tasks, BatchTriggerSource.ADMIN));
    }

    /** Puts the pre-fetch calls on the first run the admin batches created (inland preferred), if any. */
    private void recordAdminPrefetch(WeatherPrefetchReport prefetch, EvaluationHandle inland,
            EvaluationHandle coastal) {
        Long runId = firstNonNull(inland != null ? inland.jobRunId() : null,
                coastal != null ? coastal.jobRunId() : null);
        if (runId != null) {
            dispositions.recordWeatherPrefetch(null, runId, prefetch);
        }
    }

    /**
     * Describes one admin batch-split bucket for the {@code [BATCH DIAG] Admin batch split} log
     * line — {@code "(empty)"} is only correct when the bucket had no tasks to submit at all; a
     * bucket that had tasks but whose submission failed (a non-null, empty {@link
     * EvaluationHandle}) previously logged the same {@code "(empty)"}, indistinguishable from a
     * bucket that was never attempted.
     *
     * @param tasks  the bucket's tasks
     * @param handle the submission result, or {@code null} when the bucket was empty and
     *               {@code evaluationService.submit} was never called
     * @return the batch id, {@code "(empty)"}, or {@code "(failed)"}
     */
    private static String describeAdminBucket(List<EvaluationTask.Forecast> tasks,
            EvaluationHandle handle) {
        if (tasks.isEmpty()) {
            return "(empty)";
        }
        return handle != null && handle.batchId() != null ? handle.batchId() : "(failed)";
    }

    private static BatchSubmitResult handleToResult(
            EvaluationHandle handle) {
        if (handle == null || handle.batchId() == null) {
            return null;
        }
        return new BatchSubmitResult(handle.jobRunId(), handle.batchId(),
                handle.submittedCount());
    }

    // BatchSubmitResult was promoted to a top-level record in the same package.

    /**
     * Picks the first handle Anthropic actually accepted, inland preferred.
     *
     * <p>A bucket with no tasks is {@code null} here; a bucket that had tasks but
     * whose submission failed is a non-null {@link
     * EvaluationHandle#empty()} (a real
     * record with {@code batchId() == null}) — so neither a null check nor a plain
     * {@code a != null ? a : b} is sufficient to tell "no batch" apart from "batch
     * failed."
     *
     * @param inland  the inland handle, or null if the inland bucket was empty
     * @param coastal the coastal handle, or null if the coastal bucket was empty
     * @return the first of the two with a non-null {@code batchId()}, inland
     *     preferred; null if neither was accepted
     */
    private static EvaluationHandle firstSubmitted(
            EvaluationHandle inland,
            EvaluationHandle coastal) {
        if (inland != null && inland.batchId() != null) {
            return inland;
        }
        if (coastal != null && coastal.batchId() != null) {
            return coastal;
        }
        return null;
    }

    /**
     * Core aurora batch logic extracted to keep the public method a thin guard wrapper.
     */
    private void doSubmitAuroraBatch() {
        // Self-gate, matching AuroraPollingJob.poll(). The scheduler also marks aurora jobs
        // DISABLED_BY_CONFIG when aurora.enabled=false, but this is the layer that actually
        // stops the spend: without it, resuming or manually triggering this job from the
        // Scheduler UI would fetch NOAA and submit an Anthropic batch with the feature off.
        if (!auroraProperties.isEnabled()) {
            LOG.info("Aurora batch skipped — aurora.enabled=false");
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Aurora is switched off");
            return;
        }

        SpaceWeatherData spaceWeather = fetchSpaceWeatherOrReport();
        if (spaceWeather == null) {
            return;
        }

        AlertLevel level = auroraOrchestrator.deriveAlertLevel(spaceWeather);
        if (level == AlertLevel.QUIET) {
            LOG.info("Aurora batch skipped: alert level is QUIET");
            SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED, "Aurora quiet — no batch needed");
            return;
        }

        int threshold = bortleThreshold(level);

        List<LocationEntity> candidates = locationRepository
                .findByBortleClassLessThanEqualAndEnabledTrue(threshold);

        if (candidates.isEmpty()) {
            LOG.info("Aurora batch skipped: no Bortle-eligible locations (threshold={})", threshold);
            SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED,
                    "Alert " + level + " — no Bortle-eligible locations");
            return;
        }

        WeatherTriageService.TriageResult triage = OpenMeteoSource.AURORA.call(
                () -> weatherTriageService.triage(candidates, nightWindows.restOfNight(clock.instant())));
        if (triage.viable().isEmpty()) {
            LOG.info("Aurora batch skipped: no locations passed weather triage");
            SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED,
                    "Alert " + level + " — no locations passed weather triage");
            return;
        }

        submitAuroraEvaluation(level, triage, spaceWeather);
    }

    /**
     * Fetches the NOAA space-weather snapshot for the aurora batch. On failure it logs, reports the
     * scheduler fire as FAILED and returns {@code null}, so the caller simply returns.
     *
     * @return the snapshot, or {@code null} when the NOAA fetch failed (already reported)
     */
    private SpaceWeatherData fetchSpaceWeatherOrReport() {
        try {
            return noaaSwpcClient.fetchAll();
        } catch (Exception e) {
            LOG.warn("Aurora batch skipped: NOAA fetch failed — {}", e.getMessage());
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED, "NOAA fetch failed: " + e.getMessage());
            return null;
        }
    }

    /**
     * The Bortle ceiling for an aurora alert level: a STRONG alert reaches further into brighter
     * skies than a MODERATE one.
     *
     * @param level the derived (non-quiet) alert level
     * @return the highest Bortle class worth evaluating at that level
     */
    private int bortleThreshold(AlertLevel level) {
        return (level == AlertLevel.STRONG)
                ? auroraProperties.getBortleThreshold().getStrong()
                : auroraProperties.getBortleThreshold().getModerate();
    }

    /**
     * Builds the aurora task for the triaged locations, submits it as a scheduled batch and reports
     * the fire outcome (SUCCEEDED with the location count, or FAILED when Anthropic accepted nothing).
     *
     * @param level        the derived alert level
     * @param triage       the weather triage result; its viable locations are submitted
     * @param spaceWeather the NOAA snapshot the level was derived from
     */
    private void submitAuroraEvaluation(AlertLevel level, WeatherTriageService.TriageResult triage,
            SpaceWeatherData spaceWeather) {
        EvaluationModel model =
                modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION);
        // A pinned zone rather than the JVM default. ⚠️ Nothing *interprets* this date. On the
        // batch path it reaches CustomIdFactory.forAurora (EvaluationServiceImpl.submitAurora),
        // and the result processor discards the date it parses back out, keeping only the alert
        // level; its other reader anywhere is taskKey() ("au/LEVEL/date"), which appears in log
        // lines. So it is a label, and not the night selector it can look like. Do not start
        // deriving "which night" from it: an aurora night runs dusk-to-dawn across midnight, so no
        // calendar date names it correctly in the small hours. See
        // docs/engineering/aurora-night-selection.md.
        EvaluationTask.Aurora task = new EvaluationTask.Aurora(
                level, ForecastHorizon.today(clock), model,
                triage.viable(), triage.cloudByLocation(),
                spaceWeather, TriggerType.FORECAST_LOOKAHEAD, null);
        EvaluationHandle handle = evaluationService.submit(List.of(task), BatchTriggerSource.SCHEDULED);
        if (handle == null || handle.batchId() == null) {
            // BatchSubmissionService.submit catches an Anthropic failure and the evaluation service turns
            // that into an empty handle, so nothing was submitted.
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED,
                    "Aurora batch not submitted — Anthropic submission failed");
            return;
        }
        SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED,
                "Alert " + level + " — "
                        + SchedulerFireOutcome.count(triage.viable().size(), "location", "locations") + " submitted");
    }

    // Task construction, weather/cloud pre-fetch, triage, stability gating, and
    // bucketing live in ForecastTaskCollector. submitBatch / submitBatchWithResult
    // were collapsed into BatchSubmissionService.submit (called via EvaluationService
    // above, with the appropriate BatchTriggerSource).
}
