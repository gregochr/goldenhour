package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskTools.NameMatch;
import com.gregochr.goldenhour.service.ask.AskTools.PlaceStatus;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/** Unit tests for {@link PlaceMatching}: place and area names against a query, and why a slot is or is not a pick. */
class PlaceMatchingTest {

    private static final List<String> ALIASES = List.of("The Old Heugh", "Heugh Bay", "Headland");

    private static List<String> words(String text) {
        return PlaceMatching.placeWords(text);
    }

    private static NameMatch match(String name, List<String> aliases, String query) {
        return PlaceMatching.matchPlace(name, aliases, words(query));
    }

    private static AskSnapshot.Slot slot(Integer rating, boolean canopy, boolean outlier) {
        return new AskSnapshot.Slot(1L, "Spot", rating, null, null, canopy, null, false, null, outlier, null, null,
                null, null, null);
    }

    private static AskSnapshot.Region region(boolean pickEligible, CoverageReason reason) {
        return new AskSnapshot.Region("Coast", null, 4.0, true, pickEligible, List.of(), reason);
    }

    private static AskSnapshot.Area area(String name, String... aliases) {
        return new AskSnapshot.Area(name, List.of(aliases), Set.of(1L));
    }

    @Test
    @DisplayName("a name match is exact only when the words are equal, and never names an alias")
    void nameMatches() {
        assertThat(match("Alnmouth Bay", List.of("Alnmouth"), "alnmouth bay"))
                .isEqualTo(new NameMatch(true, null));
        assertThat(match("Alnmouth Bay", List.of(), "alnmouth")).isEqualTo(new NameMatch(false, null));
        assertThat(match("Alnmouth Bay", List.of("Alnmouth"), "alnmouth"))
                .as("an alias equal to the query makes the match exact").isEqualTo(new NameMatch(true, null));
    }

    @Test
    @DisplayName("an alias equal to the query beats a shorter one that only contains it")
    void equalAliasBeatsShorterContaining() {
        assertThat(match("X", List.of("Heu", "Big Heugh", "Heugh Bay"), "heugh bay"))
                .isEqualTo(new NameMatch(true, "Heugh Bay"));
        assertThat(match("X", ALIASES, "heugh")).isEqualTo(new NameMatch(false, "Heugh Bay"));
        assertThat(match("X", List.of("Heugh  --  --  Bay", "A Heugh Bay"), "heugh bay"))
                .as("the equal alias is the longer text")
                .isEqualTo(new NameMatch(true, "Heugh  --  --  Bay"));
    }

    @Test
    @DisplayName("among equal aliases the shortest wins, then the alphabet, whatever order they arrive in")
    void aliasTieBreaks() {
        assertThat(match("X", List.of("St. Ives", "St Ives"), "st ives").matchedAlias()).isEqualTo("St Ives");
        assertThat(match("X", List.of("St Ives", "St. Ives"), "st ives").matchedAlias()).isEqualTo("St Ives");
        assertThat(match("X", List.of("Heugh Ness", "Heugh Bay"), "heugh").matchedAlias()).isEqualTo("Heugh Bay");
        assertThat(match("X", List.of("Heugh Bay", "Heugh Ness"), "heugh").matchedAlias()).isEqualTo("Heugh Bay");
    }

    @Test
    @DisplayName("no match: whole words only, and an empty query matches nothing")
    void noMatch() {
        assertThat(match("Bamburgh", ALIASES, "bamburg")).isNull();
        assertThat(match("Bamburgh", ALIASES, "old bay")).isNull();
        assertThat(match("Bamburgh", ALIASES, "")).isNull();
        assertThat(match("", List.of(""), "")).isNull();
        assertThat(PlaceMatching.containsRun(words("St Mary's Island"), words("marys island"))).isTrue();
    }

    @Test
    @DisplayName("each status is earned in order: unrated, canopy, below game on, outlier, thin sample, pick")
    void classify() {
        assertThat(PlaceMatching.classify(region(false, null), slot(null, true, true))).isEqualTo(PlaceStatus.UNRATED);
        assertThat(PlaceMatching.classify(region(false, null), slot(2, true, true))).isEqualTo(PlaceStatus.CANOPY);
        assertThat(PlaceMatching.classify(region(false, null), slot(2, false, true)))
                .isEqualTo(PlaceStatus.BELOW_GAME_ON);
        assertThat(PlaceMatching.classify(region(false, null), slot(4, false, true)))
                .isEqualTo(PlaceStatus.NEIGHBOUR_OUTLIER);
        assertThat(PlaceMatching.classify(region(false, null), slot(4, false, false)))
                .isEqualTo(PlaceStatus.THIN_SAMPLE);
        assertThat(PlaceMatching.classify(region(true, null), slot(4, false, false))).isEqualTo(PlaceStatus.PICK);
    }

