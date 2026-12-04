package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ask.AskTools.LookUpPlaceArgs;
import com.gregochr.goldenhour.service.ask.AskTools.LookUpPlaceResult;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * The spelling fallback of {@code look_up_place} ({@code PlaceSpellings}) over later windows, aliases, slots with no
 * id or name, and places outside the question's scope.
 */
class PlaceSpellingsTest {

    private static final AskUserContext USER = new AskUserContext(7L, UserRole.PRO_USER, true);
    private static final String LATER_FIRST = "2026-10-11_sunrise";
    private static final String LATER_SECOND = "2026-10-12_sunrise";

    private final ObjectMapper mapper = new ObjectMapper();
    private final DriveTimeResolver driveTimes = mock(DriveTimeResolver.class);

    private AskTools tools(AskSnapshot snapshot) {
        return new AskTools(snapshot, USER, TestScopes.of("Coast"), driveTimes, mapper);
    }

    private static AskSnapshot.LaterTide tide(long id, String name, String region) {
        return AskFixtures.laterTide(id, name, region, "MID", false, "wants low water",
                "HW 06:42 · 40m after sunrise");
    }

    /**
     * Coast holds Whitby today. The first later window holds Zed and Bamburgh (Coast) and Hawes (Dales, out of the
     * question's scope); the second holds Zed alone.
     */
    private static AskSnapshot withLaterWindows() {
        BriefingRegion coast = AskFixtures.region("Coast", true, AskFixtures.slot(1L, "Whitby", 4));
        AskSnapshot base = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, coast)), List.of()));
        return AskFixtures.withLater(base,
                AskFixtures.laterWindow(TODAY.plusDays(6), TargetType.SUNRISE,
                        tide(9L, "Zed", "Coast"), tide(7L, "Bamburgh", "Coast"), tide(5L, "Hawes", "Dales")),
                AskFixtures.laterWindow(TODAY.plusDays(7), TargetType.SUNRISE, tide(9L, "Zed", "Coast")))
                .withNames(List.of(), Map.of(7L, List.of("Bamburgh Castle Beach"), 5L, List.of("Hawes Town")));
    }

    private LookUpPlaceResult lookUp(AskSnapshot snapshot, String name, String... windowIds) {
        AskToolResult<LookUpPlaceResult> result = tools(snapshot).lookUpPlace(
                new LookUpPlaceArgs(name, windowIds.length == 0 ? null : List.of(windowIds)));
        assertThat(result.error()).as(result.content()).isFalse();
        return result.payload();
    }

    @Test
    @DisplayName("an in-scope place that is only in a later window that was not asked for is 'not in these "
            + "windows', never corrected into something else")
    void inScopePlaceOnlyInAnotherLaterWindow() {
        LookUpPlaceResult result = lookUp(withLaterWindows(), "Bamburgh", LATER_SECOND);

        assertThat(result.places()).isEmpty();
        assertThat(result.note()).isEqualTo(AskTools.NO_SUCH_PLACE_NOTE);
        assertThat(result.closestTo()).isNull();
    }

    @Test
    @DisplayName("a place found only out of scope in another later window says it is outside the question's regions")
    void outOfScopePlaceInAnotherLaterWindow() {
        LookUpPlaceResult result = lookUp(withLaterWindows(), "Hawes", LATER_SECOND);

        assertThat(result.places()).isEmpty();
        assertThat(result.note()).isEqualTo(AskTools.PLACE_OUT_OF_SCOPE_NOTE);
    }

    @Test
    @DisplayName("a misspelt place with a later tide and an alias is corrected to the in-scope place")
    void misspeltLaterPlaceIsCorrectedThroughItsAlias() {
        LookUpPlaceResult result = lookUp(withLaterWindows(), "Bamburg", LATER_FIRST);

        assertThat(result.closestTo()).isEqualTo("Bamburg");
        assertThat(result.laterTides()).extracting(AskTools.LaterTideInfo::windowId).containsExactly(LATER_FIRST);
        assertThat(result.suggestions()).isNull();
    }

    @Test
    @DisplayName("a misspelling nearest to an out-of-scope later place returns the scope note and no name")
    void misspeltOutOfScopeLaterPlaceNamesNothing() {
        LookUpPlaceResult result = lookUp(withLaterWindows(), "Hawess", LATER_FIRST);

        assertThat(result.places()).isEmpty();
        assertThat(result.note()).isEqualTo(AskTools.PLACE_OUT_OF_SCOPE_NOTE);
        assertThat(result.closestTo()).isNull();
        assertThat(result.suggestions()).isNull();
    }

    @Test
    @DisplayName("slots with no id or no name are skipped when matching and when looking for a near spelling")
    void slotsWithNoIdOrNameAreSkipped() {
        BriefingRegion coast = AskFixtures.region("Coast", true, AskFixtures.slot(null, "NoId", 3),
                AskFixtures.slot(8L, null, 3), AskFixtures.slot(1L, "Whitby", 4));
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, null, coast),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null, coast)), List.of()));

        LookUpPlaceResult misspelt = lookUp(snapshot, "Witby");
        LookUpPlaceResult unknown = lookUp(snapshot, "Qqqqqqqq");

        assertThat(misspelt.closestTo()).isEqualTo("Witby");
        assertThat(misspelt.places()).extracting(AskTools.PlaceInfo::name).containsOnly("Whitby");
        assertThat(unknown.note()).isEqualTo(AskTools.NO_SUCH_PLACE_NOTE);
    }
}
