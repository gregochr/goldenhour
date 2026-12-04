package com.gregochr.goldenhour.service.ask;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;
import java.util.Optional;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;

/** Unit tests for {@link StubQuestionWords}: the stub's deterministic keyword tests. */
class StubQuestionWordsTest {

    private static final String TODAY_SUNSET = "2026-10-05_sunset";
    private static final String TOMORROW_SUNRISE = "2026-10-06_sunrise";

    // -- fixtures ---------------------------------------------------------------------------

    /** Today's sunset window then tomorrow's sunrise. */
    private static AskSnapshot twoDays() {
        var sunrise = AskFixtures.window(TODAY.plusDays(1).atTime(6, 0),
                com.gregochr.goldenhour.model.DisplayVerdict.WORTH_IT, 4, null);
        var tomorrow = AskFixtures.day(TODAY.plusDays(1), AskFixtures.summary(
                com.gregochr.goldenhour.entity.TargetType.SUNRISE, sunrise,
                AskFixtures.region("Hills", true, AskFixtures.slot(10L, "Hill Top", 3))));
        var today = AskFixtures.sunsetDay(TODAY, null,
                AskFixtures.region("Hills", true, AskFixtures.slot(10L, "Hill Top", 3)));
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(today, tomorrow), List.of()));
    }

    /** A sunset window on each of the seven days from today (a Monday). */
    private static AskSnapshot aWeek() {
        List<com.gregochr.goldenhour.model.BriefingDay> days = new java.util.ArrayList<>();
        for (int i = 0; i < 7; i++) {
            days.add(AskFixtures.sunsetDay(TODAY.plusDays(i), null,
                    AskFixtures.region("Hills", true, AskFixtures.slot(10L, "Hill Top", 3))));
        }
        return AskFixtures.snapshotOf(AskFixtures.briefing(days, List.of()));
    }

    private static AskQuestion question(String text, String windowId) {
        return new AskQuestion(text, text, windowId, AskScope.ALL, "plan");
    }

    private static Optional<List<String>> dayWindows(String text, AskSnapshot snapshot) {
        return StubQuestionWords.dayWindows(text, snapshot);
    }

    // -- the script switches ----------------------------------------------------------------

    @Test
    @DisplayName("isEvents is true for an event word and false for a plain where question")
    void isEventsTestsTheEventWords() {
        assertThat(StubQuestionWords.isEvents("any rare events?")).isTrue();
        assertThat(StubQuestionWords.isEvents("where is best?")).isFalse();
    }

    @Test
    @DisplayName("isNight is true for a night-sky word and a bare aurora is not one")
    void isNightTestsTheNightWords() {
        assertThat(StubQuestionWords.isNight("best for stargazing")).isTrue();
        assertThat(StubQuestionWords.isNight("any aurora?")).isFalse();
    }

    @Test
    @DisplayName("isAurora is true for aurora and the northern lights only")
    void isAuroraTestsTheAuroraWords() {
        assertThat(StubQuestionWords.isAurora("see the northern lights")).isTrue();
        assertThat(StubQuestionWords.isAurora("see the stars")).isFalse();
    }

    @Test
    @DisplayName("isTomorrow is true only for the word tomorrow")
    void isTomorrowTestsTheWord() {
        assertThat(StubQuestionWords.isTomorrow("what about tomorrow")).isTrue();
        assertThat(StubQuestionWords.isTomorrow("what about tonight")).isFalse();
    }

    @Test
    @DisplayName("coastal is TRUE for a coast or tide word and null otherwise")
    void coastalIsTrueOrNull() {
        assertThat(StubQuestionWords.coastal("somewhere on the coast")).isEqualTo(Boolean.TRUE);
        assertThat(StubQuestionWords.coastal("somewhere inland")).isNull();
    }

    @Test
    @DisplayName("tide is HIGH for high tide or water, LOW for low tide or water, else null")
    void tideNamesTheState() {
        assertThat(StubQuestionWords.tide("at high tide")).isEqualTo("HIGH");
        assertThat(StubQuestionWords.tide("at low water")).isEqualTo("LOW");
        assertThat(StubQuestionWords.tide("at the beach")).isNull();
    }

    @Test
    @DisplayName("topic is the first topical keyword in TOPICS order, or null")
    void topicIsTheFirstKeyword() {
        assertThat(StubQuestionWords.topic("any snow or aurora")).isEqualTo("aurora");
        assertThat(StubQuestionWords.topic("a meteor shower")).isEqualTo("meteor");
        assertThat(StubQuestionWords.topic("anything rare")).isNull();
    }

    // -- dayWindows -------------------------------------------------------------------------

    @Test
    @DisplayName("dayWindows names today's windows for a today word")
    void dayWindowsToday() {
        assertThat(dayWindows("what about tonight", twoDays())).contains(List.of(TODAY_SUNSET));
    }

    @Test
    @DisplayName("dayWindows names tomorrow's windows for the word tomorrow")
    void dayWindowsTomorrow() {
        assertThat(dayWindows("what about tomorrow", twoDays())).contains(List.of(TOMORROW_SUNRISE));
    }

    @Test
    @DisplayName("dayWindows names the Saturday and Sunday windows for the word weekend")
    void dayWindowsWeekend() {
        assertThat(dayWindows("this weekend", aWeek()))
                .contains(List.of("2026-10-10_sunset", "2026-10-11_sunset"));
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource({"monday,2026-10-05_sunset", "tuesday,2026-10-06_sunset", "wednesday,2026-10-07_sunset",
            "thursday,2026-10-08_sunset", "friday,2026-10-09_sunset", "saturday,2026-10-10_sunset",
            "sunday,2026-10-11_sunset"})
    @DisplayName("dayWindows names the window on the weekday the question says")
    void dayWindowsEachWeekday(String weekday, String windowId) {
        assertThat(dayWindows("how about " + weekday, aWeek())).contains(List.of(windowId));
    }

    @Test
    @DisplayName("dayWindows is empty when the question names no day")
    void dayWindowsNoWord() {
        assertThat(dayWindows("where is best", twoDays())).isEmpty();
    }

    @Test
    @DisplayName("dayWindows is empty when the day named has no window in the snapshot")
    void dayWindowsNoSuchWindow() {
        assertThat(dayWindows("how about friday", twoDays())).isEmpty();
        assertThat(dayWindows("this weekend", twoDays())).isEmpty();
    }

    // -- the thread -------------------------------------------------------------------------

    @Test
    @DisplayName("pointsBack is true for a direct earlier word")
    void pointsBackDirectWord() {
        assertThat(StubQuestionWords.pointsBack(List.of("rank", "them"))).isTrue();
    }

    @Test
    @DisplayName("pointsBack is true for the bigram 'the other'")
    void pointsBackTheOther() {
        assertThat(StubQuestionWords.pointsBack(List.of("what", "about", "the", "other"))).isTrue();
    }

    @Test
    @DisplayName("pointsBack is false when no earlier word or bigram is present")
    void pointsBackNone() {
        assertThat(StubQuestionWords.pointsBack(List.of("the", "best", "other", "spot"))).isFalse();
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource({"today", "tomorrow", "the weekend", "friday", "the coast", "high tide", "low tide"})
    @DisplayName("namesNewPlaces is true for each day, coast and tide word")
    void namesNewPlacesForEachWord(String text) {
        assertThat(StubQuestionWords.namesNewPlaces(text, question(text, null), twoDays())).isTrue();
    }

    @Test
    @DisplayName("namesNewPlaces is true for a context window that exists")
    void namesNewPlacesForAKnownWindow() {
        assertThat(StubQuestionWords.namesNewPlaces("rank those", question("rank those", TODAY_SUNSET),
                twoDays())).isTrue();
    }

    @Test
    @DisplayName("namesNewPlaces is false with no such word and no known window")
    void namesNewPlacesAllFalse() {
        assertThat(StubQuestionWords.namesNewPlaces("rank those", question("rank those", null), twoDays()))
                .isFalse();
        assertThat(StubQuestionWords.namesNewPlaces("rank those",
                question("rank those", "2030-01-01_sunset"), twoDays())).isFalse();
    }

    @Test
    @DisplayName("asksAboutEarlierPicks is true when it points back and names no new place")
    void asksAboutEarlierPicksTrue() {
        assertThat(StubQuestionWords.asksAboutEarlierPicks("rank those", question("rank those", null),
                twoDays())).isTrue();
    }

    @Test
    @DisplayName("asksAboutEarlierPicks is false when it points back but also names a day")
    void asksAboutEarlierPicksFalseForANewDay() {
        assertThat(StubQuestionWords.asksAboutEarlierPicks("rank those tomorrow",
                question("rank those tomorrow", null), twoDays())).isFalse();
    }

    @Test
    @DisplayName("asksAboutEarlierPicks is false for a phrase that turns the earlier places down")
    void asksAboutEarlierPicksFalseWhenTurnedDown() {
        assertThat(StubQuestionWords.asksAboutEarlierPicks("neither of those", question("neither of those", null),
                twoDays())).isFalse();
    }

    @Test
    @DisplayName("the snapshot fixtures start on a Monday, which the weekday tests rely on")
    void fixtureDateIsAMonday() {
        assertThat(TODAY.getDayOfWeek().name()).isEqualTo("MONDAY");
    }
}
