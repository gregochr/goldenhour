package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.service.ask.AskScope;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.tools.PlaceSpellings.Reach;
import com.gregochr.goldenhour.service.ask.tools.PlaceSpellings.Spelling;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Each branch of {@code PlaceSpellings.reach} and {@code PlaceSpellings.nearSpellings}: the later-window tides, the
 * requested windows' slots (no id, no name, already seen, out of scope), the areas and the alias lists. The scope is
 * a mock that sees exactly the named regions.
 */
class PlaceSpellingsStepsTest {

    private static final LocalDate DAY = LocalDate.of(2026, 10, 11);
    private static final List<String> BAMBURG = List.of("bamburg");
    private static final List<String> WHITBY = List.of("whitby");

    private static AskScope scopeSeeing(String... regions) {
        AskScope scope = mock(AskScope.class);
        for (String region : regions) {
            when(scope.contains(region)).thenReturn(true);
        }
        return scope;
    }

    private static AskSnapshot.LaterTide tide(long id, String name, String region) {
        return new AskSnapshot.LaterTide(id, name, region, "MID", false, false, null, null);
    }

    private static AskSnapshot.LaterWindow later(AskSnapshot.LaterTide... tides) {
        return new AskSnapshot.LaterWindow("2026-10-11_sunrise", DAY, TargetType.SUNRISE, null, List.of(tides));
    }

    private static AskSnapshot.Slot slot(Long id, String name) {
        return new AskSnapshot.Slot(id, name, 4, null, null, false, null, false, null, false);
    }

    private static AskSnapshot.Region region(String name, AskSnapshot.Slot... slots) {
        return new AskSnapshot.Region(name, null, null, true, List.of(slots));
    }

    private static AskSnapshot.Window window(AskSnapshot.Region... regions) {
        return new AskSnapshot.Window("2026-10-11_sunrise", DAY, TargetType.SUNRISE, null, null, null, null,
                List.of(regions));
    }

    private static PlaceSpellings spellings(AskScope scope, List<AskSnapshot.Window> windows,
            List<AskSnapshot.Area> areas, Map<Long, List<String>> aliases, List<AskSnapshot.LaterWindow> later) {
        AskSnapshot snapshot = new AskSnapshot(null, null, DAY, windows, List.of(), List.of(), false, null, areas,
                aliases, later);
        return new PlaceSpellings(new AskToolContext(snapshot, null, scope, null, null, null, null));
    }

    private static PlaceSpellings spellings(AskScope scope, List<AskSnapshot.Window> windows,
            Map<Long, List<String>> aliases, List<AskSnapshot.LaterWindow> later) {
        return spellings(scope, windows, List.of(), aliases, later);
    }

    // ---- reach ----

    @Test
    @DisplayName("reach over a snapshot with nothing in it is NONE")
    void reachOverNothingIsNone() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"), List.of(), Map.of(), List.of());

