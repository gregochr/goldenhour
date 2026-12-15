package com.gregochr.goldenhour.service.ask.tools;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.service.ask.AskScope;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskToolResult;
import com.gregochr.goldenhour.service.ask.AskTools.AreaInfo;
import com.gregochr.goldenhour.service.ask.AskTools.AreaPlace;
import com.gregochr.goldenhour.service.ask.AskTools.AreaWindow;
import com.gregochr.goldenhour.service.ask.AskTools.LookUpPlaceResult;
import com.gregochr.goldenhour.service.ask.AskUserContext;
import com.gregochr.goldenhour.service.ask.tools.LookUpPlaceTool.PlaceMatch;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Each step of {@code NamedAreaLookup.namedAreaResult}: the window cap, the member filter (no id, no name, not in
 * the area, region out of scope), the sort and the six-place cut, the counts, the status reasons, and every note.
 * The scope is a mock that sees exactly the named regions; the context is real, with no user.
 */
class NamedAreaLookupStepsTest {

    private static final LocalDate DAY = LocalDate.of(2026, 10, 11);
    private static final String SUGGEST = "To suggest places here, call rank_spots with areaName.";
    private static final AskSnapshot.Area DALES = new AskSnapshot.Area("Dales", List.of(), Set.of(1L, 2L, 3L, 4L,
            5L, 6L, 7L, 8L));

    private static AskScope scopeSeeing(String... regions) {
        AskScope scope = mock(AskScope.class);
        for (String region : regions) {
            when(scope.contains(region)).thenReturn(true);
        }
        return scope;
    }

    private static AskSnapshot.Slot slot(Long id, String name, Integer rating) {
        return new AskSnapshot.Slot(id, name, rating, null, null, false, null, false, null, false);
    }

    private static AskSnapshot.Slot woodland(long id, String name, int rating) {
        return new AskSnapshot.Slot(id, name, rating, null, null, true, null, false, null, false);
    }

    private static AskSnapshot.Region region(String name, boolean eligible, AskSnapshot.Slot... slots) {
        return new AskSnapshot.Region(name, null, null, eligible, List.of(slots));
    }

    private static AskSnapshot.Window window(String id, LocalDate date, TargetType type,
            AskSnapshot.Region... regions) {
        return new AskSnapshot.Window(id, date, type, null, null, null, null, List.of(regions));
    }

    private static AskSnapshot.Window sunrise(AskSnapshot.Region... regions) {
        return window("2026-10-11_sunrise", DAY, TargetType.SUNRISE, regions);
    }

    private static AskToolResult<LookUpPlaceResult> lookup(AskSnapshot.Area area,
            List<AskSnapshot.Area> others, List<AskSnapshot.Window> requested, Map<Long, PlaceMatch> partial,
            String closestTo, String... visibleRegions) {
        AskSnapshot snapshot = new AskSnapshot(null, null, DAY, requested, List.of(), List.of(), false, null,
                List.of(area), Map.of(), List.of());
        AskToolContext ctx = new AskToolContext(snapshot, AskUserContext.userLess(), scopeSeeing(visibleRegions),
                null, new ObjectMapper(), null, null);
        return new NamedAreaLookup(ctx).namedAreaResult(area, others, requested, partial, closestTo);
    }

    private static AskToolResult<LookUpPlaceResult> lookup(List<AskSnapshot.Window> requested) {
        return lookup(DALES, List.of(), requested, Map.of(), null, "Dales");
    }

    @Test
    @DisplayName("an area with no requested windows has no places, answers with the no-places note and no reasons")
    void noWindowsAnswersWithTheNoPlacesNote() {
        LookUpPlaceResult result = lookup(List.of()).payload();

        assertThat(result.places()).isEmpty();
        assertThat(result.reasons()).isNull();
        assertThat(result.note()).isEqualTo("None of the named area's places is in these windows. " + SUGGEST);
        assertThat(result.area()).isEqualTo(new AreaInfo("Dales", 0, List.of()));
        assertThat(result.closestTo()).isNull();
        assertThat(result.suggestions()).isNull();
    }

    @Test
    @DisplayName("members sort best rating first, unrated last, ties by name ignoring case then by id, with counts")
    void membersSortAndCount() {
        AskSnapshot.Window w = sunrise(region("Dales", true,
                slot(5L, "Zeta", 4), slot(4L, "alpha", 4), slot(3L, "Alpha", 4), slot(2L, "Mid", 2),
                slot(1L, "Blank", null), slot(6L, "Top", 5)));

        List<AreaWindow> windows = lookup(List.of(w)).payload().area().windows();

        assertThat(windows).containsExactly(new AreaWindow("2026-10-11_sunrise", "Today", "sunrise", 5, 4, List.of(
                new AreaPlace(6L, "Top", 5, "PICK"),
                new AreaPlace(3L, "Alpha", 4, "PICK"),
                new AreaPlace(4L, "alpha", 4, "PICK"),
                new AreaPlace(5L, "Zeta", 4, "PICK"),
                new AreaPlace(2L, "Mid", 2, "BELOW_GAME_ON"),
                new AreaPlace(1L, "Blank", null, "UNRATED"))));
    }

