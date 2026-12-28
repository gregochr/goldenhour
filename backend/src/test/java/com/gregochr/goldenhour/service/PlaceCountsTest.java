package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.Verdict;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Tests for {@link PlaceCounts}: the cases the rollup, projector, reach and Lite tests do not reach.
 */
class PlaceCountsTest {

    private static final LocalDate DATE = LocalDate.of(2027, 3, 14);

    private static BriefingSlot slot(String name) {
        return new BriefingSlot(name, LocalDateTime.of(2027, 3, 14, 6, 20), Verdict.GO, null,
                BriefingSlot.TideInfo.NONE, List.of());
    }

    private static BriefingRatingStats.Stats stats(Integer... ratings) {
        return BriefingRatingStats.compute(
                java.util.Arrays.stream(ratings).map(r -> new BriefingRatingStats.Entry("p", r)).toList(),
                "Region", DATE, TargetType.SUNRISE);
    }

    @Test
    @DisplayName("a rating outside 1 to 5 is a place that could be rated, never a worth-it one")
    void outOfRangeRatingIsNotWorthIt() {
        PlaceCounts counts = PlaceCounts.of(List.of(slot("a"), slot("b")), stats(4, 9));

        assertThat(counts).isEqualTo(new PlaceCounts(1, 2));
    }

    @Test
    @DisplayName("no region means no figures")
    void noRegionHasNoCounts() {
        assertThat(PlaceCounts.besideWord(null, DisplayVerdict.AWAITING)).isEqualTo(PlaceCounts.NONE);
    }
}
