package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.GridCellStabilityResult;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.BriefingEvaluationService;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.EvaluationViewService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.ForecastStabilityClassifier;
import com.gregochr.goldenhour.service.FreshnessResolver;
import com.gregochr.goldenhour.service.LocationService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.OpenMeteoService;
import com.gregochr.goldenhour.service.RecentForecastCache;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.service.StabilitySnapshotProvider;
import com.gregochr.goldenhour.service.TideExtremeSnapshot;
import com.gregochr.goldenhour.service.TravelDayService;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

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
 *   <li>{@link #collectScheduledBatches()} — full overnight flow with near/far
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

    private static final Logger LOG = LoggerFactory.getLogger(ForecastTaskCollector.class);

    /**
     * The Open-Meteo cool-off in force right now, read by a retry's guard through the batch service.
     *
     * @return the in-force cool-off, or empty when none is
     */
    public java.util.Optional<com.gregochr.goldenhour.service.OpenMeteoClient.CoolOffState>
            currentOpenMeteoCoolOff() {
        return batchWeatherPrefetcher.currentCoolOff();
    }

    /**
     * The days-ahead threshold separating near-term from far-term batches.
     * Tasks with {@code daysAhead <= NEAR_TERM_MAX_DAYS} go to the near-term
     * batch; tasks with {@code daysAhead > NEAR_TERM_MAX_DAYS} go to the
     * far-term batch (subject to stability gating).
     */
    static final int NEAR_TERM_MAX_DAYS = 1;

    private final BriefingService briefingService;
    private final ForecastService forecastService;
    private final ModelSelectionService modelSelectionService;

    /** Minimum ratio of successful weather pre-fetches to proceed (scheduled path only). */
    private final double minPrefetchSuccessRatio;

    private final BatchWeatherPrefetcher batchWeatherPrefetcher;
    private final BriefingCandidateCollector briefingCandidateCollector;
    private final GridCellStabilityService gridCellStabilityService;
    private final BatchTriageSupport triageSupport;
    private final ScheduledPassDeps passDeps;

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
            RecentForecastCache recentForecastCache) {
        this.briefingService = briefingService;
        this.forecastService = forecastService;
        this.modelSelectionService = modelSelectionService;
        this.minPrefetchSuccessRatio = minPrefetchSuccessRatio;

        // Instance-scoped assembly seams, wired from this collector's own dependency
        // fields so they share the exact collaborator instances (important for the
        // interaction-based tests that verify on the injected mocks).
        this.batchWeatherPrefetcher =
                new BatchWeatherPrefetcher(openMeteoService, solarService, clock, recentForecastCache);
        ForceEvalHeadlineSelector forceEvalHeadlineSelector = new ForceEvalHeadlineSelector(forceEvalCap, clock);
        this.briefingCandidateCollector = new BriefingCandidateCollector(
                travelDayService, locationService, briefingEvaluationService,
                freshnessResolver, stabilitySnapshotProvider, clock);
        this.gridCellStabilityService = new GridCellStabilityService(
                stabilityClassifier, stabilitySnapshotProvider);
        this.triageSupport = new BatchTriageSupport(forecastService, batchWeatherPrefetcher);
        this.passDeps = new ScheduledPassDeps(triageSupport, forecastService, gridCellStabilityService,
                forceEvalHeadlineSelector, forceEvalCap, clock, bluebellSeason, locationService,
                evaluationViewService);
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
        DailyBriefingResponse briefing = briefingService.getCachedBriefing();
        if (briefing == null) {
            LOG.warn("[BATCH DIAG] Forecast batch skipped: no cached briefing available");
            return ScheduledBatchTasks.empty();
        }

        EvaluationModel nearTermModel =
                modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM);
        EvaluationModel farTermModel =
                modelSelectionService.getActiveModel(RunType.BATCH_FAR_TERM);
        PassContext context = new PassContext(nearTermModel, farTermModel, candidateStrategy,
                eligibilityPolicy, ephemeral);
        LOG.warn("[BATCH DIAG] Starting forecast batch — nearTermModel={}, farTermModel={}, "
                        + "briefing days={}",
                nearTermModel, farTermModel,
                briefing.days() != null ? briefing.days().size() : 0);

        List<CandidateDisposition> dispositions = new ArrayList<>();
        List<ForecastCandidate> candidates =
                collectForecastCandidates(briefing, dispositions, candidateStrategy);
        if (candidates.isEmpty()) {
            LOG.warn("[BATCH DIAG] Forecast batch: no evaluable locations found after "
                    + "task collection, skipping submission");
            // A null report becomes WeatherPrefetchReport.none(), as the 7-argument constructor did.
            return ScheduledBatchPass.emptyTasks(dispositions, null);
        }

        LOG.info("Forecast batch: {} candidate task(s) — bulk pre-fetching weather",
                candidates.size());

        // The pre-fetch's Open-Meteo calls ride out on every return below as a report, because the
        // job run they belong on does not exist yet. Accepted losses: an exception after this point
        // (stability classification, triage) propagates and the report goes with it.
        Prefetch prefetch = prefetchWeather(candidates);
        WeatherPrefetchReport abort = scheduledPrefetchAbort(prefetch);
        if (abort != null) {
            return ScheduledBatchPass.emptyTasks(dispositions, abort);
        }
        CloudPointCache cloudCache = prefetchCloudPoints(prefetch, candidates,
                "Forecast batch: cloud pre-fetch failed — continuing without cloud cache: {}");

        ScheduledBatchPass pass = new ScheduledBatchPass(passDeps, context, briefing, candidates,
                prefetch.weather(), cloudCache, dispositions);
        for (ForecastCandidate candidate : candidates) {
            pass.place(candidate);
        }
        return pass.finish(prefetch.report());
    }

    /**
     * The weather pre-fetch stage's output: the Open-Meteo calls made, how many distinct locations
     * were asked for, and what came back.
     *
     * @param calls               the Open-Meteo calls the pre-fetch recorded
     * @param uniqueLocationCount distinct locations requested
     * @param weather             the weather returned, keyed as the pre-fetcher keys it
     */
    private record Prefetch(List<PrefetchCall> calls, int uniqueLocationCount,
            Map<String, WeatherExtractionResult> weather) {

        /**
         * @return the success-path report: calls made, locations asked for and returned, no abort
         */
        WeatherPrefetchReport report() {
            return new WeatherPrefetchReport(calls, uniqueLocationCount, weather.size(), null);
        }

        /**
         * @param reason  why the pre-fetch was abandoned
         * @param coolOff the Open-Meteo cool-off in force, or {@code null}
         * @return the abort report
         */
        WeatherPrefetchReport abortReport(String reason, OpenMeteoClient.CoolOffState coolOff) {
            return new WeatherPrefetchReport(calls, uniqueLocationCount, weather.size(), reason, coolOff);
        }
    }

    /**
     * Runs the bulk weather pre-fetch. The cloud-point step is separate because both collect paths
     * can abort between the two.
     *
     * @param candidates the candidates to pre-fetch weather for
     * @return the calls, counts and weather
     */
    private Prefetch prefetchWeather(List<ForecastCandidate> candidates) {
        List<PrefetchCall> prefetchCalls = new ArrayList<>();
        int uniqueLocationCount = batchWeatherPrefetcher.countUniqueLocations(candidates);
        Map<String, WeatherExtractionResult> prefetchedWeather =
                batchWeatherPrefetcher.prefetchBatchWeather(candidates, prefetchCalls::add);
        return new Prefetch(prefetchCalls, uniqueLocationCount, prefetchedWeather);
    }

    /**
     * Runs the cloud-point pre-fetch; a failure is logged and reads as "no cloud cache".
     *
     * @param prefetch   the weather stage's output
     * @param candidates the candidates the cache covers
     * @param failureLog the warning to log on failure, with one placeholder for the message
     * @return the cloud cache, or {@code null} when the pre-fetch failed
     */
    private CloudPointCache prefetchCloudPoints(Prefetch prefetch, List<ForecastCandidate> candidates,
            String failureLog) {
        try {
            return batchWeatherPrefetcher.prefetchBatchCloudPoints(
                    candidates, prefetch.weather(), prefetch.calls()::add);
        } catch (Exception e) {
            LOG.warn(failureLog, e.getMessage());
            return null;
        }
    }

    /**
     * The scheduled path's weather gate: abort on zero results, abort below the configured success
     * ratio, warn (and carry on) on a partial result.
     *
     * @param prefetch the weather stage's output
     * @return the abort report, or {@code null} when collection should continue
     */
    private WeatherPrefetchReport scheduledPrefetchAbort(Prefetch prefetch) {
        int uniqueLocationCount = prefetch.uniqueLocationCount();
        int returned = prefetch.weather().size();
        double successRatio = uniqueLocationCount > 0 ? (double) returned / uniqueLocationCount : 0.0;
        if (prefetch.weather().isEmpty()) {
            LOG.error("Forecast batch: weather pre-fetch returned 0/{} locations "
                    + "— aborting (likely Open-Meteo outage)", uniqueLocationCount);
            return prefetch.abortReport("0/" + uniqueLocationCount + " locations returned",
                    batchWeatherPrefetcher.currentCoolOff().orElse(null));
        }
        if (successRatio < minPrefetchSuccessRatio) {
            LOG.error("Forecast batch: weather pre-fetch too degraded — {}/{} locations "
                            + "(ratio {}, threshold {}) — aborting (likely Open-Meteo outage)",
                    returned, uniqueLocationCount,
                    String.format("%.2f", successRatio),
                    String.format("%.2f", minPrefetchSuccessRatio));
            return prefetch.abortReport(
                    returned + "/" + uniqueLocationCount
                            + " locations returned, ratio "
                            + String.format("%.2f", successRatio) + " below threshold "
                            + String.format("%.2f", minPrefetchSuccessRatio),
                    batchWeatherPrefetcher.currentCoolOff().orElse(null));
        }
        if (returned < uniqueLocationCount) {
            LOG.warn("Forecast batch: weather pre-fetch partial — {}/{} locations fetched, "
                            + "continuing with available data",
                    returned, uniqueLocationCount);
        }
        return null;
    }

    /**
     * Thin delegator over {@link BriefingCandidateCollector#collectForecastCandidates}:
     * runs the pure first-pass producer and merges its dispositions into the
     * caller-supplied list, returning the surviving candidates. Retained on the
     * collector (with its legacy {@code dispositions}-append contract) so both
     * collect flows and the reflection-based cache-gate test call the same seam.
     */
    private List<ForecastCandidate> collectForecastCandidates(DailyBriefingResponse briefing,
            List<CandidateDisposition> dispositions,
            CandidateCollectionStrategy candidateStrategy) {
        BriefingCandidateCollector.Result result =
                briefingCandidateCollector.collectForecastCandidates(briefing, candidateStrategy);
        dispositions.addAll(result.dispositions());
        return result.candidates();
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
        DailyBriefingResponse briefing = briefingService.getCachedBriefing();
        if (briefing == null) {
            LOG.warn("[BATCH] Scheduled batch skipped: no cached briefing available");
            return RegionFilteredBatchTasks.empty();
        }

        EvaluationModel model = modelSelectionService.getActiveModel(RunType.BATCH_NEAR_TERM);
        List<ForecastCandidate> candidates = regionFilteredCandidates(briefing, regionIds);

        if (candidates.isEmpty()) {
            LOG.warn("[BATCH] No evaluable locations after region filtering");
            return RegionFilteredBatchTasks.empty();
        }

        // As on the scheduled path, the pre-fetch's calls ride out on the result as a report. A
        // partial pre-fetch followed by everything being triaged out returns no handle, and its
        // rows are not written (accepted loss).
        Prefetch prefetch = prefetchWeather(candidates);
        Map<String, WeatherExtractionResult> prefetchedWeather = prefetch.weather();
        if (prefetchedWeather.isEmpty()) {
            LOG.error("[BATCH] Weather pre-fetch returned zero results — aborting");
            return RegionFilteredBatchTasks.aborted(new WeatherPrefetchReport(prefetch.calls(),
                    prefetch.uniqueLocationCount(), 0,
                    "0/" + prefetch.uniqueLocationCount() + " locations returned"));
        }

        CloudPointCache cloudCache = prefetchCloudPoints(prefetch, candidates,
                "[BATCH] Cloud pre-fetch failed — continuing without: {}");

        Map<Long, InversionProfile> inversionProfiles = triageSupport.prefetchInversionProfiles(candidates);

        List<EvaluationTask.Forecast> inland = new ArrayList<>();
        List<EvaluationTask.Forecast> coastal = new ArrayList<>();
        Map<String, GridCellStabilityResult> stabilityByCell = new HashMap<>();

        TideExtremeSnapshot tideSnapshot = triageSupport.loadTideSnapshot(candidates);

        RegionPass pass = new RegionPass(model, prefetchedWeather, cloudCache, tideSnapshot,
                inversionProfiles, stabilityByCell);
        for (ForecastCandidate candidate : candidates) {
            EvaluationTask.Forecast eval = admitRegionCandidate(candidate, pass);
            if (eval == null) {
                continue;
            }
            if (eval.data().tide() != null) {
                coastal.add(eval);
            } else {
                inland.add(eval);
            }
        }

        return new RegionFilteredBatchTasks(inland, coastal, prefetch.report());
    }

    /**
     * Collects the nightly candidates from the briefing and keeps only those in the given regions.
     *
     * @param briefing  the cached briefing
     * @param regionIds region IDs to keep — null or empty means all regions
     * @return the region-filtered candidates (possibly empty)
     */
    private List<ForecastCandidate> regionFilteredCandidates(DailyBriefingResponse briefing,
            List<Long> regionIds) {
        Set<Long> regionFilter = (regionIds != null && !regionIds.isEmpty())
                ? new HashSet<>(regionIds) : null;

        // Admin region-filtered path does not persist dispositions — the cycle
        // they belong to is the overnight scheduled batch, not these ad-hoc
        // admin triggers. The throwaway list keeps the helper signature uniform.
        List<CandidateDisposition> unusedDispositions = new ArrayList<>();
        List<ForecastCandidate> candidates =
                collectForecastCandidates(briefing, unusedDispositions,
                        NightlyCandidateCollectionStrategy.INSTANCE);

        if (regionFilter != null) {
            candidates = candidates.stream()
                    .filter(c -> c.location().getRegion() != null
                            && regionFilter.contains(c.location().getRegion().getId()))
                    .toList();
        }
        return candidates;
    }

    /**
     * The region-filtered pass's shared inputs, built once per collection.
     *
     * @param model             the near-term model used for every task
     * @param prefetchedWeather the pre-fetched weather
     * @param cloudCache        the cloud-point cache, or {@code null} when its pre-fetch failed
     * @param tideSnapshot      the tide snapshot, or {@code null} when its load failed
     * @param inversionProfiles the pre-fetched inversion profiles
     * @param stabilityByCell   the per-grid-cell stability memo, filled as candidates are admitted
     */
    private record RegionPass(EvaluationModel model,
            Map<String, WeatherExtractionResult> prefetchedWeather, CloudPointCache cloudCache,
            TideExtremeSnapshot tideSnapshot, Map<Long, InversionProfile> inversionProfiles,
            Map<String, GridCellStabilityResult> stabilityByCell) {
    }

    /**
     * Triages one candidate on the admin region-filtered path and builds its sky task.
     *
     * @param candidate the candidate to admit
     * @param pass      the pass's shared inputs
     * @return the sky task, or {@code null} when the candidate is excluded, triaged out, ineligible
     *         or fails data assembly
     */
    private EvaluationTask.Forecast admitRegionCandidate(ForecastCandidate candidate, RegionPass pass) {
        try {
            // fetchWeatherAndTriage records this candidate's atmospheric readings itself
            // (the one seam every caller shares — see its own javadoc), including a slot
            // this admin path is about to triage, Gate-4-skip, or route away below. A
            // canopy candidate must reach this call too, exactly like the scheduled loop
            // (collectScheduledBatches above) — excluding it BEFORE this call, as this
            // method used to, fetches its weather (the prefetch above already covers it)
            // and then records nothing for it, while the scheduled loop, which decides the
            // woodland lane strictly AFTER this same call, does.
            ForecastPreEvalResult preEval = triageSupport.triageCandidate(candidate, pass.model(),
                    pass.prefetchedWeather(), pass.cloudCache(), pass.tideSnapshot(), pass.inversionProfiles());

            // Canopy sites never belong in the sky lane, and this path has no woodland
            // bucket to route them to (unlike the scheduled loop's own `woodland` list) —
            // so a canopy candidate is now recorded (above) and then excluded here, the
            // same outcome as before, just after the fetch instead of before it. This
            // exclusion is UNCONDITIONAL — it must not consult `preEval.triaged()` first.
            // The scheduled loop's own woodland lane ignores the sky triage verdict
            // entirely (`woodlandTask` is one of the exemptions on its `preEval.triaged()`
            // check), because a wood wants exactly the overcast, misty conditions sky
            // triage stands a slot down for; treating a canopy site's own triage verdict
            // as meaningful here — e.g. by testing `preEval.triaged()` before this check —
            // would silently make this path agree with the sky triage the scheduled loop
            // deliberately disregards for the same kind of site.
            if (candidate.location().isWoodlandOnly()) {
                return null;
            }
            if (preEval.triaged()) {
                return null;
            }
            int daysAhead = preEval.daysAhead();
            ForecastStability stability = gridCellStabilityService.stabilityFor(
                    candidate.location(), preEval, pass.stabilityByCell());
            // Region-filtered admin batches only ever use the near-term model
            // (legacy contract). Pass `model` as both tiers so the policy's
            // include branch lands with the right model regardless of horizon.
            EligibilityDecision decision = NightlyEligibilityPolicy.INSTANCE.resolve(
                    daysAhead, candidate.targetType(), stability, pass.model(), pass.model());
            if (!decision.eligible()) {
                return null;
            }
            // R4: persist the PENDING row before submission (see the sibling scheduled-flow
            // call site above for why).
            Long evalRowId = forecastService.persistPendingEvaluation(preEval);
            EvaluationTask.Forecast eval = new EvaluationTask.Forecast(
                    candidate.location(), candidate.date(), candidate.targetType(),
                    decision.model(), preEval.atmosphericData(),
                    EvaluationTask.Forecast.PromptKind.SKY, evalRowId);
            return eval;
        } catch (Exception e) {
            LOG.warn("[BATCH] Failed data assembly for {}: {}",
                    candidate.location().getName(), e.getMessage());
            return null;
        }
    }
}
