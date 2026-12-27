package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.EvaluationModel;

/**
 * Which Claude model a logged call used, what it consumed, and at which rate it is priced.
 *
 * @param model            evaluation model (HAIKU, SONNET, or OPUS), or null if unknown
 * @param tokenUsage       token counts from the API response, or null
 * @param batch            true if the call is priced at the batch rate, false for the live rate
 * @param cacheDiagnostics the response's cache diagnostics; null is stored as {@link
 *                         CacheDiagnostics#EMPTY}, and an empty value stores nothing
 */
public record ModelUsage(
        EvaluationModel model,
        TokenUsage tokenUsage,
        boolean batch,
        CacheDiagnostics cacheDiagnostics) {

    /** No model, no tokens: a call that used no Claude model, or failed before any usage. */
    public static final ModelUsage NONE = new ModelUsage(null, null, false, CacheDiagnostics.EMPTY);

    /**
     * Normalises absent cache diagnostics to {@link CacheDiagnostics#EMPTY}.
     *
     * @param model            evaluation model, or null
     * @param tokenUsage       token counts, or null
     * @param batch            true for the batch rate
     * @param cacheDiagnostics cache diagnostics, or null
     */
    public ModelUsage {
        if (cacheDiagnostics == null) {
            cacheDiagnostics = CacheDiagnostics.EMPTY;
        }
    }

    /**
     * Usage priced at the live rate, with no cache diagnostics.
     *
     * @param model      evaluation model, or null
     * @param tokenUsage token counts, or null
     * @return the usage
     */
    public static ModelUsage live(EvaluationModel model, TokenUsage tokenUsage) {
        return new ModelUsage(model, tokenUsage, false, CacheDiagnostics.EMPTY);
    }

    /**
     * Usage priced at the live rate, with the response's cache diagnostics.
     *
     * @param model            evaluation model, or null
     * @param tokenUsage       token counts, or null
     * @param cacheDiagnostics cache diagnostics, or null
     * @return the usage
     */
    public static ModelUsage live(EvaluationModel model, TokenUsage tokenUsage,
            CacheDiagnostics cacheDiagnostics) {
        return new ModelUsage(model, tokenUsage, false, cacheDiagnostics);
    }

    /**
     * Usage priced at the batch rate, with the response's cache diagnostics.
     *
     * @param model            evaluation model, or null
     * @param tokenUsage       token counts, or null
     * @param cacheDiagnostics cache diagnostics, or null
     * @return the usage
     */
    public static ModelUsage batch(EvaluationModel model, TokenUsage tokenUsage,
            CacheDiagnostics cacheDiagnostics) {
        return new ModelUsage(model, tokenUsage, true, cacheDiagnostics);
    }
}
