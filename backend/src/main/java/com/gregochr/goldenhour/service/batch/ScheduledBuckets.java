package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.service.evaluation.EvaluationHandle;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * The buckets one scheduled forecast cycle submits: which there are and in what order, what each
 * one's submission came to, and the {@code [BATCH DIAG]} lines that describe them. It submits and
 * stores nothing; {@link ScheduledBatchEvaluationService} does the submitting.
 */
final class ScheduledBuckets {

    /** The service's logger: a moved line keeps its logger name. */
    private static final Logger LOG = LoggerFactory.getLogger(ScheduledBatchEvaluationService.class);

    private final java.time.Clock clock;

    /**
     * Creates the bucket descriptions.
     *
     * @param clock supplies "today" for the batch-breakdown log line
     */
    ScheduledBuckets(java.time.Clock clock) {
        this.clock = clock;
    }

    /**
     * Builds the ordered, non-empty-only bucket list for one cycle, in the exact order {@link
     * ScheduledBatchEvaluationService} submits them. Called once per cycle, before any bucket is
     * attempted, so {@link SubmissionDispositions#persistOnOrphan} can identify every bucket queued
     * after an orphaned one.
     *
     * @param tasks the bucketed tasks from collection
     * @return every non-empty bucket, in submission order
     */
    static List<LabeledBucket> buildNonEmptyBuckets(ScheduledBatchTasks tasks) {
        List<LabeledBucket> buckets = new ArrayList<>();
        addIfNonEmpty(buckets, "near-term inland", tasks.nearInland(), true);
        addIfNonEmpty(buckets, "near-term coastal", tasks.nearCoastal(), true);
        addIfNonEmpty(buckets, "far-term inland", tasks.farInland(), true);
        addIfNonEmpty(buckets, "far-term coastal", tasks.farCoastal(), true);
        // Bluebell mini-batch: homogeneous bluebell-prompt tasks submitted as their own batch
        // so the bluebell system prompt caches across requests. Empty out of season.
        addIfNonEmpty(buckets, "bluebell", tasks.bluebell(), false);
        // Woodland mini-batch: same homogeneity argument as bluebell, but year-round. A canopy
        // site is in exactly one of these two buckets on any given date, never both, so neither
        // batch is ever diluted by the other's system prompt.
        addIfNonEmpty(buckets, "woodland", tasks.woodland(), false);
        return buckets;
    }

    private static void addIfNonEmpty(List<LabeledBucket> buckets, String label,
            List<EvaluationTask.Forecast> tasks, boolean skyPrompt) {
        if (!tasks.isEmpty()) {
            buckets.add(new LabeledBucket(label, tasks, skyPrompt));
        }
    }

    /**
     * One of the six possible submission buckets and its tasks, independent of whether it was
     * ever actually submitted. Built once per cycle by {@link #buildNonEmptyBuckets}; the service's
     * submission loop walks it, and {@link SubmissionDispositions#persistOnOrphan} uses it to find
     * every bucket queued after an orphaned one.
     *
     * @param skyPrompt {@code true} for the four sky buckets, whose requests may carry the
     *                  primer-warmed cache lifetime; {@code false} for bluebell and woodland,
     *                  which are never primed
     */
    record LabeledBucket(String label, List<EvaluationTask.Forecast> tasks,
            boolean skyPrompt) {
    }

    /**
     * One bucket's submission outcome — its label, the tasks it carried, whether the batch
     * actually reached Anthropic, and whether it was never attempted at all (an orphan in an
     * earlier bucket aborted the cycle before this one's turn). Input to
     * {@link SubmissionDispositions} and to the trailing {@link BatchSubmissionSummary}
     * the submission step returns.
     *
     * @param unattempted {@code true} only for a bucket queued after an orphaned one and never
     *                    submitted at all — distinct from an ordinary failed submission ({@code
     *                    success = false, unattempted = false}), which DID reach the Anthropic
     *                    call and got an empty handle back. {@link SubmissionDispositions} uses
     *                    this to write a "never submitted" detail rather than the ordinary
     *                    "submission failed" one.
     */
    record BucketOutcome(String label, List<EvaluationTask.Forecast> tasks, boolean success,
            boolean unattempted) {
        BucketOutcome(String label, List<EvaluationTask.Forecast> tasks, boolean success) {
            this(label, tasks, success, false);
        }
    }

    /**
     * Finds a bucket's index within an ordered bucket list by its human label.
     *
     * @param buckets the ordered bucket list to search
     * @param label   the label to find
     * @return the matching bucket's index
     * @throws IllegalStateException if no bucket in the list carries that label — every label
     *                                passed to {@link SubmissionDispositions#persistOnOrphan} comes
     *                                from a bucket of the list {@link #buildNonEmptyBuckets} builds,
     *                                so this can only fire on a future maintenance mismatch
     */
    static int indexOfLabel(List<LabeledBucket> buckets, String label) {
        for (int i = 0; i < buckets.size(); i++) {
            if (buckets.get(i).label().equals(label)) {
                return i;
            }
        }
        throw new IllegalStateException(
                "Bucket label \"" + label + "\" not found among submitted buckets — "
                        + "persistOnOrphan was given a label buildNonEmptyBuckets did not build");
    }

