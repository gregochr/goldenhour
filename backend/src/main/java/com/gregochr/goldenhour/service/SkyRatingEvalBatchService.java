package com.gregochr.goldenhour.service;

import com.anthropic.models.messages.batches.BatchCreateParams;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixture;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.service.evaluation.BatchRequestFactory;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.SunsetEvaluationParser;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.stream.Collectors;

/**
 * Batched execution layer for the weekly multi-model sky-rating eval.
 *
 * <p>The synchronous {@link SkyRatingEvalService#runScheduled()} fires {@code fixtures × runs ×
 * models} (≈144) real-time Claude calls. This submits the identical set as one Anthropic
 * <em>message batch</em> — same fixtures, same per-model runs, same persisted rows — for the Batch
 * API's 50% token discount and out-of-band execution.
 *
 * <p><b>Restart-safe by design.</b> Submission persists the batch id onto every run
 * ({@link SkyRatingEvalService#attachBatchId}) and returns immediately; a separate scheduled job,
 * {@link #reconcilePendingBatches()} (registered as {@code sky_rating_eval_batch_poll}), reloads
 * RUNNING runs each tick and finalises the ones whose batch has ended. This mirrors the forecast
 * pipeline's DB-backed {@code batch_result_polling} loop. The earlier design awaited and finalised
 * the batch on a fire-and-forget virtual thread, so a backend restart between submit and finish
 * orphaned the RUNNING rows forever (the batch id lived only on that thread's stack) — this class
 * exists in its current shape to close that gap.
 *
 * <p>The eval's domain concerns (run lifecycle, band-classify, result persistence, finalisation)
 * stay in {@link SkyRatingEvalService}; this class owns only the Batch API orchestration —
 * build → submit → reconcile → parse — and calls back into the service's package-private
 * {@link SkyRatingEvalService#persistResult} / {@link SkyRatingEvalService#finalise} so both paths
 * write the {@code sky_rating_eval_*} tables identically.
 *
 * <p>Result text is parsed with the same {@link SunsetEvaluationParser#parseEvaluation} the
 * synchronous scorer and the forecast batch handler use; the HAIKU strategy is pulled from the map
 * purely as a parser handle (no Claude call is made through it).
 */
@Service
public class SkyRatingEvalBatchService {

    private static final Logger LOG = LoggerFactory.getLogger(SkyRatingEvalBatchService.class);

    /** Custom-id prefix marking a sky-rating eval batch request: {@code e_<runId>_<fixtureIdx>_<runIndex>}. */
    private static final String CUSTOM_ID_PREFIX = "e";

    /** Scheduler job key for the reconciler — matches the seed row in V122 and the registered runnable. */
    public static final String POLL_JOB_KEY = "sky_rating_eval_batch_poll";

    /**
     * How many poll timeouts old every run of an ENDED batch must be before a collection that keeps failing is given
     * up. Twice, not once: a batch may end just before the first deadline, and one failed download there must not
     * lose results that were paid for.
     */
    private static final int UNCOLLECTABLE_AFTER_TIMEOUTS = 2;

    /**
     * How long collection of one batch must also have been failing before it is given up, so that the first failed
     * attempt after the app or the poll job was stopped for days does not throw the results away.
     */
    private static final Duration UNCOLLECTABLE_AFTER_FAILING = Duration.ofHours(1);

    private final SkyRatingEvalService evalService;
    private final SkyRatingEvalBatchClient batchClient;
    private final BatchRequestFactory batchRequestFactory;
    private final DynamicSchedulerService dynamicSchedulerService;
    private final SunsetEvaluationParser parser;
    private final ObjectMapper objectMapper;
    private final PaidWork paidWork;
    private final SkyEvalBatchIdWriter batchIds;
    private final boolean batchEnabled;
    private final Duration pollTimeout;
    private final Clock clock;

    /** When each ended batch first failed to collect. In memory only: a restart starts the wait again. */
    private final Map<String, Instant> failingSince = new ConcurrentHashMap<>();

