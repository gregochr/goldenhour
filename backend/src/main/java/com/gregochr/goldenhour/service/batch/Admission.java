package com.gregochr.goldenhour.service.batch;

/**
 * An eligibility decision that let the candidate through.
 *
 * @param decision the include decision, with the model to evaluate on
 * @param forced   whether the candidate was force-evaluated as a headline contender
 */
record Admission(EligibilityDecision decision, boolean forced) {
}
