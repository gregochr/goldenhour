package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.GridCellStabilityResult;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.TideExtremeSnapshot;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * The admin region-filtered collect flow, extracted from {@link ForecastTaskCollector}: near-term
 * model for every task, inland/coastal bucketing, and a weaker pre-fetch gate that aborts only on
 * zero results. Built by the collector from its own collaborator instances; logs through the
 * collector's logger.
 */
final class RegionFilteredBatchCollector {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastTaskCollector.class);

    private final BriefingService briefingService;
    private final ModelSelectionService modelSelectionService;
    private final BriefingCandidateCollector briefingCandidateCollector;
    private final PrefetchStage prefetchStage;
    private final BatchTriageSupport triageSupport;
    private final GridCellStabilityService gridCellStabilityService;
    private final ForecastService forecastService;

    /**
     * @param briefingService            cached daily briefing accessor
     * @param modelSelectionService      resolves the active Claude model per run type
     * @param briefingCandidateCollector the briefing's first pass
     * @param prefetchStage              the weather and cloud-point pre-fetch stage
     * @param triageSupport              the shared triage call and pre-loads
     * @param gridCellStabilityService   per-grid-cell stability classification
     * @param forecastService            persists the PENDING evaluation row
     */
    RegionFilteredBatchCollector(BriefingService briefingService, ModelSelectionService modelSelectionService,
            BriefingCandidateCollector briefingCandidateCollector, PrefetchStage prefetchStage,
            BatchTriageSupport triageSupport, GridCellStabilityService gridCellStabilityService,
            ForecastService forecastService) {
        this.briefingService = briefingService;
        this.modelSelectionService = modelSelectionService;
        this.briefingCandidateCollector = briefingCandidateCollector;
        this.prefetchStage = prefetchStage;
        this.triageSupport = triageSupport;
        this.gridCellStabilityService = gridCellStabilityService;
        this.forecastService = forecastService;
    }

    /**
     * Collects region-filtered forecast tasks; see {@link ForecastTaskCollector#collectRegionFilteredBatches}.
     *
     * @param regionIds region IDs to include — null or empty means all regions
     * @return inland/coastal tasks (possibly all-empty)
     */
    RegionFilteredBatchTasks collect(List<Long> regionIds) {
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
        PrefetchStage.Prefetch prefetch = prefetchStage.prefetchWeather(candidates);
        Map<String, WeatherExtractionResult> prefetchedWeather = prefetch.weather();
        if (prefetchedWeather.isEmpty()) {
            LOG.error("[BATCH] Weather pre-fetch returned zero results — aborting");
            return RegionFilteredBatchTasks.aborted(new WeatherPrefetchReport(prefetch.calls(),
                    prefetch.uniqueLocationCount(), 0,
                    "0/" + prefetch.uniqueLocationCount() + " locations returned"));
        }

        CloudPointCache cloudCache = prefetchStage.prefetchCloudPoints(prefetch, candidates,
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
                ScheduledBatchCollector.firstPass(briefingCandidateCollector, briefing,
                        unusedDispositions, NightlyCandidateCollectionStrategy.INSTANCE);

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
            // (ScheduledBatchCollector.collect) — excluding it BEFORE this call, as this
            // method used to, fetches its weather (the prefetch in collect already covers it)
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
            // call site in ScheduledBatchPass for why).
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