    @Test
    @DisplayName("a slot with no id, no name or outside the area is not a member; the area counts only the rest")
    void nonMembersAreSkipped() {
        AskSnapshot.Window w = sunrise(region("Dales", true,
                slot(null, "No id", 4), slot(1L, null, 4), slot(99L, "Elsewhere", 4), slot(2L, "Kept", 4)));

        AreaInfo info = lookup(List.of(w)).payload().area();

        assertThat(info.places()).isEqualTo(1);
        assertThat(info.windows()).hasSize(1);
        assertThat(info.windows().getFirst().places()).containsExactly(new AreaPlace(2L, "Kept", 4, "PICK"));
    }

    @Test
    @DisplayName("members only in a region out of scope are not listed and the note says the area is out of scope")
    void outOfScopeRegionNote() {
        AskSnapshot.Window w = sunrise(region("Coast", true, slot(1L, "Hidden", 4)));

        LookUpPlaceResult result = lookup(DALES, List.of(), List.of(w), Map.of(), null, "Dales").payload();

        assertThat(result.area()).isEqualTo(new AreaInfo("Dales", 0, List.of()));
        assertThat(result.note()).isEqualTo(
                "That named area is outside the regions this question is about. " + SUGGEST);
    }

    @Test
    @DisplayName("a window with only out-of-scope members is dropped but an in-scope window keeps its answer")
    void outOfScopeWindowDroppedOthersKept() {
        AskSnapshot.Window hidden = sunrise(region("Coast", true, slot(1L, "Hidden", 4)));
        AskSnapshot.Window shown = window("2026-10-11_sunset", DAY, TargetType.SUNSET,
                region("Coast", true, slot(1L, "Hidden", 4)), region("Dales", true, slot(2L, "Seen", 4)));

        LookUpPlaceResult result = lookup(DALES, List.of(), List.of(hidden, shown), Map.of(), null, "Dales")
                .payload();

        assertThat(result.area()).isEqualTo(new AreaInfo("Dales", 1, List.of(new AreaWindow("2026-10-11_sunset",
                "Today", "sunset", 1, 1, List.of(new AreaPlace(2L, "Seen", 4, "PICK"))))));
        assertThat(result.note()).isEqualTo(SUGGEST);
    }

    @Test
    @DisplayName("a window whose regions hold no member is dropped and the area's place count counts distinct ids")
    void emptyWindowDroppedAndPlacesCountDistinctIds() {
        AskSnapshot.Window empty = window("2026-10-12_sunrise", DAY.plusDays(1), TargetType.SUNRISE,
                region("Dales", true, slot(99L, "Elsewhere", 4)));
        AskSnapshot.Window a = sunrise(region("Dales", true, slot(1L, "One", 4)));
        AskSnapshot.Window b = window("2026-10-11_sunset", DAY, TargetType.SUNSET,
                region("Dales", true, slot(1L, "One", 4), slot(2L, "Two", 4)));

        AreaInfo info = lookup(List.of(empty, a, b)).payload().area();

        assertThat(info.places()).isEqualTo(2);
        assertThat(info.windows()).extracting(AreaWindow::windowId)
                .containsExactly("2026-10-11_sunrise", "2026-10-11_sunset");
    }

    @Test
    @DisplayName("unrated and wood places are listed but not counted as rated; thin and below-game-on are rated")
    void ratedAndFourPlusCounts() {
        AskSnapshot.Window w = sunrise(
                region("Dales", true, slot(1L, "Blank", null), woodland(2L, "Wood", 5), slot(3L, "Meh", 2)),
                region("Dales", false, slot(4L, "Thin", 5)));

        AreaWindow answered = lookup(List.of(w)).payload().area().windows().getFirst();

        assertThat(answered.rated()).isEqualTo(2);
        assertThat(answered.fourStarOrBetter()).isEqualTo(1);
        assertThat(answered.places()).containsExactly(
                new AreaPlace(4L, "Thin", 5, "THIN_SAMPLE"), new AreaPlace(2L, "Wood", 5, "CANOPY"),
                new AreaPlace(3L, "Meh", 2, "BELOW_GAME_ON"), new AreaPlace(1L, "Blank", null, "UNRATED"));
    }

