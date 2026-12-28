package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.service.ask.AskTools.CompanionKind;
import com.gregochr.goldenhour.service.ask.AskTools.CompanionPairing;
import com.gregochr.goldenhour.service.ask.AskTools.SpotInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Unit tests for {@link AskCompanionLine}: the engine-written sentence naming the lead's companion. */
class AskCompanionLineTest {

    private static final String WINDOW = "2026-10-05_sunset";
    private static final long LEAD_ID = 2L;
    private static final long COMPANION_ID = 3L;

    private static SpotInfo spot(long id, String name, int rating, String windowId) {
        return new SpotInfo(id, name, "Northumberland", windowId, rating, "PICK", null, null, null, null,
                null, null, null, null);
    }

    private static CompanionPairing pairing(CompanionKind kind, String companionName, int companionRating) {
        return new CompanionPairing(spot(LEAD_ID, "Bamburgh", 5, WINDOW),
                spot(COMPANION_ID, companionName, companionRating, WINDOW), kind);
    }

    private static List<AskPick> picks(long firstId, String windowId) {
        return List.of(new AskPick(1, firstId, "x", "Northumberland", LocalDate.of(2026, 10, 5),
                AskWindowKind.SUNSET, windowId, "why", 5, "PICK"));
    }

    private static List<AskPick> leadPicks() {
        return picks(LEAD_ID, WINDOW);
    }

    @Test
    @DisplayName("YOUR_FAVOURITE: the favourite is named with its rating after the summary")
    void yourFavourite() {
        String out = AskCompanionLine.apply("Bamburgh is a Standout tonight.", leadPicks(),
                pairing(CompanionKind.YOUR_FAVOURITE, "Mary's Lighthouse", 4));

        assertThat(out)
                .isEqualTo("Bamburgh is a Standout tonight. Mary's Lighthouse, your favourite, is rated Worth it.");
    }

    @Test
    @DisplayName("YOUR_FAVOURITE reads correctly for a name starting The")
    void yourFavouriteWithThe() {
        assertThat(AskCompanionLine.sentence(pairing(CompanionKind.YOUR_FAVOURITE, "The Heugh", 4)))
                .isEqualTo("The Heugh, your favourite, is rated Worth it.");
    }

    @Test
    @DisplayName("TIED: the companion is also rated the same as the lead")
    void tied() {
        String out = AskCompanionLine.apply("Bamburgh is the pick.", leadPicks(),
                pairing(CompanionKind.TIED, "Amble", 4));

        assertThat(out).isEqualTo("Bamburgh is the pick. Amble is also rated Worth it, the same as Bamburgh.");
    }

    @Test
    @DisplayName("HIGHER_ELSEWHERE: the companion scores higher, and a 5 beside a 4 says so by the Standout mark")
    void higherElsewhere() {
        String out = AskCompanionLine.apply("Your best is Mary's, Worth it.", leadPicks(),
                pairing(CompanionKind.HIGHER_ELSEWHERE, "Bamburgh", 5));

        assertThat(out).isEqualTo(
                "Your best is Mary's, Worth it. Bamburgh scores higher: Worth it (Standout).");
    }

    @ParameterizedTest(name = "{0}, lead {1}, companion {2}")
    @CsvSource(delimiter = '|', quoteCharacter = '"', textBlock = """
            YOUR_FAVOURITE   | 3 | 3 | Amble, your favourite, is rated Maybe.
            YOUR_FAVOURITE   | 4 | 3 | Amble, your favourite, is rated Maybe.
            YOUR_FAVOURITE   | 4 | 4 | Amble, your favourite, is rated Worth it.
            YOUR_FAVOURITE   | 5 | 3 | Amble, your favourite, is rated Maybe.
            YOUR_FAVOURITE   | 5 | 4 | Amble, your favourite, is rated Worth it.
            YOUR_FAVOURITE   | 5 | 5 | Amble, your favourite, is rated Worth it (Standout).
            TIED             | 3 | 3 | Amble is also rated Maybe, the same as Bamburgh.
            TIED             | 4 | 4 | Amble is also rated Worth it, the same as Bamburgh.
            TIED             | 5 | 5 | Amble is also rated Worth it (Standout), the same as Bamburgh.
            HIGHER_ELSEWHERE | 3 | 4 | Amble scores higher: Worth it.
            HIGHER_ELSEWHERE | 3 | 5 | Amble scores higher: Worth it (Standout).
            HIGHER_ELSEWHERE | 4 | 5 | Amble scores higher: Worth it (Standout).
            """)
    @DisplayName("every pairing rank_spots can make (places rated 3 to 5) has its sentence")
    void sentenceForEveryPairing(CompanionKind kind, int lead, int companion, String expected) {
        CompanionPairing pairing = new CompanionPairing(spot(LEAD_ID, "Bamburgh", lead, WINDOW),
                spot(COMPANION_ID, "Amble", companion, WINDOW), kind);

        assertThat(AskCompanionLine.sentence(pairing)).isEqualTo(expected);
    }

