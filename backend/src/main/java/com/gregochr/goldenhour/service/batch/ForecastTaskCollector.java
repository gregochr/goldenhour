package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.ForecastStabilityClassifier;
import com.gregochr.goldenhour.service.FreshnessResolver;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.OpenMeteoService;
import com.gregochr.goldenhour.service.RecentAirQualityCache;
import com.gregochr.goldenhour.service.RecentCloudCache;
import com.gregochr.goldenhour.service.RecentForecastCache;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.service.StabilitySnapshotProvider;
import com.gregochr.goldenhour.service.TravelDayService;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.List;

/**
 * Collects forecast evaluation tasks from the cached daily briefing and applies
 * triage, stability, and prefetch gates so the result is ready for direct
 * submission via {@link com.gregochr.goldenhour.service.evaluation.EvaluationService}.
 *
 * <p>Extracted from {@link ScheduledBatchEvaluationService} in v2.12.5 (Pass 3.2.1)
 * so the scheduled service shrinks to its two real responsibilities — concurrency
 * guarding and submission — while task-construction concerns (briefing read,
 * weather pre-fetch, cloud-point pre-fetch, per-task triage, stability gating,
 * near/far × inland/coastal bucketing) live behind this collaborator.
 *
 * <p>The collector exposes two methods, mirroring the two distinct flows in
 * {@code ScheduledBatchEvaluationService}:
 * <ul>
 *   <li>{@link #collectScheduledBatches(CandidateCollectionStrategy, EligibilityPolicy)}
 *       — full overnight flow with near/far
 *       split (model per tier), four-bucket result, and the
 *       {@code minPrefetchSuccessRatio} gate that aborts if too many weather
 *       pre-fetches fail.</li>
 *   <li>{@link #collectRegionFilteredBatches(List)} — admin region-filtered flow
 *       using {@code BATCH_NEAR_TERM} for all tasks, two-bucket result, and a
 *       weaker prefetch gate (aborts only on zero results, not on partial
 *       degradation — preserving legacy admin-trigger behaviour).</li>
 * </ul>
 *
 * <p>Assembly concerns are delegated to four instance-scoped collaborators
 * constructed from this collector's own dependencies:
 * {@link BatchWeatherPrefetcher} (weather + cloud pre-fetch),
 * {@link ForceEvalHeadlineSelector} (capped force-eval key selection),
 * {@link BriefingCandidateCollector} (first briefing pass), and
 * {@link GridCellStabilityService} (grid-cell classification + snapshot publish).
 *
 * <p>The collector is stateless and Spring-singleton; concurrent invocation is
 * safe and the caller is responsible for serialising entry via the
 * {@code forecastBatchRunning} guard in {@link ScheduledBatchEvaluationService}.
 *
 * <p>All {@code [BATCH DIAG]} candidate-loop logging produced by the legacy
 * paths is preserved verbatim inside this class; per-bucket submission logs
 * remain at the call site.
 */
@Service
public class ForecastTaskCollector {

    /**
     * The Open-Meteo cool-off in force right now, read by a retry's guard through the batch service.
     *
     * @return the in-force cool-off, or empty when none is
     */
    public java.util.Optional<com.gregochr.goldenhour.service.OpenMeteoClient.CoolOffState>
            currentOpenMeteoCoolOff() {
        return parts.prefetcher().currentCoolOff();
    }

    /**
     * The days-ahead threshold separating near-term from far-term batches.
     * Tasks with {@code daysAhead <= NEAR_TERM_MAX_DAYS} go to the near-term
     * batch; tasks with {@code daysAhead > NEAR_TERM_MAX_DAYS} go to the
     * far-term batch (subject to stability gating).
     */
    static final int NEAR_TERM_MAX_DAYS = 1;

    private final CollectorParts parts;

