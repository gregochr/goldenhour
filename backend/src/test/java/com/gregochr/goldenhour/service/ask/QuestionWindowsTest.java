package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;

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

    // -- which way "tonight" reads -----------------------------------------------------------

    private static final String TODAY_SUNSET = "2026-10-05_sunset";
    private static final LocalDateTime EVENT = TODAY.atTime(18, 0);
    private static final AskScope TEESDALE = AskScope.of(List.of(5L), Set.of("Teesdale"));
    private static final QuestionWindows.TonightReading NONE = QuestionWindows.TonightReading.NONE;
    private static final QuestionWindows.TonightReading NIGHT = QuestionWindows.TonightReading.NIGHT_SKY;

    private static QuestionWindows.TonightReading sunsetReading(boolean mentionNight) {
        return new QuestionWindows.TonightReading(QuestionWindows.Tonight.SUNSET, TODAY_SUNSET, mentionNight);
    }

    /** Today's and tomorrow's sunsets (18:00 UTC) over Northumberland, with no nights. */
    private static AskSnapshot solarSnapshot() {
        BriefingRegion coast = AskFixtures.region("Northumberland", true,
                AskFixtures.coastal(1L, "Bamburgh", 5, "HIGH", true));
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(AskFixtures.sunsetDay(TODAY, null, coast),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null, coast)), List.of()));
    }

    /** The solar snapshot with tonight's (and tomorrow's) astro night over Northumberland. */
    private static AskSnapshot withAstro(AskSnapshot base) {
        return AskNightFixtures.withNights(base, null,
                AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3)),
                AskNightFixtures.astroNight(AskNightFixtures.TOMORROW_NIGHT,
                        AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3)));
    }

    private static AskQuestion tonight() {
        return question(null);
    }

    private static QuestionWindows.TonightReading read(AskSnapshot snapshot, AskScope scope,
            AskSnapshot.Night contextNight, Clock clock) {
        return QuestionWindows.tonightReading(tonight(), snapshot, scope, contextNight, AskThread.EMPTY, clock);
    }

    private static Clock at(LocalDateTime utc) {
        return AskFixtures.clockAt(utc);
    }

    @Test
    @DisplayName("a question without the whole word \"tonight\" has no reading")
    void noTonightNoReading() {
        AskSnapshot snapshot = withAstro(solarSnapshot());
        AskQuestion saturday = new AskQuestion("Best spot?", "best spot tonightly", null, AskScope.ALL, "plan");

        assertThat(QuestionWindows.tonightReading(saturday, snapshot, AskScope.ALL, null, AskThread.EMPTY,
                at(AskFixtures.NOW))).isEqualTo(NONE);
        assertThat(QuestionWindows.saysTonight(saturday)).isFalse();
        assertThat(QuestionWindows.saysTonight(tonight())).isTrue();
    }

    @Test
    @DisplayName("today's sunset while ahead is the sunset, offering the night sky only when an astro spot is in "
            + "scope")
    void sunsetWhileAhead() {
        assertThat(read(withAstro(solarSnapshot()), AskScope.ALL, null, at(AskFixtures.NOW)))
                .isEqualTo(sunsetReading(true));
        assertThat(read(solarSnapshot(), AskScope.ALL, null, at(AskFixtures.NOW))).isEqualTo(sunsetReading(false));
    }

    @Test
    @DisplayName("ahead is before the event time: a second before is the sunset, at and after it the night sky")
    void sunsetAheadBoundary() {
        AskSnapshot snapshot = withAstro(solarSnapshot());

        assertThat(read(snapshot, AskScope.ALL, null, at(EVENT.minusSeconds(1)))).isEqualTo(sunsetReading(true));
        assertThat(read(snapshot, AskScope.ALL, null, at(EVENT))).isEqualTo(NIGHT);
        assertThat(read(snapshot, AskScope.ALL, null, at(EVENT.plusSeconds(1)))).isEqualTo(NIGHT);
        assertThat(read(solarSnapshot(), AskScope.ALL, null, at(EVENT))).isEqualTo(NONE);
    }

    @Test
    @DisplayName("a sunset with no event time is not ahead")
    void nullEventTimeIsNotAhead() {
        AskSnapshot base = solarSnapshot();
        List<AskSnapshot.Window> windows = base.windows().stream()
                .map(w -> new AskSnapshot.Window(w.id(), w.date(), w.targetType(), null, w.verdict(),
                        w.bestRating(), w.pick(), w.regions()))
                .toList();
        AskSnapshot timeless = new AskSnapshot(base.generatedAt(), base.runLabel(), base.today(), windows,
                base.hotTopics(), base.comingUp());

        assertThat(read(timeless, AskScope.ALL, null, at(AskFixtures.NOW))).isEqualTo(NONE);
        assertThat(read(withAstro(timeless), AskScope.ALL, null, at(AskFixtures.NOW))).isEqualTo(NIGHT);
    }

    @Test
    @DisplayName("tomorrow's sunset, and a sunrise, never count as tonight's sunset")
    void onlyTodaysSunsetCounts() {
        AskSnapshot base = solarSnapshot();
        AskSnapshot tomorrowOnly = new AskSnapshot(base.generatedAt(), base.runLabel(), base.today(),
                base.windows().stream().filter(w -> !w.date().equals(TODAY)).toList(), base.hotTopics(),
                base.comingUp());
        AskSnapshot sunriseOnly = new AskSnapshot(base.generatedAt(), base.runLabel(), base.today(),
                base.windows().stream().filter(w -> w.date().equals(TODAY))
                        .map(w -> new AskSnapshot.Window(w.id(), w.date(), TargetType.SUNRISE, w.eventTime(),
                                w.verdict(), w.bestRating(), w.pick(), w.regions()))
                        .toList(), base.hotTopics(), base.comingUp());

        assertThat(read(tomorrowOnly, AskScope.ALL, null, at(AskFixtures.NOW))).isEqualTo(NONE);
        assertThat(read(sunriseOnly, AskScope.ALL, null, at(AskFixtures.NOW))).isEqualTo(NONE);
    }

    @Test
    @DisplayName("a sunset and an astro night out of the question's scope count for nothing")
    void outOfScope() {
        assertThat(read(withAstro(solarSnapshot()), TEESDALE, null, at(AskFixtures.NOW))).isEqualTo(NONE);
    }

    @Test
    @DisplayName("out-of-scope sunset with an in-scope astro night reads as the night sky")
    void outOfScopeSunsetFallsThroughToTheNight() {
        AskSnapshot snapshot = AskNightFixtures.withNights(solarSnapshot(), null,
                AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.astro(9L, "Hamsterley", "Teesdale", 5, 3)));

        assertThat(read(snapshot, TEESDALE, null, at(AskFixtures.NOW))).isEqualTo(NIGHT);
    }

    @Test
    @DisplayName("with no nights and no sunset there is no reading")
    void noNightsNoSunset() {
        assertThat(solarSnapshot().nights()).isEqualTo(AskSnapshot.Nights.NONE);
        assertThat(read(solarSnapshot(), AskScope.ALL, null, at(EVENT.plusHours(1)))).isEqualTo(NONE);
    }

    @Test
    @DisplayName("the Map on tonight's night row reads as the night sky even while the sunset is ahead; "
            + "tomorrow's row decides nothing")
    void mapOnANightRow() {
        AskSnapshot snapshot = withAstro(solarSnapshot());
        AskSnapshot.Night tonightRow = snapshot.nights().night("2026-10-05_astro").orElseThrow();
        AskSnapshot.Night tomorrowRow = snapshot.nights().night("2026-10-06_astro").orElseThrow();

        assertThat(read(snapshot, AskScope.ALL, tonightRow, at(AskFixtures.NOW))).isEqualTo(NIGHT);
        assertThat(read(snapshot, TEESDALE, tonightRow, at(AskFixtures.NOW))).isEqualTo(NIGHT);
        assertThat(read(snapshot, AskScope.ALL, tomorrowRow, at(AskFixtures.NOW))).isEqualTo(sunsetReading(true));
    }

    @Test
    @DisplayName("before dawn, with the running night's spot in scope, the night sky beats today's sunset")
    void beforeDawnIsTheRunningNight() {
        LocalDate next = TODAY.plusDays(1);
        LocalDateTime smallHours = next.atTime(2, 0);
        AskSnapshot snapshot = withAstro(solarSnapshot());
        AskSnapshot bare = solarSnapshot();

        // Today is now the 6th, whose sunset is ahead, but the night still running is the 5th's.
        assertThat(read(snapshot, AskScope.ALL, null, at(smallHours))).isEqualTo(NIGHT);
        // With nothing in scope for the running night, today's sunset is the reading.
        assertThat(read(bare, AskScope.ALL, null, at(smallHours))).isEqualTo(
                new QuestionWindows.TonightReading(QuestionWindows.Tonight.SUNSET, "2026-10-06_sunset", false));
    }

    private static AskQuestion typed(String text) {
        return AskQuestion.of(text, null, AskScope.ALL, "plan");
    }

    @Test
    @DisplayName("\"tonight's\", with a straight or a curly apostrophe, is a tonight question")
    void tonightsCounts() {
        AskSnapshot snapshot = withAstro(solarSnapshot());

        for (String text : List.of("Where's tonight's best spot?", "Where\u2019s tonight\u2019s best spot?")) {
            assertThat(QuestionWindows.saysTonight(typed(text))).as(text).isTrue();
            assertThat(QuestionWindows.tonightReading(typed(text), snapshot, AskScope.ALL, null, AskThread.EMPTY,
                    at(AskFixtures.NOW))).as(text).isEqualTo(sunsetReading(true));
        }
    }

    @Test
    @DisplayName("a word that only contains \"tonight\" is not one")
    void longerWordsDoNotCount() {
        for (String text : List.of("Best spot tonightly?", "Best Stonight spot?", "Best tonightss spot?")) {
            assertThat(QuestionWindows.saysTonight(typed(text))).as(text).isFalse();
        }
    }

    @Test
    @DisplayName("a question naming sunset or sunrise has no reading, on the Map's night row too")
    void explicitSolarWordsGiveNoReading() {
        AskSnapshot snapshot = withAstro(solarSnapshot());
        AskSnapshot.Night tonightRow = snapshot.nights().night("2026-10-05_astro").orElseThrow();

        for (String word : List.of("sunset", "sunsets", "sunrise", "sunrises", "sunset's", "sunrise\u2019s")) {
            AskQuestion question = typed("Best " + word + " tonight?");
            assertThat(QuestionWindows.tonightReading(question, snapshot, AskScope.ALL, null, AskThread.EMPTY,
                    at(AskFixtures.NOW))).as(word).isEqualTo(NONE);
            assertThat(QuestionWindows.tonightReading(question, snapshot, AskScope.ALL, tonightRow, AskThread.EMPTY,
                    at(AskFixtures.NOW))).as(word).isEqualTo(NONE);
        }
        assertThat(QuestionWindows.tonightReading(typed("Best sunsetting spot tonight?"), snapshot, AskScope.ALL,
                null, AskThread.EMPTY, at(AskFixtures.NOW))).isEqualTo(sunsetReading(true));
    }

    @Test
    @DisplayName("a question naming a night subject has no reading, so the night tool's own rule takes it")
    void nightSubjectsGiveNoReading() {
        AskSnapshot snapshot = withAstro(solarSnapshot());
        AskSnapshot.Night tonightRow = snapshot.nights().night("2026-10-05_astro").orElseThrow();

        for (String subject : List.of("night sky", "night skies", "star", "stars", "stargazing", "star gazing",
                "star-gazing", "milky way", "dark sky", "dark skies", "clear sky", "clear skies", "Bortle",
                "aurora", "northern lights", "astro", "astrophotography")) {
            AskQuestion question = typed("Any " + subject + " tonight?");
            assertThat(QuestionWindows.tonightReading(question, snapshot, AskScope.ALL, null, AskThread.EMPTY,
                    at(AskFixtures.NOW))).as(subject).isEqualTo(NONE);
            assertThat(QuestionWindows.tonightReading(question, snapshot, AskScope.ALL, tonightRow, AskThread.EMPTY,
                    at(AskFixtures.NOW))).as(subject).isEqualTo(NONE);
        }
        for (String invited : List.of("What about tonight's night sky?", "Ask about tonight’s night sky",
                "What about the night sky tonight?")) {
            assertThat(QuestionWindows.tonightReading(typed(invited), snapshot, AskScope.ALL, null,
                    AskThread.EMPTY, at(AskFixtures.NOW))).as(invited).isEqualTo(NONE);
        }
        // Whole words only.
        assertThat(QuestionWindows.tonightReading(typed("Best starter spot tonight?"), snapshot, AskScope.ALL,
                null, AskThread.EMPTY, at(AskFixtures.NOW))).isEqualTo(sunsetReading(true));
    }

    // -- the latest exchange with picks (decided in code) ---------------------------------------

    private static ThreadExchange exchange(String... windowIds) {
        return new ThreadExchange("earlier question", "Earlier answer.",
                java.util.Arrays.stream(windowIds).map(id -> new ThreadExchange.PickRef(1L, id)).toList(),
                List.of(), AskFixtures.GENERATED_AT, false);
    }

    private static QuestionWindows.TonightReading readAfter(AskSnapshot snapshot, AskScope scope,
            ThreadExchange... exchanges) {
        return QuestionWindows.tonightReading(tonight(), snapshot, scope, null,
                new AskThread(List.of(exchanges)), at(AskFixtures.NOW));
    }

    @Test
    @DisplayName("a latest exchange with a pick on an astro or aurora window stays on the night sky")
    void nightLatestExchangeIsTheNightSky() {
        AskSnapshot snapshot = withAstro(solarSnapshot());

        for (String id : List.of("2026-10-05_astro", "2026-10-05_aurora", "2026-10-06_astro")) {
            assertThat(readAfter(snapshot, AskScope.ALL, exchange(id))).as(id).isEqualTo(NIGHT);
        }
        assertThat(readAfter(snapshot, AskScope.ALL, exchange(TODAY_SUNSET, "2026-10-05_astro"))).isEqualTo(NIGHT);
        // An exchange with no picks is passed over for the latest one that has them.
        assertThat(readAfter(snapshot, AskScope.ALL, exchange("2026-10-05_astro"), exchange())).isEqualTo(NIGHT);
    }

    @Test
    @DisplayName("a solar latest exchange after a night one, or a thread with no picks, falls through")
    void solarOrPicklessThreadFallsThrough() {
        AskSnapshot snapshot = withAstro(solarSnapshot());

        assertThat(readAfter(snapshot, AskScope.ALL, exchange("2026-10-05_astro"), exchange("2026-10-06_sunrise")))
                .isEqualTo(sunsetReading(true));
        assertThat(readAfter(snapshot, AskScope.ALL, exchange(), exchange())).isEqualTo(sunsetReading(true));
        assertThat(readAfter(snapshot, AskScope.ALL, exchange("not-a-window"))).isEqualTo(sunsetReading(true));
    }

    @Test
    @DisplayName("a night latest exchange with no astro spot in scope falls through to the sunset")
    void nightThreadWithNoAstroInScopeFallsThrough() {
        assertThat(readAfter(solarSnapshot(), AskScope.ALL, exchange("2026-10-05_astro")))
                .isEqualTo(sunsetReading(false));
    }

    @Test
    @DisplayName("an explicit sunset still wins over a night thread")
    void explicitWordBeatsTheThread() {
        assertThat(QuestionWindows.tonightReading(typed("And sunset tonight?"), withAstro(solarSnapshot()),
                AskScope.ALL, null, new AskThread(List.of(exchange("2026-10-05_astro"))), at(AskFixtures.NOW)))
                .isEqualTo(NONE);
    }
}
