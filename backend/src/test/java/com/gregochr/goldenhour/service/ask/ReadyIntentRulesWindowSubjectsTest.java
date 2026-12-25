package com.gregochr.goldenhour.service.ask;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** The exact phrases, in their order, that each Ready "Best spot …?" text is read as. */
class ReadyIntentRulesWindowSubjectsTest {

    private static List<List<String>> of(String text) {
        return ReadyIntentRules.nextWindowSubjects(text);
    }

    @Test
    @DisplayName("each readable form gives exactly its phrases, its own first")
    void phraseTable() {
        assertThat(of("Best spot this evening?")).containsExactly(List.of("this", "evening"), List.of("tonight"));
        assertThat(of("Best spot tonight?")).containsExactly(List.of("tonight"), List.of("this", "evening"));
        assertThat(of("Best spot this morning?")).containsExactly(List.of("this", "morning"));
        assertThat(of("Best spot tomorrow morning?"))
                .containsExactly(List.of("tomorrow", "morning"), List.of("tomorrow", "sunrise"));
        assertThat(of("Best spot on Saturday evening?")).containsExactly(List.of("saturday", "evening"),
                List.of("saturday", "night"), List.of("saturday", "sunset"));
    }

    @Test
    @DisplayName("a longer or unknown form is not read")
    void unreadable() {
        assertThat(of("Best spot tomorrow afternoon?")).isEmpty();
        assertThat(of("Best spot tomorrow morning please?")).isEmpty();
        assertThat(of("Best spot on Saturday evening please?")).isEmpty();
        assertThat(of("Great spot this morning?")).isEmpty();
        assertThat(of("Best place this morning?")).isEmpty();
    }
}
