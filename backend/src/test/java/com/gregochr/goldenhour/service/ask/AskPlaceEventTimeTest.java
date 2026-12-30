package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ask.AskTools.LookUpPlaceArgs;
import com.gregochr.goldenhour.service.ask.AskTools.PlaceInfo;
import com.gregochr.goldenhour.service.ask.AskTools.RankSpotsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.SpotInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * A place's own sunrise time reaches the model on its own row, never the window's: the window's time is the
 * earliest across every location (production told a reader 08:19 for a place whose sunrise was 08:33).
 */
class AskPlaceEventTimeTest {

    private static final AskUserContext USER = new AskUserContext(7L, UserRole.PRO_USER, true);

    private final ObjectMapper mapper = new ObjectMapper();

    private AskTools tools(AskSnapshot snapshot) {
        return new AskTools(snapshot, USER, AskScope.ALL, mock(DriveTimeResolver.class), mapper);
    }

    /** A slot as the fixtures make it, with its own event time (null allowed). */
    private static BriefingSlot at(long id, String name, int rating, LocalDateTime time) {
        BriefingSlot base = AskFixtures.slot(id, name, rating);
        return new BriefingSlot(base.locationId(), base.locationName(), time, base.verdict(), base.weather(),
                base.tide(), base.flags(), base.claudeRating(), base.skyRating(), null, null, null,
                base.displayVerdict(), base.claudeHeadline(), base.canopy(), null);
    }

    /** One sunrise on {@code date} whose window time is {@code earliest}, as the projector serves it. */
    private static AskSnapshot sunrise(LocalDate date, LocalDateTime earliest, BriefingSlot... slots) {
        BriefingRegion coast = AskFixtures.region("Coast", true, slots);
        BriefingWindow window = AskFixtures.window(earliest, DisplayVerdict.WORTH_IT, 4, null);
        BriefingDay day = AskFixtures.day(date, AskFixtures.summary(TargetType.SUNRISE, window, coast));
        return AskFixtures.snapshotAt(date.minusDays(1).atTime(12, 0), AskFixtures.briefing(List.of(day),
                List.of()), List.of());
    }

    @Test
    @DisplayName("winter: rank_spots and look_up_place give each place its own time; list_windows the earliest")
    void eachPlaceCarriesItsOwnTime() {
        LocalDate date = LocalDate.of(2026, 12, 27);
        AskSnapshot snapshot = sunrise(date, date.atTime(8, 19),
                at(1L, "Early Point", 5, date.atTime(8, 19)), at(2L, "Low Hauxley", 4, date.atTime(8, 33)));

        List<SpotInfo> spots = tools(snapshot)
                .rankSpots(new RankSpotsArgs(null, null, null, null, null, 8)).payload().spots();
        assertThat(spots).extracting(SpotInfo::name, SpotInfo::time)
                .containsExactly(org.assertj.core.groups.Tuple.tuple("Early Point", "08:19"),
                        org.assertj.core.groups.Tuple.tuple("Low Hauxley", "08:33"));
        assertThat(tools(snapshot).lookUpPlace(new LookUpPlaceArgs("Low Hauxley", null)).payload().places())
                .extracting(PlaceInfo::time).containsExactly("08:33");
        assertThat(((AskTools.ListWindowsResult) tools(snapshot).listWindows().payload()).windows())
                .extracting(AskTools.WindowInfo::time).containsExactly("08:19");
    }

    @Test
    @DisplayName("summer: a place's UTC time is shown on the UK clock")
    void britishSummerTime() {
        LocalDate date = LocalDate.of(2026, 10, 6);
        AskSnapshot snapshot = sunrise(date, date.atTime(6, 19), at(2L, "Low Hauxley", 4, date.atTime(6, 33)));

        assertThat(tools(snapshot).lookUpPlace(new LookUpPlaceArgs("Low Hauxley", null)).payload().places())
                .extracting(PlaceInfo::time).containsExactly("07:33");
    }

    @Test
    @DisplayName("a slot with no time of its own has no time in either result's JSON, never the window's")
    void noTimeIsOmitted() throws Exception {
        LocalDate date = LocalDate.of(2026, 12, 27);
        AskSnapshot snapshot = sunrise(date, date.atTime(8, 19), at(2L, "Low Hauxley", 4, null));

        JsonNode spot = mapper.readTree(tools(snapshot)
                .rankSpots(new RankSpotsArgs(null, null, null, null, null, 8)).content()).get("spots").get(0);
        JsonNode place = mapper.readTree(tools(snapshot)
                .lookUpPlace(new LookUpPlaceArgs("Low Hauxley", null)).content()).get("places").get(0);

        assertThat(spot.get("name").asText()).isEqualTo("Low Hauxley");
        assertThat(spot.has("time")).isFalse();
        assertThat(place.get("name").asText()).isEqualTo("Low Hauxley");
        assertThat(place.has("time")).isFalse();
    }

    @Test
    @DisplayName("an earlier pick's line in a follow-up carries the place's own time")
    void threadPickLineCarriesThePlacesTime() {
        LocalDate date = LocalDate.of(2026, 12, 27);
        AskSnapshot snapshot = sunrise(date, date.atTime(8, 19), at(2L, "Low Hauxley", 4, date.atTime(8, 33)));
        ThreadExchange earlier = new ThreadExchange("sunrise?", "Low Hauxley.",
                List.of(new ThreadExchange.PickRef(2L, "2026-12-27_sunrise")), List.of(),
                AskFixtures.GENERATED_AT, false);

        AskThreadContext context = AskThreadContext.of(new AskThread(List.of(earlier)), snapshot, AskScope.ALL,
                tools(snapshot), mock(AskLocationNames.class), false, false);

        assertThat(context.exchanges().getFirst().pickLines().getFirst())
                .contains(" sunrise at 08:33 · rated 4").doesNotContain("08:19");
    }

    @Test
    @DisplayName("both prompts say to quote only a place's own time, and the list_windows description that its "
            + "time is the earliest across all places")
    void promptAndToolSayWhoseTimeItIs() {
        AskPromptBuilder builder = new AskPromptBuilder();
        String rule = "Sunrise and sunset times differ from place to place. For a named place, quote only the "
                + "time on that place's own row. A sunrise or sunset window's time is the earliest across all "
                + "places: with no named place, give it only as \"from HH:mm\". If a named place's row has no "
                + "time, give none.";

        for (boolean hasUser : new boolean[] {true, false}) {
            String prompt = builder.systemPrompt(LocalDate.of(2026, 12, 27), TestScopes.of(), null, hasUser)
                    .replaceAll("\\s+", " ");
            assertThat(prompt).contains(rule);
            assertThat(AskToolSchemas.tools(hasUser, false).stream()
                    .filter(t -> t.name().equals(AskToolSchemas.LIST_WINDOWS)).findFirst().orElseThrow()
                    .description().orElseThrow())
                    .contains("A sunrise or sunset window's time is the earliest across all places, not any "
                            + "one place's.");
        }
    }
}
