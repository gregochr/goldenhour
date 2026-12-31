package com.gregochr.goldenhour.service.ask;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** {@link AskNightSkyLine}: when the server adds the night-sky line, and how it takes it off again. */
class AskNightSkyLineTest {

    private static final String LINE = "Meant the stars? Ask about tonight's night sky.";
    private static final String SUNSET = "2026-10-05_sunset";
    private static final String SUMMARY = "Bamburgh is worth it at tonight's sunset.";

    private static QuestionWindows.TonightReading reading(boolean mention) {
        return new QuestionWindows.TonightReading(QuestionWindows.Tonight.SUNSET, SUNSET, mention);
    }

    private static AskQuestion asked(String text) {
        return AskQuestion.of(text, null, AskScope.ALL, "plan");
    }

    private static String apply(String summary, List<String> picks, String question) {
        return AskNightSkyLine.apply(summary, true, picks, false, reading(true), asked(question));
    }

    @Test
    @DisplayName("an answer with every pick on tonight's sunset gains the line, once, after the summary")
    void picksOnTheSunsetGainTheLine() {
        assertThat(AskNightSkyLine.LINE).isEqualTo(LINE);
        assertThat(apply(SUMMARY, List.of(SUNSET, SUNSET), "Best spot tonight?")).isEqualTo(SUMMARY + " " + LINE);
    }

    @Test
    @DisplayName("no reading, a night reading, or no astro in scope adds nothing")
    void readingMustBeSunsetWithAstro() {
        for (QuestionWindows.TonightReading other : List.of(QuestionWindows.TonightReading.NONE,
                QuestionWindows.TonightReading.NIGHT_SKY, reading(false))) {
            assertThat(AskNightSkyLine.apply(SUMMARY, true, List.of(SUNSET), false, other, asked("Best tonight?")))
                    .as("%s", other).isEqualTo(SUMMARY);
        }
    }

    @Test
    @DisplayName("an unanswerable answer, or one with event cards, adds nothing")
    void cantAndEventsAddNothing() {
        AskQuestion question = asked("Best spot tonight?");

        assertThat(AskNightSkyLine.apply(SUMMARY, false, List.of(SUNSET), false, reading(true), question))
                .isEqualTo(SUMMARY);
        assertThat(AskNightSkyLine.apply(SUMMARY, true, List.of(SUNSET), true, reading(true), question))
                .isEqualTo(SUMMARY);
    }

    @Test
    @DisplayName("any pick off tonight's sunset adds nothing")
    void aPickElsewhereAddsNothing() {
        assertThat(apply(SUMMARY, List.of(SUNSET, "2026-10-06_sunrise"), "Best spot tonight?")).isEqualTo(SUMMARY);
        assertThat(apply(SUMMARY, List.of("2026-10-05_astro"), "Best spot tonight?")).isEqualTo(SUMMARY);
    }

    @Test
    @DisplayName("with no picks the summary must say sunset")
    void picklessNeedsTheWordSunset() {
        String poor = "Tonight's Sunset looks poor everywhere.";
        assertThat(apply(poor, List.of(), "Best spot tonight?")).isEqualTo(poor + " " + LINE);
        assertThat(apply("Tonight looks poor everywhere.", List.of(), "Best spot tonight?"))
                .isEqualTo("Tonight looks poor everywhere.");
    }

    @Test
    @DisplayName("with no picks, a question about another subject adds nothing; with picks it does")
    void picklessAboutAnotherSubject() {
        String summary = "Seaham's water is high at tonight's sunset.";
        for (String word : List.of("tide", "tides", "tidal", "snow", "ice", "frost", "fog", "mist", "wind", "rain",
                "warning", "warnings", "event", "events", "eclipse", "meteor", "meteors", "special", "rare")) {
            assertThat(apply(summary, List.of(), "Any " + word + " tonight?")).as(word).isEqualTo(summary);
        }
        // Whole words only: "nice" holds "ice" and "windy" holds "wind".
        assertThat(apply(summary, List.of(), "Anywhere nice or windy tonight?")).isEqualTo(summary + " " + LINE);
        assertThat(apply(summary, List.of(SUNSET), "Is the tide right tonight?")).isEqualTo(summary + " " + LINE);
    }

    @Test
    @DisplayName("a summary that already mentions the night sky adds nothing, but a bare \"stars\" does not count")
    void alreadySaidAddsNothing() {
        for (String said : List.of("Sunset is poor; the night sky is better.", "Night skies look clear.",
                "Good for Stargazing later.")) {
            assertThat(apply(said, List.of(SUNSET), "Best spot tonight?")).isEqualTo(said);
        }
        String stars = "Bamburgh gets four stars at sunset.";
        assertThat(apply(stars, List.of(SUNSET), "Best spot tonight?")).isEqualTo(stars + " " + LINE);
    }

    @Test
    @DisplayName("the join adds a full stop only where the summary ends without one")
    void joinPunctuation() {
        for (String ended : List.of("Go!", "Go?", "Go\u2026", "They call it \"worth it.\"", "Go (Bamburgh.)")) {
            assertThat(apply(ended, List.of(SUNSET), "Best spot tonight?")).isEqualTo(ended + " " + LINE);
        }
        assertThat(apply("Go to Bamburgh ", List.of(SUNSET), "Best spot tonight?"))
                .isEqualTo("Go to Bamburgh. " + LINE);
    }

    @Test
    @DisplayName("the line is added up to the 500 code-point cap and not past it")
    void codePointBound() {
        int room = AskAnswerValidator.THREAD_SUMMARY_MAX_CODE_POINTS - LINE.length() - 1;
        String fits = "a".repeat(room - 1) + ".";
        String over = "a".repeat(room) + ".";
        // A supplementary character is one code point though two chars.
        String supplementary = "\ud835\udc00".repeat(room - 1) + ".";

        assertThat(apply(fits, List.of(SUNSET), "Best spot tonight?")).isEqualTo(fits + " " + LINE);
        assertThat(apply(over, List.of(SUNSET), "Best spot tonight?")).isEqualTo(over);
        assertThat(apply(supplementary, List.of(SUNSET), "Best spot tonight?"))
                .isEqualTo(supplementary + " " + LINE);
    }

    @Test
    @DisplayName("a 60-word summary keeps every word and gains the line")
    void wordCapDoesNotApply() {
        String sixty = "word ".repeat(59) + "end.";

        assertThat(apply(sixty, List.of(SUNSET), "Best spot tonight?")).isEqualTo(sixty + " " + LINE);
    }

    @Test
    @DisplayName("strip removes the exact line from the end only")
    void stripsOnlyTheTrailingLine() {
        assertThat(AskNightSkyLine.strip(SUMMARY + " " + LINE)).isEqualTo(SUMMARY);
        assertThat(AskNightSkyLine.strip(LINE)).isEmpty();
        assertThat(AskNightSkyLine.strip(LINE + " " + SUMMARY)).isEqualTo(LINE + " " + SUMMARY);
        assertThat(AskNightSkyLine.strip(SUMMARY)).isEqualTo(SUMMARY);
    }
}
