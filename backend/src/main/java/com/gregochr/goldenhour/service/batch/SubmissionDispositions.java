package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.batch.ScheduledBuckets.BucketOutcome;
import com.gregochr.goldenhour.service.batch.ScheduledBuckets.LabeledBucket;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Records what happened to each place a forecast cycle considered: rewrites the collector's
 * dispositions for buckets that never reached Anthropic, stores them against a job run, and writes
 * the cycle's weather pre-fetch calls to that same run.
 */
final class SubmissionDispositions {

    /** The service's logger: a moved line keeps its logger name. */
    private static final Logger LOG = LoggerFactory.getLogger(ScheduledBatchEvaluationService.class);

    private final ForecastDispositionService dispositionService;
    private final JobRunService jobRunService;
    private final PipelineRunRepository pipelineRunRepository;

    /**
     * Creates the recorder.
     *
     * @param dispositionService    persists per-candidate disposition rows
     * @param jobRunService         creates the anchor run for zero-batch cycles
     * @param pipelineRunRepository links a report-only anchor run to its pipeline cycle
     */
    SubmissionDispositions(ForecastDispositionService dispositionService, JobRunService jobRunService,
            PipelineRunRepository pipelineRunRepository) {
        this.dispositionService = dispositionService;
        this.jobRunService = jobRunService;
        this.pipelineRunRepository = pipelineRunRepository;
    }

    /**
     * Stores the cycle's dispositions once every bucket has had its turn: candidates whose bucket
     * did not reach Anthropic are rewritten first (see {@link #applySubmissionFailures}).
     *
     * @param pipelineRunId  orchestrated cycle id, or {@code null}
     * @param cycleJobRunId  the first submitted batch's job_run id, or {@code null} if none
     * @param tasks          the cycle's collected tasks: dispositions and weather pre-fetch report
     * @param bucketOutcomes every attempted bucket's outcome, in submission order
     */
    void persistCycle(Long pipelineRunId, Long cycleJobRunId, ScheduledBatchTasks tasks,
            List<BucketOutcome> bucketOutcomes) {
        // Rewrite EVALUATED/FORCE_EVALUATED dispositions to SUBMISSION_FAILED for every
        // candidate whose task(s) landed only in bucket(s) that failed to submit — see
        // applySubmissionFailures' own javadoc for the full rule, including the OPEN_FELL
        // sky+bluebell pairing where a candidate's tasks can span two buckets.
        List<CandidateDisposition> finalDispositions =
                applySubmissionFailures(tasks.dispositions(), bucketOutcomes);

        // Persist the cycle's per-candidate accounting UNCONDITIONALLY. This is
        // the single chokepoint every forecast submission path funnels through
        // (legacy submitForecastBatch + orchestrated submitForecastBatchForPipelineRun
        // + the future intraday cycle, all via this method), so the persist
        // cannot be routed around again.
        persistCycleDispositions(pipelineRunId, cycleJobRunId, finalDispositions, tasks.weatherPrefetch());
    }

