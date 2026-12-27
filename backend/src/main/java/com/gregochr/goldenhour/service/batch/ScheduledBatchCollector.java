package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.service.BriefingService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.List;

/**
 * The scheduled (overnight, evening and intraday) collect flow, extracted from
 * {@link ForecastTaskCollector}: briefing read, first pass, pre-fetch, then the pass that triages and
 * buckets. Built by the collector from its own collaborator instances; logs through the collector's
 * logger.
 */
final class ScheduledBatchCollector {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastTaskCollector.class);

    private final BriefingService briefingService;
    private final ModelSelectionService modelSelectionService;
    private final BriefingCandidateCollector briefingCandidateCollector;
    private final PrefetchStage prefetchStage;
    private final ScheduledPassDeps passDeps;

    /**
     * @param briefingService            cached daily briefing accessor
     * @param modelSelectionService      resolves the active Claude model per run type
     * @param briefingCandidateCollector the briefing's first pass
     * @param prefetchStage              the weather and cloud-point pre-fetch stage
     * @param passDeps                   the collaborators the scheduled pass needs
     */
    ScheduledBatchCollector(BriefingService briefingService, ModelSelectionService modelSelectionService,
            BriefingCandidateCollector briefingCandidateCollector, PrefetchStage prefetchStage,
            ScheduledPassDeps passDeps) {
        this.briefingService = briefingService;
        this.modelSelectionService = modelSelectionService;
        this.briefingCandidateCollector = briefingCandidateCollector;
        this.prefetchStage = prefetchStage;
        this.passDeps = passDeps;
    }

    /**
     * Collects scheduled forecast tasks; see {@link ForecastTaskCollector#collectScheduledBatches}.
     *
     * @param candidateStrategy filter deciding which event slots enter the candidate set
     * @param eligibilityPolicy per-candidate include/skip decision function
     * @param ephemeral         when {@code true}, suppress the stability snapshot write-through
     * @return bucketed tasks (possibly all-empty)
     */
    ScheduledBatchTasks collect(CandidateCollectionStrategy candidateStrategy,
            EligibilityPolicy eligibilityPolicy, boolean ephemeral) {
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
        PrefetchStage.Prefetch prefetch = prefetchStage.prefetchWeather(candidates);
        WeatherPrefetchReport abort = prefetchStage.scheduledPrefetchAbort(prefetch);
        if (abort != null) {
            return ScheduledBatchPass.emptyTasks(dispositions, abort);
        }
        CloudPointCache cloudCache = prefetchStage.prefetchCloudPoints(prefetch, candidates,
                "Forecast batch: cloud pre-fetch failed — continuing without cloud cache: {}");

        ScheduledBatchPass pass = new ScheduledBatchPass(passDeps, context, briefing, candidates,
                prefetch.weather(), cloudCache, dispositions);
        for (ForecastCandidate candidate : candidates) {
            pass.place(candidate);
        }
        return pass.finish(prefetch.report());
    }

    /**
     * Thin delegator over {@link BriefingCandidateCollector#collectForecastCandidates}:
     * runs the pure first-pass producer and merges its dispositions into the
     * caller-supplied list, returning the surviving candidates.
     *
     * @param briefing          the cached briefing
     * @param dispositions      the list the pass's dispositions are appended to
     * @param candidateStrategy filter deciding which event slots enter the candidate set
     * @return the surviving candidates
     */
    List<ForecastCandidate> collectForecastCandidates(DailyBriefingResponse briefing,
            List<CandidateDisposition> dispositions,
            CandidateCollectionStrategy candidateStrategy) {
        return firstPass(briefingCandidateCollector, briefing, dispositions, candidateStrategy);
    }

    /**
     * The one implementation of the first-pass seam, shared by the scheduled flow, the region-filtered
     * flow and the collector's reflection delegate: runs the pure first-pass producer and merges its
     * dispositions into the caller-supplied list, returning the surviving candidates.
     *
     * @param candidateCollector the briefing's first pass
     * @param briefing           the cached briefing
     * @param dispositions       the list the pass's dispositions are appended to
     * @param candidateStrategy  filter deciding which event slots enter the candidate set
     * @return the surviving candidates
     */
    static List<ForecastCandidate> firstPass(BriefingCandidateCollector candidateCollector,
            DailyBriefingResponse briefing, List<CandidateDisposition> dispositions,
            CandidateCollectionStrategy candidateStrategy) {
        BriefingCandidateCollector.Result result =
                candidateCollector.collectForecastCandidates(briefing, candidateStrategy);
        dispositions.addAll(result.dispositions());
        return result.candidates();
    }
}
