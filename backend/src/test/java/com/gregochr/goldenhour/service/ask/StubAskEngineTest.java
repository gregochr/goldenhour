package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.model.comingup.ComingUpEntry;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.EclipseHotTopicStrategy;
import com.gregochr.goldenhour.service.ask.AskAnswerValidator.BestAnchor;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link StubAskEngine}: it answers from the real tools, its answers are held to the
 * real validator, and it honours scope, the context window and the Ready {@code BEST_*} anchor.
 */
class StubAskEngineTest {

    private static final String TODAY_SUNSET = "2026-10-05_sunset";
    private static final String TOMORROW_SUNRISE = "2026-10-06_sunrise";
    private static final AskUserContext USER = new AskUserContext(7L, UserRole.PRO_USER, true);

    private final DriveTimeResolver driveTimes = mock(DriveTimeResolver.class);
    private final AskAnswerValidator validator = new AskAnswerValidator();
    private final StubAskEngine engine =
            new StubAskEngine(validator, driveTimes, new ObjectMapper());

    // -- fixtures ---------------------------------------------------------------------------

    private static BriefingRegion coast() {
        return AskFixtures.region("Coast", true,
                AskFixtures.coastal(1L, "Whitby", 5, "HIGH", true),
                AskFixtures.coastal(2L, "Saltburn", 4, "LOW", false),
                AskFixtures.slot(3L, "Inland Edge", 4),
                AskFixtures.slot(4L, "Poor Moor", 2),
                AskFixtures.wood(5L, "Hollin Wood", 5));
    }

    private static BriefingRegion hills() {
        return AskFixtures.region("Hills", true, AskFixtures.slot(10L, "Hill Top", 3),
                AskFixtures.slot(11L, "High Crag", 4));
    }

