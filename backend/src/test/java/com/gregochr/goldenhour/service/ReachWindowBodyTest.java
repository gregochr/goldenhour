package com.gregochr.goldenhour.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.Confidence;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.ReachVerdictResponse;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.service.PlanWindowProjector.ScopedWindow;
import com.gregochr.goldenhour.service.PlanWindowProjector.WindowKey;
import com.gregochr.goldenhour.service.ReachWindowBody.Dropped;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

/** Exact-value tests for {@link ReachWindowBody}, the pure window shaping split out of ReachVerdictService. */
class ReachWindowBodyTest {

    private static final LocalDate DATE = LocalDate.of(2026, 12, 7);
    private static final WindowKey KEY = new WindowKey(DATE, TargetType.SUNSET);

    private static BriefingSlot slot() {
        return new BriefingSlot(1L, "Place", null, Verdict.GO, null, null, List.of(), null, null, null, null, null,
                DisplayVerdict.WORTH_IT, null, false, null, null, null, false, false, null);
    }

    private static BriefingRegion region(String name, DisplayVerdict verdict, Double mean, Boolean sufficient,
            Boolean forced, boolean withSlots, CoverageReason reason, Boolean fog) {
        return region(name, verdict, mean, sufficient, forced, withSlots, reason, fog, null);
    }

    private static BriefingRegion region(String name, DisplayVerdict verdict, Double mean, Boolean sufficient,
            Boolean forced, boolean withSlots, CoverageReason reason, Boolean fog,
            com.gregochr.goldenhour.model.SkyCondition sky) {
        return new BriefingRegion(name, Verdict.GO, "s", List.of(), withSlots ? List.of(slot()) : List.of(),
                null, null, null, null, null, null, verdict, 2, "label", Confidence.HIGH, mean, null, null,
                sufficient, forced, reason, null, fog, sky);
    }

    private static BriefingRegion changeableRegion(String name) {
        return new BriefingRegion(name, Verdict.GO, "s", List.of(), List.of(), null, null, null, null, null, null,
                DisplayVerdict.AWAITING, 0, "label", null, null, null, null, null, null,
                CoverageReason.NOT_ATTEMPTED, null, null, null, Boolean.TRUE, null, null);
    }

    private static BriefingWindow window(DisplayVerdict verdict, BriefingWindow.Pick pick) {
        return new BriefingWindow(null, verdict, null, null, pick, List.of(), null, null, null, null, null, null);
    }

    private static BriefingWindow.Pick pick(String regionName) {
        return new BriefingWindow.Pick(BriefingWindow.PickKind.BEST, regionName, "head", null, 4.5, null, null);
    }

    private static Dropped droppedWith(CoverageReason... reasons) {
        Dropped dropped = new Dropped();
        for (CoverageReason reason : reasons) {
            dropped.blanked(reason);
        }
        return dropped;
    }

    @Test
    @DisplayName("home with no ranked and no region at all says the uniform date-level reason it lost")
    void homeEmptiedWindowSaysUniformReason() {
        ScopedWindow scoped = new ScopedWindow(window(DisplayVerdict.AWAITING, null), List.of(), List.of());

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, scoped, null, droppedWith(
                CoverageReason.NOT_ATTEMPTED));

