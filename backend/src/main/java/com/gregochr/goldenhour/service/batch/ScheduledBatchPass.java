package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.ForecastStability;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.GridCellStabilityResult;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.TideExtremeSnapshot;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * One scheduled collection pass: the stage inputs, the six buckets and the per-candidate placement.
 *
 * <p>Extracted from {@link ForecastTaskCollector} (code-quality plan Phase 4e). It is built by the
 * collector for one pass, shares the collector's collaborator instances through
 * {@link ScheduledPassDeps}, and logs through the collector's logger so the logger name operators
 * grep for is unchanged.
 */
final class ScheduledBatchPass {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastTaskCollector.class);

    private final ScheduledPassDeps deps;

    private final PassContext context;
    private final Map<String, WeatherExtractionResult> prefetchedWeather;
    private final CloudPointCache cloudCache;
    private final Map<Long, InversionProfile> inversionProfiles;
    private final Map<String, GridCellStabilityResult> stabilityByCell;
    private final List<EvaluationTask.Forecast> nearInland = new ArrayList<>();
    private final List<EvaluationTask.Forecast> nearCoastal = new ArrayList<>();
    private final List<EvaluationTask.Forecast> farInland = new ArrayList<>();
    private final List<EvaluationTask.Forecast> farCoastal = new ArrayList<>();
    private final List<EvaluationTask.Forecast> bluebell = new ArrayList<>();
    private final List<EvaluationTask.Forecast> woodland = new ArrayList<>();
    private final TriageCounters counters = new TriageCounters();
    private final EligibilityAggregator agg = new EligibilityAggregator();
    private final Set<String> forceEvalKeys;
    private int forcedCount = 0;
    private final TideExtremeSnapshot tideSnapshot;
    private final LiveRatings liveRatings;
    private final List<CandidateDisposition> dispositions;

    /**
     * Runs the stage setup that sits between the pre-fetches and the per-candidate loop.
     *
     * @param deps              the collector's collaborators and configuration, shared by reference
     * @param context           the models, strategy and policy
     * @param briefing          the cached briefing the force-eval headline keys come from
     * @param candidates        the candidates of this pass
     * @param prefetchedWeather the weather the pre-fetch returned
     * @param cloudCache        the cloud-point cache, or {@code null} when its pre-fetch failed
     * @param dispositions      the per-candidate outcome trail, appended to as candidates are placed
     */
    ScheduledBatchPass(ScheduledPassDeps deps, PassContext context, DailyBriefingResponse briefing,
            List<ForecastCandidate> candidates, Map<String, WeatherExtractionResult> prefetchedWeather,
            CloudPointCache cloudCache, List<CandidateDisposition> dispositions) {
        this.deps = deps;
        this.context = context;
        this.prefetchedWeather = prefetchedWeather;
        this.cloudCache = cloudCache;
        this.dispositions = dispositions;
        this.inversionProfiles = deps.triage().prefetchInversionProfiles(candidates);
        this.stabilityByCell = deps.gridCellStabilityService().classifyGridCellsAndPublishSnapshot(
                candidates, prefetchedWeather, context.ephemeral());
        // Best-bet headline contenders that would otherwise be stability-gated.
        // Capped so the extra spend stays tiny; forced evals flow through the
        // same far-term bucket as everything else (one path, not a fork).
        this.forceEvalKeys = deps.forceEvalHeadlineSelector().selectForceEvalKeys(briefing);
        LOG.warn("[BATCH DIAG] Starting triage loop — {} candidate tasks "
                        + "({} force-eval headline candidates, cap {})",
                candidates.size(), forceEvalKeys.size(), deps.forceEvalCap());
        this.tideSnapshot = deps.triage().loadTideSnapshot(candidates);
        this.liveRatings = new LiveRatings(deps.evaluationViewService(), candidates);
    }

    /**
     * Logs the triage summary and builds the scheduled result.
     *
     * @param report the pre-fetch report to carry
     * @return the bucketed tasks, or the all-empty result when nothing was included
     */
    ScheduledBatchTasks finish(WeatherPrefetchReport report) {
        counters.logSummary(agg);

        if (counters.totalIncluded() == 0) {
            LOG.info("Forecast batch: no evaluable locations after triage, skipping submission");
            return emptyTasks(dispositions, report);
        }

        return new ScheduledBatchTasks(nearInland, nearCoastal, farInland, farCoastal,
                bluebell, woodland, List.copyOf(dispositions), report);
    }

    /**
     * Places one candidate: adds it to a bucket or records why it was skipped.
     *
     * @param candidate the candidate to place
     */
    void place(ForecastCandidate candidate) {
        // One horizon per candidate, used by the eligibility policy and by every
        // disposition row it produces. It was two values — this one and
        // preEval.daysAhead() — derived on Europe/London and UTC respectively, and which
        // of them a row carried depended on which branch emitted it: the triage and error
        // rows took the London one, the stability-skip and include rows the UTC one. For
        // the BST hour before midnight UTC that put two horizons a day apart in the same
        // table for the same run and the same date. ForecastHorizon now makes both London;
        // sharing the variable makes them one value rather than two that agree.
        int daysAhead = ForecastHorizon.daysAhead(candidate.date(), deps.clock());
        try {
            placeTriaged(candidate, daysAhead);
        } catch (Exception e) {
            LOG.warn("[BATCH DIAG] SKIP {} | date={} event={} | reason=ERROR ({})",
                    candidate.location().getName(), candidate.date(),
                    candidate.targetType(), e.getMessage());
            dispositions.add(new CandidateDisposition(
                    candidate.location().getId(), candidate.location().getName(),
                    candidate.date(), candidate.targetType(), daysAhead,
                    DispositionCategory.SKIPPED_ERROR, e.getMessage()));
            counters.skippedError++;
        }
    }

    /**
     * Triages one candidate, then admits it, defers it or adds it to its lane.
     *
     * @param candidate the candidate to place
     * @param daysAhead the candidate's UK civil-date horizon
     */
    private void placeTriaged(ForecastCandidate candidate, int daysAhead) {
        ForecastPreEvalResult preEval = deps.triage().triageCandidate(candidate, context.nearTermModel(),
                prefetchedWeather, cloudCache, tideSnapshot, inversionProfiles);
        // Record conditions for every place this cycle fetched weather for — no longer a
        // call made here. `ForecastService.fetchWeatherAndTriage` above now makes this
        // write itself, immediately after assembling the atmospheric data and before its
        // own triage check, so it covers this call site and every other caller of that
        // method (collectRegionFilteredBatches below, ForceSubmitBatchService,
        // BatchRetryService) with the one
        // seam — see that method's own javadoc for the full reasoning (owner decision
        // 2026-09-29 "record conditions for every place", Phase 1, and the P1 fix that
        // moved the write off this collector's own three call sites and into the seam).
        CandidateLane lane = CandidateLane.resolve(candidate, preEval, deps.bluebellSeason());
        if (skipIfTriaged(candidate, preEval, lane, daysAhead)) {
            return;
        }
        ForecastStability stability = deps.gridCellStabilityService().stabilityFor(
                candidate.location(), preEval, stabilityByCell);
        Admission admission = admit(candidate, preEval, daysAhead, stability);
        if (admission == null) {
            return;
        }
        if (deferToEvening(candidate, preEval, lane, daysAhead, stability)) {
            return;
        }
        if (lane.woodlandTask()) {
            addWoodland(candidate, preEval, admission, daysAhead, stability);
            return;
        }
        if (lane.bluebellWoodInSeason()) {
            addBluebell(candidate, preEval, admission, daysAhead, stability);
            return;
        }
        addSky(candidate, preEval, admission, daysAhead, stability, lane);
    }

    /**
     * Records a sky-triaged candidate as skipped, unless it is in a lane the sky triage does not gate.
     *
     * @param candidate the candidate
     * @param preEval   its fetched and triaged conditions
     * @param lane      its lane
     * @param daysAhead the candidate's horizon
     * @return {@code true} when the candidate was skipped
     */
    private boolean skipIfTriaged(ForecastCandidate candidate, ForecastPreEvalResult preEval, CandidateLane lane,
            int daysAhead) {
        // A canopy site never belongs in the sky lane, in or out of season. The sky
        // triage asks sky questions — is there too much cloud, is visibility poor — and
        // for a wood the honest answers are inverted, so letting it run produces exactly
        // the wrong selection: a wood is triaged OUT on the misty overcast morning it
        // wants, and passed THROUGH on the clear day it does not, where it would then be
        // rated for red-sky potential it structurally cannot have.
        //
        // A canopy site now HAS a prompt of its own, so it is routed rather than
        // dropped: the woodland lane out of bluebell season, the bluebell lane in it.
        // What has not changed is that it never enters the sky lane.

        // Woodland bluebell sites in season are evaluated by the bluebell prompt ALONE,
        // so the colour triage verdict does not gate them (bright overcast — ideal for a
        // bluebell carpet — would otherwise stand them down as a poor sky). Every other
        // candidate still respects the triage verdict.
        // The woodland lane needs the same exemption for the same reason, and it is not
        // optional: sky triage stands a slot down at heavy low cloud (over 60% today and
        // tomorrow, over 80% beyond) and under 5 km visibility,
        // which are precisely the overcast and the mist a wood wants. Without this the
        // feature is born inverted — every good woodland morning triaged out.
        if (preEval.triaged() && !lane.bluebellWoodInSeason() && !lane.woodlandTask()) {
            LOG.warn("[BATCH DIAG] SKIP {} | date={} event={} | reason=TRIAGED ({})",
                    candidate.location().getName(), candidate.date(),
                    candidate.targetType(), preEval.triageReason());
            dispositions.add(new CandidateDisposition(
                    candidate.location().getId(), candidate.location().getName(),
                    candidate.date(), candidate.targetType(), daysAhead,
                    DispositionCategory.SKIPPED_TRIAGED, preEval.triageReason()).withTriageInputs(preEval));
            counters.skippedTriage++;
            return true;
        }
        return false;
    }

    /**
     * Resolves eligibility, force-evaluating a capped headline contender the gate would drop.
     *
     * @param candidate the candidate
     * @param preEval   its fetched and triaged conditions
     * @param daysAhead the candidate's horizon
     * @param stability the grid cell's stability
     * @return the admission, or {@code null} when the candidate was skipped
     */
    private Admission admit(ForecastCandidate candidate, ForecastPreEvalResult preEval, int daysAhead,
            ForecastStability stability) {
        EligibilityDecision decision = context.eligibilityPolicy().resolve(
                daysAhead, candidate.targetType(), stability,
                context.nearTermModel(), context.farTermModel());
        boolean forced = false;
        if (!decision.eligible()) {
            String forceKey = ForceEvalHeadlineSelector.forceEvalKey(
                    candidate.location().getName(),
                    candidate.date(), candidate.targetType());
            if (forcedCount < deps.forceEvalCap() && forceEvalKeys.contains(forceKey)) {
                // Headline contender the stability gate would drop — evaluate
                // it anyway, on the far-term model, so a clear far-out day can
                // be crowned with real Claude evidence behind it.
                LOG.warn("[BATCH DIAG] FORCE-EVAL {} | date={} event={} | "
                                + "headline candidate (gate would skip: {})",
                        candidate.location().getName(), candidate.date(),
                        candidate.targetType(), decision.skipReason());
                decision = EligibilityDecision.include(context.farTermModel());
                forced = true;
                forcedCount++;
            } else {
                LOG.warn("[BATCH DIAG] SKIP {} | date={} event={} | reason={} ({})",
                        candidate.location().getName(), candidate.date(),
                        candidate.targetType(), decision.skipDisposition(),
                        decision.skipReason());
                dispositions.add(new CandidateDisposition(
                        candidate.location().getId(), candidate.location().getName(),
                        candidate.date(), candidate.targetType(), daysAhead,
                        decision.skipDisposition(), decision.skipReason()).withTriageInputs(preEval));
                agg.recordExcluded(daysAhead, stability);
                counters.skippedStability++;
                return null;
            }
        }
        return new Admission(decision, forced);
    }

    /**
     * Leaves a slot that already holds a live rating to tonight's evening refresh.
     *
     * @param candidate the candidate
     * @param preEval   its fetched and triaged conditions
     * @param lane      its lane
     * @param daysAhead the candidate's horizon
     * @param stability the grid cell's stability
     * @return {@code true} when the slot was deferred
     */
    private boolean deferToEvening(ForecastCandidate candidate, ForecastPreEvalResult preEval,
            CandidateLane lane, int daysAhead, ForecastStability stability) {
        // Evening-refresh deferral. Placed AFTER triage and eligibility on purpose: a slot
        // that triage stands down must still record SKIPPED_TRIAGED (which retracts its
        // stale stars), and the weather fetch, slot_atmosphere write and stability
        // classification above all ran as usual. Only a slot that would otherwise be sent
        // to Claude, in the sky lane, is left to tonight's evening refresh, and only when
        // the location already holds a live rating for it.
        if (!lane.woodlandTask() && !lane.bluebellWoodInSeason()
                && context.candidateStrategy().defersRatedSlot(candidate.date(), candidate.targetType())
                && liveRatings.hasLiveRating(candidate)) {
            LOG.warn("[BATCH DIAG] SKIP {} | date={} event={} | reason=NO_REFRESH_NEEDED ({})",
                    candidate.location().getName(), candidate.date(),
                    candidate.targetType(),
                    IntradayCandidateCollectionStrategy.EVENING_DEFERRAL_REASON);
            dispositions.add(new CandidateDisposition(
                    candidate.location().getId(), candidate.location().getName(),
                    candidate.date(), candidate.targetType(), daysAhead,
                    DispositionCategory.SKIPPED_NO_REFRESH_NEEDED,
                    IntradayCandidateCollectionStrategy.EVENING_DEFERRAL_REASON).withTriageInputs(preEval));
            agg.recordExcluded(daysAhead, stability);
            counters.skippedStability++;
            return true;
        }
        return false;
    }

    /**
     * Adds the one woodland task of a canopy site out of bluebell season.
     *
     * @param candidate the candidate
     * @param preEval   its fetched and triaged conditions
     * @param admission the eligibility decision and whether it was forced
     * @param daysAhead the candidate's horizon
     * @param stability the grid cell's stability
     */
    private void addWoodland(ForecastCandidate candidate, ForecastPreEvalResult preEval, Admission admission,
            int daysAhead, ForecastStability stability) {
        // Canopy site out of bluebell season: ONE woodland task, no sky task. Its own
        // homogeneous bucket, so the woodland system prompt caches across the batch.
        woodland.add(ScheduledTaskFactory.woodlandTaskFor(candidate, admission.decision(), preEval,
                admission.forced()));
        counters.includedWoodland++;
        agg.recordIncluded(daysAhead, stability);
        if (admission.forced()) {
            counters.includedForced++;
        }
        dispositions.add(ScheduledTaskFactory.includeDisposition(candidate, daysAhead, admission.forced(), preEval));
        LOG.warn("[BATCH DIAG] INCLUDE {} | date={} event={} | tier=woodland "
                        + "type=canopy{}",
                candidate.location().getName(), candidate.date(),
                candidate.targetType(), admission.forced() ? " (forced)" : "");
    }

    /**
     * Adds the one bluebell task of a woodland site in bluebell season.
     *
     * @param candidate the candidate
     * @param preEval   its fetched and triaged conditions
     * @param admission the eligibility decision and whether it was forced
     * @param daysAhead the candidate's horizon
     * @param stability the grid cell's stability
     */
    private void addBluebell(ForecastCandidate candidate, ForecastPreEvalResult preEval, Admission admission,
            int daysAhead, ForecastStability stability) {
        // Bluebell-only: ONE bluebell task, no sky task, no colour bucket (the OQ3
        // exposure rule makes the bluebell score the rating for woodland).
        bluebell.add(ScheduledTaskFactory.bluebellTaskFor(candidate, admission.decision(), preEval,
                admission.forced()));
        counters.includedBluebell++;
        agg.recordIncluded(daysAhead, stability);
        if (admission.forced()) {
            counters.includedForced++;
        }
        dispositions.add(ScheduledTaskFactory.includeDisposition(candidate, daysAhead, admission.forced(), preEval));
        LOG.warn("[BATCH DIAG] INCLUDE {} | date={} event={} | tier=bluebell "
                        + "type=woodland{}",
                candidate.location().getName(), candidate.date(),
                candidate.targetType(), admission.forced() ? " (forced)" : "");
    }

    /**
     * Adds a sky task, and the paired bluebell task of an open-fell site in season.
     *
     * @param candidate the candidate
     * @param preEval   its fetched and triaged conditions
     * @param admission the eligibility decision and whether it was forced
     * @param daysAhead the candidate's horizon
     * @param stability the grid cell's stability
     * @param lane      its lane
     */
    private void addSky(ForecastCandidate candidate, ForecastPreEvalResult preEval, Admission admission,
            int daysAhead, ForecastStability stability, CandidateLane lane) {
        boolean isNearTerm = daysAhead <= ForecastTaskCollector.NEAR_TERM_MAX_DAYS;

        // R4: persist the PENDING row before submission — it is the durable carrier of
        // this preEval's snapshot, and its id rides the batch custom_id (R3) so the
        // result side can score it in place (R5).
        Long evalRowId = deps.forecastService().persistPendingEvaluation(preEval);
        // `forced` rides the canonical nine-arg constructor so the fact reaches the batch
        // custom id (CustomIdFactory) and survives to result time — see
        // EvaluationTask.Forecast#forced's own javadoc for why a timestamp comparison at
        // serve time could not be trusted instead.
        EvaluationTask.Forecast eval = new EvaluationTask.Forecast(
                candidate.location(), candidate.date(), candidate.targetType(),
                admission.decision().model(), preEval.atmosphericData(),
                EvaluationTask.Forecast.PromptKind.SKY, evalRowId, admission.forced());
        boolean isCoastal = preEval.atmosphericData().tide() != null;
        String locationType = isCoastal ? "coastal" : "inland";

        warnIfTideLess(candidate, isCoastal);

        bucketSky(eval, isNearTerm, isCoastal);

        // OPEN_FELL in season is scored by BOTH prompts: a sky task (above) and a paired
        // bluebell task (golden light flatters fell and flowers alike, so the combiner
        // averages the two). The bluebell result recombines with the sky at the
        // cache-merge step (C3b).
        boolean openFellPaired = lane.bluebellScored()
                && candidate.location().getBluebellExposure()
                        == BluebellExposure.OPEN_FELL;
        if (openFellPaired) {
            bluebell.add(ScheduledTaskFactory.bluebellTaskFor(candidate, admission.decision(), preEval,
                    admission.forced()));
            counters.includedBluebell++;
        }

        agg.recordIncluded(daysAhead, stability);
        if (admission.forced()) {
            counters.includedForced++;
        }
        dispositions.add(ScheduledTaskFactory.includeDisposition(candidate, daysAhead, admission.forced(), preEval));
        LOG.warn("[BATCH DIAG] INCLUDE {} | date={} event={} | tier={} type={}{}{}",
                candidate.location().getName(), candidate.date(),
                candidate.targetType(),
                isNearTerm ? "near" : "far", locationType,
                openFellPaired ? "+bluebell" : "",
                admission.forced() ? " (forced)" : "");
    }

    /**
     * Says so when a location typed coastal carries no tide data and so takes the inland prompt.
     *
     * @param candidate the candidate
     * @param isCoastal whether the slot carries tide data
     */
    private void warnIfTideLess(ForecastCandidate candidate, boolean isCoastal) {
        // Keyed on DATA, not on metadata — deliberately, and BatchRequestFactory
        // .selectBuilder uses the same predicate, so the bucket and the prompt always
        // agree and the batch stays homogeneous (which is what lets its system prompt
        // cache). But that also means a genuinely coastal location whose tide_extreme rows
        // are missing is evaluated by the inland prompt, with no tide and no surge, and
        // looks identical to an inland one in every log line. Say so once per slot, or the
        // degradation is invisible: it is what a location inserted by migration (V138), a
        // failed eager fetch, or an expired tide window all look like.
        if (!isCoastal && deps.locationService().isCoastal(candidate.location())) {
            LOG.warn("[BATCH DIAG] TIDE-LESS COASTAL {} | date={} event={} — typed coastal "
                            + "but carries no tide data, so it is bucketed inland and gets "
                            + "the inland prompt. Run the tide_refresh job.",
                    candidate.location().getName(), candidate.date(),
                    candidate.targetType());
        }
    }

    /**
     * Puts a sky task in its near or far, inland or coastal bucket and counts it.
     *
     * @param eval       the sky task
     * @param isNearTerm whether the slot is within the near-term horizon
     * @param isCoastal  whether the slot carries tide data
     */
    private void bucketSky(EvaluationTask.Forecast eval, boolean isNearTerm, boolean isCoastal) {
        if (isNearTerm) {
            if (isCoastal) {
                nearCoastal.add(eval);
            } else {
                nearInland.add(eval);
            }
            counters.includedNear++;
        } else {
            if (isCoastal) {
                farCoastal.add(eval);
            } else {
                farInland.add(eval);
            }
            counters.includedFar++;
        }
    }
    /**
     * Builds the all-empty scheduled result: no tasks in any bucket, the dispositions trail kept.
     *
     * @param dispositions the per-candidate outcome trail so far
     * @param report       the pre-fetch report to carry; {@code null} becomes
     *                     {@link WeatherPrefetchReport#none()} in the record's compact constructor
     * @return the empty result
     */
    static ScheduledBatchTasks emptyTasks(List<CandidateDisposition> dispositions,
            WeatherPrefetchReport report) {
        return new ScheduledBatchTasks(
                List.of(), List.of(), List.of(), List.of(), List.of(), List.of(),
                List.copyOf(dispositions), report);
    }
}