    @Test
    @DisplayName("each status with a reason is explained once, the first region's reason winning")
    void reasonsAreKeyedByStatusFirstWins() {
        AskSnapshot.Region first = new AskSnapshot.Region("Dales", null, null, true, true,
                List.of(slot(1L, "Blank", null)), com.gregochr.goldenhour.model.CoverageReason.STOOD_DOWN);
        AskSnapshot.Region second = new AskSnapshot.Region("Dales", null, null, true, true,
                List.of(slot(2L, "Blank two", null), woodland(3L, "Wood", 4), slot(4L, "Thin", 4)),
                null);
        AskSnapshot.Region thin = region("Dales", false, slot(5L, "Thin two", 5));

        Map<String, String> reasons = lookup(List.of(sunrise(first, second, thin))).payload().reasons();

        Map<String, String> expected = new LinkedHashMap<>();
        expected.put("THIN_SAMPLE", "Too few places in this region were rated to recommend one.");
        expected.put("CANOPY", "A woodland canopy rating: how good the light under the trees is, not the sky.");
        expected.put("UNRATED", "Not rated for this window. Its region was ruled out by the weather.");
        assertThat(reasons).containsExactlyEntriesOf(expected);
    }

    @Test
    @DisplayName("a pick and a below-game-on place carry no reason, so the result has no reasons map")
    void noReasonsWhenNoneApply() {
        AskSnapshot.Window w = sunrise(region("Dales", true, slot(1L, "Good", 4), slot(2L, "Fine", 2)));

        assertThat(lookup(List.of(w)).payload().reasons()).isNull();
    }

    @Test
    @DisplayName("seven members list the best six, in order, and the note says some windows are cut")
    void placesCutAtSix() {
        AskSnapshot.Region r = new AskSnapshot.Region("Dales", null, null, true,
                IntStream.rangeClosed(1, 7).mapToObj(i -> slot((long) i, "P" + i, 5 - (i > 4 ? 1 : 0)))
                        .toList());

        LookUpPlaceResult result = lookup(List.of(sunrise(r))).payload();

        AreaWindow answered = result.area().windows().getFirst();
        assertThat(answered.rated()).isEqualTo(7);
        assertThat(answered.places()).extracting(AreaPlace::locationId).containsExactly(1L, 2L, 3L, 4L, 5L, 6L);
        assertThat(result.note()).isEqualTo(
                "Some windows list only their best 6 places; ask about a place by name. " + SUGGEST);
    }

    @Test
    @DisplayName("exactly six members are all listed and no cut note is made")
    void sixMembersAreNotCut() {
        AskSnapshot.Region r = new AskSnapshot.Region("Dales", null, null, true,
                IntStream.rangeClosed(1, 6).mapToObj(i -> slot((long) i, "P" + i, 4)).toList());

        LookUpPlaceResult result = lookup(List.of(sunrise(r))).payload();

        assertThat(result.area().windows().getFirst().places()).hasSize(6);
        assertThat(result.note()).isEqualTo(SUGGEST);
    }

    @Test
    @DisplayName("five requested windows answer four, name the cap in the note, and label each day and event")
    void windowCap() {
        AskSnapshot.Region r = region("Dales", true, slot(1L, "One", 4));
        List<AskSnapshot.Window> requested = List.of(
                window("w1", DAY, TargetType.SUNRISE, r),
                window("w2", DAY, TargetType.SUNSET, r),
                window("w3", DAY.plusDays(1), TargetType.SUNRISE, r),
                window("w4", DAY.plusDays(2), TargetType.SUNSET, r),
                window("w5", DAY.plusDays(3), TargetType.SUNRISE, r));

        LookUpPlaceResult result = lookup(requested).payload();

        assertThat(result.area().windows()).extracting(AreaWindow::windowId, AreaWindow::day, AreaWindow::event)
                .containsExactly(
                        org.assertj.core.groups.Tuple.tuple("w1", "Today", "sunrise"),
                        org.assertj.core.groups.Tuple.tuple("w2", "Today", "sunset"),
                        org.assertj.core.groups.Tuple.tuple("w3", "Tomorrow", "sunrise"),
                        org.assertj.core.groups.Tuple.tuple("w4", "Tuesday", "sunset"));
        assertThat(result.note()).isEqualTo("Showing 4 of 5 windows; pass windowIds to narrow. " + SUGGEST);
    }

    @Test
    @DisplayName("four requested windows are all shown with no cap note")
    void fourWindowsNoCapNote() {
        AskSnapshot.Region r = region("Dales", true, slot(1L, "One", 4));
        List<AskSnapshot.Window> requested = List.of(window("w1", DAY, TargetType.SUNRISE, r),
                window("w2", DAY, TargetType.SUNSET, r), window("w3", DAY, TargetType.SUNRISE, r),
                window("w4", DAY, TargetType.SUNSET, r));

        LookUpPlaceResult result = lookup(requested).payload();

        assertThat(result.area().windows()).hasSize(4);
        assertThat(result.note()).isEqualTo(SUGGEST);
    }

