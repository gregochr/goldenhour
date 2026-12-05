package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.gregochr.goldenhour.service.ask.AskNightFixtures.TONIGHT;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.astro;
import static com.gregochr.goldenhour.service.ask.AskNightFixtures.astroNight;
import static com.gregochr.goldenhour.service.ask.AskWarningFixtures.ATTRIBUTION;
import static com.gregochr.goldenhour.service.ask.AskWarningFixtures.FROM;
import static com.gregochr.goldenhour.service.ask.AskWarningFixtures.TO;
import static com.gregochr.goldenhour.service.ask.AskWarningFixtures.URL;
import static com.gregochr.goldenhour.service.ask.AskWarningFixtures.served;
import static com.gregochr.goldenhour.service.ask.AskWarningFixtures.twoRegions;
import static com.gregochr.goldenhour.service.ask.AskWarningFixtures.warning;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * Which warnings a scoped typed conversation is shown ({@code WarningFactsBuilder}): those covering a place the
 * question's scope holds in a solar window or a night, with only those places named, and each line the Met Office
 * wrote or nothing.
 */
class WarningFactsBuilderTest {

    private static final AskUserContext PRO = new AskUserContext(7L, UserRole.PRO_USER, true);
    private static final Map<Long, AskLocationNames.Place> PLACES = Map.of(
            1L, new AskLocationNames.Place("Whitby", 54.48, -0.61),
            3L, new AskLocationNames.Place("Hawes", 54.30, -2.20),
            20L, new AskLocationNames.Place("Bamburgh", 55.60, -1.71));

    private final ObjectMapper mapper = new ObjectMapper();
    private final DriveTimeResolver driveTimes = mock(DriveTimeResolver.class);

    /** Coast (Whitby 1) and Dales (Hawes 3) by day, and Bamburgh (20, Coast) among tonight's astro places. */
    private static AskSnapshot withNight(AskSnapshot.Warning... warnings) {
        return AskNightFixtures.withNights(twoRegions(), null,
                astroNight(TONIGHT, astro(20L, "Bamburgh", "Coast", 4, 3)))
                .withWarnings(served(warnings));
    }

    private JsonNode facts(AskSnapshot snapshot) throws Exception {
        AskTools tools = new AskTools(snapshot, PRO, TestScopes.of("Coast"), driveTimes, mapper, () -> PLACES);
        AskToolResult<AskTools.ListWindowsResult> result = tools.listWindows();
        assertThat(result.error()).as(result.content()).isFalse();
        return mapper.readTree(result.content()).get("warnings");
    }

    @Test
    @DisplayName("a warning covering only a place of a night in scope is shown, naming that night place")
    void aWarningOverANightPlaceInScopeIsShown() throws Exception {
        JsonNode block = facts(withNight(warning("W-NIGHT", "AMBER", List.of("WIND"), 20L)));

        assertThat(block.get("inForce")).hasSize(1);
        assertThat(block.get("inForce").get(0).get("id").asText()).isEqualTo("W-NIGHT");
        assertThat(block.get("inForce").get(0).get("places")).extracting(JsonNode::asText)
                .containsExactly("Bamburgh");
    }

    @Test
    @DisplayName("a warning over a place outside the scope is not shown, and one that also covers a place in scope "
            + "names only the in-scope place")
    void placesOutsideTheScopeAreLeftOut() throws Exception {
        JsonNode block = facts(withNight(warning("W-DALES", "RED", List.of("SNOW"), 3L),
                warning("W-BOTH", "AMBER", List.of("SNOW"), 1L, 3L)));

        assertThat(block.get("inForce")).hasSize(1);
        JsonNode both = block.get("inForce").get(0);
        assertThat(both.get("id").asText()).isEqualTo("W-BOTH");
        assertThat(both.get("places")).extracting(JsonNode::asText).containsExactly("Whitby");
    }

    @Test
    @DisplayName("when no warning covers a place in scope the conversation shows none at all")
    void noWarningInScopeShowsNothing() throws Exception {
        JsonNode block = facts(withNight(warning("W-DALES", "RED", List.of("SNOW"), 3L)));

        assertThat(block).isNull();
    }

    @Test
    @DisplayName("blank expectation lines and a missing headline are left out, and an update is marked")
    void blankLinesAndAMissingHeadlineAreOmitted() throws Exception {
        AskSnapshot.Warning update = new AskSnapshot.Warning("W-UPD", "2.0", "AMBER", List.of("SNOW"), FROM, TO,
                null, List.of("   ", "Real line."), true, Set.of(1L));
        AskSnapshot snapshot = twoRegions().withWarnings(
                new AskSnapshot.Warnings(true, false, List.of(update), URL, ATTRIBUTION));

        JsonNode item = facts(snapshot).get("inForce").get(0);

        assertThat(item.has("headline")).isFalse();
        assertThat(item.get("updated").asBoolean()).isTrue();
        assertThat(item.get("whatToExpect")).extracting(JsonNode::asText).containsExactly("Real line.");
    }
}
