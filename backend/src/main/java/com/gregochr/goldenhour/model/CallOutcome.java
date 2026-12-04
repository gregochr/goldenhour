package com.gregochr.goldenhour.model;

/**
 * Whether a logged API call succeeded and, if not, why.
 *
 * @param succeeded    true if the call succeeded
 * @param errorMessage brief error message, or null
 * @param errorType    short classification of the failure (or a diagnostic marker), or null
 * @param requestId    Anthropic's {@code request-id} for a failed call, or null; kept apart from
 *                     {@code errorMessage}, which Job Runs groups on
 */
public record CallOutcome(boolean succeeded, String errorMessage, String errorType, String requestId) {

    /**
     * An outcome with no request ID.
     *
     * @param succeeded    true if the call succeeded
     * @param errorMessage brief error message, or null
     * @param errorType    short classification of the failure, or null
     */
    public CallOutcome(boolean succeeded, String errorMessage, String errorType) {
        this(succeeded, errorMessage, errorType, null);
    }

    /**
     * A call that succeeded and has nothing to report.
     *
     * @return the outcome
     */
    public static CallOutcome ok() {
        return new CallOutcome(true, null, null);
    }

    /**
     * A failed call.
     *
     * @param errorMessage brief error message, or null
     * @return the outcome
     */
    public static CallOutcome failed(String errorMessage) {
        return new CallOutcome(false, errorMessage, null);
    }

    /**
     * A failed call with its failure classification.
     *
     * @param errorMessage brief error message, or null
     * @param errorType    short classification of the failure, or null
     * @return the outcome
     */
    public static CallOutcome failed(String errorMessage, String errorType) {
        return new CallOutcome(false, errorMessage, errorType);
    }

    /**
     * A failed call with its classification and Anthropic's request ID.
     *
     * @param errorMessage brief error message, or null
     * @param errorType    short classification of the failure, or null
     * @param requestId    Anthropic's {@code request-id}, or null
     * @return the outcome
     */
    public static CallOutcome failed(String errorMessage, String errorType, String requestId) {
        return new CallOutcome(false, errorMessage, errorType, requestId);
    }

    /**
     * An outcome from a computed flag; the message is kept whatever the flag says.
     *
     * @param succeeded    true if the call succeeded
     * @param errorMessage brief error message, or null
     * @return the outcome
     */
    public static CallOutcome of(boolean succeeded, String errorMessage) {
        return new CallOutcome(succeeded, errorMessage, null);
    }
}
