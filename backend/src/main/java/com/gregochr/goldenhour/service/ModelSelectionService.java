package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ModelSelectionEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.repository.ModelSelectionRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Manages the active evaluation model for each forecast run type.
 */
@Service
@RequiredArgsConstructor
@Slf4j
public class ModelSelectionService {

    /** The run types that support model configuration. */
    private static final RunType[] CONFIGURABLE_RUN_TYPES = {
        RunType.BRIEFING_GLOSS,
        RunType.AURORA_EVALUATION, RunType.AURORA_GLOSS, RunType.BLUEBELL_GLOSS,
        RunType.BATCH_NEAR_TERM, RunType.BATCH_FAR_TERM,
        RunType.ASK, RunType.ASK_READY
    };

    /**
     * The models Ask's engine runs on: it forces {@code tool_choice} on its last turn, which Sonnet 5.5
     * and Sonnet 5.6 (adaptive thinking they cannot switch off) reject, and Opus is not priced for it.
     */
    private static final List<EvaluationModel> ASK_MODELS =
            List.of(EvaluationModel.HAIKU, EvaluationModel.HAIKU_55, EvaluationModel.SONNET);

    private final ModelSelectionRepository modelSelectionRepository;

    /**
     * Whether a run type is one the Run Config screen manages ({@code CONFIGURABLE_RUN_TYPES}).
     *
     * @param runType the run type to test
     * @return {@code true} when a model can be chosen for it through the API
     */
    public static boolean isConfigurable(RunType runType) {
        return Arrays.asList(CONFIGURABLE_RUN_TYPES).contains(runType);
    }

    /**
     * The run types the Run Config screen manages.
     *
     * @return the configurable run types, in screen order
     */
    public static List<RunType> configurableRunTypes() {
        return List.of(CONFIGURABLE_RUN_TYPES);
    }

    /**
     * The models an admin may choose for a run type: the engine's own set for Ask; every
     * {@link EvaluationModel#selectable() selectable} model for {@code BRIEFING_GLOSS},
     * {@code BATCH_NEAR_TERM} and {@code BATCH_FAR_TERM}; the same without
     * {@link EvaluationModel#HAIKU_55_T} for every other run type
     * ({@code far-term-haiku-55-thinking-plan.md}, {@code claude-cost-ledger.md}).
     *
     * @param runType the run type
     * @return the allowed models in declaration order; never null
     */
    public static List<EvaluationModel> allowedModels(RunType runType) {
        if (runType == RunType.ASK || runType == RunType.ASK_READY) {
            return ASK_MODELS;
        }
        if (runType == RunType.BRIEFING_GLOSS
                || runType == RunType.BATCH_NEAR_TERM || runType == RunType.BATCH_FAR_TERM) {
            return EvaluationModel.selectable();
        }
        return EvaluationModel.selectable().stream()
                .filter(m -> m != EvaluationModel.HAIKU_55_T)
                .toList();
    }

    /**
     * Get the active model for a specific run type.
     * Defaults to HAIKU if no selection exists for that run type.
     *
     * @param runType which run type to look up
     * @return the active evaluation model for that run type
     */
    @Transactional(readOnly = true)
    public EvaluationModel getActiveModel(RunType runType) {
        return modelSelectionRepository
                .findByRunType(runType)
                .map(ModelSelectionEntity::getActiveModel)
                .orElse(EvaluationModel.HAIKU);
    }

    /**
     * The model a run type was set to before its latest change.
     *
     * @param runType which run type to look up
     * @return the replaced model, or empty when not known
     */
    @Transactional(readOnly = true)
    public Optional<EvaluationModel> getPreviousModel(RunType runType) {
        return modelSelectionRepository
                .findByRunType(runType)
                .map(ModelSelectionEntity::getPreviousModel);
    }

    /**
     * Set the active model for a specific run type. A change on an existing row records the replaced model;
     * saving the same model again leaves that record alone.
     *
     * @param runType which run type to update
     * @param model   the evaluation model to activate
     * @return the newly activated model
     */
    @Transactional
    public EvaluationModel setActiveModel(RunType runType, EvaluationModel model) {
        ModelSelectionEntity selection = modelSelectionRepository
                .findByRunType(runType)
                .orElse(ModelSelectionEntity.builder().runType(runType).build());

        EvaluationModel replaced = selection.getActiveModel();
        if (replaced != null && replaced != model) {
            selection.setPreviousModel(replaced);
        }
        selection.setActiveModel(model);
        selection.setUpdatedAt(LocalDateTime.now(ZoneOffset.UTC));
        modelSelectionRepository.save(selection);

        log.info("Active evaluation model for {} set to: {}", runType, model);
        return model;
    }

    /**
     * Get all model configurations as a map from run type to active model.
     *
     * @return map of configurable run type to active evaluation model
     */
    @Transactional(readOnly = true)
    public Map<RunType, EvaluationModel> getAllConfigs() {
        Map<RunType, EvaluationModel> configs = new EnumMap<>(RunType.class);
        for (RunType type : CONFIGURABLE_RUN_TYPES) {
            configs.put(type, getActiveModel(type));
        }
        return configs;
    }
}
