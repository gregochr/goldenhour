package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.gregochr.goldenhour.entity.TargetType;

import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Objects;

/**
 * Per-event-type summary (sunrise or sunset) within a day.
 *
 * @param targetType     the solar event type (SUNRISE or SUNSET)
 * @param regions        region-level rollups with their child slots
 * @param unregioned     location slots not assigned to any region
 * @param solarEventTime when this event occurs, independent of the slots — see below. Null only
 *                       for an event with no slots at all, and in payloads cached before this
 *                       component existed
 * @param window         the window-first Plan tab's projection of this event, or null. Null on
 *                       every internal path and in the persisted cache — it is derived at serve
 *                       time, as the last step before the response leaves {@code BriefingService},
 *                       and omitted from JSON when absent so the stored payload is unchanged
 * @param shapedLeadRegion the name of the region the window leads with, chosen by verdict tier alone (never
 *                       by a mean or a star). Set ONLY by {@code LitePickShaper} on a shaped response, so a
 *                       Lite reader's Map pill can keep its verdict word after the shaper strips every region
 *                       mean; null, and omitted from JSON, on every unshaped response and on an event with no
 *                       region to lead with
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record BriefingEventSummary(
        TargetType targetType,
        List<BriefingRegion> regions,
        List<BriefingSlot> unregioned,
        @JsonInclude(JsonInclude.Include.NON_NULL) LocalDateTime solarEventTime,
        @JsonInclude(JsonInclude.Include.NON_NULL) BriefingWindow window,
        @JsonInclude(JsonInclude.Include.NON_NULL) String shapedLeadRegion) {

    /**
     * Canonical constructor: takes immutable copies of {@code regions} and {@code unregioned}, so a
     * caller's later changes to the lists it passed cannot alter this summary. A null list is
     * rejected with a {@link NullPointerException}.
     */
    public BriefingEventSummary {
        regions = List.copyOf(regions);
        unregioned = List.copyOf(unregioned);
    }

    /**
     * Builds a summary with no shaped lead region: the shape every construction site had before
     * {@code shapedLeadRegion} existed. Only {@code LitePickShaper} sets it, through
     * {@link #withShapedLeadRegion}.
     *
     * @param targetType     the solar event type (SUNRISE or SUNSET)
     * @param regions        region-level rollups with their child slots
     * @param unregioned     location slots not assigned to any region
     * @param solarEventTime when this event occurs, or null
     * @param window         the window-first projection, or null
     */
    public BriefingEventSummary(TargetType targetType, List<BriefingRegion> regions,
            List<BriefingSlot> unregioned, LocalDateTime solarEventTime, BriefingWindow window) {
        this(targetType, regions, unregioned, solarEventTime, window, null);
    }

    /**
     * Builds a summary with neither an event time nor a window.
     *
     * <p>Retained for the many construction sites that only ever cared about the hierarchy. A
     * summary built this way carries no {@code solarEventTime}, so the client falls back to its
     * own date-derived ordering — correct, but coarser. Production build paths should use the
     * canonical constructor and supply the time.
     *
     * @param targetType the solar event type (SUNRISE or SUNSET)
     * @param regions    region-level rollups with their child slots
     * @param unregioned location slots not assigned to any region
     */
    public BriefingEventSummary(TargetType targetType, List<BriefingRegion> regions,
            List<BriefingSlot> unregioned) {
        this(targetType, regions, unregioned, null, null);
    }

    /**
     * The earliest solar event time across the given slots, or null when there are none.
     *
     * <p>Earliest rather than any-one-slot because it must be deterministic: the alternative the
     * client used to rely on — "first slot encountered" — varies with region grouping order, so
     * two runs over the same data could disagree. The spread across the roster is not always a few
     * minutes (10 to 16 were seen in production), so a reader is not shown this instant when the
     * frontend knows a better one: the card and map print the reader's base (postcode or away origin)
     * time, else the named best place's own, and fall back to this. It still decides when a window is
     * over, against a 30-minute afterglow.
     *
     * @param slots the slots for one date and event type
     * @return the earliest event time, or null if {@code slots} is empty
     */
    public static LocalDateTime earliestEventTime(List<BriefingSlot> slots) {
        return slots.stream()
                .map(BriefingSlot::solarEventTime)
                .filter(Objects::nonNull)
                .min(Comparator.naturalOrder())
                .orElse(null);
    }

    /**
     * Returns a copy carrying the given regions, leaving every other component untouched.
     *
     * <p>Exists for the same reason as {@link #withWindow}: three separate passes rebuild a
     * summary purely to swap its region list, and each did so positionally through the three-arg
     * constructor. That silently defaulted {@code solarEventTime} away — which is precisely the
     * defect this component was added to fix, so rebuilding by constructor would have reinstated
     * it one call later.
     *
     * @param newRegions the replacement region rollups
     * @return a copy carrying the new regions
     */
    public BriefingEventSummary withRegions(List<BriefingRegion> newRegions) {
        return new BriefingEventSummary(targetType, newRegions, unregioned, solarEventTime, window, shapedLeadRegion);
    }

    /**
     * Returns a copy carrying the given unregioned slots, leaving every other component untouched.
     *
     * <p>Exists for the same reason as {@link #withRegions}: {@code BriefingService}'s serve-time
     * simulated-eclipse overlay rewrites only the slot list, and a positional rebuild here would
     * silently drop {@code solarEventTime}/{@code window} exactly as an earlier positional rebuild
     * once dropped {@code solarEventTime} from the regioned side.
     *
     * @param newUnregioned the replacement unregioned slots
     * @return a copy carrying them
     */
    public BriefingEventSummary withUnregioned(List<BriefingSlot> newUnregioned) {
        return new BriefingEventSummary(targetType, regions, newUnregioned, solarEventTime, window, shapedLeadRegion);
    }

    /**
     * Returns a copy carrying the given window, leaving everything else untouched.
     *
     * <p>A wither rather than a positional rebuild at the projection site, deliberately: rebuilding
     * this record by constructor is how a component gets silently defaulted away when a new one is
     * added later. {@code BriefingRegion.withGloss} exists for the same reason, after exactly that
     * happened to {@code confidence}.
     *
     * @param newWindow the projected window
     * @return a copy with the window attached
     */
    public BriefingEventSummary withWindow(BriefingWindow newWindow) {
        return new BriefingEventSummary(targetType, regions, unregioned, solarEventTime, newWindow, shapedLeadRegion);
    }

    /**
     * Returns a copy carrying the given shaped lead region, leaving everything else untouched.
     *
     * @param newShapedLeadRegion the region name the window leads with by verdict tier, or null
     * @return a copy carrying it
     */
    public BriefingEventSummary withShapedLeadRegion(String newShapedLeadRegion) {
        return new BriefingEventSummary(targetType, regions, unregioned, solarEventTime, window,
                newShapedLeadRegion);
    }
}
