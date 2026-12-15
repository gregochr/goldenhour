package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.model.DisplayVerdict;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The named steps behind {@code AskSnapshot.Spread.of} and the snapshot's canonical constructor: one case
 * per branch, with hand-computed expected values.
 */
class AskSnapshotStepsTest {

    private static final LocalDate DAY = LocalDate.of(2026, 10, 5);
    private static final CoverageReason OTHER_REASON = java.util.Arrays.stream(CoverageReason.values())
            .filter(r -> r != CoverageReason.STOOD_DOWN).findFirst().orElseThrow();

    private static AskSnapshot.Slot slot(Long id, String name, Integer rating, DisplayVerdict verdict,
            boolean canopy, boolean outlier) {
        return new AskSnapshot.Slot(id, name, rating, verdict, null, canopy, null, false, null, outlier);
    }

    private static AskSnapshot.Slot rated(long id, int rating) {
        return slot(id, "Place " + id, rating, DisplayVerdict.WORTH_IT, false, false);
    }

    private static AskSnapshot.Region region(String name, boolean verdictEligible, CoverageReason reason,
            AskSnapshot.Slot... slots) {
        return new AskSnapshot.Region(name, null, null, verdictEligible, verdictEligible, List.of(slots), reason);
    }

    private static AskSnapshot.Spread spread(AskScope scope, AskSnapshot.Region... regions) {
        AskSnapshot.Window window = new AskSnapshot.Window("w", DAY, TargetType.SUNSET, null, null, null, null,
                List.of(regions));
        return AskSnapshot.Spread.of(window, scope);
    }

    @Test
    @DisplayName("a region outside the scope adds nothing to any tally")
    void regionOutsideScopeIsSkipped() {
        AskSnapshot.Spread s = spread(AskScope.of(List.of(1L), List.of("Coast")),
                region("Hills", true, null, rated(1, 5)));

        assertThat(s.rated()).isZero();
        assertThat(s.regions().counted()).isZero();
        assertThat(s.pockets()).isEmpty();
        assertThat(s.over()).isEqualTo("Coast");
    }

    @Test
    @DisplayName("an empty region the briefing stood down is a stood-down region")
    void emptyStoodDownRegion() {
        AskSnapshot.Spread s = spread(AskScope.ALL, region("Coast", true, CoverageReason.STOOD_DOWN));

        assertThat(s.regions()).isEqualTo(new AskSnapshot.Spread.Regions(0, null, 1, null));
    }

    @Test
    @DisplayName("an empty region with any other reason, or none, is not scored")
    void emptyOtherRegionIsNotScored() {
        AskSnapshot.Spread s = spread(AskScope.ALL, region("Coast", true, null),
                region("Hills", true, OTHER_REASON));

        assertThat(s.regions()).isEqualTo(new AskSnapshot.Spread.Regions(0, null, null, 2));
    }

    @Test
    @DisplayName("a region with slots the Plan tab refuses a verdict is thin and its slots are not banded")
    void thinRegion() {
        AskSnapshot.Spread s = spread(AskScope.ALL, region("Coast", false, null, rated(1, 5)));

        assertThat(s.regions()).isEqualTo(new AskSnapshot.Spread.Regions(0, 1, null, null));
        assertThat(s.rated()).isZero();
        assertThat(s.pockets()).isEmpty();
    }

    @Test
    @DisplayName("a canopy slot is skipped entirely: not banded, not unrated")
    void canopySlotSkipped() {
        AskSnapshot.Spread s = spread(AskScope.ALL, region("Coast", true, null,
                slot(1L, "Wood", 5, DisplayVerdict.WORTH_IT, true, false),
                slot(2L, "Wood 2", null, DisplayVerdict.STAND_DOWN, true, false)));

        assertThat(s.regions().counted()).isEqualTo(1);
        assertThat(s.rated()).isZero();
        assertThat(s.unrated()).isNull();
        assertThat(s.stoodDown()).isNull();
        assertThat(s.pockets()).isEmpty();
    }

