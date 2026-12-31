package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;


/**
 * Builds the woodland tasks and the include disposition of a scheduled pass.
 *
 * <p>Pure static builders, split out of {@link ScheduledBatchPass} so each file stays within the size rules.
 */
final class ScheduledTaskFactory {

    private ScheduledTaskFactory() {
    }

    /**
     * Builds a {@link EvaluationTask.Forecast.PromptKind#WOODLAND} task for a canopy candidate,
     * reusing the same atmospheric data and eligibility model as the sky path.
     * Needs no augmentor precondition — the woodland builder derives its deterministic hint from
     * the atmospheric data it is handed.
     *
     * @param forced whether the eligibility decision for this exact candidate was a {@code
     *               ForceEvalHeadlineSelector} rescue. There is no {@code evalRowId} (pending rows
     *               belong to the sky lane alone), so the batch custom id's {@code -f} marker is
     *               what carries the fact to result time
     */
    static EvaluationTask.Forecast woodlandTaskFor(ForecastCandidate candidate,
            EligibilityDecision decision, ForecastPreEvalResult preEval, boolean forced) {
        return new EvaluationTask.Forecast(
                candidate.location(), candidate.date(), candidate.targetType(),
                decision.model(), preEval.atmosphericData(),
                EvaluationTask.Forecast.PromptKind.WOODLAND, null, forced);
    }

    /** Builds the EVALUATED / FORCE_EVALUATED disposition for an included candidate, with its triage inputs. */
    static CandidateDisposition includeDisposition(ForecastCandidate candidate,
            int daysAhead, boolean forced, ForecastPreEvalResult preEval) {
        return new CandidateDisposition(
                candidate.location().getId(), candidate.location().getName(),
                candidate.date(), candidate.targetType(), daysAhead,
                forced ? DispositionCategory.FORCE_EVALUATED : DispositionCategory.EVALUATED,
                forced ? "Force-evaluated best-bet headline candidate" : null)
                .withTriageInputs(preEval);
    }
}
