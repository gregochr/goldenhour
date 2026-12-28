package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.service.ask.AskTools.CompanionPairing;
import com.gregochr.goldenhour.service.ask.AskTools.SpotInfo;

import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * The one sentence the engine adds when {@code rank_spots} paired the lead with a companion (a favourite of the
 * reader's that ranks lower, a place the lead only edged on a star, or a place rated higher elsewhere) and the
 * model's summary left the companion out. The sentence is built only from served fields (the companion's name and
 * rating, the lead's name), so it adds no pick and no figure the tools did not return. The rating is said in
 * {@link AskVerdictWords}: a 4 and a 5 differ only by the Standout mark, which the phrase carries.
 *
 * <p>It is appended only when the answer's first pick is the stored lead (so an answer about another window, a
 * named area or another call is left alone), when the summary does not already name the companion with its own
 * rating in one sentence, and when the result stays within both the word cap and the code-point cap. The model's
 * text is never truncated to make room.
 */
final class AskCompanionLine {

    /** Words that say a tied companion is level with the lead. */
    private static final Pattern SAME_WORDS = Pattern.compile("\\b(same|equal|tie|also|both|as well)",
            Pattern.CASE_INSENSITIVE);

    /** "Both" before the companion's name says a tie too ("Both Amble and Bamburgh are ..."). */
    private static final Pattern BOTH = Pattern.compile("\\bboth\\b", Pattern.CASE_INSENSITIVE);

    /** Refuses a "Worth it" that the Standout mark follows, however it is punctuated: that is a 5, not a 4. */
    private static final String NOT_A_STANDOUT =
            "(?![\\s,:(\\[\\u2013\\u2014-]*(?:(?:and|with)\\s+)?(?:(?:a|an|the)\\s+)?"
                    + AskVerdictWords.STANDOUT + "\\b)";

    /** Whitespace runs, for counting words. */
    private static final Pattern SPACES = Pattern.compile("\\s+");

    /** A sentence terminator: a full stop, ! or ? that is followed by whitespace or the text end. */
    private static final Pattern SENTENCE_END = Pattern.compile("[.!?](?=\\s|$)");

    /** A summary that already ends in a full stop, ! or ?. */
    private static final Pattern TERMINAL = Pattern.compile("[.!?]$");

    private AskCompanionLine() {
    }

    /**
     * The summary with the companion sentence added when it is due, else the summary as it is.
     *
     * @param summary the validated summary
     * @param picks   the answer's picks, ranked
     * @param pairing the latest {@code rank_spots} pairing, or null
     * @return the summary to serve
     */
    static String apply(String summary, List<AskPick> picks, CompanionPairing pairing) {
        if (!isUsable(summary, picks, pairing)) {
            return summary;
        }
        SpotInfo lead = pairing.lead();
        AskPick first = picks.get(0);
        if (first.locationId() != lead.locationId() || !lead.windowId().equals(first.windowId())) {
            return summary;
        }
        if (alreadyNamed(summary, pairing)) {
            return summary;
        }
        String sentence = sentence(pairing);
        String base = summary.strip();
        String joined = endsSentence(base) ? base + " " + sentence : base + ". " + sentence;
        if (tooLong(joined)) {
            return summary;
        }
        return joined;
    }

    /** Whether there is a summary, a complete pairing and at least one pick to work from. */
    private static boolean isUsable(String summary, List<AskPick> picks, CompanionPairing pairing) {
        return summary != null && pairing != null && pairing.lead() != null && pairing.companion() != null
                && pairing.companionKind() != null && picks != null && !picks.isEmpty();
    }

    /** Whether the summary is past the word cap or the code-point cap. */
    private static boolean tooLong(String joined) {
        return wordCount(joined) > AskAnswerValidator.SUMMARY_WORDS
                || joined.codePointCount(0, joined.length()) > AskAnswerValidator.THREAD_SUMMARY_MAX_CODE_POINTS;
    }

    /**
     * The fixed sentence for a pairing.
     *
     * @param pairing the pairing
     * @return the sentence, ending in a full stop
     */
    static String sentence(CompanionPairing pairing) {
        SpotInfo companion = pairing.companion();
        String name = companion.name();
        String rating = AskVerdictWords.phrase(companion.rating());
        return switch (pairing.companionKind()) {
            case YOUR_FAVOURITE -> name + ", your favourite, is rated " + rating + ".";
            case TIED -> name + " is also rated " + rating + ", the same as " + pairing.lead().name() + ".";
            case HIGHER_ELSEWHERE -> name + " scores higher: " + rating + ".";
        };
    }

    /**
     * Whether one sentence of the summary names the companion and gives its own rating (and, for a tie, says it is
     * level). The name is found first, then the sentence runs from there to the next sentence end; a full stop
     * inside the name ("St. Mary's Lighthouse") is part of the name, so it never ends the sentence early.
     */
    private static boolean alreadyNamed(String summary, CompanionPairing pairing) {
        String needle = pairing.companion().name().toLowerCase(Locale.ROOT);
        String lower = summary.toLowerCase(Locale.ROOT);
        Pattern rated = ratingGiven(pairing.companion().rating());
        int from = 0;
        while (true) {
            int at = lower.indexOf(needle, from);
            if (at < 0) {
                return false;
            }
            int nameEnd = at + needle.length();
            Matcher end = SENTENCE_END.matcher(summary);
            int stop = end.find(nameEnd) ? end.end() : summary.length();
            String sentence = summary.substring(at, stop);
            if (rated.matcher(sentence).find() && (pairing.companionKind() != AskTools.CompanionKind.TIED
                    || saysTied(summary, at, sentence))) {
                return true;
            }
            from = nameEnd;
        }
    }

    /**
     * Whether a tie is said: by a same-words clause from the name on, or by "Both" earlier in the name's sentence.
     *
     * @param nameAt   where the companion's name starts in the summary
     * @param fromName the rest of that sentence, from the name
     */
    private static boolean saysTied(String summary, int nameAt, String fromName) {
        Matcher end = SENTENCE_END.matcher(summary).region(0, nameAt);
        int start = 0;
        while (end.find()) {
            start = end.end();
        }
        return SAME_WORDS.matcher(fromName).find() || BOTH.matcher(summary.substring(start, nameAt)).find();
    }

    /**
     * What counts as a summary having given this rating: its word, or the star figure, which the model is told not
     * to write but may. A 5 needs the Standout mark, and a 4 is "Worth it" without it. "Maybe" and "Poor" count
     * only as capitalised, since "maybe an hour away" is ordinary English and not a rating.
     */
    private static Pattern ratingGiven(int rating) {
        String word = switch (rating) {
            case 5 -> "(?i:" + AskVerdictWords.STANDOUT + ")";
            case 4 -> "(?i:" + AskVerdictWords.WORTH_IT + NOT_A_STANDOUT + ")";
            default -> AskVerdictWords.phrase(rating);
        };
        return Pattern.compile("\\b" + word + "\\b|(?<!\\d)" + rating + "\\s?★");
    }

    private static boolean endsSentence(String text) {
        return TERMINAL.matcher(text).find();
    }

    private static int wordCount(String text) {
        return SPACES.split(text.strip()).length;
    }
}
