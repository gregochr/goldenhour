package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.DisplayVerdict;

import java.util.List;

/**
 * "23 of 38 places": how many of a region's sky places are rated Worth it (4 or 5), and how many there are to rate,
 * over the same slots as the region's word (docs/engineering/verdict-words-plan.md section 6, items 13 and 14).
 * Both figures are present or both are null.
 *
 * <p>The count of places is every voting slot, rated or not: a stood-down or unscored place is still one the window
 * could rate. A woods-only region votes through its woods, but no wood is a sky place (the Map's rule,
 * {@code buildPanelRegionRows} in {@code mapDrilldown.js}), so it has no count.
 *
 * @param worthIt places rated 4 or 5, or null
 * @param places  places the window could rate, or null
 */
record PlaceCounts(Integer worthIt, Integer places) {

    /** No count may be served: nothing rated, no sky place, or no figure printed beside the word. */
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
     * @param region the region
     * @return its counts
     */
    static PlaceCounts carriedBy(BriefingRegion region) {
        return new PlaceCounts(region.worthItCount(), region.placeCount());
    }

    /**
     * The counts a window may print beside its word: its region's, only where the region's mean may be printed
     * there ({@link ReachWindowBody#printableMean}).
     *
     * @param region  the region whose word the window wears, or null
     * @param verdict the window's word
     * @return the region's counts, or {@link #NONE}
     */
    static PlaceCounts besideWord(BriefingRegion region, DisplayVerdict verdict) {
        return ReachWindowBody.printableMean(region, verdict) == null ? NONE : carriedBy(region);
    }
}
