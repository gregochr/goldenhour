package com.gregochr.goldenhour.service.evaluation;

import com.anthropic.models.messages.StopReason;

/**
 * What a Claude stop reason means for a reply that is about to be read.
 *
 * <p>Each evaluation path switches on this with a switch expression, so a new outcome will not
 * compile until every path says what it does with it. Each path keeps its own error names,
 * messages and logging.
 */
public enum ClaudeStopOutcome {

    /** Claude refused the request. */
    REFUSAL,

    /**
     * The reply was cut short by the context window. The two synchronous checks in
     * {@link ClaudeEvaluationStrategy} reject it; the batch paths treat it like {@link #OTHER}.
     */
    CONTEXT_WINDOW_EXCEEDED,

    /** The reply did not match the requested output schema. */
    SCHEMA_ENFORCEMENT_FAILED,

    /** The reply was truncated at the {@code max_tokens} limit. */
    MAX_TOKENS,

    /** Every other stop reason, and none at all: the reply is read as it stands. */
    OTHER;

    /**
     * Classifies a stop reason.
     *
     * @param stopReason the reply's stop reason, or null when it carries none
     * @return the outcome, never null
     */
    public static ClaudeStopOutcome of(StopReason stopReason) {
        if (StopReason.REFUSAL.equals(stopReason)) {
            return REFUSAL;
        }
        if (StopReason.MODEL_CONTEXT_WINDOW_EXCEEDED.equals(stopReason)) {
            return CONTEXT_WINDOW_EXCEEDED;
        }
        if (StopReason.SCHEMA_ENFORCEMENT_FAILED.equals(stopReason)) {
            return SCHEMA_ENFORCEMENT_FAILED;
        }
        if (StopReason.MAX_TOKENS.equals(stopReason)) {
            return MAX_TOKENS;
        }
        return OTHER;
    }
}