        assertThat(spellings.reach(WHITBY, List.of())).isEqualTo(Reach.NONE);
    }

    @Test
    @DisplayName("reach finds an in-scope later tide and never reads the requested windows' regions")
    void reachInScopeLaterTideStopsBeforeTheWindows() {
        AskScope scope = scopeSeeing("Coast", "Dales");
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Whitby", "Coast")));
        PlaceSpellings spellings = spellings(scope, List.of(window(region("Dales", slot(2L, "Whitby")))),
                Map.of(), later);

        assertThat(spellings.reach(WHITBY, later)).isEqualTo(Reach.IN_SCOPE);
        verify(scope, never()).contains("Dales");
    }

    @Test
    @DisplayName("reach reports a later tide in a region out of scope as OUT_OF_SCOPE_ONLY")
    void reachOutOfScopeLaterTide() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Whitby", "Dales")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"), List.of(), Map.of(), later);

        assertThat(spellings.reach(WHITBY, later)).isEqualTo(Reach.OUT_OF_SCOPE_ONLY);
    }

    @Test
    @DisplayName("reach is NONE when no later tide matches the words by name or alias")
    void reachLaterTideThatDoesNotMatch() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Bamburgh", "Coast")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"), List.of(), Map.of(1L, List.of("The Castle")),
                later);

        assertThat(spellings.reach(WHITBY, later)).isEqualTo(Reach.NONE);
    }

    @Test
    @DisplayName("reach matches a later tide through an alias of its location")
    void reachLaterTideMatchesThroughAnAlias() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Bamburgh", "Coast")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"), List.of(), Map.of(1L, List.of("Whitby Two")),
                later);

        assertThat(spellings.reach(WHITBY, later)).isEqualTo(Reach.IN_SCOPE);
    }

    @Test
    @DisplayName("reach counts a location once across later tides: the second, in-scope, sighting is ignored")
    void reachCountsALaterLocationOnce() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Whitby", "Dales")),
                later(tide(1L, "Whitby", "Coast")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"), List.of(), Map.of(), later);

        assertThat(spellings.reach(WHITBY, later)).isEqualTo(Reach.OUT_OF_SCOPE_ONLY);
    }

    @Test
    @DisplayName("reach keeps looking past an out-of-scope later tide and finds the in-scope slot of another place")
    void reachOutOfScopeLaterTideThenInScopeSlot() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Whitby", "Dales")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(2L, "Whitby")))), Map.of(), later);

        assertThat(spellings.reach(WHITBY, later)).isEqualTo(Reach.IN_SCOPE);
    }

    @Test
    @DisplayName("reach stays OUT_OF_SCOPE_ONLY when a later tide is out of scope and the windows hold no match")
    void reachOutOfScopeLaterTideAndNoSlotMatch() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Whitby", "Dales")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(2L, "Bamburgh")))), Map.of(), later);

        assertThat(spellings.reach(WHITBY, later)).isEqualTo(Reach.OUT_OF_SCOPE_ONLY);
    }

    @Test
    @DisplayName("reach finds an in-scope slot in a visible region")
    void reachInScopeSlot() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(2L, "Whitby")))), Map.of(), List.of());

        assertThat(spellings.reach(WHITBY, List.of())).isEqualTo(Reach.IN_SCOPE);
    }

    @Test
    @DisplayName("reach matches a slot through an alias of its location")
    void reachSlotMatchesThroughAnAlias() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(2L, "Bamburgh")))), Map.of(2L, List.of("Whitby Two")),
                List.of());

        assertThat(spellings.reach(WHITBY, List.of())).isEqualTo(Reach.IN_SCOPE);
    }

    @Test
    @DisplayName("reach reports a slot in a region out of scope as OUT_OF_SCOPE_ONLY")
    void reachOutOfScopeSlot() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Dales", slot(2L, "Whitby")))), Map.of(), List.of());

        assertThat(spellings.reach(WHITBY, List.of())).isEqualTo(Reach.OUT_OF_SCOPE_ONLY);
    }

    @Test
    @DisplayName("reach goes on past an out-of-scope region, stops at the in-scope one and reads no region after it")
    void reachOutOfScopeRegionThenInScopeRegion() {
        AskScope scope = scopeSeeing("Coast", "Lakes");
        PlaceSpellings spellings = spellings(scope,
                List.of(window(region("Dales", slot(2L, "Whitby")), region("Coast", slot(3L, "Whitby")),
                        region("Lakes", slot(4L, "Whitby")))), Map.of(), List.of());

        assertThat(spellings.reach(WHITBY, List.of())).isEqualTo(Reach.IN_SCOPE);
        verify(scope).contains("Dales");
        verify(scope).contains("Coast");
        verify(scope, never()).contains("Lakes");
    }

    @Test
    @DisplayName("reach goes on past an out-of-scope window, stops at the in-scope one and reads no window after it")
    void reachOutOfScopeWindowThenInScopeWindow() {
        AskScope scope = scopeSeeing("Coast", "Peaks");
        PlaceSpellings spellings = spellings(scope,
                List.of(window(region("Dales", slot(2L, "Whitby"))),
                        window(region("Coast", slot(3L, "Whitby"))),
                        window(region("Peaks", slot(4L, "Whitby")))), Map.of(), List.of());

        assertThat(spellings.reach(WHITBY, List.of())).isEqualTo(Reach.IN_SCOPE);
        verify(scope).contains("Coast");
        verify(scope, never()).contains("Peaks");
    }

    @Test
    @DisplayName("reach skips a slot with no id, a slot with no name, and a slot that does not match")
    void reachSkipsSlotsWithNoIdOrNameOrMatch() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(null, "Whitby"), slot(2L, null), slot(3L, "Bamburgh")))),
                Map.of(), List.of());

        assertThat(spellings.reach(WHITBY, List.of())).isEqualTo(Reach.NONE);
    }

    @Test
    @DisplayName("reach counts a location once across windows: the second, in-scope, sighting is ignored")
    void reachCountsASlotLocationOnce() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Dales", slot(2L, "Whitby"))),
                        window(region("Coast", slot(2L, "Whitby")))), Map.of(), List.of());

        assertThat(spellings.reach(WHITBY, List.of())).isEqualTo(Reach.OUT_OF_SCOPE_ONLY);
    }

    @Test
    @DisplayName("reach does not count a slot whose location a later tide already carried")
    void reachSlotAlreadySeenInALaterTide() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(2L, "Bamburgh", "Coast")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(2L, "Whitby")))), Map.of(), later);

        assertThat(spellings.reach(WHITBY, later)).isEqualTo(Reach.NONE);
    }

    @Test
    @DisplayName("reach is NONE when a visible region holds no slot that matches")
    void reachVisibleRegionWithNoMatch() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(2L, "Bamburgh")), region("Dales"))), Map.of(), List.of());

        assertThat(spellings.reach(WHITBY, List.of())).isEqualTo(Reach.NONE);
    }

    // ---- nearSpellings ----

    @Test
    @DisplayName("nearSpellings over a snapshot with nothing in it is empty")
    void nearSpellingsOverNothingIsEmpty() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"), List.of(), Map.of(), List.of());

        assertThat(spellings.nearSpellings(BAMBURG, 1, List.of())).isEmpty();
    }

    @Test
    @DisplayName("nearSpellings records an in-scope later tide's name and each alias, the name carried as the place")
    void nearSpellingsInScopeLaterTideWithAliases() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Bamburgh", "Coast")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"), List.of(),
                Map.of(1L, List.of("Bamburg", "Zzzzzz")), later);

        Map<String, Spelling> out = spellings.nearSpellings(BAMBURG, 1, later);

        assertThat(out).containsOnlyKeys("bamburgh", "bamburg");
        assertThat(out.get("bamburgh").distance).isEqualTo(1);
        assertThat(out.get("bamburgh").placeNames).containsExactly("Bamburgh");
        assertThat(out.get("bamburg").distance).isZero();
        assertThat(out.get("bamburg").placeNames).containsExactly("Bamburgh");
    }

    @Test
    @DisplayName("nearSpellings records an out-of-scope later tide's spelling with no place name to suggest")
    void nearSpellingsOutOfScopeLaterTide() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Bamburgh", "Dales")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"), List.of(), Map.of(), later);

        Map<String, Spelling> out = spellings.nearSpellings(BAMBURG, 1, later);

        assertThat(out).containsOnlyKeys("bamburgh");
        assertThat(out.get("bamburgh").placeNames).isEmpty();
    }

    @Test
    @DisplayName("nearSpellings reads a later location once: its second sighting adds no place name")
    void nearSpellingsCountsALaterLocationOnce() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Bamburgh", "Dales")),
                later(tide(1L, "Bamburgh", "Coast")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"), List.of(), Map.of(), later);

        Map<String, Spelling> out = spellings.nearSpellings(BAMBURG, 1, later);

        assertThat(out.get("bamburgh").placeNames).isEmpty();
    }

    @Test
    @DisplayName("nearSpellings records a visible region's slot and its aliases with the slot's name as the place")
    void nearSpellingsVisibleSlotWithAliases() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(2L, "Bamburgh")))), Map.of(2L, List.of("Bamburg")),
                List.of());

        Map<String, Spelling> out = spellings.nearSpellings(BAMBURG, 1, List.of());

        assertThat(out).containsOnlyKeys("bamburgh", "bamburg");
        assertThat(out.get("bamburgh").placeNames).containsExactly("Bamburgh");
        assertThat(out.get("bamburg").placeNames).containsExactly("Bamburgh");
    }

    @Test
    @DisplayName("nearSpellings records an out-of-scope region's slot with no place name to suggest")
    void nearSpellingsOutOfScopeSlot() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Dales", slot(2L, "Bamburgh")))), Map.of(), List.of());

        Map<String, Spelling> out = spellings.nearSpellings(BAMBURG, 1, List.of());

        assertThat(out).containsOnlyKeys("bamburgh");
        assertThat(out.get("bamburgh").placeNames).isEmpty();
    }

    @Test
    @DisplayName("nearSpellings skips a slot with no id, a slot with no name, and one a later tide already carried")
    void nearSpellingsSkipsSlotsWithNoIdNoNameOrAlreadySeen() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(4L, "Zzzzzz", "Coast")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(null, "Bamburgh"), slot(2L, null), slot(4L, "Bamburgh")))),
                Map.of(), later);

        assertThat(spellings.nearSpellings(BAMBURG, 1, later)).isEmpty();
    }

    @Test
    @DisplayName("nearSpellings reads a slot's location once across windows")
    void nearSpellingsCountsASlotLocationOnce() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Dales", slot(2L, "Bamburgh"))),
                        window(region("Coast", slot(2L, "Bamburgh")))), Map.of(), List.of());

        assertThat(spellings.nearSpellings(BAMBURG, 1, List.of()).get("bamburgh").placeNames).isEmpty();
    }

    @Test
    @DisplayName("nearSpellings records an area's name and its aliases, never as a place to suggest")
    void nearSpellingsAreasAreNeverSuggestable() {
        List<AskSnapshot.Area> areas = List.of(new AskSnapshot.Area("Bamburgh Coast", List.of("Bamburg"), Set.of(1L)));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"), List.of(), areas, Map.of(), List.of());

        Map<String, Spelling> out = spellings.nearSpellings(BAMBURG, 1, List.of());

        assertThat(out).containsOnlyKeys("bamburgh", "bamburg");
        assertThat(out.get("bamburgh").placeNames).isEmpty();
        assertThat(out.get("bamburg").placeNames).isEmpty();
    }

    @Test
    @DisplayName("nearSpellings leaves out a name further from the query than the edits allowed")
    void nearSpellingsOmitsANameBeyondTheAllowedEdits() {
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(2L, "Bamburgh")))), Map.of(), List.of());

        assertThat(spellings.nearSpellings(List.of("bam"), 1, List.of())).isEmpty();
        assertThat(spellings.nearSpellings(List.of("wxyz"), 3, List.of())).isEmpty();
    }

    @Test
    @DisplayName("nearSpellings keys the spellings in the order tides, slots, areas are read, and keeps the first "
            + "distance and every distinct place name case-insensitively")
    void nearSpellingsOrderDistanceAndPlaceNames() {
        List<AskSnapshot.LaterWindow> later = List.of(later(tide(1L, "Bamburgh", "Coast")));
        PlaceSpellings spellings = spellings(scopeSeeing("Coast"),
                List.of(window(region("Coast", slot(2L, "BAMBURGH"), slot(3L, "Bamburg")))),
                List.of(new AskSnapshot.Area("Bamburg", List.of(), Set.of())), Map.of(), later);

        Map<String, Spelling> out = spellings.nearSpellings(BAMBURG, 1, later);

        assertThat(out.keySet()).containsExactly("bamburgh", "bamburg");
        assertThat(out.get("bamburgh").distance).isEqualTo(1);
        assertThat(out.get("bamburgh").placeNames).containsExactly("Bamburgh");
        assertThat(out.get("bamburg").placeNames).containsExactly("Bamburg");
    }
}