    @Test
    @DisplayName("a neighbour outlier that meets the pick rules is held back, not banded")
    void outlierMeetingPickRulesIsHeldBack() {
        AskSnapshot.Spread s = spread(AskScope.ALL, region("Coast", true, null,
                slot(1L, "Far high", 5, DisplayVerdict.WORTH_IT, false, true),
                rated(2, 3)));

        assertThat(s.heldBack()).isEqualTo(1);
        assertThat(s.bands()).containsExactly(0, 0, 1, 0, 0);
        assertThat(s.rated()).isEqualTo(1);
    }

    @Test
    @DisplayName("a neighbour outlier below the pick floor is banded by its rating like any other slot")
    void outlierBelowPickFloorIsBanded() {
        AskSnapshot.Spread s = spread(AskScope.ALL, region("Coast", true, null,
                slot(1L, "Low", 2, DisplayVerdict.STAND_DOWN, false, true)));

        assertThat(s.heldBack()).isNull();
        assertThat(s.bands()).containsExactly(0, 1, 0, 0, 0);
    }

    @Test
    @DisplayName("a rating outside 1 to 5 or null is unrated, and counts as stood down only on a stand-down verdict")
    void unratedSlots() {
        AskSnapshot.Spread s = spread(AskScope.ALL, region("Coast", true, null,
                slot(1L, "A", null, DisplayVerdict.STAND_DOWN, false, false),
                slot(2L, "B", 9, DisplayVerdict.STAND_DOWN, false, false),
                slot(3L, "C", 0, DisplayVerdict.WORTH_IT, false, false)));

        assertThat(s.unrated()).isEqualTo(3);
        assertThat(s.stoodDown()).isEqualTo(2);
        assertThat(s.rated()).isZero();
    }

    @Test
    @DisplayName("a region with game-on slots is a pocket with its mean to one decimal")
    void pocketMean() {
        AskSnapshot.Spread s = spread(AskScope.ALL, region("Coast", true, null,
                rated(1, 4), rated(2, 5), rated(3, 2)));

        assertThat(s.pockets()).containsExactly(new AskSnapshot.Spread.Pocket("Coast", 2, 3.7));
        assertThat(s.rated()).isEqualTo(3);
        assertThat(s.gameOn()).isEqualTo(2);
        assertThat(s.go()).isEqualTo(1);
        assertThat(s.gameOnPct()).isEqualTo(67);
        assertThat(s.below4()).isEqualTo(1);
        assertThat(s.stars1to2()).isEqualTo(1);
    }

    @Test
    @DisplayName("a region without a game-on slot is no pocket")
    void noPocketWithoutGameOn() {
        AskSnapshot.Spread s = spread(AskScope.ALL, region("Coast", true, null, rated(1, 3)));

        assertThat(s.pockets()).isEmpty();
        assertThat(s.morePockets()).isNull();
    }

    @Test
    @DisplayName("pockets sort by game-on count, then mean, then name, and cap at four with the rest counted")
    void pocketsSortedAndCapped() {
        List<AskSnapshot.Region> regions = new ArrayList<>();
        regions.add(region("E", true, null, rated(1, 4)));
        regions.add(region("D", true, null, rated(2, 5)));
        regions.add(region("C", true, null, rated(3, 4), rated(4, 4)));
        regions.add(region("B", true, null, rated(5, 4), rated(6, 5)));
        regions.add(region("A", true, null, rated(7, 4)));
        AskSnapshot.Spread s = spread(AskScope.ALL, regions.toArray(AskSnapshot.Region[]::new));

        assertThat(s.pockets()).containsExactly(
                new AskSnapshot.Spread.Pocket("B", 2, 4.5),
                new AskSnapshot.Spread.Pocket("C", 2, 4.0),
                new AskSnapshot.Spread.Pocket("D", 1, 5.0),
                new AskSnapshot.Spread.Pocket("A", 1, 4.0));
        assertThat(s.morePockets()).isEqualTo(1);
    }

    @Test
    @DisplayName("exactly four pockets leaves morePockets null")
    void fourPocketsNoMore() {
        AskSnapshot.Spread s = spread(AskScope.ALL,
                region("A", true, null, rated(1, 4)), region("B", true, null, rated(2, 4)),
                region("C", true, null, rated(3, 4)), region("D", true, null, rated(4, 4)));

        assertThat(s.pockets()).hasSize(4);
        assertThat(s.morePockets()).isNull();
    }

