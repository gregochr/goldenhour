package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * The Coming up strip's chip for one hot topic (coming-up-glance plan §2).
 *
 * @param value      desktop second line, e.g. {@code "HW 16:02 · +0.72 m"}; null = name and badge only
 * @param badge      {@code "PEAK"}, {@code "FULL"} or null
 * @param weather    true when the topic is weather-driven (only knowable from the forecast)
 * @param inFamily   the topic's part of its family's one line (see {@code TopicType.Group}), e.g.
 *                   {@code "lying, fresh ~5 cm"}; null when the topic has no family or has nothing left to add
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record GlanceLine(
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String value,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String badge,
        boolean weather,
        @JsonInclude(JsonInclude.Include.NON_NULL)
        String inFamily) {

    /** Badge on the storm surge or tide day that is the run's peak. */
    public static final String BADGE_PEAK = "PEAK";

    /** Badge on the supermoon's full-moon date. */
    public static final String BADGE_FULL = "FULL";

    /**
     * Canonical constructor with Jackson annotations.
     *
     * @param value      desktop second line, or null
     * @param badge      badge text, or null
     * @param weather    whether the topic is weather-driven
     * @param inFamily   the family line part, or null
     */
    @JsonCreator
    public GlanceLine(
            @JsonProperty("value") String value,
            @JsonProperty("badge") String badge,
            @JsonProperty("weather") boolean weather,
            @JsonProperty("inFamily") String inFamily) {
        this.value = value;
        this.badge = badge;
        this.weather = weather;
        this.inFamily = inFamily;
    }

    /**
     * A chip with no family line part, which is every topic outside a family.
     *
     * @param value      desktop second line, or null
     * @param badge      badge text, or null
     * @param weather    whether the topic is weather-driven
     */
    public GlanceLine(String value, String badge, boolean weather) {
        this(value, badge, weather, null);
    }
}