    /** Today's sunset window then tomorrow's sunrise, both holding both regions. */
    private static AskSnapshot snapshot(BriefingWindow.Pick sunsetPick) {
        BriefingDay today = AskFixtures.sunsetDay(TODAY, sunsetPick, coast(), hills());
        BriefingWindow sunrise = AskFixtures.window(TODAY.plusDays(1).atTime(6, 0),
                DisplayVerdict.WORTH_IT, 4, null);
        BriefingDay tomorrow = AskFixtures.day(TODAY.plusDays(1),
                AskFixtures.summary(TargetType.SUNRISE, sunrise,
                        AskFixtures.region("Coast", true, AskFixtures.slot(1L, "Whitby", 3),
                                AskFixtures.slot(3L, "Inland Edge", 5)),
                        hills()));
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(today, tomorrow), List.of(
                AskFixtures.topic("AURORA", "Aurora tonight", "Kp 6 forecast", TODAY, List.of("Coast")),
                AskFixtures.topic("SNOW", "Snow on the tops", "Fresh snow above 600 m", TODAY.plusDays(1),
                        List.of("Hills")))));
    }

    private static AskQuestion question(String text) {
        return new AskQuestion(text, text.toLowerCase(), null, AskScope.ALL, "plan");
    }

    private AskRun run(String text) {
        return engine.run(question(text), snapshot(null), USER, AskRunOptions.none());
    }

    private static List<String> names(AskRun run) {
        return run.outcome().answer().picks().stream().map(AskPick::locationName).toList();
    }

    private static AskRunOptions threadOf(ThreadExchange.PickRef... picks) {
        return AskRunOptions.typed(new AskThread(List.of(new ThreadExchange("Where is the best spot?",
                "Whitby.", List.of(picks), List.of(), java.time.LocalDateTime.of(2026, 10, 5, 12, 0), false))));
    }

    @Test
    @DisplayName("a place the neighbour guard marked is not offered by the stub, though it is the best-rated")
    void markedPlaceIsNotOffered() {
        BriefingRegion marked = AskFixtures.region("Coast", true,
                AskFixtures.outlier(AskFixtures.coastal(1L, "Whitby", 5, "HIGH", true)),
                AskFixtures.slot(3L, "Inland Edge", 4));
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, marked)), List.of()));

        AskRun run = engine.run(question("Where is the best spot?"), snapshot, USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(names(run)).containsExactly("Inland Edge");
    }

    // -- the thread -------------------------------------------------------------------------

    @Test
    @DisplayName("a follow-up ranks the thread's still-eligible picks, best first, with no tool call - and "
            + "names no place the thread did not")
    void aFollowUpRanksTheThreadsPicks() {
        AskRun run = engine.run(question("Rank those"), snapshot(null), USER, threadOf(
                new ThreadExchange.PickRef(2L, TODAY_SUNSET), new ThreadExchange.PickRef(3L, TODAY_SUNSET),
                new ThreadExchange.PickRef(4L, TODAY_SUNSET)));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(names(run)).containsExactly("Inland Edge", "Saltburn");
        assertThat(run.outcome().answer().summary())
                .isEqualTo("Of your earlier options, Inland Edge at today sunset ranks first, rated Worth it, "
                        + "then Saltburn.");
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("submit_answer");
        assertThat(run.outcome().turns()).isEqualTo(1);
    }

    @Test
    @DisplayName("the ranking is rank_spots' own order: rating first, so a better-rated earlier pick leads")
    void followUpRankingUsesTheRankSpotsOrder() {
        AskRun run = engine.run(question("Which is best of those?"), snapshot(null), USER, threadOf(
                new ThreadExchange.PickRef(2L, TODAY_SUNSET), new ThreadExchange.PickRef(1L, TODAY_SUNSET),
                new ThreadExchange.PickRef(11L, TODAY_SUNSET)));

        assertThat(names(run)).containsExactly("Whitby", "High Crag", "Saltburn");
        assertThat(run.outcome().answer().summary())
                .contains("Whitby at today sunset ranks first, rated Worth it (Standout)")
                .contains("then High Crag and Saltburn.");
    }

    @Test
    @DisplayName("an earlier pick whose window has gone, or whose rating has fallen, is not ranked; with none "
            + "left the stub falls back to its ordinary script, the same as a fresh question")
    void noEarlierPickLeft_fallsBackToTheScript() {
        AskRunOptions gone = threadOf(new ThreadExchange.PickRef(1L, "2026-10-04_sunset"),
                new ThreadExchange.PickRef(4L, TODAY_SUNSET));

        AskRun followUp = engine.run(question("Where is the best spot?"), snapshot(null), USER, gone);
        AskRun fresh = run("Where is the best spot?");

        assertThat(followUp.outcome()).isEqualTo(fresh.outcome());
        assertThat(followUp.trace()).extracting(AskTools.ToolCall::tool).contains("rank_spots");
    }

    @Test
    @DisplayName("an earlier pick outside the follow-up's scope is not ranked")
    void earlierPickOutsideScope_isNotRanked() {
        AskQuestion coastOnly = new AskQuestion("Rank those", "rank those", null, TestScopes.of("Coast"), "plan");

        AskRun run = engine.run(coastOnly, snapshot(null), USER, threadOf(
                new ThreadExchange.PickRef(11L, TODAY_SUNSET), new ThreadExchange.PickRef(2L, TODAY_SUNSET)));

        assertThat(names(run)).containsExactly("Saltburn");
    }

    @Test
    @DisplayName("a follow-up that points back at the earlier picks but asks for a new day and the coast is "
            + "a new-place question: rank_spots runs for that day, and the earlier picks are not repeated")
    void newPlacesQuestionRerunsRankSpots() {
        AskRun run = engine.run(question("neither of those; coastal spots tonight"), snapshot(null), USER,
                threadOf(new ThreadExchange.PickRef(3L, TODAY_SUNSET)));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).contains("rank_spots");
        assertThat(run.outcome().answer().picks()).extracting(AskPick::windowId).containsOnly(TODAY_SUNSET);
        assertThat(names(run)).containsExactly("Whitby", "Saltburn").doesNotContain("Inland Edge");
    }

    @Test
    @DisplayName("a question that never points back at the earlier options runs the ordinary script even with "
            + "a live thread, and a window of its own makes it a new-place question too")
    void noBackReference_orAWindow_runsTheOrdinaryScript() {
        AskRunOptions thread = threadOf(new ThreadExchange.PickRef(2L, TODAY_SUNSET));

        AskRun plain = engine.run(question("Where is the best spot?"), snapshot(null), USER, thread);
        AskQuestion inWindow = new AskQuestion("rank those", "rank those", TOMORROW_SUNRISE, AskScope.ALL, "map");
        AskRun windowed = engine.run(inWindow, snapshot(null), USER, thread);

        assertThat(plain.trace()).extracting(AskTools.ToolCall::tool).contains("rank_spots");
        assertThat(names(plain)).contains("Whitby");
        assertThat(windowed.trace()).extracting(AskTools.ToolCall::tool).contains("rank_spots");
        assertThat(windowed.outcome().answer().picks()).extracting(AskPick::windowId)
                .containsOnly(TOMORROW_SUNRISE);
    }

    @Test
    @DisplayName("a follow-up that turns the earlier places down is a new-place question even though 'those' "
            + "points back: rank_spots runs and the turned-down places are not offered")
    void turnedDownFollowUpExcludesTheEarlierPlaces() {
        AskRun run = engine.run(question("neither of those, what is the best sunset?"), snapshot(null), USER,
                threadOf(new ThreadExchange.PickRef(1L, TODAY_SUNSET), new ThreadExchange.PickRef(2L, TODAY_SUNSET)));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).contains("rank_spots");
        assertThat(names(run)).isNotEmpty().doesNotContain("Whitby", "Saltburn");
    }

    @Test
    @DisplayName("turned down with every eligible place already given: the stub's answer is the honest "
            + "can't-answer naming what is missing")
    void turnedDownEveryPlace_isACant() {
        AskRun run = engine.run(question("something else, in the hills"), snapshot(null), USER,
                threadOf(new ThreadExchange.PickRef(1L, TODAY_SUNSET), new ThreadExchange.PickRef(2L, TODAY_SUNSET),
                        new ThreadExchange.PickRef(3L, TODAY_SUNSET), new ThreadExchange.PickRef(11L, TODAY_SUNSET),
                        new ThreadExchange.PickRef(10L, TODAY_SUNSET)));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.CANT);
        assertThat(run.outcome().answer().missing()).isEqualTo(AskAnswerValidator.TURNED_DOWN_MISSING);
    }

    @Test
    @DisplayName("'the other one' points back at the earlier options too")
    void theOtherOneRanksTheThread() {
        AskRun run = engine.run(question("What about the other one?"), snapshot(null), USER,
                threadOf(new ThreadExchange.PickRef(2L, TODAY_SUNSET)));

        assertThat(names(run)).containsExactly("Saltburn");
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("submit_answer");
    }

    @Test
    @DisplayName("an events word still sends a follow-up to the events script, thread or not")
    void eventsWordsBeatTheThread() {
        AskRun run = engine.run(question("any rare events?"), snapshot(null), USER,
                threadOf(new ThreadExchange.PickRef(2L, TODAY_SUNSET)));

        assertThat(run.outcome().answer().picks()).isEmpty();
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).contains("get_hot_topics");
    }

    // -- where and when ---------------------------------------------------------------------

    @Test
    @DisplayName("a where question gets the top three spots at different locations, best first, joined to "
            + "served facts, and a trace ending in submit_answer")
    void topThreeDistinctSpots() {
        AskRun run = run("Where is the best spot?");

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.reason()).isNull();
        assertThat(run.outcome().turns()).isEqualTo(1);
        assertThat(run.outcome().personal()).isFalse();
        List<AskPick> picks = run.outcome().answer().picks();
        // Whitby 5 (sunset), then the 5 at Inland Edge tomorrow, then Saltburn / High Crag at 4.
        assertThat(picks).extracting(AskPick::locationName).containsExactly("Whitby", "Inland Edge", "High Crag");
        assertThat(picks).extracting(AskPick::locationId).doesNotHaveDuplicates();
        assertThat(picks).extracting(AskPick::rank).containsExactly(1, 2, 3);
        assertThat(picks.getFirst().ratingAtAnswer()).isEqualTo(5);
        assertThat(picks.getFirst().regionName()).isEqualTo("Coast");
        assertThat(picks.getFirst().why())
                .contains("Rated Worth it (Standout) for").contains("today sunset").contains("tide suits");
        // The framing comes from the served spread, then the stub's own sentence about the picks.
        assertThat(run.outcome().answer().summary()).startsWith("Broadly worth going across every region")
                .contains("Whitby at today sunset looks strongest, rated Worth it (Standout)")
                .contains("followed by Inland Edge and High Crag");
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool)
                .containsExactly("rank_spots", "submit_answer");
    }

    @Test
    @DisplayName("the stub never offers a wood, a slot under 3 stars, or a region the sample gate refuses")
    void neverOffersWhatTheToolsRefuse() {
        BriefingRegion refused = AskFixtures.region("Thin", false, AskFixtures.slot(40L, "Forced A", 4),
                AskFixtures.slot(41L, "Forced B", 4));
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, coast(), refused)), List.of()));

        AskRun run = engine.run(question("best place"), snapshot, USER, AskRunOptions.none());

        assertThat(names(run)).doesNotContain("Hollin Wood", "Poor Moor", "Forced A", "Forced B");
    }

    @Test
    @DisplayName("scope: a question about one region is answered from that region only")
    void scopeNarrowsThePicks() {
        AskQuestion scoped = new AskQuestion("best spot", "best spot", null,
                AskScope.of(List.of(2L), Set.of("Hills")), "map");

        AskRun run = engine.run(scoped, snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().answer().picks()).extracting(AskPick::regionName).containsOnly("Hills");
        // Only the game-on place: Hill Top is a 3★, marginal, and the stub never fills a list with one.
        assertThat(names(run)).containsExactly("High Crag");
    }

    @Test
    @DisplayName("a context window restricts the ranking to that window; one not in the set is ignored")
    void contextWindow() {
        AskQuestion inWindow = new AskQuestion("best spot", "best spot", TOMORROW_SUNRISE, AskScope.ALL, "map");
        AskQuestion unknown = new AskQuestion("best spot", "best spot", "2031-01-01_sunrise", AskScope.ALL, "map");

        AskRun only = engine.run(inWindow, snapshot(null), USER, AskRunOptions.none());
        AskRun ignored = engine.run(unknown, snapshot(null), USER, AskRunOptions.none());

        assertThat(only.outcome().answer().picks()).extracting(AskPick::windowId).containsOnly(TOMORROW_SUNRISE);
        assertThat(ignored.outcome().answer().picks()).extracting(AskPick::windowId)
                .contains(TODAY_SUNSET, TOMORROW_SUNRISE);
    }

    @Test
    @DisplayName("coast and tide words narrow to coastal spots; high tide to HIGH water, low tide to LOW")
    void tideWords() {
        AskRun coastal = run("Best coastal spot?");
        AskRun high = run("Best coastal spot at high tide?");
        AskRun low = run("Where at low tide?");
        AskRun highWater = run("Where is best at high water?");
        AskRun lowWater = run("Where is best at low water?");

        assertThat(names(highWater)).containsExactly("Whitby");
        assertThat(names(lowWater)).containsExactly("Saltburn");
        assertThat(names(coastal)).containsExactlyInAnyOrder("Whitby", "Saltburn");
        assertThat(high.outcome().answer().picks()).extracting(AskPick::locationName).containsExactly("Whitby");
        assertThat(names(low)).containsExactly("Saltburn");
    }

    @Test
    @DisplayName("a tide-misaligned spot says what the water is at the event and never claims the tide suits it")
    void misalignedTideIsNotClaimed() {
        AskRun low = run("Where at low tide?");

        assertThat(low.outcome().answer().picks().getFirst().why())
                .contains("The tide is low at the event.").doesNotContain("suits");
    }

    @Test
    @DisplayName("nothing eligible is an honest answer with no picks, not an error and not a made-up pick")
    void nothingEligible() {
        BriefingRegion poor = AskFixtures.region("Poor", true, AskFixtures.slot(1L, "Grey", 2));
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, poor)), List.of()));

        AskRun run = engine.run(question("best spot"), snapshot, USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().answer().picks()).isEmpty();
        assertThat(run.outcome().answer().summary()).contains("none is Worth it");
    }

    @Test
    @DisplayName("an empty forecast (no windows at all) is the same honest answer")
    void noWindows() {
        AskSnapshot empty = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(), List.of()));

        AskRun run = engine.run(question("best spot"), empty, USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().answer().picks()).isEmpty();
    }

    @Test
    @DisplayName("a lone pick has a summary of its own and no 'followed by'")
    void singlePickSummary() {
        BriefingRegion one = AskFixtures.region("One", true, AskFixtures.slot(1L, "Only Spot", 4));
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, one)), List.of()));

        AskRun run = engine.run(question("best"), snapshot, USER, AskRunOptions.none());

        assertThat(run.outcome().answer().summary()).isEqualTo(
                "Broadly worth going across every region: 1 of 1 rated place is Worth it. "
                        + "Only Spot at today sunset looks strongest, rated Worth it.");
    }

    @Test
    @DisplayName("two picks are 'followed by' the second, with no 'and'")
    void twoPickSummary() {
        BriefingRegion two = AskFixtures.region("Two", true, AskFixtures.slot(1L, "First", 5),
                AskFixtures.slot(2L, "Second", 4));
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, two)), List.of()));

        AskRun run = engine.run(question("best"), snapshot, USER, AskRunOptions.none());

        assertThat(run.outcome().answer().summary()).endsWith("followed by Second.");
    }

    @Test
    @DisplayName("a window two days out is named by its weekday")
    void weekdayWords() {
        BriefingRegion one = AskFixtures.region("One", true, AskFixtures.slot(1L, "Only Spot", 4));
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY.plusDays(2), null, one)), List.of()));

        AskRun run = engine.run(question("best"), snapshot, USER, AskRunOptions.none());

        // 2026-10-07 is a Wednesday.
        assertThat(run.outcome().answer().picks().getFirst().why()).contains("Wednesday sunset");
    }

    // -- day words and Ready windows ---------------------------------------------------------

    @Test
    @DisplayName("a day word in the question narrows the ranking to that day's windows, so the Ready "
            + "questions answer about the right day locally; a word naming no window narrows nothing")
    void dayWordsNarrowTheWindows() {
        assertThat(run("Best spot tonight?").outcome().answer().picks()).extracting(AskPick::windowId)
                .containsOnly(TODAY_SUNSET);
        assertThat(run("Best spot today?").outcome().answer().picks()).extracting(AskPick::windowId)
                .containsOnly(TODAY_SUNSET);
        assertThat(run("Best spot tomorrow morning?").outcome().answer().picks()).extracting(AskPick::windowId)
                .containsOnly(TOMORROW_SUNRISE);
        // 2026-10-06 is a Tuesday; no window is on a Saturday, so nothing is narrowed.
        assertThat(run("Best spot on Tuesday?").outcome().answer().picks()).extracting(AskPick::windowId)
                .containsOnly(TOMORROW_SUNRISE);
        assertThat(run("Best spot on Saturday?").outcome().answer().picks()).extracting(AskPick::windowId)
                .contains(TODAY_SUNSET, TOMORROW_SUNRISE);
        assertThat(run("Best spot this weekend?").outcome().answer().picks()).extracting(AskPick::windowId)
                .contains(TODAY_SUNSET, TOMORROW_SUNRISE);
    }

    @Test
    @DisplayName("a Ready anchor names the windows the question is about: every pick is on one of them, "
            + "not only the first")
    void anchorNarrowsTheWholeRanking() {
        AskRunOptions anchored = AskRunOptions.ready(900L, new BestAnchor(Set.of(TOMORROW_SUNRISE)));

        AskRun run = engine.run(question("Best spot in the next few days?"), snapshot(null),
                AskUserContext.userLess(), anchored);

        assertThat(run.outcome().answer().picks()).extracting(AskPick::windowId).containsOnly(TOMORROW_SUNRISE);
    }

    // -- the BEST anchor ---------------------------------------------------------------------

    @Test
    @DisplayName("BEST_*: pick 1 is on the BEST BET window, led by the BEST BET location, even when another "
            + "window holds a higher rating")
    void bestAnchorLeads() {
        // Today's sunset BEST BET is Saltburn (4); tomorrow's sunrise holds a 5 at Inland Edge.
        BriefingWindow.Pick best = AskFixtures.pick(BriefingWindow.PickKind.BEST, "Coast", "Saltburn", 2L);
        AskRunOptions anchored = AskRunOptions.ready(900L, new BestAnchor(Set.of(TODAY_SUNSET)));

        AskRun run = engine.run(question("Best spot tonight?"), snapshot(best), AskUserContext.userLess(), anchored);

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        List<AskPick> picks = run.outcome().answer().picks();
        assertThat(picks.getFirst().windowId()).isEqualTo(TODAY_SUNSET);
        assertThat(picks.getFirst().locationName()).isEqualTo("Saltburn");
        assertThat(picks).extracting(AskPick::locationId).doesNotHaveDuplicates();
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool)
                .containsExactly("rank_spots", "rank_spots", "submit_answer");
    }

    @Test
    @DisplayName("BEST_*: an anchor whose windows carry no BEST BET leaves the ordinary ranking alone")
    void anchorWithoutBestBet() {
        AskRunOptions anchored = AskRunOptions.ready(900L, new BestAnchor(Set.of(TODAY_SUNSET)));

        AskRun run = engine.run(question("Best spot tonight?"), snapshot(null), AskUserContext.userLess(), anchored);

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(names(run).getFirst()).isEqualTo("Whitby");
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("rank_spots", "submit_answer");
    }

    @Test
    @DisplayName("a Ready conversation is billed to nothing by the stub, but needs its run id, as the Claude "
            + "engine does; a typed one must not carry one")
    void optionsContract() {
        AskQuestion q = question("best spot");

        assertThatThrownBy(() -> engine.run(q, snapshot(null), AskUserContext.userLess(), AskRunOptions.none()))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("ASK_READY");
        assertThatThrownBy(() -> engine.run(q, snapshot(null), USER, AskRunOptions.ready(900L, null)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("daily ASK run");
        assertThat(engine.run(q, snapshot(null), AskUserContext.userLess(), AskRunOptions.ready(900L, null))
                .outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(engine.run(q, snapshot(null), USER, null).outcome().status()).isEqualTo(AskOutcome.Status.OK);
    }

    @Test
    @DisplayName("a blank question is a FAILED run with no tool call")
    void blankQuestion() {
        AskRun run = run("   ");

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("empty");
        assertThat(run.trace()).isEmpty();
        verifyNoInteractions(driveTimes);
    }

    // -- events -----------------------------------------------------------------------------

    @Test
    @DisplayName("a rare-events question is answered from the topics and the Coming up feed, with served labels")
    void eventsFromBothTools() {
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(), List.of(
                        AskFixtures.topic("AURORA", "Aurora tonight", "Kp 6 forecast", TODAY, List.of()))),
                List.of(AskSnapshotBuilderTest.almanacEntry("meteor", "Orionid meteor shower",
                        TODAY.plusDays(16), TODAY.plusDays(17), "Peaks overnight")));

        AskRun run = engine.run(question("Any rare events coming up?"), snapshot, USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().answer().picks()).isEmpty();
        assertThat(run.outcome().answer().events()).extracting(AskEvent::type)
                .containsExactly("AURORA", "METEOR");
        assertThat(run.outcome().answer().events()).extracting(AskEvent::label)
                .containsExactly("Aurora tonight", "Orionid meteor shower");
        assertThat(run.outcome().answer().summary()).isEqualTo(
                "Coming up in the forecast: Aurora tonight, Orionid meteor shower.");
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool)
                .containsExactly("get_hot_topics", "get_coming_up", "submit_answer");
    }

    @Test
    @DisplayName("a topical keyword keeps only matching events; the served solar-eclipse safety note rides along")
    void topicalFilterAndSafetyNote() {
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(), List.of(
                        AskFixtures.topic("AURORA", "Aurora tonight", "Kp 6 forecast", TODAY, List.of()))),
                List.of(AskSnapshotBuilderTest.almanacEntry("eclipse", "Partial solar eclipse",
                        TODAY.plusDays(40), TODAY.plusDays(40), "A partial eclipse")));

        AskRun run = engine.run(question("Is there an eclipse soon?"), snapshot, USER, AskRunOptions.none());

        assertThat(run.outcome().answer().events()).singleElement().satisfies(e -> {
            assertThat(e.type()).isEqualTo("ECLIPSE");
            assertThat(e.safetyNote()).isEqualTo(EclipseHotTopicStrategy.SAFETY_NOTE);
        });
    }

    @Test
    @DisplayName("a topical keyword with no matching event says so, and offers no event")
    void topicalNoMatch() {
        AskRun run = run("Any aurora?");
        AskRun none = engine.run(question("Any meteor showers?"), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().answer().events()).extracting(AskEvent::type).containsExactly("AURORA");
        assertThat(none.outcome().answer().events()).isEmpty();
        assertThat(none.outcome().answer().summary())
                .isEqualTo("Nothing about meteor is showing in the forecast right now.");
    }

    @Test
    @DisplayName("snow is matched on the topic's label and detail as well as its type")
    void snowByLabel() {
        AskRun run = run("Is there snow on the tops?");

        assertThat(run.outcome().answer().events()).extracting(AskEvent::type).containsExactly("SNOW");
    }

    @Test
    @DisplayName("a topical keyword is also matched in an event's detail; an event with no detail that does not "
            + "match is left out")
    void keywordMatchedInTheDetailOnly() {
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(), List.of(
                AskFixtures.topic("WEATHER", "Cold snap", "Fresh snow above 600 m", TODAY, List.of()),
                AskFixtures.topic("DUST", "Dust haze", null, TODAY, List.of()))));

        AskRun run = engine.run(question("Is there snow about?"), snapshot, USER, AskRunOptions.none());

        assertThat(run.outcome().answer().events()).extracting(AskEvent::type).containsExactly("WEATHER");
        assertThat(run.outcome().answer().events().getFirst().why()).isEqualTo("Fresh snow above 600 m");
    }

    @Test
    @DisplayName("an events question with no events at all is an honest, generic empty answer")
    void noEventsAtAll() {
        AskSnapshot empty = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(), List.of()));

        AskRun run = engine.run(question("Any rare events?"), empty, USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().answer().summary()).isEqualTo("No rare events are showing in the forecast right now.");
    }

    @Test
    @DisplayName("an event's reason is the first sentence of its served detail, or the whole detail when it has "
            + "no full stop to cut at")
    void eventReasonIsTheFirstServedSentence() {
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(), List.of(
                AskFixtures.topic("AURORA", "Aurora tonight", "Kp 6 forecast. Look north after dark.", TODAY,
                        List.of()),
                AskFixtures.topic("SNOW", "Snow", "  Fresh snow above 600 m  ", TODAY, List.of()),
                AskFixtures.topic("DUST", "Dust", "   ", TODAY, List.of()))));

        AskRun run = engine.run(question("rare events"), snapshot, USER, AskRunOptions.none());

        assertThat(run.outcome().answer().events()).extracting(AskEvent::why).containsExactly(
                "Kp 6 forecast.", "Fresh snow above 600 m", "Listed in the forecast.");
    }

    @Test
    @DisplayName("at most three events, none twice, whichever tool supplied them")
    void eventsCapped() {
        List<com.gregochr.goldenhour.model.HotTopic> topics = new ArrayList<>();
        for (int i = 0; i < 5; i++) {
            topics.add(AskFixtures.topic("TYPE" + i, "Topic " + i, null, TODAY, List.of()));
        }
        topics.add(AskFixtures.topic("TYPE0", "Topic 0 again", "dup", TODAY, List.of()));
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(), topics));

        AskRun run = engine.run(question("rare events"), snapshot, USER, AskRunOptions.none());

        assertThat(run.outcome().answer().events()).extracting(AskEvent::type)
                .containsExactly("TYPE0", "TYPE1", "TYPE2");
        assertThat(run.outcome().answer().events().getFirst().why()).isEqualTo("Listed in the forecast.");
    }

    // -- failure paths ----------------------------------------------------------------------

    @Test
    @DisplayName("a rank_spots error stops the stub with a reason and the trace so far")
    void rankSpotsErrorFails() {
        String huge = "x".repeat(AskTools.RESULT_CHAR_CAP);
        BriefingSlot.TideInfo tide = new BriefingSlot.TideInfo("HIGH", true, null, null, false, false,
                null, null, null, null, null, null, null, null, null, null, null, huge, null);
        BriefingSlot slot = new BriefingSlot(1L, "Whitby", AskFixtures.NOW.plusHours(6), Verdict.GO, null, tide,
                List.of(), 5, 5, null, null, null, DisplayVerdict.WORTH_IT, null, false, null);
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, AskFixtures.region("Coast", true, slot))), List.of()));

        AskRun run = engine.run(question("best spot"), snapshot, USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).startsWith("rank_spots returned an error");
        assertThat(run.trace()).extracting(AskTools.ToolCall::error).containsExactly(true);
    }

    @Test
    @DisplayName("both event tools failing stops the stub; one failing is survivable")
    void eventToolErrors() {
        String huge = "y".repeat(AskTools.RESULT_CHAR_CAP);
        List<ComingUpEntry> hugeEntries = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            hugeEntries.add(AskSnapshotBuilderTest.almanacEntry("meteor", huge + i, TODAY.plusDays(i + 1),
                    TODAY.plusDays(i + 1), "d"));
        }
        com.gregochr.goldenhour.model.HotTopic bigWarning = new com.gregochr.goldenhour.model.HotTopic(
                "ECLIPSE", "Eclipse", "d", TODAY, 1, null, List.of(), "desc", null, null, null, null, null,
                null, null, null, null, null, null, huge, null);
        DailyBriefingResponse briefing = AskFixtures.briefing(List.of(), List.of(bigWarning));

        AskRun both = engine.run(question("rare events"), AskFixtures.snapshotOf(briefing, hugeEntries), USER,
                AskRunOptions.none());
        // The almanac lists the same eclipse, so get_coming_up does not repeat the oversized live topic
        // and survives the one tool (get_hot_topics) that cannot carry it.
        AskRun one = engine.run(question("rare events"), AskFixtures.snapshotOf(briefing, List.of(
                AskSnapshotBuilderTest.almanacEntry("eclipse", "Eclipse", TODAY, TODAY, "d"))), USER,
                AskRunOptions.none());

        assertThat(both.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(both.reason()).startsWith("both event tools returned an error");
        assertThat(one.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(one.outcome().answer().events()).extracting(AskEvent::type).containsExactly("ECLIPSE");
    }

    @Test
    @DisplayName("an answer the validator discards is a FAILED run with the reason: the stub is not trusted either")
    void discardedAnswerFails() {
        AskAnswerValidator rejecting = mock(AskAnswerValidator.class);
        when(rejecting.validate(any(), any(), any(), any(), anyBoolean(), any()))
                .thenReturn(new AskAnswerValidator.Result(null, "no summary"));
        StubAskEngine strict = new StubAskEngine(rejecting, driveTimes, new ObjectMapper());

        AskRun run = strict.run(question("best spot"), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).isEqualTo("the answer was discarded: no summary");
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("rank_spots", "submit_answer");
    }

    @Test
    @DisplayName("a validated unanswerable reply is a CANT outcome (the stub's validator path, not its script)")
    void cantStatusIsReportedFromTheValidator() {
        AskAnswerValidator cant = mock(AskAnswerValidator.class);
        when(cant.validate(any(), any(), any(), any(), anyBoolean(), any())).thenReturn(
                new AskAnswerValidator.Result(
                        new AskAnswer(false, "Cannot tell.", List.of(), List.of(), "parking"), null));
        StubAskEngine stub = new StubAskEngine(cant, driveTimes, new ObjectMapper());

        AskRun run = stub.run(question("best spot"), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.CANT);
    }


    // -- the night ----------------------------------------------------------------------------

    private static AskSnapshot withNights() {
        return AskNightFixtures.withNights(snapshot(null), new AskSnapshot.AuroraState("MODERATE", 6.0),
                AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.astro(1L, "Whitby", "Coast", 5, 3),
                        AskNightFixtures.astro(2L, "Saltburn", "Coast", 4, 3),
                        AskNightFixtures.astro(3L, "Inland Edge", "Coast", 3, 4)),
                AskNightFixtures.auroraNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.aurora(10L, "Hill Top", "Hills", null, 4, 2)));
    }

    @Test
    @DisplayName("a night-sky question is answered from rank_night_spots: the top eligible astro places, the "
            + "conversation marked uncacheable and versioned on tonight")
    void nightQuestion_answersFromTheNightTool() {
        AskRun run = engine.run(question("Any clear skies tonight for stars?"), withNights(), USER,
                AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(names(run)).containsExactly("Whitby", "Hill Top", "Saltburn");
        assertThat(run.outcome().answer().picks()).extracting(AskPick::targetType)
                .containsExactly(AskWindowKind.ASTRO, AskWindowKind.AURORA, AskWindowKind.ASTRO);
        assertThat(run.outcome().answer().summary()).startsWith("Whitby looks best for the night sky tonight");
        assertThat(run.outcome().uncacheable()).isTrue();
        assertThat(run.outcome().nights()).containsExactly(AskNightFixtures.TONIGHT);
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("rank_night_spots",
                "submit_answer");
    }

    @Test
    @DisplayName("the northern lights: aurora picks for a PRO asker, and the Pro clause, no picks, for a LITE one")
    void auroraQuestion_roleGate() {
        AskRun pro = engine.run(question("Any chance of the northern lights?"), withNights(), USER,
                AskRunOptions.none());
        AskRun lite = engine.run(question("Any chance of the northern lights?"), withNights(),
                new AskUserContext(8L, UserRole.LITE_USER, false), AskRunOptions.none());

        assertThat(names(pro)).containsExactly("Hill Top");
        assertThat(pro.outcome().answer().picks().getFirst().targetType()).isEqualTo(AskWindowKind.AURORA);
        assertThat(lite.outcome().answer().picks()).isEmpty();
        assertThat(lite.outcome().answer().summary()).contains("Aurora ratings are a Pro feature");
    }

    @Test
    @DisplayName("a bare 'aurora' stays an events question, as it always was; tomorrow moves the night")
    void bareAuroraIsAnEventsQuestion() {
        AskRun events = engine.run(question("Any aurora?"), withNights(), USER, AskRunOptions.none());
        AskRun tomorrow = engine.run(question("Stars tomorrow?"), withNights(), USER, AskRunOptions.none());

        assertThat(events.trace()).extracting(AskTools.ToolCall::tool).contains("get_hot_topics");
        assertThat(tomorrow.outcome().answer().picks()).isEmpty();
        assertThat(tomorrow.outcome().answer().summary()).contains("tomorrow night");
    }

    @SuppressWarnings("unused")
    private static LocalDate unused() {
        return TODAY;
    }
}