    @Test
    @DisplayName("the population is named for one, two and three scoped regions")
    void overNames() {
        AskSnapshot.Region a = region("A", true, null);
        assertThat(spread(AskScope.of(List.of(1L), List.of("A")), a).over()).isEqualTo("A");
        assertThat(spread(AskScope.of(List.of(1L, 2L), List.of("A", "B")), a).over()).isEqualTo("A and B");
        assertThat(spread(AskScope.of(List.of(1L, 2L, 3L), List.of("C", "A", "B")), a).over())
                .isEqualTo("A, B and C");
        assertThat(spread(AskScope.ALL, a).over()).isEqualTo("every region");
    }

    @Test
    @DisplayName("a scope with ids but no names is named every region")
    void idsWithoutNames() {
        assertThat(spread(AskScope.of(List.of(1L), null)).over()).isEqualTo("every region");
    }

    @Test
    @DisplayName("an empty window is rated 0 with five zero bands and 0 percent")
    void emptyWindow() {
        AskSnapshot.Spread s = spread(AskScope.ALL);

        assertThat(s.rated()).isZero();
        assertThat(s.bands()).containsExactly(0, 0, 0, 0, 0);
        assertThat(s.gameOnPct()).isZero();
        assertThat(s.regions()).isEqualTo(new AskSnapshot.Spread.Regions(0, null, null, null));
    }

    @Test
    @DisplayName("the canonical constructor reads every null list as empty, nights as none, warnings as none")
    void nullsReadAsEmpty() {
        AskSnapshot s = new AskSnapshot(null, null, DAY, null, null, null, false, null, null, null, null, null);

        assertThat(s.windows()).isEmpty();
        assertThat(s.hotTopics()).isEmpty();
        assertThat(s.comingUp()).isEmpty();
        assertThat(s.areas()).isEmpty();
        assertThat(s.laterWindows()).isEmpty();
        assertThat(s.locationAliases()).isEmpty();
        assertThat(s.nights()).isSameAs(AskSnapshot.Nights.NONE);
        assertThat(s.warnings()).isSameAs(AskSnapshot.Warnings.NONE);
    }

    @Test
    @DisplayName("the canonical constructor keeps supplied lists as immutable copies")
    void suppliedListsAreCopied() {
        List<AskSnapshot.Area> areas = new ArrayList<>(List.of(new AskSnapshot.Area("Wall", null, null)));
        AskSnapshot s = new AskSnapshot(null, null, DAY, List.of(), List.of(), List.of(), false, null, areas,
                Map.of(1L, List.of("x")), List.of(), null);
        areas.clear();

        assertThat(s.areas()).hasSize(1);
        assertThat(s.locationAliases()).isEqualTo(Map.of(1L, List.of("x")));
    }

    @Test
    @DisplayName("a spread built with null bands and null pockets reads both as empty lists")
    void spreadNullListsReadAsEmpty() {
        AskSnapshot.Spread s = new AskSnapshot.Spread("x", 0, null, 0, 0, 0, 0, 0, null, null, null,
                new AskSnapshot.Spread.Regions(0, null, null, null), null, null);

        assertThat(s.bands()).isEmpty();
        assertThat(s.pockets()).isEmpty();
    }

    @Test
    @DisplayName("a spread built with lists keeps them as copies")
    void spreadListsKept() {
        List<Integer> bands = new ArrayList<>(List.of(1, 2, 3, 4, 5));
        AskSnapshot.Spread s = new AskSnapshot.Spread("x", 15, bands, 9, 60, 5, 6, 3, null, null, null,
                new AskSnapshot.Spread.Regions(1, null, null, null),
                List.of(new AskSnapshot.Spread.Pocket("A", 1, 4.0)), null);
        bands.clear();

        assertThat(s.bands()).containsExactly(1, 2, 3, 4, 5);
        assertThat(s.pockets()).containsExactly(new AskSnapshot.Spread.Pocket("A", 1, 4.0));
    }
}
