package com.gregochr.goldenhour.service.ask;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** Exact-value tests for the named steps {@link AskQuestionSanitiser} is built from, one case per branch. */
class AskQuestionSanitiserStepsTest {

    private static final String EMOJI = "😀";

    // ---- isUnusableRawSummary ----

    @Test
    @DisplayName("a null raw summary is unusable")
    void nullSummaryIsUnusable() {
        assertThat(AskQuestionSanitiser.isUnusableRawSummary(null)).isTrue();
    }

    @Test
    @DisplayName("a plain summary of 500 characters is usable, 501 and 1001 are not")
    void rawLengthBoundary() {
        assertThat(AskQuestionSanitiser.isUnusableRawSummary("a".repeat(500))).isFalse();
        assertThat(AskQuestionSanitiser.isUnusableRawSummary("a".repeat(501))).isTrue();
        assertThat(AskQuestionSanitiser.isUnusableRawSummary("a".repeat(1001))).isTrue();
    }

    @Test
    @DisplayName("a summary within the UTF-16 bound but over 500 code points is unusable")
    void codePointBoundary() {
        // 500 emoji = 1000 UTF-16 units (not over the raw bound) and 500 code points (not over the cap).
        assertThat(AskQuestionSanitiser.isUnusableRawSummary(EMOJI.repeat(500))).isFalse();
        // 501 emoji = 1002 units, over the raw bound.
        assertThat(AskQuestionSanitiser.isUnusableRawSummary(EMOJI.repeat(501))).isTrue();
        // 1000 BMP characters pass the raw bound and are over the code-point cap.
        assertThat(AskQuestionSanitiser.isUnusableRawSummary("é".repeat(1000))).isTrue();
    }

    @Test
    @DisplayName("an empty summary is not rejected by the raw precondition")
    void emptySummaryPassesPrecondition() {
        assertThat(AskQuestionSanitiser.isUnusableRawSummary("")).isFalse();
    }

    // ---- isInvisible, strippedByLenientPass, refusedByStrictPass ----

    @Test
    @DisplayName("control, format and surrogate code points are invisible; letters, digits and symbols are not")
    void invisibleClasses() {
        assertThat(AskQuestionSanitiser.isInvisible(0x0000)).isTrue();
        assertThat(AskQuestionSanitiser.isInvisible(0x200B)).isTrue();
        assertThat(AskQuestionSanitiser.isInvisible(0xD800)).isTrue();
        assertThat(AskQuestionSanitiser.isInvisible('a')).isFalse();
        assertThat(AskQuestionSanitiser.isInvisible('7')).isFalse();
        assertThat(AskQuestionSanitiser.isInvisible(0x1F600)).isFalse();
    }

    @Test
    @DisplayName("the lenient pass strips an invisible character and keeps a visible one")
    void lenientStripsInvisibleOnly() {
        assertThat(AskQuestionSanitiser.strippedByLenientPass(0x200B, false)).isTrue();
        assertThat(AskQuestionSanitiser.strippedByLenientPass('a', false)).isFalse();
    }

    @Test
    @DisplayName("the strict pass never strips, even an invisible character")
    void strictNeverStrips() {
        assertThat(AskQuestionSanitiser.strippedByLenientPass(0x200B, true)).isFalse();
    }

    @Test
    @DisplayName("the strict pass refuses an invisible character")
    void strictRefusesInvisible() {
        assertThat(AskQuestionSanitiser.refusedByStrictPass(0x200B, true)).isTrue();
    }

    @Test
    @DisplayName("the strict pass refuses a visible character outside the allow-list")
    void strictRefusesDisallowedVisible() {
        assertThat(AskQuestionSanitiser.refusedByStrictPass(0x1F600, true)).isTrue();
        assertThat(AskQuestionSanitiser.refusedByStrictPass('<', true)).isTrue();
    }

    @Test
    @DisplayName("the strict pass accepts a letter, a digit and each allowed punctuation mark")
    void strictAcceptsAllowed() {
        assertThat(AskQuestionSanitiser.refusedByStrictPass('a', true)).isFalse();
        assertThat(AskQuestionSanitiser.refusedByStrictPass('7', true)).isFalse();
        assertThat(AskQuestionSanitiser.refusedByStrictPass('?', true)).isFalse();
        assertThat(AskQuestionSanitiser.refusedByStrictPass('★', true)).isFalse();
    }