    @ParameterizedTest(name = "a {0}: {1}")
    @CsvSource(delimiter = '|', quoteCharacter = '"', textBlock = """
            3 | Mary's Lighthouse is a Maybe.
            4 | your Mary's Lighthouse is Worth it too.
            4 | MARY'S LIGHTHOUSE is worth it.
            5 | Mary's Lighthouse is a Standout.
            5 | Mary's Lighthouse is Worth it (Standout).
            4 | Mary's Lighthouse is Worth it, and Bamburgh a Standout.
            4 | Mary's Lighthouse is Worth it but not a Standout.
            2 | Mary's Lighthouse is Poor.
            4 | Mary's Lighthouse is 4★.
            4 | Mary's Lighthouse is 4 ★.
            """)
    @DisplayName("already named with its own rating, in words or in the stars the model may still write: nothing "
            + "is appended")
    void alreadyNamedAddsNothing(int rating, String sentence) {
        String summary = "Bamburgh is a Standout; " + sentence;

        assertThat(AskCompanionLine.apply(summary, leadPicks(),
                pairing(CompanionKind.YOUR_FAVOURITE, "Mary's Lighthouse", rating))).isEqualTo(summary);
    }

    @ParameterizedTest(name = "a {0}: {1}")
    @CsvSource(delimiter = '|', quoteCharacter = '"', textBlock = """
            3 | Mary's Lighthouse is Worth it.
            4 | Mary's Lighthouse is a Maybe.
            4 | Mary's Lighthouse is lower.
            5 | Mary's Lighthouse is Worth it.
            4 | Mary's Lighthouse is 14★.
            4 | Mary's Lighthouse is a step below Bamburgh, which is Worth it (Standout).
            4 | Mary's Lighthouse is Worth it (Standout).
            4 | Mary's Lighthouse is Worth it, a standout.
            4 | Mary's Lighthouse is worth it - a Standout.
            4 | Mary's Lighthouse is Worth it and a Standout.
            4 | Mary's Lighthouse is Worth it with a Standout mark.
            3 | Mary's Lighthouse is maybe an hour away.
            2 | Mary's Lighthouse has poor parking.
            """)
    @DisplayName("named without its own rating (a 5 called only Worth it, a 4 called a Standout, or a lower case "
            + "maybe or poor): the sentence is appended")
    void namedWithoutItsOwnRatingIsAppended(int rating, String sentence) {
        String summary = "Bamburgh is a Standout. " + sentence;

        assertThat(AskCompanionLine.apply(summary, leadPicks(),
                pairing(CompanionKind.YOUR_FAVOURITE, "Mary's Lighthouse", rating)))
                .startsWith(summary + " Mary's Lighthouse, your favourite, is rated ");
    }

    @Test
    @DisplayName("a rating in the next sentence is not the name's sentence: the sentence is appended")
    void ratingInAnotherSentenceDoesNotCount() {
        String out = AskCompanionLine.apply("Mary's Lighthouse is your place. Bamburgh is Worth it.", leadPicks(),
                pairing(CompanionKind.YOUR_FAVOURITE, "Mary's Lighthouse", 4));

        assertThat(out).endsWith(" Mary's Lighthouse, your favourite, is rated Worth it.");
    }

    @Test
    @DisplayName("a tie named with its rating but without a same-words clause is appended; with one it is named")
    void tieNeedsSameWords() {
        CompanionPairing tie = pairing(CompanionKind.TIED, "Amble", 4);

        assertThat(AskCompanionLine.apply("Bamburgh is Worth it and Amble is Worth it.", leadPicks(), tie))
                .endsWith(" Amble is also rated Worth it, the same as Bamburgh.");
        String named = "Bamburgh is Worth it and Amble is Worth it as well.";
        assertThat(AskCompanionLine.apply(named, leadPicks(), tie)).isEqualTo(named);
    }

    @Test
    @DisplayName("Both before the companion's name says the tie, but only in the name's own sentence and only "
            + "with the companion's own rating")
    void bothBeforeTheNameSaysTheTie() {
        CompanionPairing tie = pairing(CompanionKind.TIED, "Amble", 4);
        String sentence = " Amble is also rated Worth it, the same as Bamburgh.";

        String named = "The sky is clear. Both Amble and Bamburgh are Worth it.";
        assertThat(AskCompanionLine.apply(named, leadPicks(), tie)).isEqualTo(named);
        String elsewhere = "Both mornings look clear. Amble is Worth it.";
        assertThat(AskCompanionLine.apply(elsewhere, leadPicks(), tie)).isEqualTo(elsewhere + sentence);
        String standout = "Both Amble and Bamburgh are Worth it (Standout).";
        assertThat(AskCompanionLine.apply(standout, leadPicks(), tie)).isEqualTo(standout + sentence);
    }

