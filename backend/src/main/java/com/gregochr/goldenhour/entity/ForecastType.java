package com.gregochr.goldenhour.entity;

import java.util.Arrays;

/**
 * The component-score taxonomy — one constant per score PRODUCT the system
 * emits, not one per prompt. Mirrors the {@code forecast_type} lookup table
 * seeded in V107 exactly: {@code id}, {@code name()} (= the table's
 * {@code code}) and {@code scaleMax} are load-bearing pairs, guarded by
 * {@code ForecastTypeSeedDriftTest}. The enum is the source of truth in
 * code; the table exists for FK integrity and reporting joins.
 *
 * <p>Scale semantics:
 * <ul>
 *   <li>1–5 types ({@link #SKY}, {@link #TIDAL}, {@link #BLUEBELL}) are
 *       combiner peers — the values {@code RatingCombiner} averages into
 *       the headline rating.</li>
 *   <li>0–100 types ({@link #FIERY_SKY}, {@link #GOLDEN_HOUR}) are display
 *       products with deliberately finer granularity. They are never
 *       combiner inputs.</li>
 *   <li>The 0–10 type ({@link #INVERSION}) is a standalone likelihood — not a
 *       combiner peer and not a display product. The inversion hot topic
 *       thresholds it at the STRONG band; it never folds into the rating.</li>
 * </ul>
 *
 * <p>{@link #SKY} stores the PRE-COMBINE sky visitor score; the combined
 * rating remains a serving-path product with no type row. AURORA is
 * deliberately absent — it folds in via its own future work (a future type
 * is one seed row + one constant + a writer). {@link #INVERSION} is that
 * fold-in for cloud inversion (V114), letting the inversion hot topic read
 * the survivor surface ({@code forecast_score}) instead of the triaged
 * {@code forecast_evaluation}. BASIC_* tier variants are not types; their
 * product decision is deferred to Pass 4.
 * See docs/engineering/forecast-score-schema-investigation.md.
 */
public enum ForecastType {

    /** Pre-combine sky visitor score from the standard Claude evaluation. */
    SKY(1L, "Sky Forecast", 5),

    /** Dramatic colour potential — premium display product. */
    FIERY_SKY(2L, "Fiery Sky Forecast", 100),

    /** Light quality / softness — premium display product. */
    GOLDEN_HOUR(3L, "Golden Hour Forecast", 100),

    /** Deterministic tide-alignment score from TideVisitor — no Claude call. */
    TIDAL(4L, "Tidal Forecast", 5),

    /** Retired bluebell conditions score: nothing writes it; kept so stored rows still load. */
    BLUEBELL(5L, "Bluebell Forecast", 5),

    /**
     * Cloud inversion likelihood (0–10) from the standard Claude evaluation —
     * a standalone signal, not a combiner peer. The inversion hot topic reads
     * it off {@code forecast_score} and fires at the STRONG band (score &ge; 9).
     */
    INVERSION(6L, "Cloud Inversion Forecast", 10),

    /**
     * Woodland conditions score — own prompt, year-round, for locations under canopy.
     *
     * <p>A combiner peer like {@link #SKY}, and for a woodland-only
     * location it is usually the <em>only</em> peer present: such a site produces no sky score
     * by design, because {@code LocationEntity.hasColourTypes()} excludes WOODLAND from the
     * sky-prompt gate. The combined rating is then simply the woodland rating.
     */
    WOODLAND(7L, "Woodland Forecast", 5),

    /**
     * Valley mist, Claude's own reading of a {@code mist_prone} site (valley-mist-plan M2, V186):
     * a standalone 0&ndash;10 stand-in, not a combiner peer. The band (NONE, POSSIBLE, LIKELY,
     * FOGBOUND) rides the row's {@code summary}, as the inversion's does, and is what readers
     * consume; the score is {@code MistPotential#echoScore()}. Read by
     * {@code SlotSignals#effectiveMistPotential()} as the fallback for a slot whose calculator
     * reading was never written.
     */
    MIST(8L, "Valley Mist Forecast", 10);

    private final long id;
    private final String displayName;
    private final int scaleMax;

    ForecastType(long id, String displayName, int scaleMax) {
        this.id = id;
        this.displayName = displayName;
        this.scaleMax = scaleMax;
    }

    /**
     * @return the {@code forecast_type.id} this constant pairs with
     */
    public long getId() {
        return id;
    }

    /**
     * @return the {@code forecast_type.display_name} seed value
     */
    public String getDisplayName() {
        return displayName;
    }

    /**
     * @return native scale ceiling; scores are 0..scaleMax (1..5 for rating peers)
     */
    public int getScaleMax() {
        return scaleMax;
    }

    /**
     * Resolves a constant from its lookup-table id.
     *
     * @param id the {@code forecast_type.id} value
     * @return the matching constant
     * @throws IllegalArgumentException if no constant carries the id
     */
    public static ForecastType fromId(long id) {
        return Arrays.stream(values())
                .filter(type -> type.id == id)
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException(
                        "No ForecastType with id " + id));
    }
}
