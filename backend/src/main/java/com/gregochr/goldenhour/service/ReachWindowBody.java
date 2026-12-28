package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.ReachVerdictResponse;
import com.gregochr.goldenhour.model.SkyCondition;
import com.gregochr.goldenhour.service.PlanWindowProjector.ScopedWindow;
import com.gregochr.goldenhour.service.PlanWindowProjector.WindowKey;

import java.util.EnumSet;
import java.util.List;
import java.util.Set;

/**
 * The pure shaping of one reprojected window into its {@link ReachVerdictResponse.Window} body, split out of
 * {@link ReachVerdictService} (which owns every collaborator call). Static and stateless: no Spring bean, no
 * collaborator, no clock.
 */
final class ReachWindowBody {

    private ReachWindowBody() {
    }

    /**
     * What a window lost to the tier, so an emptied window can say why. {@code blankedReasons} holds the reason of
     * each served-blanked region dropped (no place to measure, so none in reach); {@code outOfReach} is set when a
     * region with real places was dropped because none was in reach, or a blanked region carried no reason.
     */
    static final class Dropped {
        private final Set<CoverageReason> blankedReasons = EnumSet.noneOf(CoverageReason.class);
        private boolean outOfReach;
        private boolean everyoneChangeable = true;

        void blanked(CoverageReason reason) {
            blanked(reason, null);
        }

        void blanked(CoverageReason reason, Boolean changeable) {
            if (reason == null) {
                outOfReach = true;
            } else {
                blankedReasons.add(reason);
                if (!Boolean.TRUE.equals(changeable)) {
                    everyoneChangeable = false;
                }
            }
        }

        /**
         * Whether every dropped blanked region was a changeable one (a not-attempted window still inside the rated
         * horizon). Read only once {@link #uniformDateLevelReason} has returned {@code NOT_ATTEMPTED}: that reason is
         * carried only when no region was out of reach, so every region of the window, those inside the ring
         * included, shares the horizon and saying "undecided" is true.
         */
        boolean uniformChangeable() {
            return everyoneChangeable && !blankedReasons.isEmpty();
        }

        void outOfReach() {
            outOfReach = true;
        }

        /**
         * The one reason an emptied window may carry: every dropped region was served-blanked and all share the
         * same date-level reason ({@code NOT_ATTEMPTED} or {@code AWAY}, facts about the day and horizon that are
         * true inside the ring: beyond the horizon it is the date that is out of range, and inside it every region
         * of the window is changeable together, see {@link #uniformChangeable}).
         * A stand-down, a failure, an unknown or a mixed set stays silent: a far region's
         * weather must not speak for a ring it is not in.
         */
        CoverageReason uniformDateLevelReason() {
            if (outOfReach || blankedReasons.size() != 1) {
                return null;
            }
            CoverageReason only = blankedReasons.iterator().next();
            return only == CoverageReason.NOT_ATTEMPTED || only == CoverageReason.AWAY ? only : null;
        }
    }

    /** The card a window shows: its region, verdict, pick and the per-region verdict list. */
    private record Card(BriefingRegion region, DisplayVerdict verdict, BriefingWindow.Pick pick,
            List<ReachVerdictResponse.RegionVerdict> regions) {
    }

    /**
     * Shapes one reprojected window into its response body.
     *
     * @param key        the window's date and event
     * @param scoped     the reprojected window with its ranked and full region lists
     * @param originName the away origin region's name, or null for home
     * @param lost       what the tier dropped from the window
     * @return the window body
     */
    static ReachVerdictResponse.Window build(WindowKey key, ScopedWindow scoped, String originName, Dropped lost) {
        Card card = originName == null ? homeCard(scoped) : awayCard(scoped, originName);
        BriefingRegion region = card.region();
        CoverageReason reason = blankedReason(region);
        Boolean fog = blankedFog(region);
        SkyCondition sky = blankedSky(region);
        Boolean changeable = blankedChangeable(region);
        if (region == null && (originName != null || scoped.all().isEmpty())) {
            // The tier emptied the window: every region it had was dropped. Say why only when that is a fact about
            // the date (D1), never from a far region's weather.
            reason = lost.uniformDateLevelReason();
            changeable = reason == CoverageReason.NOT_ATTEMPTED && lost.uniformChangeable() ? Boolean.TRUE : null;
        }
        return assemble(key, card, reason, fog, sky, changeable);
    }

