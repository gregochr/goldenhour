package com.gregochr.goldenhour.model;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.service.EvaluationViewService.LatestDisposition;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The fields the unscored-reason card adds (docs/engineering/unscored-reason-card-plan.md C1): the serve-time
 * {@code BriefingSlot.disposition} stamp (never on the wire), {@code BriefingRegion.fog} and
 * {@code BriefingWindow.coverageReason}/{@code fog} (NON_NULL), and that every wither carries them.
 */
class UnscoredReasonFieldsTest {

    private static final LocalDateTime AT = LocalDateTime.of(2026, 11, 28, 7, 0);
    private static final LatestDisposition STAMP =
            new LatestDisposition(DispositionCategory.SKIPPED_TRIAGED, false, true);

    private final ObjectMapper mapper = new ObjectMapper().findAndRegisterModules();

    private static BriefingSlot slot() {
        return new BriefingSlot("Durham", AT, Verdict.GO, null, BriefingSlot.TideInfo.NONE, List.of());
    }

    private static BriefingRegion blankedRegion(Boolean fog) {
        return blankedRegion(fog, null);
    }

    private static BriefingRegion blankedRegion(Boolean fog, SkyCondition sky) {
        return new BriefingRegion("North East", Verdict.GO, "s", List.of(), List.of(), 10.0, 9.0, 3.0, 1, null, null,
                DisplayVerdict.STAND_DOWN, 0, "Fog forecast", null, null, null, null, null, null,
                CoverageReason.STOOD_DOWN, null, fog, sky);
    }

    private static BriefingWindow window() {
        return new BriefingWindow(AT, DisplayVerdict.STAND_DOWN, null, null, null, List.of(), null);
    }

    @Test
    @DisplayName("a slot stamped with a disposition carries it through every wither and never serialises it")
    void slotDispositionIsAStampAndNeverOnTheWire() throws Exception {
        BriefingSlot stamped = slot().withDisposition(STAMP);

        assertThat(slot().disposition()).isNull();
        assertThat(stamped.disposition()).isEqualTo(STAMP);
        assertThat(stamped.withTide(null).disposition()).isEqualTo(STAMP);
        assertThat(stamped.withEclipse(null).disposition()).isEqualTo(STAMP);
        assertThat(stamped.withFlags(List.of("x")).disposition()).isEqualTo(STAMP);
        assertThat(stamped.withReachStamps(true, true).disposition()).isEqualTo(STAMP);
        assertThat(stamped.withNeighbourOutlier(Boolean.TRUE).disposition()).isEqualTo(STAMP);
        assertThat(stamped.withClaudeScores(4, 70, 60, "why").disposition()).isEqualTo(STAMP);
        assertThat(stamped.withDisposition(null).disposition()).isNull();
        assertThat(mapper.readTree(mapper.writeValueAsString(stamped)).has("disposition")).isFalse();
    }

    @Test
    @DisplayName("the 20-component slot form defaults the disposition stamp to null")
    void twentyComponentFormDefaultsTheStamp() {
        BriefingSlot twenty = new BriefingSlot(1L, "Durham", AT, Verdict.GO, null, BriefingSlot.TideInfo.NONE,
                List.of(), null, null, null, null, null, DisplayVerdict.UNRATED, null, false, null, null, null,
                true, true);

        assertThat(twenty.forced()).isTrue();
        assertThat(twenty.triaged()).isTrue();
        assertThat(twenty.disposition()).isNull();
    }

    @Test
    @DisplayName("a region's fog is served true and omitted when null, and every wither carries it")
    void regionFogIsNonNullAndCarried() throws Exception {
        BriefingRegion fog = blankedRegion(Boolean.TRUE);

        assertThat(mapper.readTree(mapper.writeValueAsString(fog)).get("fog").asBoolean()).isTrue();
        assertThat(mapper.readTree(mapper.writeValueAsString(blankedRegion(null))).has("fog")).isFalse();
        assertThat(fog.withMeanRating(3.0).fog()).isTrue();
        assertThat(fog.withBestRating(4).fog()).isTrue();
        assertThat(fog.withConfidence(Confidence.LOW).fog()).isTrue();
        assertThat(fog.withGloss("h", "d").fog()).isTrue();
        assertThat(fog.withSlots(List.of()).fog()).isTrue();
        assertThat(fog.withPicksBestRating(3).fog()).isTrue();
        assertThat(fog.withSampleSufficient(true).fog()).isTrue();
        assertThat(fog.withForcedSample(true).fog()).isTrue();
        assertThat(fog.withMeanRatingDelta(0.5).fog()).isTrue();
    }

