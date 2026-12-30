package com.gregochr.goldenhour.service.ask;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verifyNoInteractions;

/**
 * The question buttons' sentences ({@code docs/engineering/ask-question-buttons-plan.md}; the client words them in
 * {@code utils/askQuestionButtons.js}). Each names the reader's own scope (home, their places, one place), so none
 * may ever be served a Ready answer, which every reader shares.
 */
class AskQuestionButtonSentencesTest {

    private static final List<String> DAYS = List.of("Monday", "Tuesday", "Wednesday", "Thursday", "Friday",
            "Saturday", "Sunday");

    /** Every way a sentence can end: each window form, and the form with no window. */
    private static List<String> endings() {
        List<String> endings = new ArrayList<>(List.of("for this morning's sunrise", "for this evening's sunset",
                "for tomorrow's sunrise", "for tomorrow's sunset", "over the next few days"));
        for (String day : DAYS) {
            endings.add("for " + day + "'s sunrise");
            endings.add("for " + day + "'s sunset");
        }
        return endings;
    }

    private static List<String> sentences() {
        List<String> sentences = new ArrayList<>();
        for (String ending : endings()) {
            sentences.add("Where is best near home " + ending + "?");
            sentences.add("Which of my places is best " + ending + "?");
            sentences.add("How is Low Hauxley " + ending + "?");
            // A place named from nothing but Ready words is still asked about, not answered from a Ready question.
            sentences.add("How is Best Spot " + ending + "?");
        }
        return sentences;
    }

    @Test
    @DisplayName("every button sentence is accepted as typed and matches no Ready question")
    void noButtonSentenceMatchesAReadyQuestion() {
        AskReadyStore store = mock(AskReadyStore.class);
        KeywordAskIntentMatcher matcher = new KeywordAskIntentMatcher(
                new AskReadyServing(mock(AskSnapshotBuilder.class), store));
        AskSnapshot snapshot = ReadyFixtures.at(ReadyFixtures.FRIDAY_NOON);

        assertThat(sentences()).hasSize(76);
        for (String sentence : sentences()) {
            AskQuestionSanitiser.Result cleaned = AskQuestionSanitiser.sanitiseTyped(sentence);
            assertThat(cleaned.sanitised()).as(sentence).isEqualTo(sentence);
            assertThat(ReadyIntentRules.couldMatchAny(PhraseAskPreFilter.words(cleaned.normalised())))
                    .as(sentence).isFalse();
            assertThat(matcher.match(AskQuestion.of(cleaned, null, AskScope.ALL, "plan"), snapshot))
                    .as(sentence).isEmpty();
        }
        // Declined on the words alone: the stored Ready answers are never even read.
        verifyNoInteractions(store);
    }
}
