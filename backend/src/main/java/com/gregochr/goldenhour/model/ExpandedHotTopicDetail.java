package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;

import java.util.List;

/**
 * Structured data powering the expandable section of a {@link HotTopic} pill.
 *
 * <p>Each topic type populates a different subset of fields — all others are null.
 * {@code @JsonInclude(NON_NULL)} keeps the JSON compact.
 *
 * <p>Tide topics are the only ones that carry it: their region groups hold coastal location metadata.
 *
 * <p>⚠️ Briefings saved before the bluebell gloss was removed still carry the bluebell keys
 * ({@code bluebellMetrics}, {@code bluebellLocationMetrics}, {@code badge}, {@code glossHeadline},
 * {@code glossDetail}); every record here ignores unknown properties, so they still load.
 *
 * @param regionGroups     locations grouped by region
 * @param tideMetrics      pill-level tide metrics (non-null for KING_TIDE/SPRING_TIDE only)
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonIgnoreProperties(ignoreUnknown = true)
public record ExpandedHotTopicDetail(
        List<RegionGroup> regionGroups,
        TideMetrics tideMetrics) {

    /**
     * Returns this detail as a LITE reader may see it: the tide metrics narrowed to
     * {@link TideMetrics#forLite()}, everything else unchanged.
     *
     * @return the shaped copy, or this when there are no tide metrics
     */
    public ExpandedHotTopicDetail forLite() {
        return tideMetrics == null ? this
                : new ExpandedHotTopicDetail(regionGroups, tideMetrics.forLite());
    }

    /**
     * A group of locations within a single region.
     *
     * @param regionName    display name of the region
     * @param verdict       region verdict: GO / MARGINAL / STANDDOWN (nullable)
     * @param locations     locations within this region
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record RegionGroup(
            String regionName,
            String verdict,
            List<LocationEntry> locations) {
    }

    /**
     * A single location within a region group.
     *
     * @param locationName        display name of the location
     * @param locationType        location type label (e.g. "Coastal")
     * @param tideLocationMetrics tide-specific metrics (nullable)
     */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record LocationEntry(
            String locationName,
            String locationType,
            TideLocationMetrics tideLocationMetrics) {
    }

    // ── Pill-level metrics ─────────────────────────────────────────────────

    /**
     * Pill-level tide metrics.
     *
     * @param tidalClassification  "King tide" or "Spring tide"
     * @param lunarPhase           current moon phase name (e.g. "Full Moon")
     * @param sunriseAlignedCount  coastal locations with tide aligned at sunrise; null on the Lite wire
     * @param sunsetAlignedCount   coastal locations with tide aligned at sunset; null on the Lite wire
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TideMetrics(String tidalClassification, String lunarPhase,
            @JsonInclude(JsonInclude.Include.NON_NULL) Integer sunriseAlignedCount,
            @JsonInclude(JsonInclude.Include.NON_NULL) Integer sunsetAlignedCount) {

        /**
         * Returns these metrics as a LITE reader may see them: the two aligned counts, which state
         * how many locations have the water at the light, are null (and so absent from the wire).
         *
         * @return a copy with both counts null
         */
        public TideMetrics forLite() {
            return new TideMetrics(tidalClassification, lunarPhase, null, null);
        }
    }

    // ── Per-location typed metrics ─────────────────────────────────────────

    /**
     * Tide-specific metrics for a single location.
     *
     * @param tidePreference primary tide preference label (e.g. "HIGH")
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TideLocationMetrics(String tidePreference) {
    }
}