    /**
     * Constructs the batched eval service.
     *
     * @param evalService             owns run lifecycle + result persistence (shared with sync path)
     * @param batchClient             thin Anthropic Batch API wrapper
     * @param batchRequestFactory     builds per-fixture batch requests (same builder the pipeline uses)
     * @param dynamicSchedulerService the scheduler the weekly eval job and reconciler register with
     * @param parser                  parses raw Batch API text into evaluations
     * @param objectMapper            Jackson mapper threaded into the parser
     * @param paidWork                says whether an earlier eval batch is still out
     * @param batchEnabled            when true the weekly job submits via batch; else it runs sync
     * @param pollTimeoutSeconds      fail a still-unfinished batch once its runs are older than this
     *                                (defaults to the Batch API's 24 h guaranteed-completion window)
     * @param clock                   "now" for the age of a run
     */
    public SkyRatingEvalBatchService(SkyRatingEvalService evalService,
            SkyRatingEvalBatchClient batchClient,
            BatchRequestFactory batchRequestFactory,
            DynamicSchedulerService dynamicSchedulerService,
            SunsetEvaluationParser parser,
            ObjectMapper objectMapper,
            PaidWork paidWork,
            @Value("${photocast.eval.batch.enabled:true}") boolean batchEnabled,
            @Value("${photocast.eval.batch.poll-timeout-seconds:86400}") long pollTimeoutSeconds,
            Clock clock) {
        this.evalService = evalService;
        this.batchClient = batchClient;
        this.batchRequestFactory = batchRequestFactory;
        this.dynamicSchedulerService = dynamicSchedulerService;
        this.parser = parser;
        this.objectMapper = objectMapper;
        this.paidWork = paidWork;
        this.batchIds = new SkyEvalBatchIdWriter(evalService::attachBatchId);
        this.batchEnabled = batchEnabled;
        this.pollTimeout = Duration.ofSeconds(pollTimeoutSeconds);
        this.clock = clock;
    }

    /** Replaces the wait between attempts to save a batch id. */
    void pauseBetweenAttachAttempts(Runnable pause) {
        batchIds.pauseBetweenAttempts(pause);
    }

    /**
     * Registers the weekly eval job (batched or synchronous per config) and the batch reconciler.
     *
     * <p>The reconciler is registered unconditionally: its {@code sky_rating_eval_batch_poll} config
     * row is seeded ACTIVE (V122) and must have a target regardless of {@code batch.enabled}; when
     * batching is off there are simply no batches to reconcile, so each tick is a no-op. The weekly
     * job is seeded PAUSED (V118), so registering its runnable is harmless until an admin resumes it.
     */
    @PostConstruct
    void registerJob() {
        Runnable target = batchEnabled ? this::runScheduledBatched : evalService::runScheduled;
        dynamicSchedulerService.registerOneAtATimeJobTarget(SkyRatingEvalService.JOB_KEY,
                () -> unlessStillOut(target));
        // One at a time: two ticks over the same ended batch would each write its results.
        dynamicSchedulerService.registerOneAtATimeJobTarget(POLL_JOB_KEY, this::reconcilePendingBatches);
        LOG.info("Sky-rating eval weekly job registered ({} path); batch reconciler registered",
                batchEnabled ? "batched" : "synchronous");
    }