    /**
     * Persists the cycle's dispositions collected so far when a bucket's submission orphaned a
     * batch, before the caller rethrows to fail the whole run.
     *
     * <p>The orphaned bucket's own candidates reached Claude for real (money spent, a request in
     * flight) even though its local tracking row was lost, so its bucket is recorded here as a
     * SUCCESS — not omitted — which leaves its own solo candidates {@code EVALUATED}/
     * {@code FORCE_EVALUATED} (found, not failed, unchanged) exactly as before, but ALSO lets an
     * OPEN_FELL candidate whose sky task landed here and whose paired bluebell task landed in a
     * bucket below go through {@link #applySubmissionFailures}' ordinary partial-pairing rule
     * rather than being missed entirely.
     *
     * <p><b>The bug this method exists to fix (found by review, 2026-09-30).</b> Every bucket
     * queued AFTER the orphaned one is never attempted at all — the submission step rethrows
     * before reaching them — yet the collector already wrote their candidates as {@code
     * EVALUATED}/{@code FORCE_EVALUATED}. The first cut of this method only knew about buckets
     * that had already run ({@code bucketOutcomesSoFar}), so a later bucket's candidates had no
     * matching entry in {@link #applySubmissionFailures}' lookup at all and were left untouched —
     * recreating, for every bucket after the orphaned one, exactly the false "a request reached
     * Claude" audit trail this whole PR exists to remove. {@code allNonEmptyBuckets} (built once
     * by the submission step, before any bucket is attempted) is what lets this method find
     * those never-attempted buckets and rewrite their candidates to {@code SUBMISSION_FAILED} too.
     *
     * @param cycleJobRunId       the job_run accumulated from buckets that succeeded BEFORE this
     *                            one — may still be {@code null} if this is the first bucket
     * @param tasks               the cycle's collected tasks: its full, uncorrected disposition list
     *                            and the weather pre-fetch report, written onto a run on this path too
     * @param bucketOutcomesSoFar every earlier bucket's outcome, not including the orphaned one
     * @param allNonEmptyBuckets  every non-empty bucket this cycle would submit, in submission
     *                            order, built before any bucket was attempted
     * @param label                the orphaned bucket's human label — its own position in {@code
     *                             allNonEmptyBuckets} marks where "never attempted" begins
     * @param e                    the exception, for its batch id and cause
     */
    void persistOnOrphan(Long pipelineRunId, Long cycleJobRunId,
            ScheduledBatchTasks tasks,
            List<BucketOutcome> bucketOutcomesSoFar, List<LabeledBucket> allNonEmptyBuckets,
            String label, OrphanedBatchException e) {
        int orphanIndex = ScheduledBuckets.indexOfLabel(allNonEmptyBuckets, label);
        LabeledBucket orphanedBucket = allNonEmptyBuckets.get(orphanIndex);
        List<LabeledBucket> notYetAttempted =
                allNonEmptyBuckets.subList(orphanIndex + 1, allNonEmptyBuckets.size());

        LOG.error("[BATCH DIAG] {} bucket's batch (batchId={}) was created at Anthropic but its "
                        + "tracking row could not be persisted locally — its {} candidate(s) stay "
                        + "EVALUATED (a real request reached Claude for them); {} bucket(s) after "
                        + "it were never attempted at all ({}) and their candidate(s) become "
                        + "SUBMISSION_FAILED; persisting the cycle's dispositions collected so far "
                        + "before this failure takes down the whole run",
                label, e.getAnthropicBatchId(), orphanedBucket.tasks().size(),
                notYetAttempted.size(),
                notYetAttempted.stream().map(LabeledBucket::label)
                        .collect(Collectors.joining(", ")),
                e);

        List<BucketOutcome> outcomes = new ArrayList<>(bucketOutcomesSoFar);
        outcomes.add(new BucketOutcome(orphanedBucket.label(), orphanedBucket.tasks(), true));
        for (LabeledBucket notAttempted : notYetAttempted) {
            outcomes.add(
                    new BucketOutcome(notAttempted.label(), notAttempted.tasks(), false, true));
        }

        List<CandidateDisposition> finalDispositions =
                applySubmissionFailures(tasks.dispositions(), outcomes);
        persistCycleDispositions(pipelineRunId, cycleJobRunId, finalDispositions, tasks.weatherPrefetch());
    }

    /**
     * One candidate slot's identity — the same (location, date, event) triple both
     * {@link EvaluationTask.Forecast} and {@link CandidateDisposition} carry, used to match a
     * disposition back to the bucket(s) its task(s) landed in.
     */
    private record SlotKey(Long locationId, LocalDate date, TargetType eventType) {
        static SlotKey of(EvaluationTask.Forecast task) {
            return new SlotKey(task.location().getId(), task.date(), task.targetType());
        }

        static SlotKey of(CandidateDisposition disposition) {
            return new SlotKey(
                    disposition.locationId(), disposition.evaluationDate(), disposition.eventType());
        }
    }

