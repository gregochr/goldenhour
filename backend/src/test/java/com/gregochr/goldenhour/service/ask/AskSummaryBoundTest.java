package com.gregochr.goldenhour.service.ask;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Tests for {@link AskAnswerValidator#boundSummary}: an over-long summary is trimmed to its last full sentence,
 * or ends in an ellipsis, and is always within both caps and accepted back as a thread summary.
 */
class AskSummaryBoundTest {

    private static final String ELLIPSIS = "…";

    /** {@code n} filler words, "w1 w2 ...", with no sentence end. */
    private static String words(int n, String prefix) {
        StringBuilder sb = new StringBuilder();
        for (int i = 1; i <= n; i++) {
            sb.append(i > 1 ? " " : "").append(prefix).append(i);
        }
        return sb.toString();
    }

    private static int wordCount(String text) {
        return text.split(" ").length;
    }

    private static void assertWithinBothCaps(String text) {
        assertThat(wordCount(text)).isLessThanOrEqualTo(AskAnswerValidator.SUMMARY_WORDS);
        assertThat(text.codePointCount(0, text.length()))
                .isLessThanOrEqualTo(AskAnswerValidator.THREAD_SUMMARY_MAX_CODE_POINTS);
    }

    @Test
    @DisplayName("null and blank pass through; text under both caps is returned unchanged")
    void underCaps_isUntouched() {
        String plain = "Bamburgh looks best. Go early";

        assertThat(AskAnswerValidator.boundSummary(null)).isNull();
        assertThat(AskAnswerValidator.boundSummary("")).isEmpty();
        assertThat(AskAnswerValidator.boundSummary(plain)).isEqualTo(plain);
        assertThat(AskAnswerValidator.boundSummary(words(60, "w"))).isEqualTo(words(60, "w"));
    }

    @Test
    @DisplayName("the first production example backs off to the sentence before the cut when that keeps 30 words")
    void productionExample_trimsToLastSentence() {
        String first = words(40, "a") + ".";
        String raw = first + " " + words(10, "b") + " with Penshaw Monument and Infinity Bridge also at 4★ "
                + "nearby: your favourite Angel of the North tonight";

        String served = AskAnswerValidator.boundSummary(raw);

        assertThat(served).isEqualTo(first);
        assertWithinBothCaps(served);
    }

    @Test
    @DisplayName("the second production example, with only an early sentence end, keeps the cut and an ellipsis")
    void productionExample_earlySentenceEnd_endsInEllipsis() {
        String raw = "Short opener. " + words(30, "x") + " with St. Mary's tide not aligned as it wants high "
                + "water at " + words(30, "y");

        String served = AskAnswerValidator.boundSummary(raw);

        assertThat(served).startsWith("Short opener. x1 ").endsWith(ELLIPSIS);
        assertThat(wordCount(served)).isEqualTo(AskAnswerValidator.SUMMARY_WORDS);
        assertWithinBothCaps(served);
    }

    @Test
    @DisplayName("a stop after St. is not a sentence end, so the earlier real sentence end is used")
    void abbreviation_isNotASentenceEnd() {
        String first = words(35, "a") + "!";
        String raw = first + " " + words(20, "b") + " the view from St. Mary's Lighthouse is good at the "
                + "coast and the tide there is high and the light is very warm indeed today";

        String served = AskAnswerValidator.boundSummary(raw);

        assertThat(served).isEqualTo(first);
    }

    @Test
    @DisplayName("every listed abbreviation is skipped, a stop inside a number is not a sentence end, "
            + "and ? and ! both end a sentence")
    void abbreviations_andOtherEnds() {
        for (String abbr : new String[] {"St", "Mt", "Dr", "Mr", "Mrs", "Ms", "Ft"}) {
            String raw = words(35, "a") + "? " + words(20, "b") + " " + abbr + ". " + words(10, "c");

            assertThat(AskAnswerValidator.boundSummary(raw)).isEqualTo(words(35, "a") + "?");
        }
        String decimal = words(35, "a") + "? " + words(26, "b") + " 3.5 " + words(5, "c");
        assertThat(AskAnswerValidator.boundSummary(decimal)).isEqualTo(words(35, "a") + "?");
    }

    @Test
    @DisplayName("one 80-word sentence is cut at 60 words and ends in an ellipsis")
    void runawaySentence_endsInEllipsis() {
        String served = AskAnswerValidator.boundSummary(words(80, "w") + ".");

        assertThat(served).isEqualTo(words(60, "w") + ELLIPSIS);
        assertWithinBothCaps(served);
    }

    @Test
    @DisplayName("a cut that ends in a comma loses it before the ellipsis")
    void trailingComma_isDropped() {
        String raw = words(59, "w") + " last, " + words(5, "z");

        assertThat(AskAnswerValidator.boundSummary(raw)).isEqualTo(words(59, "w") + " last" + ELLIPSIS);
    }

    @Test
    @DisplayName("a cut that already ends on a short sentence end is kept as it is, without an ellipsis")
    void cutEndingOnSentenceEnd_hasNoEllipsis() {
        String raw = "Short opener sentence here. " + words(55, "w") + " end. more words after";

        String served = AskAnswerValidator.boundSummary(raw);

        assertThat(served).endsWith("end.").doesNotContain(ELLIPSIS);
        assertThat(wordCount(served)).isEqualTo(AskAnswerValidator.SUMMARY_WORDS);
    }

    @Test
    @DisplayName("a summary over 500 code points but under 60 words is trimmed within the bound")
    void overCodePoints_underWords() {
        String longWord = "abcdefghij".repeat(3);
        String sentence = (longWord + " ").repeat(9) + longWord + ".";
        String raw = sentence + " " + (longWord + " ").repeat(14) + longWord + ".";
        assertThat(wordCount(raw)).isLessThan(AskAnswerValidator.SUMMARY_WORDS);
        assertThat(raw.length()).isGreaterThan(AskAnswerValidator.THREAD_SUMMARY_MAX_CODE_POINTS);

        String served = AskAnswerValidator.boundSummary(raw);

        assertWithinBothCaps(served);
        // the first sentence has only 10 words, under the half cap, so the plain cut keeps the ellipsis
        assertThat(served).startsWith(sentence).endsWith(ELLIPSIS);
    }

    @Test
    @DisplayName("an ellipsis that would push the cut over the code-point bound costs one more word")
    void ellipsisCountsAgainstTheBound() {
        String word = "abcdefghi";
        String raw = (word + " ").repeat(59) + word;

        String served = AskAnswerValidator.boundSummary(raw);

        assertWithinBothCaps(served);
        assertThat(served).endsWith(word + ELLIPSIS);
        assertThat(wordCount(served)).isLessThan(AskAnswerValidator.SUMMARY_WORDS);
    }

    @Test
    @DisplayName("an ellipsis exactly filling the bound is kept without dropping a word")
    void ellipsisFitsExactly() {
        String raw = "a".repeat(250) + " " + "b".repeat(248) + " " + "c".repeat(20);

        String served = AskAnswerValidator.boundSummary(raw);

        assertThat(served).isEqualTo("a".repeat(250) + " " + "b".repeat(248) + ELLIPSIS);
        assertWithinBothCaps(served);
    }

    @Test
    @DisplayName("a trimmed or ellipsised summary is accepted back verbatim as a thread summary")
    void servedSummary_roundTripsThroughTheSanitiser() {
        String trimmed = AskAnswerValidator.boundSummary(words(40, "a") + ". " + words(40, "b"));
        String ellipsised = AskAnswerValidator.boundSummary(words(80, "w") + ".");

        for (String served : new String[] {trimmed, ellipsised}) {
            AskQuestionSanitiser.Result result = AskQuestionSanitiser.sanitiseThreadSummary(served);

            assertThat(result.error()).isNull();
            assertThat(result.sanitised()).isEqualTo(served);
        }
        assertThat(ellipsised).endsWith(ELLIPSIS);
    }
}
