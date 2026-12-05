package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ask.AskTools.LookUpPlaceArgs;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/** A null entry in {@code windowIds} is an unknown id, not a crash. */
class AskLookUpPlaceNullWindowIdTest {

    @Test
    @DisplayName("a null window id fails as an unknown id, with the same text as any other")
    void nullWindowIdIsAnUnknownId() {
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, null, AskFixtures.region("Coast", true,
                        AskFixtures.slot(1L, "Bamburgh", 4)))), List.of()));
        AskTools tools = new AskTools(snapshot, new AskUserContext(7L, UserRole.PRO_USER, true), AskScope.ALL,
                mock(DriveTimeResolver.class), new ObjectMapper());

        AskToolResult<?> result = tools.lookUpPlace(new LookUpPlaceArgs("bamburgh", Arrays.asList((String) null)));

        assertThat(result.error()).isTrue();
        assertThat(result.content()).isEqualTo("Unknown window id 'null'. Call list_windows for the valid ids.");
    }

    @Test
    @DisplayName("null arguments fail as a missing name")
    void nullArgsIsAMissingName() {
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, null, AskFixtures.region("Coast", true,
                        AskFixtures.slot(1L, "Bamburgh", 4)))), List.of()));
        AskTools tools = new AskTools(snapshot, new AskUserContext(7L, UserRole.PRO_USER, true), AskScope.ALL,
                mock(DriveTimeResolver.class), new ObjectMapper());

        AskToolResult<?> result = tools.lookUpPlace(null);

        assertThat(result.error()).isTrue();
        assertThat(result.content()).isEqualTo("name is required.");
    }
}