        assertThat(body).isEqualTo(new ReachVerdictResponse.Window(DATE, TargetType.SUNSET,
                DisplayVerdict.AWAITING, null, null, null, null, false, null, null,
                CoverageReason.NOT_ATTEMPTED, null, List.of()));
    }

    @Test
    @DisplayName("home with no ranked region but regions still in the window stays silent about why")
    void homeNoRankedButAllNonEmptyHasNoReason() {
        BriefingRegion other = region("Other", DisplayVerdict.MAYBE, 2.0, true, null, true, null, null);
        ScopedWindow scoped = new ScopedWindow(window(DisplayVerdict.MAYBE, null), List.of(), List.of(other));

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, scoped, null, droppedWith(
                CoverageReason.AWAY));

        assertThat(body.coverageReason()).isNull();
        assertThat(body.topRegionName()).isNull();
        assertThat(body.regions()).isEmpty();
        assertThat(body.displayVerdict()).isEqualTo(DisplayVerdict.MAYBE);
    }

    @Test
    @DisplayName("home takes the top ranked region, the window verdict and pick, and lists every ranked region")
    void homeTopRankedRegionCard() {
        BriefingRegion top = region("Lakes", DisplayVerdict.WORTH_IT, 4.25, true, null, true, null, null);
        BriefingRegion second = region("North", DisplayVerdict.MAYBE, 2.5, false, null, true, null, null);
        BriefingWindow.Pick pick = pick("North");
        ScopedWindow scoped = new ScopedWindow(window(DisplayVerdict.WORTH_IT, pick), List.of(top, second),
                List.of(top, second));

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, scoped, null, new Dropped());

        assertThat(body).isEqualTo(new ReachVerdictResponse.Window(DATE, TargetType.SUNSET,
                DisplayVerdict.WORTH_IT, 4.25, 4.25, Confidence.HIGH, "Lakes", false, pick, "North", null, null,
                List.of(new ReachVerdictResponse.RegionVerdict("Lakes", DisplayVerdict.WORTH_IT, 4.25, null, null),
                        new ReachVerdictResponse.RegionVerdict("North", DisplayVerdict.MAYBE, 2.5, null, null))));
    }

    @Test
    @DisplayName("a served-blanked top region carries its reason and fog and flags a stand-down as blanked")
    void blankedTopRegionCarriesReasonAndFog() {
        BriefingRegion blanked = region("Far", DisplayVerdict.STAND_DOWN, null, null, null, false,
                CoverageReason.STOOD_DOWN, true);
        ScopedWindow scoped = new ScopedWindow(window(DisplayVerdict.STAND_DOWN, null), List.of(blanked),
                List.of(blanked));

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, scoped, null, new Dropped());

        assertThat(body.blanked()).isTrue();
        assertThat(body.coverageReason()).isEqualTo(CoverageReason.STOOD_DOWN);
        assertThat(body.fog()).isTrue();
        assertThat(body.meanRating()).isNull();
        assertThat(body.topRegionName()).isEqualTo("Far");
    }

    @Test
    @DisplayName("rest-line: a blanked top region's sky rides the reach window, and a region with places has none")
    void blankedTopRegionCarriesItsSky() {
        BriefingRegion blanked = region("Far", DisplayVerdict.STAND_DOWN, null, null, null, false,
                CoverageReason.STOOD_DOWN, null, com.gregochr.goldenhour.model.SkyCondition.RAIN);
        BriefingRegion placed = region("Near", DisplayVerdict.STAND_DOWN, null, null, null, true,
                CoverageReason.STOOD_DOWN, null, com.gregochr.goldenhour.model.SkyCondition.RAIN);

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, new ScopedWindow(
                window(DisplayVerdict.STAND_DOWN, null), List.of(blanked), List.of(blanked)), null, new Dropped());
        ReachVerdictResponse.Window withPlaces = ReachWindowBody.build(KEY, new ScopedWindow(
                window(DisplayVerdict.STAND_DOWN, null), List.of(placed), List.of(placed)), null, new Dropped());

        assertThat(body.sky()).isEqualTo(com.gregochr.goldenhour.model.SkyCondition.RAIN);
        assertThat(withPlaces.sky()).isNull();
    }

    @Test
    @DisplayName("changeable: a blanked in-ring top region's flag rides the reach window")
    void blankedTopRegionCarriesChangeable() {
        BriefingRegion blanked = changeableRegion("Far");

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, new ScopedWindow(
                window(DisplayVerdict.AWAITING, null), List.of(blanked), List.of(blanked)), null, new Dropped());

        assertThat(body.coverageReason()).isEqualTo(CoverageReason.NOT_ATTEMPTED);
        assertThat(body.changeable()).isTrue();
    }

    @Test
    @DisplayName("changeable: an emptied window whose dropped regions were all changeable says so")
    void droppedAllChangeableSaysUndecided() {
        Dropped dropped = new Dropped();
        dropped.blanked(CoverageReason.NOT_ATTEMPTED, Boolean.TRUE);
        dropped.blanked(CoverageReason.NOT_ATTEMPTED, Boolean.TRUE);

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY,
                new ScopedWindow(window(DisplayVerdict.AWAITING, null), List.of(), List.of()), null, dropped);

        assertThat(body.coverageReason()).isEqualTo(CoverageReason.NOT_ATTEMPTED);
        assertThat(body.changeable()).isTrue();
    }

    @Test
    @DisplayName("changeable: a dropped set that is beyond the horizon, or mixed, keeps the plain reason")
    void droppedBeyondHorizonOrMixedIsNotChangeable() {
        Dropped beyond = new Dropped();
        beyond.blanked(CoverageReason.NOT_ATTEMPTED, null);
        Dropped mixed = new Dropped();
        mixed.blanked(CoverageReason.NOT_ATTEMPTED, Boolean.TRUE);
        mixed.blanked(CoverageReason.NOT_ATTEMPTED, null);
        ScopedWindow empty = new ScopedWindow(window(DisplayVerdict.AWAITING, null), List.of(), List.of());

        ReachVerdictResponse.Window beyondBody = ReachWindowBody.build(KEY, empty, null, beyond);
        ReachVerdictResponse.Window mixedBody = ReachWindowBody.build(KEY, empty, null, mixed);

        assertThat(beyondBody.coverageReason()).isEqualTo(CoverageReason.NOT_ATTEMPTED);
        assertThat(beyondBody.changeable()).isNull();
        assertThat(mixedBody.coverageReason()).isEqualTo(CoverageReason.NOT_ATTEMPTED);
        assertThat(mixedBody.changeable()).isNull();
    }

    @Test
    @DisplayName("changeable: a changeable dropped region beside an out-of-reach one stays silent")
    void changeableBesideOutOfReachIsSilent() {
        Dropped dropped = new Dropped();
        dropped.blanked(CoverageReason.NOT_ATTEMPTED, Boolean.TRUE);
        dropped.outOfReach();

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY,
                new ScopedWindow(window(DisplayVerdict.AWAITING, null), List.of(), List.of()), null, dropped);

        assertThat(body.coverageReason()).isNull();
        assertThat(body.changeable()).isNull();
    }

    @Test
    @DisplayName("carries no reason or fog but still flags the stand-down as blanked")
    void noPlacesWithoutReasonCarriesNoReasonOrFogButFlagsStandDownAsBlanked() {
        BriefingRegion bare = region("Far", DisplayVerdict.STAND_DOWN, null, null, null, false, null, true);
        ScopedWindow scoped = new ScopedWindow(window(DisplayVerdict.STAND_DOWN, null), List.of(bare),
                List.of(bare));

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, scoped, null, droppedWith(
                CoverageReason.AWAY));

        assertThat(body.coverageReason()).isNull();
        assertThat(body.fog()).isNull();
        assertThat(body.blanked()).isTrue();
    }

    @Test
    @DisplayName("a stand-down region that still has places is not flagged blanked")
    void standDownWithPlacesIsNotBlanked() {
        BriefingRegion standDown = region("Near", DisplayVerdict.STAND_DOWN, 1.0, true, null, true, null, null);
        ScopedWindow scoped = new ScopedWindow(window(DisplayVerdict.STAND_DOWN, null), List.of(standDown),
                List.of(standDown));

        assertThat(ReachWindowBody.build(KEY, scoped, null, new Dropped()).blanked()).isFalse();
    }

    @Test
    @DisplayName("away finds the origin region among all regions, not only the ranked ones, and wears its verdict")
    void awayFindsOriginAmongAllRegions() {
        BriefingRegion origin = region("Wood", DisplayVerdict.MAYBE, 3.0, false, true, true, null, null);
        BriefingRegion top = region("Lakes", DisplayVerdict.WORTH_IT, 4.0, true, null, true, null, null);
        ScopedWindow scoped = new ScopedWindow(window(DisplayVerdict.WORTH_IT, null), List.of(top),
                List.of(top, origin));

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, scoped, "Wood", new Dropped());

        assertThat(body).isEqualTo(new ReachVerdictResponse.Window(DATE, TargetType.SUNSET, DisplayVerdict.MAYBE,
                3.0, 3.0, Confidence.HIGH, "Wood", false, null, null, null, null,
                List.of(new ReachVerdictResponse.RegionVerdict("Wood", DisplayVerdict.MAYBE, 3.0, null, null))));
    }

    @Test
    @DisplayName("away with the origin region missing is AWAITING with no regions and the dropped reason")
    void awayOriginMissingIsAwaitingWithDroppedReason() {
        BriefingRegion top = region("Lakes", DisplayVerdict.WORTH_IT, 4.0, true, null, true, null, null);
        ScopedWindow scoped = new ScopedWindow(window(DisplayVerdict.WORTH_IT, pick("Lakes")), List.of(top),
                List.of(top));

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, scoped, "Wood", droppedWith(
                CoverageReason.AWAY));

        assertThat(body).isEqualTo(new ReachVerdictResponse.Window(DATE, TargetType.SUNSET,
                DisplayVerdict.AWAITING, null, null, null, null, false, null, null, CoverageReason.AWAY, null,
                List.of()));
    }

    @Test
    @DisplayName("away with an origin region that has no display verdict reads AWAITING but keeps the region")
    void awayOriginWithNullVerdictIsAwaiting() {
        BriefingRegion origin = region("Wood", null, 3.0, false, null, true, null, null);
        ScopedWindow scoped = new ScopedWindow(window(DisplayVerdict.WORTH_IT, null), List.of(origin),
                List.of(origin));

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, scoped, "Wood", new Dropped());

        assertThat(body.displayVerdict()).isEqualTo(DisplayVerdict.AWAITING);
        assertThat(body.topRegionName()).isEqualTo("Wood");
        assertThat(body.meanRating()).isNull();
        assertThat(body.topMeanRating()).isEqualTo(3.0);
        assertThat(body.regions()).containsExactly(new ReachVerdictResponse.RegionVerdict("Wood", null, 3.0,
                null, null));
    }

    @Test
    @DisplayName("away keeps the pick only when it names the origin region")
    void awayKeepsPickOnlyForOrigin() {
        BriefingRegion origin = region("Wood", DisplayVerdict.MAYBE, 3.0, true, null, true, null, null);
        BriefingWindow.Pick own = pick("Wood");
        ScopedWindow ownPick = new ScopedWindow(window(DisplayVerdict.MAYBE, own), List.of(origin), List.of(origin));
        ScopedWindow otherPick = new ScopedWindow(window(DisplayVerdict.MAYBE, pick("Lakes")), List.of(origin),
                List.of(origin));
        ScopedWindow noPick = new ScopedWindow(window(DisplayVerdict.MAYBE, null), List.of(origin), List.of(origin));

        ReachVerdictResponse.Window kept = ReachWindowBody.build(KEY, ownPick, "Wood", new Dropped());
        ReachVerdictResponse.Window withheld = ReachWindowBody.build(KEY, otherPick, "Wood", new Dropped());
        ReachVerdictResponse.Window none = ReachWindowBody.build(KEY, noPick, "Wood", new Dropped());

        assertThat(kept.pick()).isEqualTo(own);
        assertThat(kept.pickRegion()).isEqualTo("Wood");
        assertThat(withheld.pick()).isNull();
        assertThat(withheld.pickRegion()).isNull();
        assertThat(none.pick()).isNull();
        assertThat(none.pickRegion()).isNull();
    }

    @Test
    @DisplayName("away origin that is blanked with a reason carries that reason and fog, not the dropped one")
    void awayBlankedOriginKeepsOwnReason() {
        BriefingRegion origin = region("Wood", DisplayVerdict.STAND_DOWN, null, null, null, false,
                CoverageReason.FAILED, false);
        ScopedWindow scoped = new ScopedWindow(window(DisplayVerdict.STAND_DOWN, null), List.of(origin),
                List.of(origin));

        ReachVerdictResponse.Window body = ReachWindowBody.build(KEY, scoped, "Wood", droppedWith(
                CoverageReason.AWAY));

        assertThat(body.coverageReason()).isEqualTo(CoverageReason.FAILED);
        assertThat(body.fog()).isFalse();
        assertThat(body.blanked()).isTrue();
    }

    @Test
    @DisplayName("the window's earlyPromise is the card region's own, and absent when the region is not early")
    void earlyPromiseFollowsTheCardRegion() {
        BriefingRegion early = region("Wood", DisplayVerdict.WORTH_IT, 4.7, false, true, true, null, null)
                .withSlots(List.of(slot(), slot()));
        BriefingRegion sure = region("Lakes", DisplayVerdict.WORTH_IT, 4.0, true, false, true, null, null);
        ScopedWindow earlyTop = new ScopedWindow(window(DisplayVerdict.WORTH_IT, null), List.of(early, sure),
                List.of(early, sure));
        ScopedWindow sureTop = new ScopedWindow(window(DisplayVerdict.WORTH_IT, null), List.of(sure, early),
                List.of(sure, early));

        assertThat(ReachWindowBody.build(KEY, earlyTop, null, new Dropped()).earlyPromise()).isTrue();
        assertThat(ReachWindowBody.build(KEY, sureTop, null, new Dropped()).earlyPromise()).isNull();
        assertThat(ReachWindowBody.build(KEY, sureTop, "Wood", new Dropped()).earlyPromise()).isTrue();
        assertThat(ReachWindowBody.build(KEY, sureTop, "Elsewhere", new Dropped()).earlyPromise()).isNull();
    }

    @Test
    @DisplayName("printableMean is null for a null region or a null mean")
    void printableMeanNullRegionOrMean() {
        BriefingRegion noMean = region("A", DisplayVerdict.UNRATED, null, true, null, true, null, null);

        assertThat(ReachWindowBody.printableMean(null, DisplayVerdict.UNRATED)).isNull();
        assertThat(ReachWindowBody.printableMean(noMean, DisplayVerdict.UNRATED)).isNull();
    }

    @Test
    @DisplayName("printableMean prints for a verdict-eligible region, by sample or by force")
    void printableMeanEligible() {
        BriefingRegion sufficient = region("A", DisplayVerdict.WORTH_IT, 3.5, true, null, true, null, null);
        BriefingRegion forced = region("B", DisplayVerdict.WORTH_IT, 2.5, false, true, true, null, null);

        assertThat(ReachWindowBody.printableMean(sufficient, DisplayVerdict.WORTH_IT)).isEqualTo(3.5);
        assertThat(ReachWindowBody.printableMean(forced, DisplayVerdict.WORTH_IT)).isEqualTo(2.5);
    }

    @Test
    @DisplayName("printableMean prints for an UNRATED word on an ineligible region, and is null for any other word")
    void printableMeanUnratedOnly() {
        BriefingRegion thin = region("A", DisplayVerdict.UNRATED, 1.5, false, false, true, null, null);

        assertThat(ReachWindowBody.printableMean(thin, DisplayVerdict.UNRATED)).isEqualTo(1.5);
        assertThat(ReachWindowBody.printableMean(thin, DisplayVerdict.MAYBE)).isNull();
    }

    @Test
    @DisplayName("Dropped says nothing when nothing was dropped")
    void droppedEmptyIsSilent() {
        assertThat(new Dropped().uniformDateLevelReason()).isNull();
    }

    @Test
    @DisplayName("Dropped names a single NOT_ATTEMPTED or AWAY reason and no other")
    void droppedSingleDateLevelReason() {
        assertThat(droppedWith(CoverageReason.NOT_ATTEMPTED).uniformDateLevelReason())
                .isEqualTo(CoverageReason.NOT_ATTEMPTED);
        assertThat(droppedWith(CoverageReason.AWAY, CoverageReason.AWAY).uniformDateLevelReason())
                .isEqualTo(CoverageReason.AWAY);
        assertThat(droppedWith(CoverageReason.STOOD_DOWN).uniformDateLevelReason()).isNull();
        assertThat(droppedWith(CoverageReason.FAILED).uniformDateLevelReason()).isNull();
    }

    @Test
    @DisplayName("Dropped stays silent for a mixed set, a reasonless blanked region or an out-of-reach region")
    void droppedMixedOrOutOfReachIsSilent() {
        Dropped outOfReach = droppedWith(CoverageReason.AWAY);
        outOfReach.outOfReach();

        assertThat(droppedWith(CoverageReason.AWAY, CoverageReason.NOT_ATTEMPTED).uniformDateLevelReason())
                .isNull();
        assertThat(droppedWith(CoverageReason.AWAY, null).uniformDateLevelReason()).isNull();
        assertThat(droppedWith((CoverageReason) null).uniformDateLevelReason()).isNull();
        assertThat(outOfReach.uniformDateLevelReason()).isNull();
    }
}