    /**
     * Constructs the collector.
     *
     * @param locationService           service for retrieving enabled locations
     * @param briefingService           cached daily briefing accessor
     * @param briefingEvaluationService evaluation cache (read-only — freshness check)
     * @param evaluationViewService     the resolved live view of stored ratings (retractions and
     *                                  forecast-row precedence applied), read once per pass for the
     *                                  evening-refresh deferral
     * @param forecastService           weather fetch + triage
     * @param stabilityClassifier       per-grid-cell stability classifier
     * @param modelSelectionService     resolves the active Claude model per run type
     * @param openMeteoService          bulk weather + cloud-point pre-fetch
     * @param solarService              solar azimuth and event time helpers
     * @param freshnessResolver         per-stability cache freshness thresholds
     * @param stabilitySnapshotProvider provides the latest stability snapshot
     * @param travelDayService          gates out candidates whose target date is a travel day
     * @param minPrefetchSuccessRatio   minimum prefetch ratio to proceed (scheduled path)
     * @param forceEvalCap              max force-evaluated headline candidates per cycle
     * @param clock                     UTC clock supplying "now" and (via London) "today"
     * @param bluebellSeason               the configured bluebell season window, tested
     *                                     directly so the woodland/bluebell fork does not
     *                                     hang off an augmentor side effect
     * @param recentForecastCache          handed to the weather prefetcher so the briefing can reuse its fetch
     * @param recentCloudCache             handed to the weather prefetcher so the briefing can reuse its cloud cells
     * @param recentAirQualityCache     handed to the weather prefetcher so a cycle can reuse held air quality
     */
    public ForecastTaskCollector(LocationService locationService,
            BriefingService briefingService,
            BriefingEvaluationService briefingEvaluationService,
            EvaluationViewService evaluationViewService,
            ForecastService forecastService,
            ForecastStabilityClassifier stabilityClassifier,
            ModelSelectionService modelSelectionService,
            OpenMeteoService openMeteoService,
            SolarService solarService,
            FreshnessResolver freshnessResolver,
            StabilitySnapshotProvider stabilitySnapshotProvider,
            TravelDayService travelDayService,
            @Value("${photocast.batch.min-prefetch-success-ratio:0.5}")
            double minPrefetchSuccessRatio,
            @Value("${photocast.batch.force-eval-cap:6}")
            int forceEvalCap,
            java.time.Clock clock,
            SeasonalWindow bluebellSeason,
            RecentForecastCache recentForecastCache,
            RecentCloudCache recentCloudCache,
            RecentAirQualityCache recentAirQualityCache) {
        this.parts = new CollectorParts(locationService, briefingService, briefingEvaluationService,
                evaluationViewService, forecastService, stabilityClassifier, modelSelectionService,
                openMeteoService, solarService, freshnessResolver, stabilitySnapshotProvider,
                travelDayService, minPrefetchSuccessRatio, forceEvalCap, clock, bluebellSeason,
                recentForecastCache, recentCloudCache, recentAirQualityCache);
    }

    /**
     * Collects scheduled forecast tasks bucketed by near/far × inland/coastal.
     *
     * <p>Returns an all-empty {@link ScheduledBatchTasks} value when:
     * <ul>
     *   <li>no cached briefing is available,</li>
     *   <li>no candidate slots survive the first pass (past dates, cached regions,
     *       non-eligible verdicts, unknown locations),</li>
     *   <li>weather pre-fetch returns zero results, or</li>
     *   <li>weather pre-fetch ratio falls below {@code minPrefetchSuccessRatio}.</li>
     * </ul>
     * Each abort path logs a clearly distinguishable reason at WARN/ERROR level so
     * operators can tell "no work this cycle" apart from "upstream degradation".
     *
     * <p>Cycle-aware variant: same triage and bucketing as the nightly path, but
     * the candidate set and eligibility decisions are delegated to the supplied
     * strategy + policy. Publishes (persists) the stability snapshot, as the
     * nightly path requires.
     *
     * @param candidateStrategy filter deciding which event slots enter the candidate set
     * @param eligibilityPolicy per-candidate include/skip decision function
     * @return bucketed tasks (possibly all-empty)
     */
    public ScheduledBatchTasks collectScheduledBatches(
            CandidateCollectionStrategy candidateStrategy,
            EligibilityPolicy eligibilityPolicy) {
        return collectScheduledBatches(candidateStrategy, eligibilityPolicy, false);
    }