    /**
     * Rewrites {@code EVALUATED}/{@code FORCE_EVALUATED} dispositions to
     * {@link DispositionCategory#SUBMISSION_FAILED} for every candidate whose task(s) landed only
     * in bucket(s) whose Anthropic submission failed — so the disposition trail says plainly that
     * no request reached Claude for that candidate, rather than the misleading {@code EVALUATED}
     * the 2026-09-29 incident left behind.
     *
     * <p><b>The pairing rule.</b> A candidate produces tasks in TWO buckets only for an OPEN_FELL
     * site in bluebell season: one sky task (in a near/far × inland/coastal bucket) plus one
     * paired bluebell task (in the {@code bluebell} bucket) — every other candidate's task(s) land
     * in exactly one bucket. There is still only ONE disposition row per candidate (the collector
     * never writes two), so a two-bucket candidate needs a single rule for what its one row should
     * say when the two buckets disagree:
     * <ul>
     *   <li><b>Both buckets failed</b> — no request reached Claude for this candidate at all, so
     *       the disposition becomes {@code SUBMISSION_FAILED}, naming both buckets. When every
     *       failed bucket is {@link BucketOutcome#unattempted()} (queued after an orphaned one,
     *       never attempted at all — see {@link #persistOnOrphan}), the detail says so ("batch not
     *       submitted: an earlier bucket's batch was orphaned") rather than claiming a submission
     *       was attempted and failed.</li>
     *   <li><b>Both buckets succeeded (or the candidate has only one task)</b> — the disposition is
     *       left exactly as the collector wrote it.</li>
     *   <li><b>One bucket failed, the other succeeded</b> — a real request DID reach Claude for
     *       this candidate (the sky rating, or the bluebell rating, whichever bucket landed), so
     *       rewriting to {@code SUBMISSION_FAILED} would be a false claim that nothing reached
     *       Claude. The disposition stays {@code EVALUATED}/{@code FORCE_EVALUATED} — it WAS
     *       evaluated — but the partial loss is APPENDED to whatever {@code detail} the collector
     *       already wrote, never replacing it: an ordinary {@code EVALUATED} row's {@code detail}
     *       is {@code null} (so the note becomes the whole string), but a {@code FORCE_EVALUATED}
     *       row's {@code detail} is ALWAYS {@code "Force-evaluated best-bet headline candidate"}
     *       ({@link ForecastTaskCollector}'s {@code includeDisposition}) — replacing it would
     *       silently erase the one fact {@code VerdictSampleGate}'s force-eval exemption exists to
     *       preserve. There is no forced-vs-not branch here the way the both-failed case above
     *       needs one: appending is correct either way, since a forced candidate's detail is never
     *       null to begin with. The same wording split applies here: a failed side that is {@link
     *       BucketOutcome#unattempted()} gets the "not submitted" phrasing instead of "submission
     *       failed" — this is exactly how an orphaned bucket's OPEN_FELL pairing is handled, since
     *       {@link #persistOnOrphan} records the orphaned bucket itself as a SUCCESS (a real
     *       request did reach it) and any bucket after it as {@code unattempted}.</li>
     * </ul>
     *
     * <p>A disposition whose slot key is not found in {@code bucketOutcomes} at all (should not
     * happen for an EVALUATED/FORCE_EVALUATED row — every included candidate produces at least one
     * task in exactly one of the six buckets) is left untouched rather than guessed at.
     *
     * @param dispositions   the cycle's per-candidate dispositions, exactly as the collector wrote
     *                       them
     * @param bucketOutcomes every bucket relevant to this rewrite — ordinarily every non-empty
     *                       bucket this cycle submitted, but {@link #persistOnOrphan} also passes
     *                       the orphaned bucket itself (as a success) and every bucket queued after
     *                       it (as {@code unattempted} failures) so those never-submitted
     *                       candidates are rewritten too
     * @return the dispositions to persist — identical to {@code dispositions} when every bucket
     *         succeeded
     */
    private static List<CandidateDisposition> applySubmissionFailures(
            List<CandidateDisposition> dispositions, List<BucketOutcome> bucketOutcomes) {
        if (bucketOutcomes.stream().allMatch(BucketOutcome::success)) {
            return dispositions;
        }
        Map<SlotKey, List<BucketOutcome>> outcomesBySlot = indexOutcomesBySlot(bucketOutcomes);
        List<CandidateDisposition> result = new ArrayList<>(dispositions.size());
        for (CandidateDisposition d : dispositions) {
            if (d.category() != DispositionCategory.EVALUATED
                    && d.category() != DispositionCategory.FORCE_EVALUATED) {
                result.add(d);
                continue;
            }
            List<BucketOutcome> slotBuckets = outcomesBySlot.get(SlotKey.of(d));
            if (slotBuckets == null || slotBuckets.isEmpty()) {
                result.add(d);
                continue;
            }
            result.add(rewriteForFailures(d, slotBuckets));
        }
        return result;
    }

    /**
     * Groups every bucket by the candidate slot(s) its tasks carry, so a disposition can find the
     * bucket(s) its task(s) landed in. A two-task (sky + bluebell) candidate appears under one key
     * with both buckets.
     *
     * @param bucketOutcomes the buckets relevant to the rewrite
     * @return the outcomes per slot, in bucket order
     */
    private static Map<SlotKey, List<BucketOutcome>> indexOutcomesBySlot(
            List<BucketOutcome> bucketOutcomes) {
        Map<SlotKey, List<BucketOutcome>> outcomesBySlot = new HashMap<>();
        for (BucketOutcome bucket : bucketOutcomes) {
            for (EvaluationTask.Forecast task : bucket.tasks()) {
                outcomesBySlot.computeIfAbsent(SlotKey.of(task), k -> new ArrayList<>()).add(bucket);
            }
        }
        return outcomesBySlot;
    }

