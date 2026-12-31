package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;

import java.util.List;

/**
 * "23 of 38 places": how many of a region's places are rated Worth it (4 or 5), and how many there are to rate,
 * over the same slots as the region's word (docs/engineering/verdict-words-plan.md section 6, items 13 and 14).
 * Both figures are present or both are null.
 *
 * <p>The count of places is every voting slot, rated or not: a stood-down or unscored place is still one the window
 * could rate. A woods-only region votes through its woods, but the Map counts no wood as a sky place
 * ({@code buildPanelRegionRows} in {@code mapDrilldown.js}), so it has no count. The Map also leaves out a
 * {@code BLUEBELL}-only site that is not a wood; such a site votes on the word, so it is counted here.
 *
 * @param worthIt places rated 4 or 5, or null
 * @param places  places the window could rate, or null
 */
record PlaceCounts(Integer worthIt, Integer places) {

    /** No count may be served. */
    static final PlaceCounts NONE = new PlaceCounts(null, null);

    /**
     * Counts a region's voting slots.
     *
     * @param votingSlots the region's {@link BriefingSlot#votingSlots}, or a subset of them
     * @param votingStats the rating statistics over exactly those slots
     * @return the counts, or {@link #NONE} when none of them is rated or they are woods
     */
    static PlaceCounts of(List<BriefingSlot> votingSlots, BriefingRatingStats.Stats votingStats) {
        if (votingStats.isEmpty() || votingSlots.stream().anyMatch(BriefingSlot::canopy)) {
            return NONE;
        }
        return new PlaceCounts(Math.toIntExact(votingStats.highRated()), votingSlots.size());
    }

    /**
     * The counts a region already carries.
     *
     * @param region the region, or null
     * @return its counts, or {@link #NONE} when there is no region
     */
    static PlaceCounts carriedBy(BriefingRegion region) {
        return region == null ? NONE : new PlaceCounts(region.worthItCount(), region.placeCount());
    }
}
