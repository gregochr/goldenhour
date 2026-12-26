package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.EvaluationDetail;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.service.evaluation.EvaluationStrategy;
import org.springframework.stereotype.Service;

import java.util.Map;

/**
 * Evaluates sunrise/sunset colour potential by delegating to the appropriate
 * {@link EvaluationStrategy}.
 *
 * <p>Strategies are looked up from an injected map keyed by {@link EvaluationModel}.
 */
@Service
public class EvaluationService {

    private final Map<EvaluationModel, EvaluationStrategy> strategies;

    /**
     * Constructs an {@code EvaluationService}.
     *
     * @param strategies map from evaluation model to its strategy
     */
    public EvaluationService(Map<EvaluationModel, EvaluationStrategy> strategies) {
        this.strategies = strategies;
    }

    /**
     * Evaluates the colour potential for a solar event using the specified model.
     *
     * @param data  the atmospheric forecast data to evaluate
     * @param model which Claude model to use
     * @return Claude's colour potential evaluation and plain-English explanation
     */
    public SunsetEvaluation evaluate(AtmosphericData data, EvaluationModel model) {
        return getStrategy(model).evaluate(data);
    }

    /**
     * Evaluates the colour potential and returns full detail including prompt and raw response.
     *
     * <p>Used by model comparison tests to capture exact inputs/outputs for side-by-side analysis.
     *
     * @param data  the atmospheric forecast data to evaluate
     * @param model which Claude model to use
     * @return full evaluation detail including prompt and raw response
     */
    public EvaluationDetail evaluateWithDetails(AtmosphericData data, EvaluationModel model) {
        return getStrategy(model).evaluateWithDetails(data);
    }

    /**
     * Returns the strategy for the given model.
     *
     * @throws IllegalArgumentException if no strategy is registered for the model
     */
    private EvaluationStrategy getStrategy(EvaluationModel model) {
        EvaluationStrategy strategy = strategies.get(model);
        if (strategy == null) {
            throw new IllegalArgumentException("No evaluation strategy for model: " + model);
        }
        return strategy;
    }
}