    /**
     * Fully-parameterised cycle-aware variant. Identical to
     * {@link #collectScheduledBatches(CandidateCollectionStrategy, EligibilityPolicy)}
     * except the caller controls whether the stability classification computed
     * during collection is persisted to the authoritative snapshot.
     *
     * <p><b>The {@code ephemeral} flag is the one real seam the intraday refresh
     * needs.</b> Nightly classifies and <em>publishes</em> ({@code ephemeral=false}),
     * making the morning's snapshot authoritative. Intraday re-classifies the
     * decision-window cells with fresh afternoon weather purely to drive its own
     * cost-gate, then <em>discards</em> ({@code ephemeral=true}) — the morning's
     * snapshot stays authoritative for everything else (other run types, the
     * admin stability view). The in-memory classification is always returned for
     * this cycle's eligibility decisions either way; only the {@code update()}
     * write-through is suppressed.
     *
     * @param candidateStrategy filter deciding which event slots enter the candidate set
     * @param eligibilityPolicy per-candidate include/skip decision function
     * @param ephemeral         when {@code true}, suppress the stability snapshot
     *                          write-through (compute-only); the morning snapshot
     *                          is left untouched
     * @return bucketed tasks (possibly all-empty)
     */
    public ScheduledBatchTasks collectScheduledBatches(
            CandidateCollectionStrategy candidateStrategy,
            EligibilityPolicy eligibilityPolicy,
            boolean ephemeral) {
        return parts.scheduled().collect(candidateStrategy, eligibilityPolicy, ephemeral);
    }

    /**
     * Thin delegator to {@link ScheduledBatchCollector#firstPass}, the one implementation of the
     * first-pass seam that both collect flows call. It exists on the collector, with its legacy
     * {@code dispositions}-append signature, only because {@code CollectForecastTasksCachedGateTest}
     * reaches it by reflection.
     */
    private List<ForecastCandidate> collectForecastCandidates(DailyBriefingResponse briefing,
            List<CandidateDisposition> dispositions,
            CandidateCollectionStrategy candidateStrategy) {
        return parts.scheduled().collectForecastCandidates(briefing, dispositions, candidateStrategy);
    }

    /**
     * Collects region-filtered forecast tasks for an admin batch.
     *
     * <p>Uses {@code BATCH_NEAR_TERM} model for every task and produces a
     * simpler inland/coastal bucketing (no near/far split). Returns an
     * all-empty value when the briefing has no candidates after filtering or
     * weather pre-fetch yields zero results. Unlike the scheduled path, the
     * region-filtered admin path tolerates partial-prefetch degradation
     * (no ratio threshold) — mirroring legacy behaviour.
     *
     * <p>⚠️ <b>A canopy candidate reaches {@link ForecastService#fetchWeatherAndTriage} exactly
     * like every other candidate here, and is excluded only AFTER that call, exactly matching
     * {@link #collectScheduledBatches} — a Codex review of PR #947 (round 2, against commit
     * 1f637d56) found this loop used to test {@code isWoodlandOnly()} BEFORE the call, so a
     * canopy candidate never reached the seam that records its atmospheric readings at all, even
     * though the scheduled loop (which decides its own woodland lane strictly after the
     * identical call) did. The exclusion below is unconditional — it does not consult
     * {@code preEval.triaged()} first — because the scheduled loop's own woodland lane ignores
     * the sky triage verdict entirely for the same kind of site (a wood wants exactly the
     * overcast, misty conditions sky triage stands a slot down for); this path has no woodland
     * bucket to route a canopy candidate to (unlike the scheduled loop's own {@code woodland}
     * list), so the two paths agree by both excluding it from the sky lane, one into its own
     * bucket and the other into none.
     *
     * @param regionIds region IDs to include — null or empty means all regions
     * @return inland/coastal tasks (possibly all-empty)
     */
    public RegionFilteredBatchTasks collectRegionFilteredBatches(List<Long> regionIds) {
        return parts.region().collect(regionIds);
    }
}
