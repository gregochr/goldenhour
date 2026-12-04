package com.gregochr.goldenhour.model;

/**
 * Whether a logged API call succeeded and, if not, why.
 *
 * @param succeeded    true if the call succeeded
 * @param errorMessage brief error message, or null
 * @param errorType    short classification of the failure (or a diagnostic marker), or null
 */
public record CallOutcome(boolean succeeded, String errorMessage, String errorType) {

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