    @Test
    @DisplayName("each status has its own sentence, and an unrated region says why")
    void statusReasons() {
        assertThat(PlaceMatching.statusReason(PlaceStatus.UNRATED, region(true, null)))
                .isEqualTo("Not rated for this window.");
        assertThat(PlaceMatching.statusReason(PlaceStatus.UNRATED, region(true, CoverageReason.STOOD_DOWN)))
                .isEqualTo("Not rated for this window. Its region was ruled out by the weather.");
        CoverageReason other = Arrays.stream(CoverageReason.values())
                .filter(r -> r != CoverageReason.STOOD_DOWN).findFirst().orElseThrow();
        assertThat(PlaceMatching.statusReason(PlaceStatus.UNRATED, region(true, other)))
                .isEqualTo("Not rated for this window. Its region was not scored.");
        assertThat(PlaceMatching.statusReason(PlaceStatus.CANOPY, region(true, null))).contains("canopy");
        assertThat(PlaceMatching.statusReason(PlaceStatus.NEIGHBOUR_OUTLIER, region(true, null)))
                .contains("out of line");
        assertThat(PlaceMatching.statusReason(PlaceStatus.THIN_SAMPLE, region(true, null))).contains("Too few");
        assertThat(PlaceMatching.statusReason(PlaceStatus.BELOW_GAME_ON, region(true, null))).isNull();
        assertThat(PlaceMatching.statusReason(PlaceStatus.PICK, region(true, null))).isNull();
    }

    @Test
    @DisplayName("the weather text stands only while every unrated row it covers was ruled out")
    void ruledOutReason() {
        Map<String, String> reasons = new LinkedHashMap<>();
        PlaceMatching.addStatusReason(reasons, PlaceStatus.UNRATED, region(true, null), true);
        assertThat(reasons).containsEntry("UNRATED", "Poor: ruled out by the weather, so not rated.");
        PlaceMatching.addStatusReason(reasons, PlaceStatus.UNRATED, region(true, null), true);
        assertThat(reasons).containsEntry("UNRATED", "Poor: ruled out by the weather, so not rated.");
        PlaceMatching.addStatusReason(reasons, PlaceStatus.UNRATED, region(true, null), false);
        assertThat(reasons).containsEntry("UNRATED", "Not rated for this window.");
        PlaceMatching.addStatusReason(reasons, PlaceStatus.UNRATED, region(true, null), true);
        assertThat(reasons).containsEntry("UNRATED", "Not rated for this window.");
    }

    @Test
    @DisplayName("a ruled-out flag changes no other status, and a status with no text adds none")
    void ruledOutOnlyOnUnrated() {
        Map<String, String> reasons = new LinkedHashMap<>();
        PlaceMatching.addStatusReason(reasons, PlaceStatus.THIN_SAMPLE, region(true, null), true);
        assertThat(reasons.get("THIN_SAMPLE")).contains("Too few");
        PlaceMatching.addStatusReason(reasons, PlaceStatus.PICK, region(true, null), true);
        assertThat(reasons).doesNotContainKey("PICK");
    }

    @Test
    @DisplayName("areas: the longest run wins, then the name; a run inside the best is not also listed")
    void matchingAreas() {
        AskSnapshot.Area wall = area("Hadrian's Wall");
        AskSnapshot.Area tynedale = area("Hadrian's Wall & Tynedale");
        AskSnapshot.Area dales = area("Wensleydale", "the dale");
        AskSnapshot.Area swale = area("Swaledale");
        List<AskSnapshot.Area> all = List.of(wall, dales, swale, tynedale);

        assertThat(PlaceMatching.matchingAreas(all, words("along hadrians wall tynedale"))).containsExactly(tynedale);
        assertThat(PlaceMatching.matchingAreas(all, words("along hadrians wall"))).containsExactly(wall);
        assertThat(PlaceMatching.matchingAreas(all, words("wensleydale or swaledale")))
                .containsExactly(swale, dales);
        assertThat(PlaceMatching.matchArea(all, words("wensleydale or swaledale"))).isEqualTo(swale);
        assertThat(PlaceMatching.matchArea(all, words("in the dale"))).isEqualTo(dales);
        assertThat(PlaceMatching.matchArea(all, words("wall"))).isNull();
    }
}