    private static Card homeCard(ScopedWindow scoped) {
        BriefingWindow window = scoped.window();
        BriefingRegion region = scoped.ranked().isEmpty() ? null : scoped.ranked().get(0);
        List<ReachVerdictResponse.RegionVerdict> regions = scoped.ranked().stream()
                .map(ReachWindowBody::regionVerdict).toList();
        return new Card(region, window.verdict(), window.pick(), regions);
    }

    private static Card awayCard(ScopedWindow scoped, String originName) {
        BriefingWindow window = scoped.window();
        // Away: the card is the origin region's, whatever the window's top region is.
        // Found among ALL the window's regions, not the ranked ones: the projector's window-level canopy rule
        // thins `ranked`, and an away card about a base whose only place in reach is a wood is still that card.
        BriefingRegion region = scoped.all().stream()
                .filter(r -> originName.equals(r.regionName()))
                .findFirst()
                .orElse(null);
        DisplayVerdict verdict = region == null || region.displayVerdict() == null
                ? DisplayVerdict.AWAITING : region.displayVerdict();
        BriefingWindow.Pick pick = window.pick() != null && originName.equals(window.pick().regionName())
                ? window.pick() : null;
        List<ReachVerdictResponse.RegionVerdict> regions = region == null
                ? List.of() : List.of(regionVerdict(region));
        return new Card(region, verdict, pick, regions);
    }

    private static boolean isBlanked(BriefingRegion region) {
        return region != null && region.slots().isEmpty() && region.coverageReason() != null;
    }

    private static CoverageReason blankedReason(BriefingRegion region) {
        return isBlanked(region) ? region.coverageReason() : null;
    }

    private static Boolean blankedFog(BriefingRegion region) {
        return isBlanked(region) ? region.fog() : null;
    }

    private static SkyCondition blankedSky(BriefingRegion region) {
        return isBlanked(region) ? region.sky() : null;
    }

    private static Boolean blankedChangeable(BriefingRegion region) {
        return isBlanked(region) ? region.changeable() : null;
    }

    private static boolean standDownWithNoPlaces(DisplayVerdict verdict, BriefingRegion region) {
        return verdict == DisplayVerdict.STAND_DOWN && region != null && region.slots().isEmpty();
    }

    private static ReachVerdictResponse.Window assemble(WindowKey key, Card card, CoverageReason reason,
            Boolean fog, SkyCondition sky, Boolean changeable) {
        BriefingRegion region = card.region();
        BriefingWindow.Pick pick = card.pick();
        PlaceCounts counts = PlaceCounts.besideWord(region, card.verdict());
        return new ReachVerdictResponse.Window(key.date(), key.targetType(), card.verdict(),
                printableMean(region, card.verdict()), region == null ? null : region.meanRating(),
                region == null ? null : region.confidence(), region == null ? null : region.regionName(),
                standDownWithNoPlaces(card.verdict(), region),
                pick, pick == null ? null : pick.regionName(), reason, fog, sky, changeable, card.regions(),
                region == null ? null : region.earlyPromise(), counts.worthIt(), counts.places());
    }

    static ReachVerdictResponse.RegionVerdict regionVerdict(BriefingRegion region) {
        return new ReachVerdictResponse.RegionVerdict(region.regionName(), region.displayVerdict(),
                region.meanRating(), region.worthItCount(), region.placeCount());
    }

    /**
     * The mean the card may print beside its word: the region's own mean when the word is a reading of it
     * (verdict-eligible) or an UNRATED word whose evidence it is, else null. The rule {@code verdictMeanOf} applies
     * to a served region on the client, applied here to the pruned one.
     */
    static Double printableMean(BriefingRegion region, DisplayVerdict verdict) {
        if (region == null || region.meanRating() == null) {
            return null;
        }
        return region.verdictEligible() || verdict == DisplayVerdict.UNRATED ? region.meanRating() : null;
    }
}
