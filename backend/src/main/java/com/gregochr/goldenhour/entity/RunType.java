package com.gregochr.goldenhour.entity;

/**
 * Identifies the type of forecast run — what was requested, not which model was used.
 *
 * <p>Replaces both {@code JobName} (which conflated run identity with model choice) and
 * {@code ModelConfigType} (which was named as if it were about models rather than time horizons).
 */
public enum RunType {

    /** Wildlife comfort data — no Claude evaluation. */
    WEATHER,

    /** Tide extremes refresh. */
    TIDE,

    /** Light pollution (Bortle class) enrichment. */
    LIGHT_POLLUTION,

    /** Daily briefing — zero-Claude-cost weather pre-flight check. */
    BRIEFING,

    /** History only: the best-bet advisor was retired 2026-11-21 and no code runs this type. Kept so the
     * {@code job_run} and {@code api_call_log} rows it left (cost history) still load; its {@code model_selection}
     * row was removed by V227. */
    BRIEFING_BEST_BET,

    /** Briefing region gloss — per-region Claude-generated one-line commentary. */
    BRIEFING_GLOSS,

    /** Aurora location evaluation — Claude-scored aurora photography conditions. */
    AURORA_EVALUATION,

    /** Aurora region gloss — per-region Claude-generated one-line commentary. */
    AURORA_GLOSS,

    /** History only: the bluebell region gloss was removed (its text was never shown) and no code runs this type.
     * Kept so any {@code job_run} or {@code api_call_log} row carrying it still loads; its {@code model_selection}
     * row was removed by V254. */
    BLUEBELL_GLOSS,

    /** Scheduled Anthropic Batch API evaluation — covers both forecast and aurora batch jobs. */
    SCHEDULED_BATCH,

    /** Near-term batch evaluation (T+0, T+1) — high-confidence forecasts, always evaluated. */
    BATCH_NEAR_TERM,

    /** Far-term batch evaluation (T+2, T+3) — only evaluated when weather is SETTLED. */
    BATCH_FAR_TERM,

    /**
     * Ask PhotoCast typed questions and admin dry-runs — one run per UK civil day, so the day's
     * spend is one Operations row. Its model is the {@code ASK} {@code model_selection} row (Run
     * Config); the Ready precompute's is the {@code ASK_READY} row.
     */
    ASK,

    /** Ask PhotoCast Ready-answer precompute — one run per precompute, user-less. */
    ASK_READY,

    /** The point snowpack refresh (snow_state): Open-Meteo only, no Claude call. */
    SNOW_STATE;

    /** Furthest day ahead any run type forecasts (T+5). */
    public static final int FORECAST_HORIZON_DAYS = 5;
}