    @Test
    @DisplayName("the lenient pass never refuses, whatever the character")
    void lenientNeverRefuses() {
        assertThat(AskQuestionSanitiser.refusedByStrictPass(0x200B, false)).isFalse();
        assertThat(AskQuestionSanitiser.refusedByStrictPass(0x1F600, false)).isFalse();
    }

    // ---- appendStarRun ----

    @Test
    @DisplayName("a star run at the start of the text becomes its filled-star count and returns its last index")
    void starRunAtStart() {
        int[] cps = "★★★★☆ x".codePoints().toArray();
        StringBuilder out = new StringBuilder();
        int last = AskQuestionSanitiser.appendStarRun(cps, 0, out);
        assertThat(out.toString()).isEqualTo(" 4star ");
        assertThat(last).isEqualTo(4);
    }

    @Test
    @DisplayName("a run of asterisks counts each one as filled")
    void asteriskRun() {
        int[] cps = "ab ****".codePoints().toArray();
        StringBuilder out = new StringBuilder();
        int last = AskQuestionSanitiser.appendStarRun(cps, 3, out);
        assertThat(out.toString()).isEqualTo(" 4star ");
        assertThat(last).isEqualTo(6);
    }

    @Test
    @DisplayName("a star run straight after a digit is a plain word break")
    void starRunAfterDigit() {
        int[] cps = "4**".codePoints().toArray();
        StringBuilder out = new StringBuilder();
        int last = AskQuestionSanitiser.appendStarRun(cps, 1, out);
        assertThat(out.toString()).isEqualTo(" ");
        assertThat(last).isEqualTo(2);
    }

    @Test
    @DisplayName("a lone hollow star counts as zero filled stars")
    void hollowStarOnly() {
        int[] cps = "x ☆".codePoints().toArray();
        StringBuilder out = new StringBuilder();
        int last = AskQuestionSanitiser.appendStarRun(cps, 2, out);
        assertThat(out.toString()).isEqualTo(" 0star ");
        assertThat(last).isEqualTo(2);
    }

    @Test
    @DisplayName("a star run after a non-digit character keeps the rating word")
    void starRunAfterLetter() {
        int[] cps = "a★".codePoints().toArray();
        StringBuilder out = new StringBuilder();
        int last = AskQuestionSanitiser.appendStarRun(cps, 1, out);
        assertThat(out.toString()).isEqualTo(" 1star ");
        assertThat(last).isEqualTo(1);
    }

    // ---- spaceOutPunctuation ----

    @Test
    @DisplayName("apostrophes of both kinds vanish without leaving a gap")
    void apostrophesVanish() {
        assertThat(AskQuestionSanitiser.spaceOutPunctuation("What's Whats’")).isEqualTo("whats whats");
    }

    @Test
    @DisplayName("other punctuation becomes a space and letters and digits are lower-cased and kept")
    void punctuationBecomesSpace() {
        assertThat(AskQuestionSanitiser.spaceOutPunctuation("Best, SPOT: 7pm?")).isEqualTo("best  spot  7pm ");
    }

    @Test
    @DisplayName("a star run inside the text is replaced by its rating word")
    void starRunInsideText() {
        assertThat(AskQuestionSanitiser.spaceOutPunctuation("a ★★☆ b")).isEqualTo("a  2star  b");
    }

    @Test
    @DisplayName("a star run after a digit becomes one space")
    void starRunAfterDigitInsideText() {
        assertThat(AskQuestionSanitiser.spaceOutPunctuation("4*b")).isEqualTo("4 b");
    }

    // ---- joinWithoutFiller ----

    @Test
    @DisplayName("filler words are dropped and the rest joined by single spaces")
    void fillerDropped() {
        assertThat(AskQuestionSanitiser.joinWithoutFiller(" please  best spot the ")).isEqualTo("best spot");
    }

    @Test
    @DisplayName("text that is all filler keeps its filler")
    void allFillerKept() {
        assertThat(AskQuestionSanitiser.joinWithoutFiller("please the me")).isEqualTo("please the me");
    }

    @Test
    @DisplayName("text with no words gives an empty string")
    void noWordsGivesEmpty() {
        assertThat(AskQuestionSanitiser.joinWithoutFiller("   ")).isEmpty();
        assertThat(AskQuestionSanitiser.joinWithoutFiller("")).isEmpty();
    }
}
