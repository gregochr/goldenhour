package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.service.BriefingVerdictEvaluator.TideContext;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Exact-value tests for {@link BriefingVerdictText}: tide highlights, the combined tide label and
 * the region summary line, one case per branch.
 */
class BriefingVerdictTextTest {

    private static final LocalDateTime WHEN = LocalDateTime.of(2026, 3, 25, 5, 47);

    private static BriefingSlot slot(Verdict verdict, BriefingSlot.TideInfo tide) {
        return new BriefingSlot("Spot", WHEN, verdict,
                new BriefingSlot.WeatherConditions(20, BigDecimal.ZERO, 15000, 70,
                        8.0, null, null, BigDecimal.ONE, 0, 0),
                tide, List.of());
    }

    private static BriefingSlot tideSlot(boolean p95, boolean spring, LunarTideType lunar) {
        return slot(Verdict.GO, new BriefingSlot.TideInfo("HIGH", true, null, null, p95, spring,
                lunar, null, false));
    }

    private static BriefingSlot inland(Verdict verdict) {
        return slot(verdict, BriefingSlot.TideInfo.NONE);
    }

    private static List<BriefingSlot> slots(Verdict verdict, int count) {
        List<BriefingSlot> out = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            out.add(inland(verdict));
        }
        return out;
    }

    private static TideContext ctx(boolean p95, boolean spring, LunarTideType lunar) {
        return new TideContext("HIGH", false, p95, spring, lunar, false);
    }

    @Test
    @DisplayName("combinedTideLabel: king tide with p95 is 'King Tide, Extra Extra High'")
    void labelKingAndP95() {
        assertThat(BriefingVerdictText.combinedTideLabel(ctx(true, false, LunarTideType.KING_TIDE)))
                .isEqualTo("King Tide, Extra Extra High");
    }

    @Test
    @DisplayName("combinedTideLabel: spring tide with spring threshold is 'Spring Tide, Extra High'")
    void labelSpringAndSpringThreshold() {
        assertThat(BriefingVerdictText.combinedTideLabel(ctx(false, true, LunarTideType.SPRING_TIDE)))
                .isEqualTo("Spring Tide, Extra High");
    }

    @Test
    @DisplayName("combinedTideLabel: p95 wins over the spring threshold when both are set")
    void labelP95BeatsSpringThreshold() {
        assertThat(BriefingVerdictText.combinedTideLabel(ctx(true, true, null)))
                .isEqualTo("Extra Extra High");
    }

    @Test
    @DisplayName("combinedTideLabel: lunar king alone is 'King Tide'")
    void labelKingAlone() {
        assertThat(BriefingVerdictText.combinedTideLabel(ctx(false, false, LunarTideType.KING_TIDE)))
                .isEqualTo("King Tide");
    }

    @Test
    @DisplayName("combinedTideLabel: lunar spring alone is 'Spring Tide'")
    void labelSpringAlone() {
        assertThat(BriefingVerdictText.combinedTideLabel(ctx(false, false, LunarTideType.SPRING_TIDE)))
                .isEqualTo("Spring Tide");
    }

    @Test
    @DisplayName("combinedTideLabel: spring threshold alone is 'Extra High'")
    void labelSpringThresholdAlone() {
        assertThat(BriefingVerdictText.combinedTideLabel(ctx(false, true, null)))
                .isEqualTo("Extra High");
    }

    @Test
    @DisplayName("combinedTideLabel: a lunar type that is neither king nor spring, nothing else, is null")
    void labelNothingNotable() {
        assertThat(BriefingVerdictText.combinedTideLabel(ctx(false, false, LunarTideType.REGULAR_TIDE)))
                .isNull();
        assertThat(BriefingVerdictText.combinedTideLabel(ctx(false, false, null))).isNull();
    }

    @Test
    @DisplayName("buildTideHighlights: no slots gives an empty list")
    void highlightsNoSlots() {
        assertThat(BriefingVerdictText.buildTideHighlights(List.of())).isEmpty();
    }

    @Test
    @DisplayName("buildTideHighlights: slots with nothing notable give an empty list")
    void highlightsNothingNotable() {
        assertThat(BriefingVerdictText.buildTideHighlights(
                List.of(inland(Verdict.GO), tideSlot(false, false, null)))).isEmpty();
    }

    @Test
    @DisplayName("buildTideHighlights: one slot reads 'spot' singular")
    void highlightsSingular() {
        assertThat(BriefingVerdictText.buildTideHighlights(
                List.of(tideSlot(false, false, LunarTideType.KING_TIDE))))
                .containsExactly("King Tide at 1 coastal spot");
    }

    @Test
    @DisplayName("buildTideHighlights: groups by label, plural counts, first-seen order")
    void highlightsGroupedInFirstSeenOrder() {
        List<BriefingSlot> in = List.of(
                tideSlot(false, true, null),
                tideSlot(false, false, LunarTideType.KING_TIDE),
                tideSlot(false, true, null),
                inland(Verdict.GO));
        assertThat(BriefingVerdictText.buildTideHighlights(in)).containsExactly(
                "Extra High at 2 coastal spots", "King Tide at 1 coastal spot");
    }

    @Test
    @DisplayName("buildTideHighlights: a null tideAligned is treated as not aligned and does not matter")
    void highlightsNullTideAligned() {
        BriefingSlot s = slot(Verdict.GO, new BriefingSlot.TideInfo("HIGH", null, null, null,
                true, false, null, null, null, null, null, null, null, null, null, null, null, null, null));
        assertThat(BriefingVerdictText.buildTideHighlights(List.of(s)))
                .containsExactly("Extra Extra High at 1 coastal spot");
    }

    @Test
    @DisplayName("conditionText: GO with one location is singular")
    void conditionGoSingular() {
        assertThat(BriefingVerdictText.conditionText(Verdict.GO, slots(Verdict.GO, 1)))
                .isEqualTo("Go at 1 of 1 location");
    }

    @Test
    @DisplayName("conditionText: GO counts only GO slots and pluralises the total")
    void conditionGoPlural() {
        List<BriefingSlot> in = new ArrayList<>(slots(Verdict.GO, 2));
        in.addAll(slots(Verdict.MARGINAL, 1));
        assertThat(BriefingVerdictText.conditionText(Verdict.GO, in))
                .isEqualTo("Go at 2 of 3 locations");
    }

    @Test
    @DisplayName("conditionText: STANDDOWN where every slot is stood down says heavy cloud and rain")
    void conditionStanddownAll() {
        assertThat(BriefingVerdictText.conditionText(Verdict.STANDDOWN, slots(Verdict.STANDDOWN, 3)))
                .isEqualTo("Heavy cloud and rain across all 3 locations");
    }

    @Test
    @DisplayName("conditionText: STANDDOWN with one slot, all stood down, is singular")
    void conditionStanddownAllSingular() {
        assertThat(BriefingVerdictText.conditionText(Verdict.STANDDOWN, slots(Verdict.STANDDOWN, 1)))
                .isEqualTo("Heavy cloud and rain across all 1 location");
    }

    @Test
    @DisplayName("conditionText: STANDDOWN with some slots viable says poor conditions at N of M")
    void conditionStanddownSome() {
        List<BriefingSlot> in = new ArrayList<>(slots(Verdict.STANDDOWN, 2));
        in.addAll(slots(Verdict.MARGINAL, 1));
        assertThat(BriefingVerdictText.conditionText(Verdict.STANDDOWN, in))
                .isEqualTo("Poor conditions at 2 of 3 locations");
    }

    @Test
    @DisplayName("conditionText: STANDDOWN with no slots at all counts as all stood down")
    void conditionStanddownEmpty() {
        assertThat(BriefingVerdictText.conditionText(Verdict.STANDDOWN, List.of()))
                .isEqualTo("Heavy cloud and rain across all 0 locations");
    }

    @Test
    @DisplayName("conditionText: MARGINAL is 'Mixed conditions', singular and plural")
    void conditionMarginal() {
        assertThat(BriefingVerdictText.conditionText(Verdict.MARGINAL, slots(Verdict.MARGINAL, 1)))
                .isEqualTo("Mixed conditions across 1 location");
        assertThat(BriefingVerdictText.conditionText(Verdict.MARGINAL, slots(Verdict.MARGINAL, 4)))
                .isEqualTo("Mixed conditions across 4 locations");
    }

    @Test
    @DisplayName("buildRegionSummary: no highlights returns the condition text alone")
    void summaryWithoutHighlights() {
        assertThat(BriefingVerdictText.buildRegionSummary(Verdict.GO, slots(Verdict.GO, 2), List.of()))
                .isEqualTo("Go at 2 of 2 locations");
    }

    @Test
    @DisplayName("buildRegionSummary: highlights are joined with commas and lower-cased")
    void summaryWithHighlights() {
        assertThat(BriefingVerdictText.buildRegionSummary(Verdict.MARGINAL, slots(Verdict.MARGINAL, 2),
                List.of("King Tide at 3 coastal spots", "Extra High at 1 coastal spot")))
                .isEqualTo("Mixed conditions across 2 locations, king tide at 3 coastal spots, "
                        + "extra high at 1 coastal spot");
    }
}
