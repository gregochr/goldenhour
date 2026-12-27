package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.model.CandidateDisposition;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.service.evaluation.EvaluationTask;

import java.time.LocalDate;

/**
 * Builds the bluebell and woodland tasks and the include disposition of a scheduled pass.
 *
 * <p>Pure static builders, split out of {@link ScheduledBatchPass} so each file stays within the size rules.
 */
final class ScheduledTaskFactory {

    private ScheduledTaskFactory() {
    }

    /**
     * Builds a {@link EvaluationTask.Forecast.PromptKind#BLUEBELL} task for an in-season bluebell
     * candidate, reusing the same atmospheric data (which already carries the bluebell condition
     * score) and the eligibility decision's model as the sky path.
     *
     * @param forced whether the eligibility decision for this exact candidate was a {@code
     *               ForceEvalHeadlineSelector} rescue — the routing to bluebell (WOODLAND exposure,
     *               or the OPEN_FELL pairing) happens AFTER that decision, so a force-evaluated
     *               candidate can land here exactly as it can land in the sky lane, and the fact
     *               must travel with this task the same way (no {@code evalRowId}: R8 scopes
     *               pending rows to the sky lane alone, but the batch custom id still carries the
     *               {@code -f} marker via {@link CustomIdFactory#forBluebell(Long, LocalDate,
     *               TargetType, boolean)})
     */
    static EvaluationTask.Forecast bluebellTaskFor(ForecastCandidate candidate,
            EligibilityDecision decision, ForecastPreEvalResult preEval, boolean forced) {
        return new EvaluationTask.Forecast(
                candidate.location(), candidate.date(), candidate.targetType(),
                decision.model(), preEval.atmosphericData(),
                EvaluationTask.Forecast.PromptKind.BLUEBELL, null, forced);
    }

    /**
     * Builds a {@link EvaluationTask.Forecast.PromptKind#WOODLAND} task for a canopy candidate out
     * of bluebell season, reusing the same atmospheric data and eligibility model as the sky path.
     * Needs no augmentor precondition — the woodland builder derives its deterministic hint from
     * the atmospheric data it is handed.
     *
     * @param forced whether the eligibility decision for this exact candidate was a {@code
     *               ForceEvalHeadlineSelector} rescue — see {@link #bluebellTaskFor}'s own javadoc
     *               for why the woodland lane needs the identical treatment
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
