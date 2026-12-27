package com.gregochr.goldenhour.exception;

import com.gregochr.goldenhour.model.TokenUsage;

/**
 * Thrown by the synchronous forecast scorer when Claude answered (and billed) but the answer cannot be
 * scored: a refusal, a reply cut short or not matching the schema, no text, or JSON the parser rejects.
 *
 * <p>Carries the billed tokens and a status name (the batch path's where it has one;
 * {@code CONTEXT_WINDOW_EXCEEDED} and {@code NO_TEXT} are this path's own), so the
 * Sky-Rating Eval can record it as a non-pass instead of failing the whole run. API errors and an open
 * circuit breaker are not this type. Still an {@link IllegalStateException}, with the original
 * exception's message, and with that exception as its cause.
 */
public class ClaudeEvaluationFailedException extends IllegalStateException {

    private final String status;
    private final transient TokenUsage tokenUsage;

    /**
     * Constructs the exception.
     *
     * @param status     the failure's status name, e.g. {@code REFUSAL} or {@code PARSE_ERROR}
     * @param tokenUsage the billed response's usage
     * @param cause      what rejected the reply
     */
    public ClaudeEvaluationFailedException(String status, TokenUsage tokenUsage, RuntimeException cause) {
        super(cause.getMessage(), cause);
        this.status = status;
        this.tokenUsage = tokenUsage;
    }

    /**
     * Why the reply could not be scored.
     *
     * @return the status name
     */
    public String status() {
        return status;
    }

    /**
     * What the answered call was billed for.
     *
     * @return the response's token usage
     */
    public TokenUsage tokenUsage() {
        return tokenUsage;
    }
}