    /**
     * Logs how the cycle's requests were split across buckets and how many buckets reached
     * Anthropic — the honesty fix for the 2026-09-29 incident, where all three buckets failed to
     * submit but the line still said "total N requests" as though every one of them had gone out.
     *
     * @param tasks            the cycle's bucketed tasks; nothing is logged when it is empty
     * @param bucketsSubmitted buckets whose batch actually reached Anthropic
     * @param bucketsAttempted every non-empty bucket the cycle attempted
     * @param pipelineRunId    the orchestrated cycle id, or {@code null}
     */
    static void logForecastSplit(ScheduledBatchTasks tasks, int bucketsSubmitted,
            int bucketsAttempted, Long pipelineRunId) {
        if (tasks.isEmpty()) {
            return;
        }
        LOG.info("Forecast batch split: near-term {} ({}i + {}c), far-term {} ({}i + {}c), "
                        + "bluebell {}, woodland {}, total {} requests, submitted {}/{} buckets, "
                        + "pipelineRunId={}",
                tasks.nearInland().size() + tasks.nearCoastal().size(),
                tasks.nearInland().size(), tasks.nearCoastal().size(),
                tasks.farInland().size() + tasks.farCoastal().size(),
                tasks.farInland().size(), tasks.farCoastal().size(),
                tasks.bluebell().size(), tasks.woodland().size(),
                tasks.totalSize(), bucketsSubmitted, bucketsAttempted, pipelineRunId);
    }

    /**
     * Builds the per-cycle submission accounting from the bucket outcomes.
     *
     * @param bucketOutcomes   every attempted bucket's outcome, in submission order
     * @param bucketsAttempted the number of non-empty buckets attempted
     * @param bucketsSubmitted the number of buckets whose batch actually reached Anthropic
     * @return the summary, listing each failed bucket with its request count
     */
    static BatchSubmissionSummary toSummary(List<BucketOutcome> bucketOutcomes,
            int bucketsAttempted, int bucketsSubmitted) {
        List<BatchSubmissionSummary.FailedBucket> failedBuckets = bucketOutcomes.stream()
                .filter(b -> !b.success())
                .map(b -> new BatchSubmissionSummary.FailedBucket(b.label(), b.tasks().size()))
                .toList();
        return new BatchSubmissionSummary(bucketsAttempted, bucketsSubmitted, failedBuckets);
    }

    /**
     * Logs the date/event/region breakdown for a batch bucket — worded to say plainly whether
     * the bucket actually reached Anthropic, since a WARN line reading "Submitted N requests"
     * when {@code evaluationService.submit} had in fact returned an empty handle (2026-09-29:
     * all three cycle buckets failed with HTTP 500 and this line kept saying "Submitted" anyway)
     * is worse than no line at all — an operator trusts it.
     *
     * @param tasks  the bucket's tasks, whether or not submission succeeded
     * @param label  batch label (e.g. "inland" or "coastal")
     * @param handle the result of {@code evaluationService.submit} for this bucket — a non-null
     *               {@code batchId()} means Anthropic actually accepted the batch
     */
    void logBatchBreakdown(List<EvaluationTask.Forecast> tasks, String label,
            EvaluationHandle handle) {
        LocalDate today = ForecastHorizon.today(clock);

        String dateBreakdown = tasks.stream()
                .collect(Collectors.groupingBy(
                        t -> "T+" + ChronoUnit.DAYS.between(today, t.date()),
                        Collectors.counting()))
                .entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .map(e -> e.getKey() + "=" + e.getValue())
                .collect(Collectors.joining(", "));

        String eventBreakdown = tasks.stream()
                .collect(Collectors.groupingBy(
                        t -> t.targetType().name(),
                        Collectors.counting()))
                .entrySet().stream()
                .sorted(Map.Entry.comparingByKey())
                .map(e -> e.getKey() + "=" + e.getValue())
                .collect(Collectors.joining(", "));

        String regionBreakdown = tasks.stream()
                .collect(Collectors.groupingBy(
                        t -> t.location().getRegion() != null
                                ? t.location().getRegion().getName()
                                : t.location().getName(),
                        Collectors.counting()))
                .entrySet().stream()
                .sorted(Map.Entry.<String, Long>comparingByValue().reversed())
                .map(e -> e.getKey() + "=" + e.getValue())
                .collect(Collectors.joining(", "));

        if (handle != null && handle.batchId() != null) {
            LOG.warn("[BATCH DIAG] Submitted {} {} requests (batchId={}) — by date: [{}] "
                            + "| by event: [{}] | by region: [{}]",
                    tasks.size(), label, handle.batchId(), dateBreakdown, eventBreakdown,
                    regionBreakdown);
        } else {
            LOG.error("[BATCH DIAG] NOT submitted {} {} requests (submission failed) — by date: "
                            + "[{}] | by event: [{}] | by region: [{}]",
                    tasks.size(), label, dateBreakdown, eventBreakdown, regionBreakdown);
        }
    }
}
