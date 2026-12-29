package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.service.ask.AskTools.NightSpotInfo;
import com.gregochr.goldenhour.service.ask.AskTools.RankNightSpotsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.RankNightSpotsResult;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/** Unit tests for {@link StubNightScript} against a stubbed {@link AskTools}. */
class StubNightScriptTest {

    private final AskTools tools = mock(AskTools.class);

    private static NightSpotInfo spot(long id, String name, String astroWindow, Integer astroStars,
            String auroraWindow, Integer auroraStars, String clearSky) {
        return new NightSpotInfo(id, name, "Region", astroWindow, auroraWindow, null, null, 3, astroStars,
                clearSky, null, null, auroraStars, null, null, null, null);
    }

    private static RankNightSpotsArgs request(String night, String kind) {
        return new RankNightSpotsArgs(night, kind, null, null, null, null, null, AskTools.MAX_NIGHT_SPOTS);
    }

    private void returns(RankNightSpotsArgs expected, String when, Boolean auroraAvailable,
            NightSpotInfo... spots) {
        when(tools.rankNightSpots(expected)).thenReturn(new AskToolResult<>(false, "ok",
                new RankNightSpotsResult("tonight", when, List.of(spots), null, auroraAvailable, null, null, null)));
    }

    @Test
    @DisplayName("a rank_night_spots error stops the stub with its content")
    void toolErrorFails() {
        when(tools.rankNightSpots(request("tonight", "any")))
                .thenReturn(AskToolResult.error("boom"));

        assertThatThrownBy(() -> StubNightScript.nightAnswer("stars", tools))
                .isInstanceOf(StubFailure.class)
                .hasMessage("rank_night_spots returned an error: boom");
    }

    @Test
    @DisplayName("an astro-rated spot is picked at its astro window, with the clear-sky note and Bortle class")
    void astroSpotIsPicked() throws StubFailure {
        returns(request("tonight", "any"), "tonight", null,
                spot(1L, "Kielder", "2026-10-05_astro", 4, null, null, "Clear all night"));

        AskAnswerValidator.Raw raw = StubNightScript.nightAnswer("stars", tools);

        verify(tools).rankNightSpots(request("tonight", "any"));
        assertThat(raw.summary()).isEqualTo("Kielder looks best for the night sky tonight.");
        assertThat(raw.picks()).singleElement().satisfies(p -> {
            assertThat(p.windowId()).isEqualTo("2026-10-05_astro");
            assertThat(p.why()).isEqualTo("Rated Worth it for stargazing: Clear all night. Bortle 3.");
        });
    }

    @Test
    @DisplayName("a second and third place follow the first in the summary, and the served 'when' is used")
    void severalPlacesAreNamed() throws StubFailure {
        returns(request("tomorrow", "any"), "tomorrow night", null,
                spot(1L, "A", "w1", 5, null, null, null),
                spot(2L, "B", "w2", 4, null, null, null),
                spot(1L, "A", "w1", 5, null, null, null));

        AskAnswerValidator.Raw raw = StubNightScript.nightAnswer("stars tomorrow", tools);

        verify(tools).rankNightSpots(request("tomorrow", "any"));
        assertThat(raw.summary()).isEqualTo("A looks best for the night sky tomorrow night, followed by B.");
        assertThat(raw.picks()).hasSize(2);
    }

    @Test
    @DisplayName("a spot under the astro bar falls back to its aurora window, worded for the northern lights")
    void auroraFallback() throws StubFailure {
        returns(request("tonight", "any"), null, null,
                spot(1L, "Moor", "w-astro", 3, "w-aurora", 3, "Clear"));

        AskAnswerValidator.Raw raw = StubNightScript.nightAnswer("stars", tools);

        assertThat(raw.picks()).singleElement().satisfies(p -> {
            assertThat(p.windowId()).isEqualTo("w-aurora");
            assertThat(p.why()).isEqualTo("Rated Maybe for the northern lights. Bortle 3.");
        });
    }

    @Test
    @DisplayName("an aurora question looks at the aurora window alone, even when the astro one qualifies")
    void auroraKindIgnoresAstro() throws StubFailure {
        returns(request("tonight", "aurora"), "tonight", true, spot(1L, "Moor", "w-astro", 5, "w-aurora", 3, null));

        AskAnswerValidator.Raw raw = StubNightScript.nightAnswer("northern lights", tools);

        verify(tools).rankNightSpots(request("tonight", "aurora"));
        assertThat(raw.picks()).singleElement().satisfies(p -> assertThat(p.windowId()).isEqualTo("w-aurora"));
    }

    @Test
    @DisplayName("a spot with no pickable figure is skipped, and aurora being unavailable is said so")
    void nothingPickableForAuroraWithoutAccess() throws StubFailure {
        returns(request("tonight", "aurora"), "tonight", Boolean.FALSE,
                spot(1L, "Moor", "w-astro", 2, "w-aurora", 2, null),
                spot(2L, "Fell", null, null, null, null, null));

        AskAnswerValidator.Raw raw = StubNightScript.nightAnswer("northern lights", tools);

        assertThat(raw.picks()).isEmpty();
        assertThat(raw.summary()).isEqualTo("Nothing is rated well enough for the night sky tonight in the "
                + "forecast. Aurora ratings are a Pro feature.");
    }

    @Test
    @DisplayName("nothing pickable on a non-aurora question gets no Pro note, and a null 'when' falls back to "
            + "the night asked for")
    void nothingPickableWithoutTheNote() throws StubFailure {
        returns(request("tomorrow", "any"), null, Boolean.FALSE);

        AskAnswerValidator.Raw raw = StubNightScript.nightAnswer("stars tomorrow", tools);

        assertThat(raw.summary())
                .isEqualTo("Nothing is rated well enough for the night sky tomorrow in the forecast.");
    }
}