    /**
     * Applies the pairing rule (see {@link #applySubmissionFailures}) to one EVALUATED or
     * FORCE_EVALUATED disposition: unchanged when no bucket failed, {@code SUBMISSION_FAILED} when
     * every bucket failed, and the same category with the partial loss appended when only some did.
     *
     * @param d           the collector's disposition
     * @param slotBuckets the bucket(s) this candidate's task(s) landed in; never empty
     * @return {@code d} itself when nothing failed, otherwise the rewritten disposition
     */
    private static CandidateDisposition rewriteForFailures(CandidateDisposition d,
            List<BucketOutcome> slotBuckets) {
        boolean anySucceeded = slotBuckets.stream().anyMatch(BucketOutcome::success);
        boolean anyFailed = slotBuckets.stream().anyMatch(b -> !b.success());
        if (!anyFailed) {
            return d;
        }
        if (!anySucceeded) {
            return new CandidateDisposition(
                    d.locationId(), d.locationName(), d.evaluationDate(), d.eventType(),
                    d.daysAhead(), DispositionCategory.SUBMISSION_FAILED,
                    allFailedDetail(d, slotBuckets),
                    d.solarLowCloud(), d.farSolarLowCloud(), d.lowCloud());
        }
        List<BucketOutcome> failedBuckets = slotBuckets.stream().filter(b -> !b.success()).toList();
        String partialNote = partialFailureDetail(failedBuckets);
        // APPEND, never replace — a FORCE_EVALUATED row's detail is never null (it always
        // carries ForecastTaskCollector's "Force-evaluated best-bet headline candidate"),
        // and replacing it here would silently lose that fact.
        String newDetail = d.detail() == null || d.detail().isBlank()
                ? partialNote
                : d.detail() + "; " + partialNote;
        return new CandidateDisposition(
                d.locationId(), d.locationName(), d.evaluationDate(), d.eventType(),
                d.daysAhead(), d.category(), newDetail,
                d.solarLowCloud(), d.farSolarLowCloud(), d.lowCloud());
    }

    /**
     * The {@code SUBMISSION_FAILED} detail for a candidate whose every bucket failed: names the
     * buckets, says "not submitted" rather than "submission failed" when every one was never
     * attempted, and keeps a "(forced)" note for a FORCE_EVALUATED row.
     *
     * @param d           the candidate's disposition (read for its category)
     * @param slotBuckets the candidate's buckets, all failed
     * @return the detail text
     */
    private static String allFailedDetail(CandidateDisposition d, List<BucketOutcome> slotBuckets) {
        String bucketNames = slotBuckets.stream().map(BucketOutcome::label).distinct()
                .collect(Collectors.joining("+"));
        boolean allUnattempted = slotBuckets.stream().allMatch(BucketOutcome::unattempted);
        String forcedNote = d.category() == DispositionCategory.FORCE_EVALUATED
                ? " (forced)" : "";
        return allUnattempted
                ? bucketNames + " batch not submitted: an earlier bucket's batch was "
                        + "orphaned" + forcedNote
                : bucketNames + " batch submission failed" + forcedNote;
    }

    /**
     * The note appended to a candidate's detail when only part of its sky + bluebell pairing failed
     * to submit, with the "not submitted" wording when every failed side was never attempted.
     *
     * @param failedBuckets the candidate's failed buckets; never empty
     * @return the partial-failure note
     */
    private static String partialFailureDetail(List<BucketOutcome> failedBuckets) {
        String failedNames = failedBuckets.stream()
                .map(BucketOutcome::label).distinct()
                .collect(Collectors.joining("+"));
        boolean allUnattemptedFailed =
                failedBuckets.stream().allMatch(BucketOutcome::unattempted);
        return allUnattemptedFailed
                ? failedNames + " batch not submitted for part of this candidate's "
                        + "pairing — an earlier bucket's batch was orphaned; the rest was "
                        + "evaluated normally"
                : failedNames + " batch submission failed for part of this "
                        + "candidate's pairing — the rest was evaluated normally";
    }

