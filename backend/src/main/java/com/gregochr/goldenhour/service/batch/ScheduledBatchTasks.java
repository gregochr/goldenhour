package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;

import java.util.List;

/**
 * Result of {@link ForecastTaskCollector#collectScheduledBatches()} — the
 * mutually-exclusive task buckets that the scheduled forecast batch submits as
 * separate Anthropic Batch API requests, plus the per-candidate disposition
 * trail the collector accumulated along the way.
 *
 * <p>Bucket dimensions:
 * <ul>
 *   <li><b>near</b> vs <b>far</b> — {@code daysAhead <= NEAR_TERM_MAX_DAYS} routes
 *       to near; the rest to far. Near-term and far-term batches use independent
 *       model selections ({@code BATCH_NEAR_TERM} vs {@code BATCH_FAR_TERM}).</li>
 *   <li><b>inland</b> vs <b>coastal</b> — coastal locations have non-null tide
 *       data on the {@link com.gregochr.goldenhour.model.AtmosphericData} record
 *       and use a different prompt builder.</li>
 *   <li><b>woodland</b> — a separate homogeneous bucket of woodland-prompt tasks for canopy
 *       sites, submitted as its own batch so its system prompt caches across requests.</li>
 * </ul>
 *
 * <p>An "empty" result (every bucket empty) is returned when the prefetch gate
 * trips, the briefing has no candidates, or every candidate is filtered out by
 * triage / stability. The caller's contract is to iterate non-empty buckets and
 * submit each separately; an all-empty value is a no-op.
 *
 * <p>{@code dispositions} carries one entry per slot the collector considered,
 * whether it was bucketed (EVALUATED) or filtered out (SKIPPED_*). It is
 * persisted by {@code ForecastDispositionService} against the first job_run
 * created by the cycle's submissions, so the Job Run detail UI can reconcile
 * the per-cycle accounting.
 *
 * @param nearInland   near-term inland tasks
 * @param nearCoastal  near-term coastal tasks
 * @param farInland    far-term inland tasks
 * @param farCoastal   far-term coastal tasks
 * @param woodland     woodland-prompt tasks for canopy sites
 * @param dispositions per-candidate outcome trail (EVALUATED + every SKIPPED_*)
 * @param weatherPrefetch the Open-Meteo weather pre-fetch outcome for this collect pass (calls made,
 *                     locations returned, abort reason); the scheduled batch writes its calls onto
 *                     the cycle's job run. {@link WeatherPrefetchReport#none()} when never reached
 */
public record ScheduledBatchTasks(
        List<EvaluationTask.Forecast> nearInland,
        List<EvaluationTask.Forecast> nearCoastal,
        List<EvaluationTask.Forecast> farInland,
        List<EvaluationTask.Forecast> farCoastal,
        List<EvaluationTask.Forecast> woodland,
        List<CandidateDisposition> dispositions,
        WeatherPrefetchReport weatherPrefetch) {

    /**
     * Canonical constructor; a missing report becomes {@link WeatherPrefetchReport#none()}.
     */
    public ScheduledBatchTasks {
        weatherPrefetch = weatherPrefetch == null ? WeatherPrefetchReport.none() : weatherPrefetch;
    }

    /**
     * Constructs tasks with no weather pre-fetch report.
     *
     * @param nearInland   near-term inland tasks
     * @param nearCoastal  near-term coastal tasks
     * @param farInland    far-term inland tasks
     * @param farCoastal   far-term coastal tasks
     * @param woodland     canopy woodland tasks
     * @param dispositions per-candidate outcome trail
     */
    public ScheduledBatchTasks(
            List<EvaluationTask.Forecast> nearInland,
            List<EvaluationTask.Forecast> nearCoastal,
            List<EvaluationTask.Forecast> farInland,
            List<EvaluationTask.Forecast> farCoastal,
            List<EvaluationTask.Forecast> woodland,
            List<CandidateDisposition> dispositions) {
        this(nearInland, nearCoastal, farInland, farCoastal, woodland, dispositions,
                WeatherPrefetchReport.none());
    }

    /**
     * @return the all-empty value (used when collection aborts or yields nothing).
     */
    public static ScheduledBatchTasks empty() {
        return new ScheduledBatchTasks(
                List.of(), List.of(), List.of(), List.of(), List.of(), List.of());
    }

    /**
     * @return {@code true} if every bucket is empty.
     */
    public boolean isEmpty() {
        return nearInland.isEmpty() && nearCoastal.isEmpty()
                && farInland.isEmpty() && farCoastal.isEmpty()
                && woodland.isEmpty();
    }

    /**
     * @return total task count across all five buckets.
     */
    public int totalSize() {
        return nearInland.size() + nearCoastal.size()
                + farInland.size() + farCoastal.size() + woodland.size();
    }
}