    @Test
    @DisplayName("the cap note comes first, then the cut note, the places note, the areas note and the suggestion")
    void notesJoinInOrder() {
        AskSnapshot.Region r = new AskSnapshot.Region("Dales", null, null, true,
                IntStream.rangeClosed(1, 7).mapToObj(i -> slot((long) i, "P" + i, 4)).toList());
        List<AskSnapshot.Window> requested = IntStream.rangeClosed(1, 5)
                .mapToObj(i -> window("w" + i, DAY, TargetType.SUNRISE, r)).toList();
        Map<Long, PlaceMatch> partial = new LinkedHashMap<>();
        partial.put(1L, new PlaceMatch("Whitby"));
        List<AskSnapshot.Area> others = List.of(new AskSnapshot.Area("Moors", List.of(), Set.of()));

        LookUpPlaceResult result = lookup(DALES, others, requested, partial, "Nearby", "Dales").payload();

        assertThat(result.note()).isEqualTo("Showing 4 of 5 windows; pass windowIds to narrow. "
                + "Some windows list only their best 6 places; ask about a place by name. "
                + "Also matched places: Whitby; ask about one by name. "
                + "Also matched areas: Moors; this result is for Dales only, so call look_up_place once per area. "
                + SUGGEST);
        assertThat(result.closestTo()).isEqualTo("Nearby");
    }

    @Test
    @DisplayName("also-matched places are sorted ignoring case and cut to three")
    void alsoMatchedPlacesSortedAndCut() {
        Map<Long, PlaceMatch> partial = new LinkedHashMap<>();
        partial.put(1L, new PlaceMatch("delta"));
        partial.put(2L, new PlaceMatch("Bravo"));
        partial.put(3L, new PlaceMatch("alpha"));
        partial.put(4L, new PlaceMatch("Charlie"));

        String note = lookup(DALES, List.of(), List.of(), partial, null, "Dales").payload().note();

        assertThat(note).isEqualTo("Also matched places: alpha, Bravo, Charlie; ask about one by name. "
                + "None of the named area's places is in these windows. " + SUGGEST);
    }

    @Test
    @DisplayName("also-matched areas are named in match order, cut to five")
    void alsoMatchedAreasCutAtFive() {
        List<AskSnapshot.Area> others = IntStream.rangeClosed(1, 6)
                .mapToObj(i -> new AskSnapshot.Area("Area" + i, List.of(), Set.of())).toList();

        String note = lookup(DALES, others, List.of(), Map.of(), null, "Dales").payload().note();

        assertThat(note).isEqualTo("Also matched areas: Area1, Area2, Area3, Area4, Area5; this result is for "
                + "Dales only, so call look_up_place once per area. "
                + "None of the named area's places is in these windows. " + SUGGEST);
    }

    @Test
    @DisplayName("the serialised result omits null fields, names the area and records no evidence")
    void serialisedResultAndNoEvidence() {
        AskSnapshot.Window w = sunrise(region("Dales", true, slot(1L, "Hawes", 4), slot(2L, "Blank", null)));
        AskSnapshot snapshot = new AskSnapshot(null, null, DAY, List.of(w), List.of(), List.of(), false, null,
                List.of(DALES), Map.of(), List.of());
        AskToolContext ctx = new AskToolContext(snapshot, AskUserContext.userLess(), scopeSeeing("Dales"), null,
                new ObjectMapper(), null, null);

        AskToolResult<LookUpPlaceResult> result = new NamedAreaLookup(ctx)
                .namedAreaResult(DALES, List.of(), List.of(w), Map.of(), "Hawes");

        assertThat(result.error()).isFalse();
        assertThat(result.content()).isEqualTo("{\"places\":[],\"reasons\":{\"UNRATED\":\"Not rated for this "
                + "window.\"},\"note\":\"To suggest places here, call rank_spots with areaName.\","
                + "\"area\":{\"name\":\"Dales\",\"places\":2,\"windows\":[{\"windowId\":\"2026-10-11_sunrise\","
                + "\"day\":\"Today\",\"event\":\"sunrise\",\"rated\":1,\"fourStarOrBetter\":1,\"places\":["
                + "{\"locationId\":1,\"name\":\"Hawes\",\"rating\":4,\"status\":\"PICK\"},"
                + "{\"locationId\":2,\"name\":\"Blank\",\"status\":\"UNRATED\"}]}]},\"closestTo\":\"Hawes\"}");
        assertThat(ctx.evidence().pairs()).isEmpty();
        assertThat(ctx.trace()).hasSize(1);
        assertThat(ctx.trace().getFirst().tool()).isEqualTo("look_up_place");
    }
}