    @Test
    @DisplayName("St. Mary's Lighthouse counts as already named when its rating follows the abbreviation")
    void abbreviationFullStopDoesNotEndTheSentence() {
        String summary = "Bamburgh is a Standout and your St. Mary's Lighthouse is Worth it.";

        assertThat(AskCompanionLine.apply(summary, leadPicks(),
                pairing(CompanionKind.YOUR_FAVOURITE, "St. Mary's Lighthouse", 4))).isEqualTo(summary);
    }

    @Test
    @DisplayName("St. Mary's Lighthouse without its rating is not named: the sentence is appended")
    void abbreviationWithoutRatingIsAppended() {
        String out = AskCompanionLine.apply("Bamburgh is a Standout. St. Mary's Lighthouse is fine.", leadPicks(),
                pairing(CompanionKind.YOUR_FAVOURITE, "St. Mary's Lighthouse", 4));

        assertThat(out).endsWith(" St. Mary's Lighthouse, your favourite, is rated Worth it.");
    }

    @Test
    @DisplayName("a named sentence with no terminal punctuation still counts as named")
    void unterminatedNamedSentence() {
        String summary = "Bamburgh is a Standout and your Mary's Lighthouse is Worth it";

        assertThat(AskCompanionLine.apply(summary, leadPicks(),
                pairing(CompanionKind.YOUR_FAVOURITE, "Mary's Lighthouse", 4))).isEqualTo(summary);
    }

    @Test
    @DisplayName("a summary with no terminal punctuation gets a full stop first")
    void missingTerminalPunctuation() {
        String out = AskCompanionLine.apply("Bamburgh is a Standout tonight", leadPicks(),
                pairing(CompanionKind.HIGHER_ELSEWHERE, "Amble", 5));

        assertThat(out).isEqualTo(
                "Bamburgh is a Standout tonight. Amble scores higher: Worth it (Standout).");
    }

    @Test
    @DisplayName("the word cap: a summary the sentence would push past 60 words is left as it is")
    void wordCapLeavesTheSummaryAlone() {
        String summary = "word ".repeat(AskAnswerValidator.SUMMARY_WORDS - 2).strip() + ".";

        assertThat(AskCompanionLine.apply(summary, leadPicks(),
                pairing(CompanionKind.YOUR_FAVOURITE, "Mary's Lighthouse", 4))).isEqualTo(summary);
    }

    @Test
    @DisplayName("the code-point cap: a summary the sentence would push past 500 code points is left as it is")
    void codePointCapLeavesTheSummaryAlone() {
        String summary = "a".repeat(AskAnswerValidator.THREAD_SUMMARY_MAX_CODE_POINTS - 10) + ".";

        assertThat(AskCompanionLine.apply(summary, leadPicks(),
                pairing(CompanionKind.YOUR_FAVOURITE, "Mary's Lighthouse", 4))).isEqualTo(summary);
    }

    @Test
    @DisplayName("no pairing, no picks or a missing summary: the summary is returned as it is")
    void nothingToSay() {
        CompanionPairing p = pairing(CompanionKind.YOUR_FAVOURITE, "Mary's Lighthouse", 4);

        assertThat(AskCompanionLine.apply("Fine.", leadPicks(), null)).isEqualTo("Fine.");
        assertThat(AskCompanionLine.apply("Fine.", List.of(), p)).isEqualTo("Fine.");
        assertThat(AskCompanionLine.apply("Fine.", null, p)).isEqualTo("Fine.");
        assertThat(AskCompanionLine.apply(null, leadPicks(), p)).isNull();
        assertThat(AskCompanionLine.apply("Fine.", leadPicks(),
                new CompanionPairing(p.lead(), null, CompanionKind.TIED))).isEqualTo("Fine.");
        assertThat(AskCompanionLine.apply("Fine.", leadPicks(),
                new CompanionPairing(null, p.companion(), CompanionKind.TIED))).isEqualTo("Fine.");
        assertThat(AskCompanionLine.apply("Fine.", leadPicks(),
                new CompanionPairing(p.lead(), p.companion(), null))).isEqualTo("Fine.");
    }

    @Test
    @DisplayName("the first pick is not the lead (another place, or the lead in another window): nothing is "
            + "appended")
    void firstPickMustBeTheLead() {
        CompanionPairing p = pairing(CompanionKind.YOUR_FAVOURITE, "Mary's Lighthouse", 4);

        assertThat(AskCompanionLine.apply("Fine.", picks(99L, WINDOW), p)).isEqualTo("Fine.");
        assertThat(AskCompanionLine.apply("Fine.", picks(LEAD_ID, "2026-10-06_sunrise"), p)).isEqualTo("Fine.");
    }
}
