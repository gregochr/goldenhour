package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * {@link ClaudeAskEngine#contextNight}: which night, if any, the Map's window id names for the system
 * prompt. The loop around it is covered through {@code run} by the other engine tests.
 */
class ClaudeAskEngineStepsTest {

    private static final AskUserContext PRO = new AskUserContext(7L, UserRole.PRO_USER, true);
    private static final AskUserContext LITE = new AskUserContext(8L, UserRole.LITE_USER, false);
    private static final String ASTRO_ID = "2026-10-05_astro";
    private static final String AURORA_ID = "2026-10-05_aurora";

    private static AskSnapshot snapshotWithNights() {
        BriefingRegion coast = AskFixtures.region("Northumberland", true,
                AskFixtures.coastal(1L, "Bamburgh", 5, "HIGH", true), AskFixtures.slot(2L, "Cheviot Edge", 4));
        DailyBriefingResponse briefing = AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, coast)), List.of());
        return AskNightFixtures.withNights(AskFixtures.snapshotOf(briefing), null,
                AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3)),
                AskNightFixtures.auroraNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.aurora(1L, "Bamburgh", "Northumberland", 5, 4, 3)));
    }

    private static AskQuestion question(String windowId) {
        return new AskQuestion("Best spot tonight?", "best spot tonight", windowId, AskScope.ALL, "plan");
    }

    @Test
    @DisplayName("a question with no window id names no night")
    void noWindowIdNamesNoNight() {
        assertThat(ClaudeAskEngine.contextNight(question(null), snapshotWithNights(), PRO)).isNull();
    }

    @Test
    @DisplayName("a window id the snapshot does not hold names no night")
    void unknownWindowIdNamesNoNight() {
        assertThat(ClaudeAskEngine.contextNight(question("2026-10-09_astro"), snapshotWithNights(), PRO)).isNull();
    }

    @Test
    @DisplayName("an astro night is named for a reader who may not see aurora")
    void astroNightIsNamedForLite() {
        AskSnapshot.Night night = ClaudeAskEngine.contextNight(question(ASTRO_ID), snapshotWithNights(), LITE);

        assertThat(night.id()).isEqualTo(ASTRO_ID);
        assertThat(night.kind()).isEqualTo(AskWindowKind.ASTRO);
    }

    @Test
    @DisplayName("an aurora night is named for a reader who may see aurora")
    void auroraNightIsNamedForPro() {
        AskSnapshot.Night night = ClaudeAskEngine.contextNight(question(AURORA_ID), snapshotWithNights(), PRO);

        assertThat(night.id()).isEqualTo(AURORA_ID);
        assertThat(night.kind()).isEqualTo(AskWindowKind.AURORA);
    }

    @Test
    @DisplayName("an aurora night names no night for a reader who may not see aurora")
    void auroraNightIsHiddenFromLite() {
        assertThat(ClaudeAskEngine.contextNight(question(AURORA_ID), snapshotWithNights(), LITE)).isNull();
    }
}
