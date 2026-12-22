package com.gregochr.goldenhour.model;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;

/**
 * The "Early promise" rule of {@link BriefingRegion#earlyPromise}: a forced, thin, not-yet-fully-rated Worth it.
 */
class BriefingRegionEarlyPromiseTest {

    /** Internal mapper (Jackson 2), the one the persisted briefing is read with. */
    private final ObjectMapper jackson2 = new ObjectMapper();

    /** HTTP mapper (Jackson 3). */
    private final JsonMapper jackson3 = JsonMapper.builder()
            // A slot with no weather writes no unwrapped keys, which Jackson 3 would otherwise refuse to read.
            .disable(DeserializationFeature.FAIL_ON_NULL_FOR_PRIMITIVES)
            .build();

    private static BriefingSlot slot(String name, Integer rating, boolean canopy) {
        return new BriefingSlot(1L, name, null, Verdict.GO, null, null, List.of(), rating, null, null, null, null,
                DisplayVerdict.WORTH_IT, null, canopy, null, null, null, false, false, null);
    }

    private static BriefingRegion region(DisplayVerdict verdict, Boolean sufficient, Boolean forced,
            List<BriefingSlot> slots) {
        int rated = (int) slots.stream().filter(s -> s.claudeRating() != null).count();
        return new BriefingRegion("North East", Verdict.GO, "s", List.of(), slots, null, null, null, null, null,
                null, verdict, rated, null, null, 4.7, 5, null, sufficient, forced, null, null, null, null);
    }

    private static List<BriefingSlot> oneRatedOneNot() {
        return List.of(slot("A", 5, false), slot("B", null, false));
    }

    @Test
    @DisplayName("forced, thin, Worth it with an unrated place is early promise")
    void forcedThinWorthItIsEarlyPromise() {
        BriefingRegion region = region(DisplayVerdict.WORTH_IT, false, true, oneRatedOneNot());

        assertThat(region.earlyPromise()).isTrue();
        assertThat(region.verdictEligible()).isTrue();
        assertThat(region.pickEligible()).isFalse();
    }

    @Test
    @DisplayName("a null sufficiency reads as not sufficient")
    void nullSufficiencyCounts() {
        assertThat(region(DisplayVerdict.WORTH_IT, null, true, oneRatedOneNot()).earlyPromise()).isTrue();
    }

    @Test
    @DisplayName("a sufficient sample is not early")
    void sufficientIsNotEarly() {
        assertThat(region(DisplayVerdict.WORTH_IT, true, true, oneRatedOneNot()).earlyPromise()).isNull();
    }

    @Test
    @DisplayName("an unforced region is not early")
    void unforcedIsNotEarly() {
        assertThat(region(DisplayVerdict.WORTH_IT, false, false, oneRatedOneNot()).earlyPromise()).isNull();
        assertThat(region(DisplayVerdict.WORTH_IT, false, null, oneRatedOneNot()).earlyPromise()).isNull();
    }

    @ParameterizedTest
    @EnumSource(value = DisplayVerdict.class, names = "WORTH_IT", mode = EnumSource.Mode.EXCLUDE)
    @DisplayName("only Worth it can be early")
    void otherWordsAreNotEarly(DisplayVerdict verdict) {
        assertThat(region(verdict, false, true, oneRatedOneNot()).earlyPromise()).isNull();
    }

    @Test
    @DisplayName("every voting place rated is not early, even with an unrated wood beside them")
    void fullyRatedIsNotEarly() {
        List<BriefingSlot> slots = List.of(slot("A", 5, false), slot("B", 4, false), slot("Wood", null, true));

        assertThat(region(DisplayVerdict.WORTH_IT, false, true, slots).earlyPromise()).isNull();
    }

    @Test
    @DisplayName("an all-wood region is judged over its woods")
    void allCanopyFallsBackToWoods() {
        List<BriefingSlot> slots = List.of(slot("Wood A", 5, true), slot("Wood B", null, true));

        assertThat(region(DisplayVerdict.WORTH_IT, false, true, slots).earlyPromise()).isTrue();
    }

