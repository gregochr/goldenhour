package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static com.gregochr.goldenhour.service.ask.ClaudeAskEngineTest.todayThenDay2;
import static com.gregochr.goldenhour.service.ask.ClaudeAskEngineTest.twoDaySnapshot;
import static com.gregochr.goldenhour.service.ask.ClaudeAskEngineTest.weatherRuledOut;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * {@link QuestionWindows}: which night, if any, the Map's window id names for the system prompt, and which
 * covered days have nothing worth going to. The rest is covered through {@code run} by the engine tests.
 */
class QuestionWindowsTest {

    private static final AskUserContext PRO = new AskUserContext(7L, UserRole.PRO_USER, true);
    private static final AskUserContext LITE = new AskUserContext(8L, UserRole.LITE_USER, false);
    private static final String WINDOW = "2026-10-05_sunset";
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
        assertThat(QuestionWindows.contextNight(question(null), snapshotWithNights(), PRO)).isNull();
    }

    @Test
    @DisplayName("a window id the snapshot does not hold names no night")
    void unknownWindowIdNamesNoNight() {
        assertThat(QuestionWindows.contextNight(question("2026-10-09_astro"), snapshotWithNights(), PRO)).isNull();
    }

    @Test
    @DisplayName("an astro night is named for a reader who may not see aurora")
    void astroNightIsNamedForLite() {
        AskSnapshot.Night night = QuestionWindows.contextNight(question(ASTRO_ID), snapshotWithNights(), LITE);

        assertThat(night.id()).isEqualTo(ASTRO_ID);
        assertThat(night.kind()).isEqualTo(AskWindowKind.ASTRO);
    }

    @Test
    @DisplayName("an aurora night is named for a reader who may see aurora")
    void auroraNightIsNamedForPro() {
        AskSnapshot.Night night = QuestionWindows.contextNight(question(AURORA_ID), snapshotWithNights(), PRO);

        assertThat(night.id()).isEqualTo(AURORA_ID);
        assertThat(night.kind()).isEqualTo(AskWindowKind.AURORA);
    }

    @Test
    @DisplayName("an aurora night names no night for a reader who may not see aurora")
    void auroraNightIsHiddenFromLite() {
        assertThat(QuestionWindows.contextNight(question(AURORA_ID), snapshotWithNights(), LITE)).isNull();
    }

    // -- the covered days with nothing worth going to --------------------------------------

    @Test
    @DisplayName("the empty covered dates: a day with no 4-star place in scope and mostly scored, never the BEST "
            + "BET's, earliest first, and an id the snapshot lacks adds nothing")
    void emptyCoveredDates() {
        BriefingWindow.Pick best = AskFixtures.pick(BriefingWindow.PickKind.BEST, "Northumberland", "A", 1L);
        BriefingRegion ruledOutA = weatherRuledOut("Northumberland");
        BriefingRegion ruledOutB = weatherRuledOut("Teesdale");
        List<String> covered = List.of("2026-10-06_sunset", WINDOW, "2099-01-01_sunset");

        // Tomorrow is ruled out by the weather: scored and poor, so it is named.
        assertThat(QuestionWindows.emptyCoveredDates(covered, todayThenDay2(null, ruledOutA, ruledOutB),
                AskScope.ALL)).containsExactly(TODAY.plusDays(1));
        // A day with a 4-star place in scope is never named.
        assertThat(QuestionWindows.emptyCoveredDates(covered, twoDaySnapshot(null), AskScope.ALL)).isEmpty();
        // Today is ruled out too, but its window carries the BEST BET: left out.
        AskSnapshot bothOut = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, best, ruledOutA, ruledOutB),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null, ruledOutA, ruledOutB)), List.of()));
        assertThat(QuestionWindows.emptyCoveredDates(covered, bothOut, AskScope.ALL))
                .containsExactly(TODAY.plusDays(1));
        AskSnapshot bothOutNoBest = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, null, ruledOutA, ruledOutB),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null, ruledOutA, ruledOutB)), List.of()));
        assertThat(QuestionWindows.emptyCoveredDates(covered, bothOutNoBest, AskScope.ALL))
                .containsExactly(TODAY, TODAY.plusDays(1));
        assertThat(QuestionWindows.emptyCoveredDates(List.of(), bothOutNoBest, AskScope.ALL)).isEmpty();
    }

    @Test
    @DisplayName("a mostly thin or not-scored day with no game-on place is unlooked-at, not empty; so is a "
            + "window with no spread")
    void mostlyUnlookedDayOrNoSpreadIsNotEmpty() {
        List<String> covered = List.of("2026-10-06_sunset");
        BriefingRegion thin = AskFixtures.region("Teesdale", false, AskFixtures.slot(10L, "Hamsterley", 2));
        // Two of three in-scope regions are thin or not scored; one is ruled out by the weather.
        AskSnapshot mostlyUnlooked = todayThenDay2(null, thin,
                AskFixtures.blankedRegion("Cumbria", CoverageReason.UNKNOWN), weatherRuledOut("Northumberland"));
        assertThat(QuestionWindows.emptyCoveredDates(covered, mostlyUnlooked, AskScope.ALL)).isEmpty();
        // Half unlooked is not "mostly scored" either.
        AskSnapshot halfUnlooked = todayThenDay2(null, thin, weatherRuledOut("Northumberland"));
        assertThat(QuestionWindows.emptyCoveredDates(covered, halfUnlooked, AskScope.ALL)).isEmpty();
        // Fewer than half (one thin, two ruled out) is.
        AskSnapshot mostlyScored = todayThenDay2(null, thin, weatherRuledOut("Northumberland"),
                weatherRuledOut("Cumbria"));
        assertThat(QuestionWindows.emptyCoveredDates(covered, mostlyScored, AskScope.ALL))
                .containsExactly(TODAY.plusDays(1));
        // A window with no spread (an id the snapshot lacks, or no region in scope) is not empty.
        assertThat(QuestionWindows.emptyCoveredDates(covered, todayThenDay2(null), AskScope.ALL)).isEmpty();
    }
}
