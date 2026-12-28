package com.gregochr.goldenhour.service.ask;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

/**
 * Unit tests for {@link AskVerdictWords}, including the check that the words are the frontend's own: it reads
 * {@code utils/verdictWords.js}, so renaming a word on either side alone fails here.
 */
class AskVerdictWordsTest {

    private static final Path FRONTEND_WORDS = Path.of("..", "frontend", "src", "utils", "verdictWords.js");

    private static final Pattern VERDICT_BLOCK =
            Pattern.compile("VERDICT_WORDS = Object\\.freeze\\(\\{(.*?)}\\)", Pattern.DOTALL);

    private static final Pattern ENTRY = Pattern.compile("(\\w+):\\s*'([^']*)'");

    /** Any constant or key whose name says it holds the Standout word, however the file declares it. */
    private static final Pattern STANDOUT_ENTRY =
            Pattern.compile("\\bSTANDOUT\\w*\\s*[:=]\\s*'([^']*)'", Pattern.CASE_INSENSITIVE);

    private static List<String> standoutWords(String source) {
        return STANDOUT_ENTRY.matcher(source).results().map(match -> match.group(1)).toList();
    }

    @Test
    @DisplayName("the verdict words are the frontend's, tier for tier")
    void matchesTheFrontendVerdictWords() throws IOException {
        Matcher block = VERDICT_BLOCK.matcher(Files.readString(FRONTEND_WORDS));
        assertThat(block.find()).as("VERDICT_WORDS in " + FRONTEND_WORDS).isTrue();
        Map<String, String> frontend = new LinkedHashMap<>();
        ENTRY.matcher(block.group(1)).results()
                .forEach(match -> frontend.put(match.group(1), match.group(2)));

        assertThat(frontend).containsExactlyInAnyOrderEntriesOf(Map.of(
                "WORTH_IT", AskVerdictWords.WORTH_IT,
                "MAYBE", AskVerdictWords.MAYBE,
                "STAND_DOWN", AskVerdictWords.POOR));
    }

    @Test
    @DisplayName("the Standout word is the frontend's")
    void matchesTheFrontendStandoutWord() throws IOException {
        assertThat(standoutWords(Files.readString(FRONTEND_WORDS)))
                .containsExactly(AskVerdictWords.STANDOUT);
    }

    @ParameterizedTest
    @ValueSource(strings = {"export const STANDOUT_WORD = 'Standout';", "  STANDOUT: 'Standout',"})
    @DisplayName("the Standout check sees a declaration in either form, so it cannot pass by missing one")
    void standoutCheckFindsADeclaration(String source) {
        assertThat(standoutWords(source)).containsExactly("Standout");
    }

    @ParameterizedTest
    @CsvSource({"1, Poor", "2, Poor", "3, Maybe", "4, Worth it", "5, Worth it (Standout)"})
    @DisplayName("each rating has its phrase")
    void phrasesEveryRating(int rating, String phrase) {
        assertThat(AskVerdictWords.phrase(rating)).isEqualTo(phrase);
    }

    @ParameterizedTest
    @CsvSource({"ASTRO, 5, Worth it", "ASTRO, 4, Worth it", "ASTRO, 3, Maybe", "ASTRO, 2, Poor",
        "AURORA, 5, Worth it (Standout)", "AURORA, 4, Worth it", "SUNRISE, 5, Worth it (Standout)",
        "SUNSET, 5, Worth it (Standout)"})
    @DisplayName("a rating is phrased by its kind of window: only an astro 5 loses Standout")
    void phrasesByKind(AskWindowKind kind, int rating, String phrase) {
        assertThat(AskVerdictWords.phrase(rating, kind)).isEqualTo(phrase);
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 6})
    @DisplayName("a rating off the scale is refused, for an astro night too")
    void refusesARatingOffTheScaleByKind(int rating) {
        assertThatIllegalArgumentException().isThrownBy(() -> AskVerdictWords.phrase(rating, AskWindowKind.ASTRO));
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 6})
    @DisplayName("a rating off the scale is refused")
    void refusesARatingOffTheScale(int rating) {
        assertThatIllegalArgumentException().isThrownBy(() -> AskVerdictWords.phrase(rating));
    }
}