    @Test
    @DisplayName("a region with no places (blanked) is not early")
    void noPlacesIsNotEarly() {
        assertThat(region(DisplayVerdict.WORTH_IT, false, true, List.of()).earlyPromise()).isNull();
    }

    @Test
    @DisplayName("a gated region with every place rated before gating is not early")
    void gatedFullyRatedIsNotEarly() {
        BriefingRegion full = region(DisplayVerdict.WORTH_IT, false, true,
                List.of(slot("A", 5, false), slot("B", 4, false)));
        List<BriefingSlot> shaped = new ArrayList<>(List.of(full.slots().get(0)));
        shaped.add(full.slots().get(1).forGated());

        assertThat(full.withSlots(shaped).earlyPromise()).isNull();
    }

    @Test
    @DisplayName("a gated region with fewer ratings than voting places is still early")
    void gatedThinIsStillEarly() {
        BriefingRegion thin = region(DisplayVerdict.WORTH_IT, false, true, oneRatedOneNot());
        BriefingRegion gated = thin.withSlots(thin.slots().stream().map(BriefingSlot::forGated).toList());

        assertThat(gated.earlyPromise()).isTrue();
    }

    @Test
    @DisplayName("a place the weather stood down is not left to rate")
    void triagedUnratedDoesNotCount() {
        List<BriefingSlot> slots = List.of(slot("A", 5, false), slot("B", null, false).withReachStamps(false, true));
        BriefingRegion region = region(DisplayVerdict.WORTH_IT, false, true, slots);

        assertThat(region.earlyPromise()).isNull();
        assertThat(region.withSlots(region.slots().stream().map(BriefingSlot::forGated).toList()).earlyPromise())
                .isNull();
    }

    @Test
    @DisplayName("one place still to rate beside a stood-down one is early, gated or not")
    void unratedBesideTriagedStillCounts() {
        List<BriefingSlot> slots = List.of(slot("A", 5, false), slot("B", null, false).withReachStamps(false, true),
                slot("C", null, false));
        BriefingRegion region = region(DisplayVerdict.WORTH_IT, false, true, slots);

        assertThat(region.earlyPromise()).isTrue();
        assertThat(region.withSlots(region.slots().stream().map(BriefingSlot::forGated).toList()).earlyPromise())
                .isTrue();
    }

    @Test
    @DisplayName("both mappers write true only when it applies, and read it back")
    void wireFormatAndRoundTrip() throws Exception {
        BriefingRegion early = region(DisplayVerdict.WORTH_IT, false, true, oneRatedOneNot());
        BriefingRegion not = region(DisplayVerdict.WORTH_IT, true, false, oneRatedOneNot());

        String json2 = jackson2.writeValueAsString(early);
        String json3 = jackson3.writeValueAsString(early);

        assertThat(json2).contains("\"earlyPromise\":true");
        assertThat(json3).contains("\"earlyPromise\":true");
        assertThat(jackson2.writeValueAsString(not)).doesNotContain("earlyPromise");
        assertThat(jackson3.writeValueAsString(not)).doesNotContain("earlyPromise");
        // The unwrapped weather and tide of a slot come back non-null, so compare what the property depends on.
        BriefingRegion back2 = jackson2.readValue(json2, BriefingRegion.class);
        BriefingRegion back3 = jackson3.readValue(json3, BriefingRegion.class);
        assertThat(back2.slots()).extracting(BriefingSlot::claudeRating).containsExactly(5, null);
        assertThat(back3.slots()).extracting(BriefingSlot::claudeRating).containsExactly(5, null);
        assertThat(back2.earlyPromise()).isTrue();
        assertThat(back3.earlyPromise()).isTrue();
        // A cached payload that says true while the rule no longer holds reads back without it.
        BriefingRegion stale = jackson2.readValue(
                jackson2.writeValueAsString(not).replaceFirst("\\{", "{\"earlyPromise\":true,"),
                BriefingRegion.class);
        assertThat(stale.earlyPromise()).isNull();
    }
}
