package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.EvaluationModel;

/**
 * The model, strategy and policy a scheduled pass runs under.
 *
 * @param nearTermModel     the model for near-term slots and for the triage fetch
 * @param farTermModel      the model for far-term slots, including force-evaluated ones
 * @param candidateStrategy the strategy deciding which event slots enter the candidate set and which defer
 * @param eligibilityPolicy the per-candidate include or skip decision
 * @param ephemeral         whether the stability snapshot write-through is suppressed
 */
record PassContext(EvaluationModel nearTermModel, EvaluationModel farTermModel,
        CandidateCollectionStrategy candidateStrategy, EligibilityPolicy eligibilityPolicy,
        boolean ephemeral) {
}
