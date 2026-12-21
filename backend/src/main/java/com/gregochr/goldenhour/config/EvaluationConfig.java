package com.gregochr.goldenhour.config;

import tools.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.service.evaluation.AnthropicApiClient;
import com.gregochr.goldenhour.service.evaluation.ClaudeEvaluationStrategy;
import com.gregochr.goldenhour.service.evaluation.SunsetEvaluationParser;
import com.gregochr.goldenhour.service.evaluation.CoastalPromptBuilder;
import com.gregochr.goldenhour.service.evaluation.EvaluationStrategy;
import com.gregochr.goldenhour.service.evaluation.NoOpEvaluationStrategy;
import com.gregochr.goldenhour.service.evaluation.PromptBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import java.util.Collections;
import java.util.EnumMap;
import java.util.Map;

/**
 * Wires the evaluation strategy map and supporting infrastructure.
 *
 * <p>Each {@link EvaluationModel} maps to an {@link EvaluationStrategy}: the three Claude
 * models use {@link ClaudeEvaluationStrategy} with different model identifiers, and WILDLIFE
 * uses {@link NoOpEvaluationStrategy}. {@link com.gregochr.goldenhour.service.EvaluationService}
 * looks up the correct strategy by model at call time, optionally wrapping it with a
 * {@link com.gregochr.goldenhour.service.evaluation.MetricsLoggingDecorator}.
 */
@Configuration
public class EvaluationConfig {

    /**
     * Shared prompt builder for inland locations (sky only, no tide/surge guidance).
     *
     * @return a prompt builder instance
     */
    @Bean
    public PromptBuilder promptBuilder() {
        return new PromptBuilder();
    }

    /**
     * Coastal prompt builder for locations with tide data (sky + tide + surge guidance).
     *
     * @return a coastal prompt builder instance
     */
    @Bean
    public CoastalPromptBuilder coastalPromptBuilder() {
        return new CoastalPromptBuilder();
    }

    /**
     * Maps each selectable {@link EvaluationModel}, and WILDLIFE, to its evaluation strategy.
     *
     * @param anthropicApiClient   resilient Anthropic API client
     * @param promptBuilder        shared prompt builder for inland locations
     * @param coastalPromptBuilder coastal prompt builder for tide locations
     * @param objectMapper         Jackson mapper
     * @param parser               shared Claude response parser
     * @return immutable map from model to strategy
     */
    @Bean
    public Map<EvaluationModel, EvaluationStrategy> evaluationStrategies(
            AnthropicApiClient anthropicApiClient,
            PromptBuilder promptBuilder,
            CoastalPromptBuilder coastalPromptBuilder,
            ObjectMapper objectMapper,
            SunsetEvaluationParser parser) {
        Map<EvaluationModel, EvaluationStrategy> strategies = new EnumMap<>(EvaluationModel.class);
        for (EvaluationModel model : EvaluationModel.selectable()) {
            strategies.put(model, new ClaudeEvaluationStrategy(anthropicApiClient, promptBuilder,
                    coastalPromptBuilder, objectMapper, model, parser));
        }
        strategies.put(EvaluationModel.WILDLIFE, new NoOpEvaluationStrategy());
        return Collections.unmodifiableMap(strategies);
    }
}
