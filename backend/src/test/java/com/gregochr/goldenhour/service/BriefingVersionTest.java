package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.PlanRenderedEvent;
import com.gregochr.goldenhour.model.Verdict;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * The briefing version (reach-scoped-card-plan R2 step 5): stable for the same ratings and dispositions, different
 * as soon as any input the reach computation reads changes, and blind to what it does not read.
 */
class BriefingVersionTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 10, 1);
    private static final BriefingSlot.WeatherConditions WEATHER = new BriefingSlot.WeatherConditions(
            10, BigDecimal.ZERO, 20000, 60, 12.0, 10.0, 1, BigDecimal.ONE, 0, 0);

    private static BriefingSlot slot(Integer rating, boolean forced, boolean triaged) {
        BriefingSlot bare = new BriefingSlot(7L, "Bamburgh", LocalDateTime.of(2026, 10, 1, 6, 30), Verdict.GO,
                WEATHER, BriefingSlot.TideInfo.NONE, List.of());
        BriefingSlot rated = rating == null ? bare : bare.withClaudeScores(rating, rating, 70, 60, "why", "Fiery");
        return rated.withReachStamps(forced, triaged);
    }

    private static List<BriefingDay> days(BriefingSlot slot, String gloss, String regionName) {
        BriefingRegion region = new BriefingRegion(regionName, Verdict.GO, "summary", List.of(), List.of(slot),
                12.0, 10.0, 1.0, 1, gloss, null, DisplayVerdict.WORTH_IT, 1);
        return List.of(new BriefingDay(TODAY, List.of(
                new BriefingEventSummary(TargetType.SUNRISE, List.of(region), List.of()))));
    }

    private static String version(BriefingSlot slot) {
        return BriefingVersion.of(days(slot, "Fiery", "Northumberland"), null, TODAY);
    }

    @Test
    @DisplayName("the same ratings give the same short hex version, every time")
    void stable() {
        String first = version(slot(4, false, false));

        assertThat(first).hasSize(16).matches("[0-9a-f]{16}");
        assertThat(version(slot(4, false, false))).isEqualTo(first);
    }

    @Test
    @DisplayName("a rating, a forced mark, a triaged mark or the UK date each change it")
    void everyInputMovesIt() {
        String base = version(slot(4, false, false));

        assertThat(version(slot(3, false, false))).isNotEqualTo(base);
        assertThat(version(slot(null, false, false))).isNotEqualTo(base);
        assertThat(version(slot(4, true, false))).isNotEqualTo(base);
        assertThat(version(slot(4, false, true))).isNotEqualTo(base);
        assertThat(BriefingVersion.of(days(slot(4, false, false), "Fiery", "Northumberland"), null, TODAY.plusDays(1)))
                .isNotEqualTo(base);
        assertThat(BriefingVersion.of(days(slot(4, false, false), "Changed", "Northumberland"), null, TODAY))
                .isNotEqualTo(base);
        assertThat(BriefingVersion.of(days(slot(4, false, false), "Fiery", "Elsewhere"), null, TODAY))
                .isNotEqualTo(base);
    }

    @Test
    @DisplayName("a rating of nothing is not the string 'null', and a neighbour mark moves it")
    void nullIsNotATextAndTheNeighbourMarkCounts() {
        BriefingSlot marked = slot(4, false, false).withNeighbourOutlier(Boolean.TRUE);

        assertThat(version(marked)).isNotEqualTo(version(slot(4, false, false)));
        assertThat(BriefingVersion.of(days(slot(4, false, false), null, "Northumberland"), null, TODAY))
                .isNotEqualTo(BriefingVersion.of(days(slot(4, false, false), "null", "Northumberland"), null, TODAY));
    }

    private static String versionWithDisposition(EvaluationViewService.LatestDisposition disposition) {
        return version(slot(null, false, false).withDisposition(disposition));
    }

    private static String versionOfBlanked(CoverageReason reason, Boolean fog) {
        return versionOfBlanked(reason, fog, null);
    }

    private static String versionOfBlanked(CoverageReason reason, Boolean fog,
            com.gregochr.goldenhour.model.SkyCondition sky) {
        BriefingRegion blanked = new BriefingRegion("Northumberland", Verdict.GO, "summary", List.of(), List.of(),
                12.0, 10.0, 1.0, 1, null, null, DisplayVerdict.AWAITING, 0, "label", null, null, null, null, null,
                null, reason, null, fog, sky);
        return BriefingVersion.of(List.of(new BriefingDay(TODAY, List.of(
                new BriefingEventSummary(TargetType.SUNRISE, List.of(blanked), List.of())))), null, TODAY);
    }

    @Test
    @DisplayName("a slot's disposition (category, cycle ended, low visibility) moves it: the drive tiers fold them")
    void slotDispositionMovesIt() {
        EvaluationViewService.LatestDisposition stability =
                new EvaluationViewService.LatestDisposition(DispositionCategory.SKIPPED_STABILITY, false, false);
        String base = versionWithDisposition(stability);

        assertThat(versionWithDisposition(stability)).as("identical inputs").isEqualTo(base);
        assertThat(versionWithDisposition(null)).as("none vs a record").isNotEqualTo(base);
        assertThat(versionWithDisposition(new EvaluationViewService.LatestDisposition(
                DispositionCategory.EVALUATED, false, false))).as("category").isNotEqualTo(base);
        assertThat(versionWithDisposition(new EvaluationViewService.LatestDisposition(
                DispositionCategory.SKIPPED_STABILITY, true, false))).as("cycle ended").isNotEqualTo(base);
        assertThat(versionWithDisposition(new EvaluationViewService.LatestDisposition(
                DispositionCategory.SKIPPED_STABILITY, false, true))).as("low visibility").isNotEqualTo(base);
    }

    @Test
    @DisplayName("a blanked region's coverage reason and fog each move it")
    void blankedReasonAndFogMoveIt() {
        String base = versionOfBlanked(CoverageReason.STOOD_DOWN, null);

        assertThat(versionOfBlanked(CoverageReason.STOOD_DOWN, null)).as("identical inputs").isEqualTo(base);
        assertThat(versionOfBlanked(CoverageReason.NOT_ATTEMPTED, null)).as("reason").isNotEqualTo(base);
        assertThat(versionOfBlanked(null, null)).as("no reason").isNotEqualTo(base);
        assertThat(versionOfBlanked(CoverageReason.STOOD_DOWN, Boolean.TRUE)).as("fog").isNotEqualTo(base);
    }

    @Test
    @DisplayName("rest-line: a blanked region's sky, and a slot's derived sky, each move it")
    void skyMovesIt() {
        String base = versionOfBlanked(CoverageReason.STOOD_DOWN, null, null);

        assertThat(versionOfBlanked(CoverageReason.STOOD_DOWN, null, com.gregochr.goldenhour.model.SkyCondition.RAIN))
                .as("region sky").isNotEqualTo(base);
        BriefingSlot.WeatherConditions rainy = new BriefingSlot.WeatherConditions(
                10, BigDecimal.ZERO, 20000, 60, 12.0, 10.0, 61, BigDecimal.ONE, 0, 0);
        BriefingSlot rainySlot = new BriefingSlot(7L, "Bamburgh", LocalDateTime.of(2026, 10, 1, 6, 30), Verdict.GO,
                rainy, BriefingSlot.TideInfo.NONE, List.of()).withReachStamps(false, false);
        assertThat(version(rainySlot)).as("slot sky").isNotEqualTo(version(slot(null, false, false)));
    }

    @Test
    @DisplayName("changeable: a blanked region's changeable flag moves it")
    void changeableMovesIt() {
        BriefingRegion plain = new BriefingRegion("Northumberland", Verdict.GO, "summary", List.of(), List.of(),
                12.0, 10.0, 1.0, 1, null, null, DisplayVerdict.AWAITING, 0, "label", null, null, null, null, null,
                null, CoverageReason.NOT_ATTEMPTED, null, null, null, null, null, null);
        BriefingRegion undecided = new BriefingRegion("Northumberland", Verdict.GO, "summary", List.of(), List.of(),
                12.0, 10.0, 1.0, 1, null, null, DisplayVerdict.AWAITING, 0, "label", null, null, null, null, null,
                null, CoverageReason.NOT_ATTEMPTED, null, null, null, Boolean.TRUE, null, null);

        assertThat(BriefingVersion.of(List.of(new BriefingDay(TODAY, List.of(
                new BriefingEventSummary(TargetType.SUNRISE, List.of(undecided), List.of())))), null, TODAY))
                .isNotEqualTo(BriefingVersion.of(List.of(new BriefingDay(TODAY, List.of(
                        new BriefingEventSummary(TargetType.SUNRISE, List.of(plain), List.of())))), null, TODAY));
    }

    @Test
    @DisplayName("prose and weather figures the reach computation never reads do not move it")
    void unreadFieldsDoNotMoveIt() {
        BriefingSlot withProse = slot(4, false, false).withFlags(List.of("Clear"));

        assertThat(version(withProse)).isEqualTo(version(slot(4, false, false)));
    }

    @Test
    @DisplayName("the rendered events are an input: the same ratings under another render horizon differ")
    void renderedEventsMoveIt() {
        List<BriefingDay> days = days(slot(4, false, false), "Fiery", "Northumberland");
        PlanRenderedEvent sunrise = new PlanRenderedEvent(TODAY, TargetType.SUNRISE);
        PlanRenderedEvent sunset = new PlanRenderedEvent(TODAY, TargetType.SUNSET);

        String one = BriefingVersion.of(days, List.of(sunrise), TODAY);

        assertThat(BriefingVersion.of(days, List.of(sunrise), TODAY)).isEqualTo(one);
        assertThat(BriefingVersion.of(days, List.of(sunset), TODAY)).isNotEqualTo(one);
        assertThat(BriefingVersion.of(days, List.of(sunrise, sunset), TODAY)).isNotEqualTo(one);
        assertThat(BriefingVersion.of(days, null, TODAY)).isNotEqualTo(one);
    }

    @Test
    @DisplayName("an algorithm the platform lacks is an IllegalStateException naming it, not a checked exception")
    void unknownAlgorithmFailsLoudly() {
        assertThatThrownBy(() -> BriefingVersion.digest("NOT-A-DIGEST"))
                .isInstanceOf(IllegalStateException.class)
                .hasMessageContaining("NOT-A-DIGEST");
        assertThat(BriefingVersion.digest("SHA-256").getAlgorithm()).isEqualTo("SHA-256");
    }

    @Test
    @DisplayName("the assembler stamps it on the response, and every wither carries it through")
    void withBriefingVersionSurvivesTheWithers() {
        DailyBriefingResponse base = new DailyBriefingResponse(LocalDateTime.of(2026, 10, 1, 0, 0), "h",
                days(slot(4, false, false), "Fiery", "Northumberland"), null, null, false,
                List.of(), List.of(), null, null, null, null, null).withBriefingVersion("v-1");

        assertThat(base.briefingVersion()).isEqualTo("v-1");
        assertThat(base.withDays(base.days()).briefingVersion()).isEqualTo("v-1");
        assertThat(base.withBigSeas(List.of()).briefingVersion()).isEqualTo("v-1");
        assertThat(base.withBriefingVersion(null).briefingVersion()).isNull();
    }
}
