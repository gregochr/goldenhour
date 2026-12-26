package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * One coastal location's tide for one window, served on {@link BriefingWindow#tideFacts()}.
 *
 * <p><b>Why it exists.</b> The same facts ride {@link BriefingSlot#tide()}, but slots are the
 * <em>scored</em> population: {@code BriefingHonestyFilter} empties a zero-coverage region's slot
 * list, and zero coverage is the designed state of every window Gate 4 does not score and of every
 * travel day. Tide comes from stored tide tables and has nothing to do with Claude, so it must not
 * live inside a structure whose visibility depends on Claude coverage. See
 * {@code docs/engineering/window-tide-facts-plan.md}.
 *
 * <p><b>Derived at serve time and never persisted</b>, like the window that carries it. The only
 * construction path outside tests is {@link #from(BriefingSlot)}, a pure reshape of the slot's own
 * {@link BriefingSlot.TideInfo}; nothing here is re-derived, so the two cannot disagree. Every
 * component other than the two identity fields maps to a same-named {@code TideInfo} accessor, and
 * a reflection test keeps it so. Only fields with a named client reader are carried: the size and
 * lunar fields stay on the slot.
 *
 * @param locationId               the location's id, or null for a legacy slot written before ids
 * @param locationName             the location's name, the join fallback when the id is absent
 * @param tideState                the served tide state at the window; never null on a fact
 * @param tideAligned              whether the state is one the location wants; null on the Lite
 *                                 wire, where the per-location match is a Pro fact
 * @param tideAlignmentQuality     how well the state fits what the location wants, or null
 * @param tideOnTheLight           whether an extreme lands on the light, or null
 * @param nearestSolarOffsetPhrase the offset of the nearest extreme from the light, in words, or null
 * @param tideLevel                the tide level at the light as a fraction, or null
 * @param tideDirection            the tide direction at the light, or null
 * @param tideHeight               the tide height at the light, or null; stored, not served
 * @param tideShortfall            the shortfall direction when the wanted water is missed, or null
 * @param tideFitPhrase            the served fit sentence, or null
 * @param tideMatch                how close the light is to the water the location wants, 0 to 100
 *                                 (timing only), aligned or not; null when unknown and on the Lite
 *                                 wire; with a water-level rank it follows the level
 * @param tideGood                 whether the water is good here (aligned, or a top-quarter level); null
 *                                 when unknown (an older payload) and on the Lite wire
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record LocationTideFact(
        @JsonInclude(JsonInclude.Include.NON_NULL) Long locationId,
        String locationName,
        String tideState,
        @JsonInclude(JsonInclude.Include.NON_NULL) Boolean tideAligned,
        @JsonInclude(JsonInclude.Include.NON_NULL) Double tideAlignmentQuality,
        @JsonInclude(JsonInclude.Include.NON_NULL) Boolean tideOnTheLight,
        @JsonInclude(JsonInclude.Include.NON_NULL) String nearestSolarOffsetPhrase,
        @JsonInclude(JsonInclude.Include.NON_NULL) Double tideLevel,
        @JsonInclude(JsonInclude.Include.NON_NULL) String tideDirection,
        @JsonInclude(JsonInclude.Include.NON_NULL) String tideHeight,
        @JsonInclude(JsonInclude.Include.NON_NULL) String tideShortfall,
        @JsonInclude(JsonInclude.Include.NON_NULL) String tideFitPhrase,
        @JsonInclude(JsonInclude.Include.NON_NULL) Integer tideMatch,
        @JsonInclude(JsonInclude.Include.NON_NULL) Boolean tideGood) {

    /**
     * Whether the water is good here, falling back to {@link #tideAligned} on a fact with no
     * {@link #tideGood}.
     *
     * @return the answer, or null when neither is known
     */
    public Boolean goodOrAligned() {
        return tideGood != null ? tideGood : tideAligned;
    }

    /**
     * Legacy 13-field constructor, retained so the call sites that predate {@code tideGood} keep
     * compiling unchanged. Defaults it to null, "unknown".
     *
     * @param locationId               the location's id, or null
     * @param locationName             the location's name
     * @param tideState                the served tide state
     * @param tideAligned              whether the state is one the location wants, or null
     * @param tideAlignmentQuality     the alignment quality, or null
     * @param tideOnTheLight           whether an extreme lands on the light, or null
     * @param nearestSolarOffsetPhrase the offset phrase, or null
     * @param tideLevel                the tide level at the light, or null
     * @param tideDirection            the tide direction at the light, or null
     * @param tideHeight               the tide height at the light, or null
     * @param tideShortfall            the shortfall direction, or null
     * @param tideFitPhrase            the served fit sentence, or null
     * @param tideMatch                the tide match, or null
     */
    public LocationTideFact(Long locationId, String locationName, String tideState,
            Boolean tideAligned, Double tideAlignmentQuality, Boolean tideOnTheLight,
            String nearestSolarOffsetPhrase, Double tideLevel, String tideDirection,
            String tideHeight, String tideShortfall, String tideFitPhrase, Integer tideMatch) {
        this(locationId, locationName, tideState, tideAligned, tideAlignmentQuality,
                tideOnTheLight, nearestSolarOffsetPhrase, tideLevel, tideDirection, tideHeight,
                tideShortfall, tideFitPhrase, tideMatch, null);
    }

    /**
     * Legacy 12-field constructor, retained so the call sites that predate {@code tideMatch} keep
     * compiling unchanged. Defaults it to null, "unknown".
     *
     * @param locationId               the location's id, or null
     * @param locationName             the location's name
     * @param tideState                the served tide state
     * @param tideAligned              whether the state is one the location wants, or null
     * @param tideAlignmentQuality     the alignment quality, or null
     * @param tideOnTheLight           whether an extreme lands on the light, or null
     * @param nearestSolarOffsetPhrase the offset phrase, or null
     * @param tideLevel                the tide level at the light, or null
     * @param tideDirection            the tide direction at the light, or null
     * @param tideHeight               the tide height at the light, or null
     * @param tideShortfall            the shortfall direction, or null
     * @param tideFitPhrase            the served fit sentence, or null
     */
    public LocationTideFact(Long locationId, String locationName, String tideState,
            Boolean tideAligned, Double tideAlignmentQuality, Boolean tideOnTheLight,
            String nearestSolarOffsetPhrase, Double tideLevel, String tideDirection,
            String tideHeight, String tideShortfall, String tideFitPhrase) {
        this(locationId, locationName, tideState, tideAligned, tideAlignmentQuality,
                tideOnTheLight, nearestSolarOffsetPhrase, tideLevel, tideDirection, tideHeight,
                tideShortfall, tideFitPhrase, null, null);
    }

    /**
     * Reshapes a slot's tide into a fact, copying every field verbatim.
     *
     * @param slot the slot to read (may be null)
     * @return the fact, or {@code null} when the slot is null or carries no tide state (an inland
     *         or canopy location, or one whose tide could not be derived)
     */
    public static LocationTideFact from(BriefingSlot slot) {
        if (slot == null || slot.tide() == null || slot.tide().tideState() == null) {
            return null;
        }
        BriefingSlot.TideInfo t = slot.tide();
        return new LocationTideFact(slot.locationId(), slot.locationName(), t.tideState(),
                t.tideAligned(), t.tideAlignmentQuality(), t.tideOnTheLight(),
                t.nearestSolarOffsetPhrase(), t.tideLevel(), t.tideDirection(), t.tideHeight(),
                t.tideShortfall(), t.tideFitPhrase(), t.tideMatch(),
                t.tideGood());
    }

    /**
     * Returns this fact as the LITE role is served it: the per-location match, the per-spot
     * height and curve position, and the tide against the light ({@code tideOnTheLight},
     * {@code nearestSolarOffsetPhrase}) removed; the free state and direction kept.
     *
     * <p>Rebuilt through the canonical constructor so a component added later cannot be defaulted
     * away silently; the reflection completeness test fails until it is classified.
     *
     * @return a copy with {@code tideAligned}, {@code tideAlignmentQuality}, {@code tideShortfall},
     *         {@code tideFitPhrase}, {@code tideHeight}, {@code tideLevel}, {@code tideOnTheLight},
     *         {@code nearestSolarOffsetPhrase}, {@code tideMatch} and {@code tideGood} null
     */
    public LocationTideFact forLite() {
        return new LocationTideFact(locationId, locationName, tideState, null, null,
                null, null, null, tideDirection, null, null, null, null, null);
    }
}