    /**
     * Persists the cycle's disposition rows, anchoring them to a job_run that is
     * visible in the Job Run detail UI, and writes the cycle's Open-Meteo weather pre-fetch calls
     * to that same run.
     *
     * <p>When at least one batch was submitted, {@code cycleJobRunId} is the
     * first batch's job_run and the dispositions hang off it. When NO batch was
     * submitted (every candidate cached/skipped/triaged), there is no batch
     * job_run, so a disposition-anchor run is created — otherwise the cycle's
     * accounting would be invisible, which is precisely the "why was nothing
     * evaluated?" case an operator needs. The {@code [DISPOSITION] Persisting}
     * log is the operator's per-cycle smoke check that the write happened.
     *
     * <p>The job run the rows land on is recorded on the pipeline run's
     * {@code disposition_job_run_id}, durably, so the location auto-disable settle can find a
     * batchless cycle's anchor run (it has no {@code forecast_batch} row to be found through).
     *
     * <p>The weather pre-fetch calls go to one run per cycle, the run that holds the dispositions
     * (never copied to the other bucket runs, which would double the counts). They are written in a
     * {@code finally}, so a failing disposition persist cannot lose them, and best effort, so a
     * failing write never fails the cycle. If there is no run at all and the pre-fetch ran (it
     * aborted before any disposition could be written, for example), a new anchor run is created
     * and linked to the pipeline cycle, which the disposition persist would otherwise have done.
     *
     * @param pipelineRunId the orchestrated cycle id, or null for a legacy cron-direct invocation
     * @param cycleJobRunId the first submitted batch's job_run id, or null if none
     * @param dispositions  every candidate's disposition for this cycle
     * @param weatherPrefetch the cycle's weather pre-fetch report
     */
    private void persistCycleDispositions(Long pipelineRunId, Long cycleJobRunId,
            List<CandidateDisposition> dispositions, WeatherPrefetchReport weatherPrefetch) {
        Long prefetchRunId = cycleJobRunId;
        try {
            if (dispositions.isEmpty()) {
                LOG.info("[DISPOSITION] No candidates considered this cycle — nothing to persist");
                return;
            }
            Long anchorJobRunId = cycleJobRunId;
            String anchorKind = "batch job_run";
            if (anchorJobRunId == null) {
                anchorJobRunId = weatherPrefetch.aborted()
                        ? jobRunService.startDispositionAnchorRun(dispositions.size(),
                                abortNote(weatherPrefetch))
                        : jobRunService.startDispositionAnchorRun(dispositions.size());
                anchorKind = "disposition-only anchor run";
                prefetchRunId = anchorJobRunId;
            }
            LOG.info("[DISPOSITION] Persisting {} dispositions for cycle jobRunId={} ({})",
                    dispositions.size(), anchorJobRunId, anchorKind);
            if (pipelineRunId == null) {
                dispositionService.persist(anchorJobRunId, dispositions);
            } else {
                // One transaction for the rows AND the link to the pipeline run (see the service's
                // javadoc): a link that cannot be written rolls the rows back with it, never swallowed.
                dispositionService.persist(pipelineRunId, anchorJobRunId, dispositions);
            }
        } finally {
            recordWeatherPrefetch(pipelineRunId, prefetchRunId, weatherPrefetch);
        }
    }

    /**
     * Writes the weather pre-fetch calls to the cycle's representative run, creating an anchor run
     * (linked to the pipeline cycle) when the cycle has none. Best effort: any failure is a WARN,
     * never an exception, so it cannot roll back or fail the cycle.
     *
     * <p>Accepted losses: an exception in the collector after the pre-fetch loses the report, and
     * the admin region path writes no anchor on an abort.
     */
    void recordWeatherPrefetch(Long pipelineRunId, Long runId, WeatherPrefetchReport report) {
        if (report == null || !report.attempted()) {
            return;
        }
        try {
            Long targetRunId = runId;
            if (targetRunId == null) {
                targetRunId = report.aborted()
                        ? jobRunService.startDispositionAnchorRun(0, abortNote(report))
                        : jobRunService.startDispositionAnchorRun(0);
                if (pipelineRunId != null) {
                    pipelineRunRepository.recordDispositionJobRun(pipelineRunId, targetRunId);
                }
            }
            jobRunService.logPrefetchCalls(targetRunId, report.calls());
        } catch (RuntimeException e) {
            LOG.warn("[BATCH] Could not record the weather pre-fetch calls on a job run: {}",
                    e.getMessage());
        }
    }

    private static String abortNote(WeatherPrefetchReport report) {
        return "Weather pre-fetch aborted — " + report.abortReason()
                + " (Open-Meteo); no batch submitted";
    }
}