    @Test
    @DisplayName("a region's sky is served by name and omitted when null, and every wither carries it")
    void regionSkyIsNonNullAndCarried() throws Exception {
        BriefingRegion rainy = blankedRegion(null, SkyCondition.RAIN);

        assertThat(mapper.readTree(mapper.writeValueAsString(rainy)).get("sky").asText()).isEqualTo("RAIN");
        assertThat(mapper.readTree(mapper.writeValueAsString(blankedRegion(null))).has("sky")).isFalse();
        assertThat(rainy.withMeanRating(3.0).sky()).isEqualTo(SkyCondition.RAIN);
        assertThat(rainy.withBestRating(4).sky()).isEqualTo(SkyCondition.RAIN);
        assertThat(rainy.withConfidence(Confidence.LOW).sky()).isEqualTo(SkyCondition.RAIN);
        assertThat(rainy.withGloss("h", "d").sky()).isEqualTo(SkyCondition.RAIN);
        assertThat(rainy.withSlots(List.of()).sky()).isEqualTo(SkyCondition.RAIN);
        assertThat(rainy.withPicksBestRating(3).sky()).isEqualTo(SkyCondition.RAIN);
        assertThat(rainy.withSampleSufficient(true).sky()).isEqualTo(SkyCondition.RAIN);
        assertThat(rainy.withForcedSample(true).sky()).isEqualTo(SkyCondition.RAIN);
        assertThat(rainy.withMeanRatingDelta(0.5).sky()).isEqualTo(SkyCondition.RAIN);
    }

    @Test
    @DisplayName("the 23-component region form defaults sky to null and keeps fog")
    void twentyThreeComponentRegionFormDefaultsSky() {
        BriefingRegion twentyThree = new BriefingRegion("North East", Verdict.GO, "s", List.of(), List.of(), 10.0, 9.0,
                3.0, 1, null, null, DisplayVerdict.STAND_DOWN, 0, null, null, null, null, null, null, null,
                CoverageReason.STOOD_DOWN, 3, Boolean.TRUE);

        assertThat(twentyThree.sky()).isNull();
        assertThat(twentyThree.fog()).isTrue();
    }

    @Test
    @DisplayName("a region's changeable flag is served and omitted when null, and every wither carries it")
    void regionChangeableIsNonNullAndCarried() throws Exception {
        BriefingRegion undecided = new BriefingRegion("North East", Verdict.GO, "s", List.of(), List.of(), 10.0, 9.0,
                3.0, 1, null, null, DisplayVerdict.AWAITING, 0, "Undecided, not rated yet", null, null, null, null,
                null, null, CoverageReason.NOT_ATTEMPTED, null, null, null, Boolean.TRUE, null, null);

        assertThat(mapper.readTree(mapper.writeValueAsString(undecided)).get("changeable").asBoolean()).isTrue();
        assertThat(mapper.readTree(mapper.writeValueAsString(blankedRegion(null))).has("changeable")).isFalse();
        assertThat(undecided.withMeanRating(3.0).changeable()).isTrue();
        assertThat(undecided.withBestRating(4).changeable()).isTrue();
        assertThat(undecided.withConfidence(Confidence.LOW).changeable()).isTrue();
        assertThat(undecided.withGloss("h", "d").changeable()).isTrue();
        assertThat(undecided.withSlots(List.of()).changeable()).isTrue();
        assertThat(undecided.withPicksBestRating(3).changeable()).isTrue();
        assertThat(undecided.withSampleSufficient(true).changeable()).isTrue();
        assertThat(undecided.withForcedSample(true).changeable()).isTrue();
        assertThat(undecided.withMeanRatingDelta(0.5).changeable()).isTrue();
    }

    @Test
    @DisplayName("the 24-component region form defaults changeable to null and keeps sky")
    void twentyFourComponentRegionFormDefaultsChangeable() {
        BriefingRegion twentyFour = new BriefingRegion("North East", Verdict.GO, "s", List.of(), List.of(), 10.0, 9.0,
                3.0, 1, null, null, DisplayVerdict.STAND_DOWN, 0, null, null, null, null, null, null, null,
                CoverageReason.STOOD_DOWN, 3, Boolean.TRUE, SkyCondition.RAIN);

        assertThat(twentyFour.changeable()).isNull();
        assertThat(twentyFour.sky()).isEqualTo(SkyCondition.RAIN);
    }

