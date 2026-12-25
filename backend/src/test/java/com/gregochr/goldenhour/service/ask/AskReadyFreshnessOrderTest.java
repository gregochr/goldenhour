package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.service.ask.AskSnapshot.AuroraState;
import com.gregochr.goldenhour.service.ask.AskSnapshot.Night;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;

import static com.gregochr.goldenhour.service.ask.ReadyFixtures.at;
import static com.gregochr.goldenhour.service.ask.ReadyFixtures.both;
import static com.gregochr.goldenhour.service.ask.ReadyFixtures.day;
import static com.gregochr.goldenhour.service.ask.ReadyFixtures.northumberland;
import static com.gregochr.goldenhour.service.ask.ReadyFixtures.oct;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * When a stored Ready answer is stale for two reasons at once, the reason tested first is the one reported.
 * Each case breaks exactly two rules of {@link AskReadyFreshness#check} and asserts which wins.
 */
class AskReadyFreshnessOrderTest {

    private static final LocalDateTime BUILT = LocalDateTime.of(2026, 10, 9, 5, 2, 11);
    private static final String SAT_SUNSET = "2026-10-10_sunset";
    private static final List<String> WEEKEND = List.of("2026-10-10_sunrise", SAT_SUNSET, "2026-10-11_sunrise",
            "2026-10-11_sunset");
    private static final List<String> WRONG_COVERED = List.of("2026-10-10_sunrise");
    private static final DisplayVerdict V5 = DisplayVerdict.resolve(5, Verdict.GO);

    private static BriefingWindow.Pick best() {
        return AskFixtures.pick(BriefingWindow.PickKind.BEST, "Northumberland", "Bamburgh", 1L);
    }

    private static AskSnapshot friday(BriefingRegion saturday) {
        return at(ReadyFixtures.FRIDAY_NOON, day(oct(9), false, true, null, northumberland()),
                day(oct(10), true, true, best(), saturday), both(oct(11), northumberland()));
    }

    /** The BEST BET has moved to Sunday's sunset. */
    private static AskSnapshot betMoved() {
        return at(ReadyFixtures.FRIDAY_NOON, day(oct(9), false, true, null, northumberland()),
                both(oct(10), northumberland()), day(oct(11), true, true, best(), northumberland()));
    }

    private static BriefingRegion ratedFour() {
        return AskFixtures.region("Northumberland", true, AskFixtures.coastal(1L, "Bamburgh", 4, "HIGH", true));
    }

    private static AskAnswer bamburgh(AskEvent... events) {
        return new AskAnswer(true, "A good one.",
                List.of(ReadyFixtures.pick(1, 1L, "Bamburgh", "Northumberland", SAT_SUNSET, 5, V5)),
                List.of(events), null);
    }

    private static AskReadyStore.Stored row(String question, String text, AskAnswer answer, List<String> covered) {
        return new AskReadyStore.Stored("ALL", question, text, WEEKEND, BUILT, answer, null, covered);
    }

    private static String reason(AskReadyStore.Stored stored, AskSnapshot live) {
        return AskReadyFreshness.check(ReadyQuestion.valueOf(stored.questionId()), stored, live, TestScopes.of())
                .reason();
    }

    @Test
    @DisplayName("control: the weekend row is fresh against Friday's forecast, so each case below breaks it twice")
    void control() {
        AskReadyStore.Stored stored = row("BEST_WEEKEND", "Best spot this weekend?", bamburgh(), null);

        assertThat(AskReadyFreshness.check(ReadyQuestion.BEST_WEEKEND, stored, friday(northumberland()),
                TestScopes.of()).fresh()).isTrue();
    }

    @Test
    @DisplayName("every window passed wins over a changed text")
    void passedBeforeText() {
        AskSnapshot nextWeek = at(LocalDateTime.of(2026, 10, 12, 12, 0), both(oct(13), northumberland()));

        assertThat(reason(row("BEST_WEEKEND", "Something else?", bamburgh(), WRONG_COVERED), nextWeek))
                .isEqualTo("every window the question names has passed");
    }

    @Test
    @DisplayName("not offered wins over changed covered windows")
    void offerBeforeCovered() {
        assertThat(reason(row("BEST_SOON", "Something else?", bamburgh(), WRONG_COVERED), friday(northumberland())))
                .isEqualTo("the question is no longer offered");
    }

    @Test
    @DisplayName("a changed text wins over changed covered windows")
    void textBeforeCovered() {
        assertThat(reason(row("BEST_WEEKEND", "Something else?", bamburgh(), WRONG_COVERED),
                friday(northumberland()))).isEqualTo("the question is now asked differently: Best spot this weekend?");
    }

    @Test
    @DisplayName("changed covered windows win over a changed pick rating")
    void coveredBeforeRecheck() {
        assertThat(reason(row("BEST_WEEKEND", "Best spot this weekend?", bamburgh(), WRONG_COVERED),
                friday(ratedFour()))).isEqualTo("the windows the question covers have changed");
    }

    @Test
    @DisplayName("a changed pick rating wins over a moved BEST BET")
    void recheckBeforeBestBet() {
        AskSnapshot moved = at(ReadyFixtures.FRIDAY_NOON, day(oct(9), false, true, null, northumberland()),
                both(oct(10), ratedFour()), day(oct(11), true, true, best(), northumberland()));

        assertThat(reason(row("BEST_WEEKEND", "Best spot this weekend?", bamburgh(), null), moved))
                .isEqualTo("pick 1's rating changed");
    }

    @Test
    @DisplayName("a moved BEST BET wins over an event the question does not admit")
    void bestBetBeforeRelevance() {
        AskEvent aurora = new AskEvent("AURORA", "Aurora tonight", oct(12), "Kp 6.", null);
        AskSnapshot moved = betMoved();
        AskSnapshot live = new AskSnapshot(moved.generatedAt(), moved.runLabel(), moved.today(), moved.windows(),
                List.of(new AskSnapshot.Topic("AURORA", "Aurora", "Kp 6", oct(12), List.of(), null)), List.of());

        assertThat(reason(row("BEST_WEEKEND", "Best spot this weekend?", bamburgh(aurora), null), live))
                .isEqualTo("the BEST BET is now on 2026-10-11_sunset");
    }

    @Test
    @DisplayName("for the night question, another night wins over changed covered windows, and a changed text wins "
            + "over another night")
    void nightOrder() {
        Night tonight = AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                AskNightFixtures.astro(1L, "Whitby", "Coast", 5, 3));
        Night tomorrow = AskNightFixtures.astroNight(AskNightFixtures.TOMORROW_NIGHT,
                AskNightFixtures.astro(1L, "Whitby", "Coast", 5, 3));
        AskSnapshot live = AskNightFixtures.nightsOnly(new AuroraState("MODERATE", 6.0), tonight, tomorrow);
        AskAnswer answer = new AskAnswer(true, "Whitby.", List.of(), List.of(), null);
        String text = "Anything for the night sky tonight?";

        AskReadyStore.Stored otherNight = new AskReadyStore.Stored("ALL", "NIGHT_SKY", text,
                List.of("2026-10-06_astro"), BUILT, answer, null, List.of("2026-10-07_astro"));
        AskReadyStore.Stored otherText = new AskReadyStore.Stored("ALL", "NIGHT_SKY", "Old text?",
                List.of("2026-10-06_astro"), BUILT, answer, null, List.of("2026-10-07_astro"));

        assertThat(reason(otherNight, live)).isEqualTo("the question is now about another night");
        assertThat(reason(otherText, live)).startsWith("the question is now asked differently");
    }

    @Test
    @DisplayName("the BEST BET must be on the answer's first pick: a later pick on that window does not count")
    void bestBetMustLeadTheAnswer() {
        AskAnswer answer = new AskAnswer(true, "Two good ones.", List.of(
                ReadyFixtures.pick(1, 1L, "Bamburgh", "Northumberland", SAT_SUNSET, 5, V5),
                ReadyFixtures.pick(2, 1L, "Bamburgh", "Northumberland", "2026-10-11_sunset", 5, V5)),
                List.of(), null);

        assertThat(reason(row("BEST_WEEKEND", "Best spot this weekend?", answer, null), betMoved()))
                .isEqualTo("the BEST BET is now on 2026-10-11_sunset");
    }

    @Test
    @DisplayName("a Ready answer is re-checked as a reader who may not see aurora: an aurora pick fails there, as "
            + "not pick-eligible, before any relevance rule")
    void auroraPickFailsTheRecheck() {
        Night astro = AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                AskNightFixtures.astro(1L, "Whitby", "Coast", 5, 3));
        Night aurora = AskNightFixtures.auroraNight(AskNightFixtures.TONIGHT,
                AskNightFixtures.aurora(1L, "Whitby", "Coast", 5, 5, 3));
        AskSnapshot live = AskNightFixtures.nightsOnly(new AuroraState("MODERATE", 6.0), astro, aurora);
        ReadyQuestion.Offer offer = ReadyQuestion.NIGHT_SKY.offer(live, AskScope.ALL).orElseThrow();
        AskAnswer answer = new AskAnswer(true, "Whitby.", List.of(new AskPick(1, 1L, "Whitby", "Coast",
                AskNightFixtures.TONIGHT, AskWindowKind.AURORA, "2026-10-05_aurora", "Clear and dark.", 5, null)),
                List.of(), null);
        AskReadyStore.Stored stored = new AskReadyStore.Stored("ALL", "NIGHT_SKY", offer.text(), offer.windowIds(),
                BUILT, answer, ReadyQuestion.NIGHT_SKY.nightVersion(live, offer).orElseThrow());

        assertThat(reason(stored, live)).isEqualTo("pick 1 is no longer pick-eligible");
    }
}
