package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.service.ask.AskTools.CompanionKind;
import com.gregochr.goldenhour.service.ask.AskTools.CompanionPairing;
import com.gregochr.goldenhour.service.ask.AskTools.SpotInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The companion sentence's two caps, each at the last size that fits and the first that does not. */
class AskCompanionLineCapsTest {

    private static final String WINDOW = "2026-10-05_sunset";
    private static final String SENTENCE = "Amble scores higher and is rated Worth it (Standout).";

    private static SpotInfo spot(long id, String name, int rating) {
        return new SpotInfo(id, name, "Northumberland", WINDOW, rating, "PICK", null, null, null, null,
                null, null, null, null);
    }

    private static String apply(String summary) {
        List<AskPick> picks = List.of(new AskPick(1, 1L, "x", "Northumberland", LocalDate.of(2026, 10, 5),
                AskWindowKind.SUNSET, WINDOW, "why", 4, "PICK"));
        return AskCompanionLine.apply(summary, picks,
                new CompanionPairing(spot(1L, "Bamburgh", 4), spot(2L, "Amble", 5), CompanionKind.HIGHER_ELSEWHERE));
    }

    @Test
    @DisplayName("the word cap: exactly 60 words is served, 61 is not")
    void wordBoundary() {
        int room = AskAnswerValidator.SUMMARY_WORDS - SENTENCE.split(" ").length;
        String fits = "word ".repeat(room).strip() + ".";
        String over = "word ".repeat(room + 1).strip() + ".";

        assertThat(apply(fits)).isEqualTo(fits + " " + SENTENCE);
        assertThat(apply(over)).isEqualTo(over);
    }

    @Test
    @DisplayName("the code-point cap: exactly 500 code points is served, 501 is not")
    void codePointBoundary() {
        int room = AskAnswerValidator.THREAD_SUMMARY_MAX_CODE_POINTS
                - SENTENCE.codePointCount(0, SENTENCE.length()) - 2;
        String fits = "a".repeat(room) + ".";
        String over = "a".repeat(room + 1) + ".";

        assertThat(apply(fits)).isEqualTo(fits + " " + SENTENCE);
        assertThat(apply(over)).isEqualTo(over);
    }

    @Test
    @DisplayName("the cap counts code points, not chars: 500 code points of emoji is served though its length is "
            + "far past 500")
    void emojiCountAsOneCodePoint() {
        int room = AskAnswerValidator.THREAD_SUMMARY_MAX_CODE_POINTS
                - SENTENCE.codePointCount(0, SENTENCE.length()) - 2;
        String fits = "\uD83C\uDF05".repeat(room) + ".";

        assertThat(apply(fits)).isEqualTo(fits + " " + SENTENCE);
    }
}