    @Test
    @DisplayName("a window's changeable flag is served by name, omitted when null, and carried by every wither")
    void windowChangeableIsNonNullAndCarried() throws Exception {
        BriefingWindow undecided = window().withCoverage(CoverageReason.NOT_ATTEMPTED, null, null, Boolean.TRUE);

        assertThat(mapper.readTree(mapper.writeValueAsString(undecided)).get("changeable").asBoolean()).isTrue();
        assertThat(mapper.readTree(mapper.writeValueAsString(window())).has("changeable")).isFalse();
        List<BriefingWindow> copies = List.of(undecided.withTide(null), undecided.withTideFacts(null),
                undecided.withBadges(List.of()), undecided.withBestRating(null), undecided.withPick(null),
                undecided.withWarnings(null, null));
        for (BriefingWindow copy : copies) {
            assertThat(copy.changeable()).isTrue();
        }
        BriefingWindow thirteen = new BriefingWindow(AT, DisplayVerdict.STAND_DOWN, null, null, null, List.of(), null,
                null, null, null, CoverageReason.STOOD_DOWN, Boolean.TRUE, SkyCondition.RAIN);
        assertThat(thirteen.changeable()).isNull();
        assertThat(thirteen.sky()).isEqualTo(SkyCondition.RAIN);
    }

    @Test
    @DisplayName("the 22-component region form defaults fog to null")
    void twentyTwoComponentRegionFormDefaultsFog() {
        BriefingRegion twentyTwo = new BriefingRegion("North East", Verdict.GO, "s", List.of(), List.of(), 10.0, 9.0,
                3.0, 1, null, null, DisplayVerdict.STAND_DOWN, 0, null, null, null, null, null, null, null,
                CoverageReason.STOOD_DOWN, 3);

        assertThat(twentyTwo.fog()).isNull();
        assertThat(twentyTwo.picksBestRating()).isEqualTo(3);
        assertThat(twentyTwo.coverageReason()).isEqualTo(CoverageReason.STOOD_DOWN);
    }

    @Test
    @DisplayName("a window's coverage reason and fog are served by name and omitted when null")
    void windowReasonIsNonNull() throws Exception {
        BriefingWindow reasoned = window().withCoverage(CoverageReason.NOT_ATTEMPTED, Boolean.TRUE, null, null);

        JsonNode tree = mapper.readTree(mapper.writeValueAsString(reasoned));
        assertThat(tree.get("coverageReason").asText()).isEqualTo("NOT_ATTEMPTED");
        assertThat(tree.get("fog").asBoolean()).isTrue();
        JsonNode bare = mapper.readTree(mapper.writeValueAsString(window()));
        assertThat(bare.has("coverageReason")).isFalse();
        assertThat(bare.has("fog")).isFalse();
    }

    @Test
    @DisplayName("a window's sky is served by name and omitted when null")
    void windowSkyIsNonNull() throws Exception {
        BriefingWindow rainy = window().withCoverage(CoverageReason.STOOD_DOWN, null, SkyCondition.RAIN, null);

        assertThat(mapper.readTree(mapper.writeValueAsString(rainy)).get("sky").asText()).isEqualTo("RAIN");
        assertThat(mapper.readTree(mapper.writeValueAsString(window())).has("sky")).isFalse();
    }

    @Test
    @DisplayName("every window wither carries the sky, and the 12-component form defaults it to null")
    void everyWindowWitherCarriesTheSky() {
        BriefingWindow rainy = window().withCoverage(CoverageReason.STOOD_DOWN, null, SkyCondition.RAIN, null);

        List<BriefingWindow> copies = List.of(rainy.withTide(null), rainy.withTideFacts(null),
                rainy.withBadges(List.of()), rainy.withBestRating(null), rainy.withPick(null),
                rainy.withWarnings(null, null));

        for (BriefingWindow copy : copies) {
            assertThat(copy.sky()).isEqualTo(SkyCondition.RAIN);
        }
        BriefingWindow twelve = new BriefingWindow(AT, DisplayVerdict.STAND_DOWN, null, null, null, List.of(), null,
                null, null, null, CoverageReason.STOOD_DOWN, Boolean.TRUE);
        assertThat(twelve.sky()).isNull();
        assertThat(twelve.fog()).isTrue();
    }

    @Test
    @DisplayName("every window wither carries the coverage reason and fog")
    void everyWindowWitherCarriesTheReason() {
        BriefingWindow reasoned = window().withCoverage(CoverageReason.NOT_ATTEMPTED, Boolean.TRUE, null, null);

        List<BriefingWindow> copies = List.of(reasoned.withTide(null), reasoned.withTideFacts(null),
                reasoned.withBadges(List.of()), reasoned.withBestRating(null), reasoned.withPick(null),
                reasoned.withWarnings(null, null));

        for (BriefingWindow copy : copies) {
            assertThat(copy.coverageReason()).isEqualTo(CoverageReason.NOT_ATTEMPTED);
            assertThat(copy.fog()).isTrue();
        }
        assertThat(window().coverageReason()).isNull();
    }
}
