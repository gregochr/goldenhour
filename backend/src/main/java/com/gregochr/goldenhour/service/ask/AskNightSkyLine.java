package com.gregochr.goldenhour.service.ask;

import java.util.List;
import java.util.regex.Pattern;

/**
 * The sentence the server adds to an answer about tonight's sunset, saying the night sky can be asked about
 * ({@code docs/engineering/ask-tonight-plan.md}, follow-up). The model is told to leave the night sky out, so the
 * line is said every time and in one wording.
 *
 * <p>It is added only when the question's "tonight" reads as the sunset with an astro spot in scope, the answer is
 * answerable and carries no event cards, its picks are all on that sunset (or it has none, says "sunset" and the
 * question names no other subject), the summary does not already mention the night sky, and the result stays within
 * the thread's code-point cap. The word cap bounds the model's text only: none of it is cut to make room.
 */
final class AskNightSkyLine {

    /** The sentence added. */
    static final String LINE = "Meant the stars? Ask about tonight's night sky.";

    /** Subjects a pickless sunset answer must not be about: they have their own answers. */
    private static final String[] OTHER_SUBJECTS = {"tide", "tides", "tidal", "snow", "ice", "frost", "fog",
        "mist", "wind", "rain", "warning", "warnings", "event", "events", "eclipse", "meteor", "meteors",
        "special", "rare"};

    /** A summary that says "sunset". */
    private static final Pattern SAYS_SUNSET = Pattern.compile("\\bsunset", Pattern.CASE_INSENSITIVE);

    /** A summary that already mentions the night sky. A bare "stars" is not tested: it may be a rating. */
    private static final Pattern SAYS_NIGHT_SKY = Pattern.compile("\\b(night sky|night skies|stargazing)\\b",
            Pattern.CASE_INSENSITIVE);

    /** A summary that already ends a sentence, with any closing quote or bracket after the stop. */
    private static final Pattern TERMINAL = Pattern.compile("[.!?\\u2026][\"'\\u2019\\u201d)]*$");

    private AskNightSkyLine() {
    }

    /**
     * The summary with the night-sky line added when it is due, else the summary as it is.
     *
     * @param summary       the validated summary
     * @param answerable    whether the answer is one the forecast can give
     * @param pickWindowIds the window id of each of the answer's picks
     * @param hasEvents     whether the answer carries event cards
     * @param reading       how the question's "tonight" reads
     * @param question      the question
     * @return the summary to serve
     */
    static String apply(String summary, boolean answerable, List<String> pickWindowIds, boolean hasEvents,
            QuestionWindows.TonightReading reading, AskQuestion question) {
        if (reading.kind() != QuestionWindows.Tonight.SUNSET || !reading.mentionNightSky()) {
            return summary;
        }
        if (summary == null || !answerable || hasEvents || SAYS_NIGHT_SKY.matcher(summary).find()
                || !isAboutTheSunset(summary, pickWindowIds, reading.windowId(), question)) {
            return summary;
        }
        String base = summary.strip();
        String joined = TERMINAL.matcher(base).find() ? base + " " + LINE : base + ". " + LINE;
        return joined.codePointCount(0, joined.length()) > AskAnswerValidator.THREAD_SUMMARY_MAX_CODE_POINTS
                ? summary : joined;
    }

    /**
     * The same for a validated answer of the engine's, whose summary may already carry an added sentence.
     *
     * @param answer   the answer
     * @param reading  how the question's "tonight" reads
     * @param question the question
     * @return the answer to serve
     */
    static AskAnswer apply(AskAnswer answer, QuestionWindows.TonightReading reading, AskQuestion question) {
        String said = apply(answer.summary(), answer.answerable(),
                answer.picks().stream().map(AskPick::windowId).toList(), !answer.events().isEmpty(), reading,
                question);
        return said.equals(answer.summary()) ? answer : new AskAnswer(answer.answerable(), said, answer.picks(),
                answer.events(), answer.missing(), answer.windows(), answer.warnings());
    }

    /**
     * The summary of an earlier answer without the line at its end, so that no fragment of it survives the word cap
     * and reaches the next prompt.
     *
     * @param summary a summary with single spaces between words
     * @return the summary without a trailing {@link #LINE}
     */
    static String strip(String summary) {
        return summary.endsWith(LINE) ? summary.substring(0, summary.length() - LINE.length()).strip() : summary;
    }

    /** Whether every pick is on the sunset, or there is none and the prose is about the sunset alone. */
    private static boolean isAboutTheSunset(String summary, List<String> pickWindowIds, String sunsetId,
            AskQuestion question) {
        if (!pickWindowIds.isEmpty()) {
            return pickWindowIds.stream().allMatch(sunsetId::equals);
        }
        return SAYS_SUNSET.matcher(summary).find() && !QuestionWindows.hasWord(question, OTHER_SUBJECTS);
    }
}