    /**
     * Runs the weekly eval unless an earlier batch is still out. This is the one timetabled fire that is skipped
     * for unfinished paid work, because the eval is only a test.
     */
    private void unlessStillOut(Runnable eval) {
        Optional<String> out = paidWork.unfinished(PaidWork.Kind.SKY_EVAL);
        if (out.isPresent()) {
            LOG.warn("Sky-rating eval skipped: {}", out.get());
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, out.get());
            return;
        }
        eval.run();
    }

    private static List<SkyRatingEvalRunEntity> runsOf(List<RunContext> contexts) {
        return contexts.stream().map(RunContext::run).toList();
    }

    /**
     * Scheduler entry point: creates one RUNNING run per {@link SkyRatingEvalService#scheduledModels()
     * scheduled model}, submits all their fixture scorings as a single batch, persists the batch id on every
     * run, and returns at once. The {@link #reconcilePendingBatches() reconciler} drives the batch to
     * completion out of band, so no thread is pinned and a restart cannot lose the batch.
     *
     * @return the started runs, one per model (their final status is persisted by the reconciler)
     */
    public List<SkyRatingEvalRunEntity> runScheduledBatched() {
        List<EvaluationModel> models = evalService.scheduledModels();
        if (models.isEmpty()) {
            LOG.info("Sky-rating eval weekly batch skipped: every model is switched off");
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Every model is switched off");
            return List.of();
        }
        List<RunContext> contexts = new ArrayList<>();
        Optional<String> batchId = send(models, contexts);
        List<SkyRatingEvalRunEntity> runs = runsOf(contexts);
        batchId.ifPresent(id -> recordSent(runs, id));
        return runs;
    }

    /**
     * Creates each model's run into {@code contexts} and sends them all in one batch. Whatever goes wrong, no run it
     * created is left RUNNING with nothing to carry it out.
     *
     * @return the batch id, or empty when Anthropic refused the batch and the runs are already FAILED
     */
    private Optional<String> send(List<EvaluationModel> models, List<RunContext> contexts) {
        boolean dealtWith = false;
        try {
            for (EvaluationModel model : models) {
                contexts.add(new RunContext(evalService.startRun(model, SkyRatingEvalTrigger.SCHEDULED,
                        SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE), model));
            }
            List<BatchCreateParams.Request> requests = buildRequests(contexts);
            LOG.info("Sky-rating eval batch: built {} request(s) across {} model run(s)",
                    requests.size(), contexts.size());
            Optional<String> batchId = submit(requests, contexts);
            dealtWith = true;
            return batchId;
        } finally {
            if (!dealtWith) {
                contexts.forEach(ctx -> evalService.abandon(ctx.run(),
                        "Never sent: the batch could not be prepared or sent"));
            }
        }
    }

    /** Submits the batch; a refusal marks every run FAILED with the reason and answers empty. */
    private Optional<String> submit(List<BatchCreateParams.Request> requests, List<RunContext> contexts) {
        try {
            return Optional.of(batchClient.submit(requests));
        } catch (RuntimeException e) {
            LOG.error("Sky-rating eval batch submission failed; marking all runs FAILED", e);
            contexts.forEach(ctx -> evalService.finalise(ctx.run(), ctx.agg(),
                    SkyRatingEvalStatus.FAILED, EvaluationFailure.messageOf(e), startMillis(ctx.run())));
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED, "Batch submission failed: " + e.getMessage());
            return Optional.empty();
        }
    }

    /**
     * Persists the batch id on every run so the scheduled reconciler picks the batch up even if this process restarts
     * before it ends: no blocking await, no fire-and-forget thread.
     */
    private void recordSent(List<SkyRatingEvalRunEntity> runs, String batchId) {
        try {
            batchIds.write(runs, batchId);
        } catch (RuntimeException e) {
            String reason = "Batch " + batchId + " was sent but its id could not be saved, so its results "
                    + "will not be collected";
            runs.forEach(run -> evalService.abandon(run, reason));
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED, reason);
            return;
        }
        LOG.info("Sky-rating eval batch {} submitted for {} run(s); reconciler will finalise them",
                batchId, runs.size());
        SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED,
                "Batch submitted for " + runs.size() + (runs.size() == 1 ? " model" : " models"));
    }

    /**
     * Scheduled reconciler tick ({@code sky_rating_eval_batch_poll}): reloads every RUNNING run,
     * groups them by batch id, and for each batch either finalises its runs (if the batch has ended)
     * or, once past the timeout, fails them. An ended batch whose results cannot be collected is retried each tick
     * until its runs are twice the timeout old and it has been failing for an hour, then failed. RUNNING runs
     * without a batch id are left alone until they age past the timeout, then failed as orphans.
     *
     * <p>Deliberately swallows all errors — a {@code scheduleWithFixedDelay} task that throws is not
     * rescheduled, so a single bad tick must never take the reconciler down. The common case (no
     * in-flight batches) returns after one indexed query.
     */
    public void reconcilePendingBatches() {
        List<SkyRatingEvalRunEntity> running;
        try {
            running = evalService.findRunning();
        } catch (RuntimeException e) {
            LOG.error("Sky-rating eval reconciler: failed to load RUNNING runs; skipping tick", e);
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED,
                    "Could not load running evaluations: " + e.getMessage());
            return;
        }
        failingSince.keySet().retainAll(running.stream().map(SkyRatingEvalRunEntity::getBatchId)
                .collect(Collectors.toSet()));
        if (running.isEmpty()) {
            SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED, "No evaluations in flight");
            return;
        }

        List<SkyRatingEvalRunEntity> unsubmitted = new ArrayList<>();
        Map<String, List<SkyRatingEvalRunEntity>> byBatch = new LinkedHashMap<>();
        for (SkyRatingEvalRunEntity run : running) {
            String batchId = run.getBatchId();
            if (batchId == null || batchId.isBlank()) {
                unsubmitted.add(run);
            } else {
                byBatch.computeIfAbsent(batchId, k -> new ArrayList<>()).add(run);
            }
        }
        int failures = reclaimOrphans(unsubmitted);
        for (Map.Entry<String, List<SkyRatingEvalRunEntity>> entry : byBatch.entrySet()) {
            try {
                if (reconcileBatch(entry.getKey(), entry.getValue())) {
                    failures++;
                }
            } catch (RuntimeException e) {
                LOG.error("Sky-rating eval reconciler: batch {} failed; will retry next tick",
                        entry.getKey(), e);
                failures++;
            }
        }
        reportTick(byBatch.size(), unsubmitted.size(), failures);
    }

    /**
     * Reclaims each RUNNING run that has no batch id, one failing reclaim never stopping the rest.
     *
     * @return how many reclaims threw
     */
    private int reclaimOrphans(List<SkyRatingEvalRunEntity> unsubmitted) {
        int failures = 0;
        for (SkyRatingEvalRunEntity run : unsubmitted) {
            try {
                reclaimOrphanWithoutBatch(run);
            } catch (RuntimeException e) {
                LOG.error("Sky-rating eval reconciler: reclaiming orphan run {} failed; "
                        + "will retry next tick", run.getId(), e);
                failures++;
            }
        }
        return failures;
    }

    /** Reports the tick to the scheduler: batches checked, and how many of the units (batches, orphans) failed. */
    private static void reportTick(int batches, int orphans, int failures) {
        String summary = batches + (batches == 1 ? " batch checked" : " batches checked")
                + (failures > 0 ? " · " + failures + " failed" : "");
        SchedulerFireOutcome.report(tickStatus(failures, batches + orphans), summary);
    }

    private static SchedulerFireStatus tickStatus(int failures, int units) {
        if (failures == 0) {
            return SchedulerFireStatus.SUCCEEDED;
        }
        return failures >= units ? SchedulerFireStatus.FAILED : SchedulerFireStatus.PARTIAL;
    }

    /**
     * Checks one batch's status and either finalises (ENDED) or fails-past-deadline its runs.
     *
     * @return {@code true} if the batch's results were given up as uncollectable, so the tick counts it as failed
     */
    private boolean reconcileBatch(String batchId, List<SkyRatingEvalRunEntity> runs) {
        boolean ended;
        try {
            ended = batchClient.isEnded(batchId);
        } catch (RuntimeException e) {
            // Transient API error, or the batch was deleted/expired at Anthropic. Retry until the
            // deadline, then give up so the runs don't hang RUNNING forever.
            if (allPastDeadline(runs)) {
                LOG.error("Sky-rating eval batch {}: status check still failing past deadline; "
                        + "failing {} run(s)", batchId, runs.size(), e);
                failAll(runs, "Batch status check failed past deadline: " + e.getMessage());
            } else {
                LOG.warn("Sky-rating eval batch {}: status check failed, will retry next tick",
                        batchId, e);
            }
            return false;
        }

        if (ended) {
            return collectOrGiveUp(batchId, runs);
        } else if (allPastDeadline(runs)) {
            LOG.warn("Sky-rating eval batch {} did not end within {}; failing {} run(s)",
                    batchId, pollTimeout, runs.size());
            failAll(runs, "Batch did not end within " + pollTimeout);
        }
        // else: still processing within the deadline — leave RUNNING for a later tick.
        return false;
    }

    /**
     * Collects an ended batch's results. A failure is thrown on, to be retried next tick, until every run is
     * {@value #UNCOLLECTABLE_AFTER_TIMEOUTS} poll timeouts old and collection has also been failing for
     * {@link #UNCOLLECTABLE_AFTER_FAILING}; then the runs are failed.
     *
     * @return {@code true} if the batch was given up
     */
    private boolean collectOrGiveUp(String batchId, List<SkyRatingEvalRunEntity> runs) {
        try {
            processResults(batchId, runs);
            failingSince.remove(batchId);
            return false;
        } catch (RuntimeException e) {
            Instant since = failingSince.computeIfAbsent(batchId, id -> clock.instant());
            Duration giveUpAfter = pollTimeout.multipliedBy(UNCOLLECTABLE_AFTER_TIMEOUTS);
            if (clock.instant().isBefore(since.plus(UNCOLLECTABLE_AFTER_FAILING))
                    || !runs.stream().allMatch(run -> olderThan(run, giveUpAfter))) {
                throw e;
            }
            LOG.error("Sky-rating eval batch {}: results still cannot be collected, failing since {}; giving up",
                    batchId, since, e);
            giveUp(batchId, "Results could not be collected: "
                    + Objects.toString(EvaluationFailure.messageOf(e), e.getClass().getSimpleName()));
            failingSince.remove(batchId);
            return true;
        }
    }

    /**
     * Fails the batch's runs that are still RUNNING, and removes what a part-way collection saved for them, which
     * would otherwise count in their figures. The runs are re-read because the collection may have finalised some
     * before it failed. A failed delete does not stop the run being failed.
     */
    private void giveUp(String batchId, String reason) {
        evalService.findRunning().stream()
                .filter(run -> batchId.equals(run.getBatchId()))
                .forEach(run -> {
                    try {
                        evalService.deleteResultsForRun(run.getId());
                    } catch (RuntimeException e) {
                        LOG.error("Sky-rating eval run {}: its partly saved results could not be deleted",
                                run.getId(), e);
                    }
                    evalService.abandon(run, reason);
                });
    }

    /**
     * Collects an ended batch's results, persists each back to its (run, fixture, run-index) origin,
     * and finalises every run COMPLETED. Package-private so tests drive it with a stubbed client.
     *
     * @param batchId the ended Anthropic batch id
     * @param runs    the runs submitted under that batch (reloaded from the DB)
     */
    void processResults(String batchId, List<SkyRatingEvalRunEntity> runs) {
        Map<Long, RunContext> byRunId = new LinkedHashMap<>();
        for (SkyRatingEvalRunEntity run : runs) {
            // Clear any rows a previously-crashed reconcile of this batch left behind, so re-persisting
            // cannot duplicate child rows (which would corrupt the fixture trend averages).
            evalService.deleteResultsForRun(run.getId());
            byRunId.put(run.getId(), new RunContext(run, run.getModel()));
        }

        int parsedOk = 0;
        int failed = 0;
        Map<Long, java.util.Set<Integer>> answered = new LinkedHashMap<>();
        for (ClaudeBatchOutcome outcome : batchClient.collectResults(batchId)) {
            ResultRef ref = parseCustomId(outcome.customId());
            if (ref == null) {
                LOG.warn("Sky-rating eval batch {}: unparseable customId '{}', skipping",
                        batchId, outcome.customId());
                failed++;
                continue;
            }
            RunContext ctx = byRunId.get(ref.runId());
            if (ctx == null || ref.fixtureIdx() >= SkyRatingEvalFixtures.ALL.size()) {
                LOG.warn("Sky-rating eval batch {}: customId '{}' has no live run/fixture, skipping",
                        batchId, outcome.customId());
                failed++;
                continue;
            }
            answered.computeIfAbsent(ctx.run().getId(), id -> new java.util.HashSet<>())
                    .add(slot(ref.fixtureIdx(), ref.runIndex()));
            if (!outcome.succeeded()) {
                // A refused, truncated or errored fixture is a failed evaluation of that fixture:
                // it counts in the run's denominator as a non-pass rather than vanishing from it.
                LOG.warn("Sky-rating eval batch {}: request '{}' failed ({}), counted as a non-pass",
                        batchId, outcome.customId(), outcome.status());
                ctx.agg().recordFailure(outcome.status(), outcome.tokenUsage(),
                        evalService.batchCostMicroDollars(ctx.run(), outcome.tokenUsage()));
                evalService.persistFailureRow(ctx.run(),
                        SkyRatingEvalFixtures.ALL.get(ref.fixtureIdx()), ref.runIndex(),
                        outcome.status(), outcome.tokenUsage());
                failed++;
                continue;
            }
            SkyRatingEvalFixture fixture = SkyRatingEvalFixtures.ALL.get(ref.fixtureIdx());
            SunsetEvaluation eval;
            try {
                eval = parser.parseEvaluation(outcome.rawText(), objectMapper);
            } catch (RuntimeException e) {
                LOG.warn("Sky-rating eval batch {}: request '{}' was unreadable ({}), counted as a "
                        + "non-pass", batchId, outcome.customId(), e.getMessage());
                ctx.agg().recordFailure("PARSE_ERROR", outcome.tokenUsage(),
                        evalService.batchCostMicroDollars(ctx.run(), outcome.tokenUsage()));
                evalService.persistFailureRow(ctx.run(), fixture, ref.runIndex(), "PARSE_ERROR",
                        outcome.tokenUsage());
                failed++;
                continue;
            }
            evalService.persistResult(ctx.run(), fixture, ref.runIndex(),
                    new SkyEvalReply(eval, outcome.tokenUsage(), null, true), ctx.agg());
            parsedOk++;
        }

        byRunId.values().forEach(ctx -> finaliseRun(batchId, ctx,
                answered.getOrDefault(ctx.run().getId(), java.util.Set.of())));
        LOG.info("Sky-rating eval batch {} reconciled: {} scored, {} failed, {} run(s) finalised",
                batchId, parsedOk, failed, runs.size());
    }

    /**
     * Finalises one run so its pass rate means passes / evaluations attempted. Any evaluation the
     * batch never answered is counted as a failure too. A run in which every evaluation failed is
     * FAILED; a partial one is COMPLETED with the failed count and its per-type reasons recorded
     * in the run's error message (no extra column), so the figure is never presented as complete.
     */
    private void finaliseRun(String batchId, RunContext ctx, java.util.Set<Integer> answered) {
        SkyRatingEvalService.Aggregate agg = ctx.agg();
        int attempted = ctx.run().getRunsPerFixture() * SkyRatingEvalFixtures.ALL.size();
        // An evaluation the batch never answered still gets its own failure row, attributed to its
        // fixture and run index, so per-fixture runs/passes reconcile with the run aggregate.
        for (int f = 0; f < SkyRatingEvalFixtures.ALL.size(); f++) {
            for (int r = 1; r <= ctx.run().getRunsPerFixture(); r++) {
                if (!answered.contains(slot(f, r))) {
                    agg.recordFailure("MISSING");
                    evalService.persistFailureRow(ctx.run(), SkyRatingEvalFixtures.ALL.get(f), r,
                            "MISSING", null);
                }
            }
        }
        String message = agg.failureReport(attempted);
        if (message != null) {
            LOG.warn("Sky-rating eval run {} (batch {}): {}", ctx.run().getId(), batchId, message);
        }
        evalService.finalise(ctx.run(), agg, agg.statusFor(attempted), message, startMillis(ctx.run()));
    }

    /** Fails a RUNNING run that has aged past the timeout without ever recording a batch id. */
    private void reclaimOrphanWithoutBatch(SkyRatingEvalRunEntity run) {
        if (!pastDeadline(run)) {
            // Just started; the batch id lands within milliseconds. Leave it for the next tick.
            return;
        }
        LOG.warn("Sky-rating eval run {} is RUNNING with no batch id past the {} deadline; failing it",
                run.getId(), pollTimeout);
        evalService.finalise(run, new SkyRatingEvalService.Aggregate(), SkyRatingEvalStatus.FAILED,
                "Orphaned RUNNING run with no batch id (submission likely died before the id was "
                        + "persisted)", startMillis(run));
    }

    private void failAll(List<SkyRatingEvalRunEntity> runs, String message) {
        runs.forEach(run -> evalService.finalise(run, new SkyRatingEvalService.Aggregate(),
                SkyRatingEvalStatus.FAILED, message, startMillis(run)));
    }

    private boolean allPastDeadline(List<SkyRatingEvalRunEntity> runs) {
        return runs.stream().allMatch(this::pastDeadline);
    }

    private boolean pastDeadline(SkyRatingEvalRunEntity run) {
        return olderThan(run, pollTimeout);
    }

    private boolean olderThan(SkyRatingEvalRunEntity run, Duration age) {
        return clock.millis() > startMillis(run) + age.toMillis();
    }

    private long startMillis(SkyRatingEvalRunEntity run) {
        LocalDateTime startedAt = run.getStartedAt();
        return startedAt == null
                ? clock.millis()
                : startedAt.toInstant(ZoneOffset.UTC).toEpochMilli();
    }

    /** Builds the full request set: every (run × fixture × run-index) as one batch request. */
    private List<BatchCreateParams.Request> buildRequests(Iterable<RunContext> contexts) {
        // Fixtures load identically for every model, so load each once and reuse.
        Map<Integer, AtmosphericData> dataByFixture = new LinkedHashMap<>();
        for (int i = 0; i < SkyRatingEvalFixtures.ALL.size(); i++) {
            dataByFixture.put(i, SkyRatingEvalFixtures.load(SkyRatingEvalFixtures.ALL.get(i)));
        }

        List<BatchCreateParams.Request> requests = new ArrayList<>();
        for (RunContext ctx : contexts) {
            int runsPerFixture = ctx.run().getRunsPerFixture();
            for (int fixtureIdx = 0; fixtureIdx < SkyRatingEvalFixtures.ALL.size(); fixtureIdx++) {
                AtmosphericData data = dataByFixture.get(fixtureIdx);
                for (int runIndex = 1; runIndex <= runsPerFixture; runIndex++) {
                    String customId = customId(ctx.run().getId(), fixtureIdx, runIndex);
                    requests.add(batchRequestFactory.buildForecastRequest(
                            customId, ctx.model(), data, ctx.model().getMaxTokens()));
                }
            }
        }
        return requests;
    }

    /** Packs a (fixture, run index) pair into one set key. */
    private static int slot(int fixtureIdx, int runIndex) {
        return fixtureIdx * 10_000 + runIndex;
    }

    /** Builds the {@code e_<runId>_<fixtureIdx>_<runIndex>} custom id. */
    static String customId(long runId, int fixtureIdx, int runIndex) {
        return CUSTOM_ID_PREFIX + "_" + runId + "_" + fixtureIdx + "_" + runIndex;
    }

    /** Parses a custom id back to its origin, or {@code null} if it is not a well-formed eval id. */
    static ResultRef parseCustomId(String customId) {
        if (customId == null) {
            return null;
        }
        String[] parts = customId.split("_");
        if (parts.length != 4 || !CUSTOM_ID_PREFIX.equals(parts[0])) {
            return null;
        }
        try {
            return new ResultRef(
                    Long.parseLong(parts[1]), Integer.parseInt(parts[2]), Integer.parseInt(parts[3]));
        } catch (NumberFormatException e) {
            return null;
        }
    }

    /** A run plus the accumulator threaded through its results to finalisation. */
    record RunContext(SkyRatingEvalRunEntity run, EvaluationModel model,
            SkyRatingEvalService.Aggregate agg) {
        RunContext(SkyRatingEvalRunEntity run, EvaluationModel model) {
            this(run, model, new SkyRatingEvalService.Aggregate());
        }
    }

    /** The (run, fixture, run-index) origin decoded from a result's custom id. */
    record ResultRef(long runId, int fixtureIdx, int runIndex) {
    }
}
