package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.gregochr.goldenhour.entity.TargetType;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/**
 * The Plan headline recomputed for each drive tier: what every window's verdict, mean, confidence and pick become
 * when only the places inside the reader's drive count (docs/engineering/reach-scoped-card-plan.md D4, R2).
 *
 * <p><b>Personal, so it never rides an ETag-shared payload.</b> It depends on the caller's drive times (or the
 * chosen base's), which {@code /api/briefing} must never carry. It is served from {@code
 * GET /api/user/settings/reach-verdicts}, which {@code HttpCachingConfig} never caches.
 *
 * <p>All three tiers come in one body so that a tier tap on the client is a lookup and never a request.
 *
 * @param measured        whether any drive is measured for this origin; false means no tier can act, and every tier
 *                        list is empty. The client's gate is the same value, computed once for the origin
 * @param briefingVersion the {@code briefingVersion} of the served briefing this was computed from, or null when
 *                        there was no briefing; a client discards an answer whose version differs from the briefing
 *                        it holds
 * @param tiers           the windows of each tier, keyed by the tier's minutes ({@code "45"}, {@code "90"},
 *                        {@code "150"}), in briefing order
 */
public record ReachVerdictResponse(
        boolean measured,
        @JsonInclude(JsonInclude.Include.NON_NULL) String briefingVersion,
        Map<String, List<Window>> tiers) {

    /**
     * Canonical constructor: takes an immutable, order-preserving copy of {@code tiers}.
     */
    public ReachVerdictResponse {
        tiers = tiers == null ? Map.of() : java.util.Collections.unmodifiableMap(new java.util.LinkedHashMap<>(tiers));
    }

    /**
     * One window as the tier sees it.
     *
     * <p>The word is the window's own {@code displayVerdict}, a lookup the client keeps a lookup; nothing here asks
     * the client to compare a number to a threshold.
     *
     * @param date           the window's date
     * @param targetType     the solar event
     * @param displayVerdict the verdict the window wears at this tier: the top in-reach region's own, AWAITING when
     *                       nothing is in reach. Away, the origin region's own
     * @param meanRating     the mean the card may PRINT beside the word: the region's mean when its sample is
     *                       verdict-eligible or its word is UNRATED, else null (a triage word has no mean behind
     *                       it); null when nothing is in reach
     * @param topMeanRating  the top region's mean regardless of eligibility, for the Order control's Best ranking;
     *                       null when it carries none
     * @param confidence     the top region's confidence, or null
     * @param topRegionName  the in-reach region whose word the window wears (away: the origin region), or null when
     *                       nothing is in reach; the thumbnail's highlight names it
     * @param blanked        true when the word is a STAND_DOWN over a region the honesty filter blanked
     * @param pick           the forecast's pick if it falls on this window at this tier, or null. Away, only a
     *                       pick that names the origin region
     * @param pickRegion     the picked region's name, or null (the pick's own, repeated for the client's join)
     * @param coverageReason why the window has no rating at this tier, so the card can say it: the reason of the
     *                       blanked region whose word the window wears (the same fold the served pipeline
     *                       uses, run over the in-reach places), or, when the tier emptied the window because
     *                       every region was served-blanked, the one date-level reason (NOT_ATTEMPTED or AWAY)
     *                       they all share. Null on a rated window, when the dropped regions disagree or were
     *                       stood down, failed, unknown or merely out of reach (a far region's weather never
     *                       speaks for the ring)
     * @param fog            TRUE when {@code coverageReason} is a STOOD_DOWN that was mostly weather triage's
     *                       visibility rule ("Fog forecast"); null otherwise
     * @param sky            the common sky of the blanked region whose word the window wears, for a STOOD_DOWN
     *                       reason ({@link BriefingRegion#sky}); null otherwise
     * @param changeable     TRUE when {@code coverageReason} is a NOT_ATTEMPTED that is still inside the rated
     *                       horizon (the weather pattern is changeable, not the date out of range), so the card says
     *                       "undecided"; null otherwise
     * @param regions        every in-reach region of the window, best first, for surfaces that need each region's
     *                       own verdict (the Map pill, R3); away, the origin region alone
     * @param earlyPromise   TRUE when the region whose word the window wears has an early, thin "Worth it"
     *                       ({@link BriefingRegion#earlyPromise}); null otherwise
     * @param worthItCount   the in-reach places of that region rated 4 or 5 ({@link BriefingRegion#worthItCount}),
     *                       null wherever {@code meanRating} is, and for a woods-only region
     * @param placeCount     the in-reach places of that region, null exactly when {@code worthItCount} is
     */
    public record Window(
            LocalDate date,
            TargetType targetType,
            DisplayVerdict displayVerdict,
            @JsonInclude(JsonInclude.Include.NON_NULL) Double meanRating,
            @JsonInclude(JsonInclude.Include.NON_NULL) Double topMeanRating,
            @JsonInclude(JsonInclude.Include.NON_NULL) Confidence confidence,
            @JsonInclude(JsonInclude.Include.NON_NULL) String topRegionName,
            boolean blanked,
            @JsonInclude(JsonInclude.Include.NON_NULL) BriefingWindow.Pick pick,
            @JsonInclude(JsonInclude.Include.NON_NULL) String pickRegion,
            @JsonInclude(JsonInclude.Include.NON_NULL) CoverageReason coverageReason,
            @JsonInclude(JsonInclude.Include.NON_NULL) Boolean fog,
            @JsonInclude(JsonInclude.Include.NON_NULL) SkyCondition sky,
            @JsonInclude(JsonInclude.Include.NON_NULL) Boolean changeable,
            List<RegionVerdict> regions,
            @JsonInclude(JsonInclude.Include.NON_NULL) Boolean earlyPromise,
            @JsonInclude(JsonInclude.Include.NON_NULL) Integer worthItCount,
            @JsonInclude(JsonInclude.Include.NON_NULL) Integer placeCount) {

        /**
         * Canonical constructor: takes an immutable copy of {@code regions}; null reads as empty.
         */
        public Window {
            regions = regions == null ? List.of() : List.copyOf(regions);
        }

        /**
         * Fifteen-component form, carrying no early-promise flag: the shape every construction site had before
         * {@code earlyPromise} existed.
         *
         * @param date           the window's date
         * @param targetType     the window's event
         * @param displayVerdict the window's word at this tier
         * @param meanRating     the mean the card may print, or null
         * @param topMeanRating  the top region's mean, or null
         * @param confidence     the top region's confidence, or null
         * @param topRegionName  the in-reach region whose word the window wears, or null
         * @param blanked        true when the word is a STAND_DOWN over a blanked region
         * @param pick           the pick that falls on this window, or null
         * @param pickRegion     the picked region's name, or null
         * @param coverageReason why the window has no rating at this tier, or null
         * @param fog            TRUE for a visibility stand-down, or null
         * @param sky            the common sky of a stood-down region, or null
         * @param changeable     TRUE for a changeable not-attempted window, or null
         * @param regions        every in-reach region of the window, best first
         */
        public Window(LocalDate date, TargetType targetType, DisplayVerdict displayVerdict, Double meanRating,
                Double topMeanRating, Confidence confidence, String topRegionName, boolean blanked,
                BriefingWindow.Pick pick, String pickRegion, CoverageReason coverageReason, Boolean fog,
                SkyCondition sky, Boolean changeable, List<RegionVerdict> regions) {
            this(date, targetType, displayVerdict, meanRating, topMeanRating, confidence, topRegionName, blanked,
                    pick, pickRegion, coverageReason, fog, sky, changeable, regions, null, null, null);
        }

        /**
         * Fourteen-component form, carrying no changeable flag: the shape every construction site had before
         * {@code changeable} existed.
         *
         * @param date           the window's date
         * @param targetType     the window's event
         * @param displayVerdict the window's word at this tier
         * @param meanRating     the mean the card may print, or null
         * @param topMeanRating  the top region's mean, or null
         * @param confidence     the top region's confidence, or null
         * @param topRegionName  the in-reach region whose word the window wears, or null
         * @param blanked        true when the word is a STAND_DOWN over a blanked region
         * @param pick           the pick that falls on this window, or null
         * @param pickRegion     the picked region's name, or null
         * @param coverageReason why the window has no rating at this tier, or null
         * @param fog            TRUE for a visibility stand-down, or null
         * @param sky            the common sky of a stood-down region, or null
         * @param regions        every in-reach region of the window, best first
         */
        public Window(LocalDate date, TargetType targetType, DisplayVerdict displayVerdict, Double meanRating,
                Double topMeanRating, Confidence confidence, String topRegionName, boolean blanked,
                BriefingWindow.Pick pick, String pickRegion, CoverageReason coverageReason, Boolean fog,
                SkyCondition sky, List<RegionVerdict> regions) {
            this(date, targetType, displayVerdict, meanRating, topMeanRating, confidence, topRegionName, blanked,
                    pick, pickRegion, coverageReason, fog, sky, null, regions);
        }

        /**
         * Thirteen-component form, carrying no sky: the shape every construction site had before {@code sky}
         * existed.
         *
         * @param date           the window's date
         * @param targetType     the window's event
         * @param displayVerdict the window's word at this tier
         * @param meanRating     the mean the card may print, or null
         * @param topMeanRating  the top region's mean, or null
         * @param confidence     the top region's confidence, or null
         * @param topRegionName  the in-reach region whose word the window wears, or null
         * @param blanked        true when the word is a STAND_DOWN over a blanked region
         * @param pick           the pick that falls on this window, or null
         * @param pickRegion     the picked region's name, or null
         * @param coverageReason why the window has no rating at this tier, or null
         * @param fog            TRUE for a visibility stand-down, or null
         * @param regions        every in-reach region of the window, best first
         */
        public Window(LocalDate date, TargetType targetType, DisplayVerdict displayVerdict, Double meanRating,
                Double topMeanRating, Confidence confidence, String topRegionName, boolean blanked,
                BriefingWindow.Pick pick, String pickRegion, CoverageReason coverageReason, Boolean fog,
                List<RegionVerdict> regions) {
            this(date, targetType, displayVerdict, meanRating, topMeanRating, confidence, topRegionName, blanked,
                    pick, pickRegion, coverageReason, fog, null, regions);
        }
    }

    /**
     * One in-reach region's own verdict in a window.
     *
     * @param regionName     the region's name, as the briefing names it
     * @param displayVerdict the region's verdict over its in-reach places
     * @param meanRating     the region's mean over them, or null when it carries none
     * @param worthItCount   how many of its in-reach places are rated 4 or 5; null on the same terms as
     *                       {@link BriefingRegion#worthItCount}, so it can be null beside a served mean
     * @param placeCount     how many in-reach places it has, null exactly when {@code worthItCount} is
     */
    public record RegionVerdict(
            String regionName,
            DisplayVerdict displayVerdict,
            @JsonInclude(JsonInclude.Include.NON_NULL) Double meanRating,
            @JsonInclude(JsonInclude.Include.NON_NULL) Integer worthItCount,
            @JsonInclude(JsonInclude.Include.NON_NULL) Integer placeCount) {
    }
}
