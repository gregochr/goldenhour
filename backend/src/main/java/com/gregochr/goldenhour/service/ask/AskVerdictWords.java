package com.gregochr.goldenhour.service.ask;

import java.util.regex.Pattern;

/**
 * The words Ask's answers say about a rating, for a sunrise, a sunset or a night, the backend's copy of the
 * frontend's {@code utils/verdictWords.js} ({@code AskVerdictWordsTest} fails when the two differ). The one
 * difference between kinds of window is that an astro night has no Standout, which the prompt asks for and
 * {@link #withoutAstroStandout} enforces on the model's own prose, because the model does not always comply.
 *
 * <p>The aurora run's night summary uses {@link #phrase(int)} too, so there is no second table.
 *
 * <p>It lives under {@code service/ask/} and not {@code model/}: a change in {@code model/} counts as a change to
 * the sky prompt's inputs.
 */
public final class AskVerdictWords {

    static final String WORTH_IT = "Worth it";
    static final String MAYBE = "Maybe";
    static final String POOR = "Poor";

    /** The mark a 5 adds to {@link #WORTH_IT}. */
    static final String STANDOUT = "Standout";

    /** A Standout written beside "Worth it", which is dropped: "Worth it (Standout)", "Worth it and Standout". */
    private static final Pattern BESIDE_WORTH_IT = Pattern.compile(
            "(?i)\\b(worth it)(?:\\s*\\(\\s*stand-?out\\s*\\)|(?:\\s*,|\\s+and)\\s+stand-?out\\b(?!\\s+\\w))");

    /** "rated Standout", which becomes a rating an astro night has. */
    private static final Pattern AS_A_RATING = Pattern.compile("(?i)\\b(rated(?:\\s+as)?)\\s+stand-?out\\b");

    /** "a standout" that names a thing rather than describing the next word. */
    private static final Pattern AS_A_NOUN = Pattern.compile("(?i)\\b(a|the|another)\\s+stand-?out\\b"
            + "(?=\\s*(?:$|[.,;:!?)]|(?:for|of|is|tonight|tomorrow|on|at|in|among)\\b))");

    private static final Pattern PLURAL = Pattern.compile("(?i)\\bstand-?outs\\b");

    /** Whatever is left, which reads as a description. "Places that stand out" is not matched. */
    private static final Pattern DESCRIBING = Pattern.compile("(?i)\\bstand-?out\\b");

    private AskVerdictWords() {
    }

    /**
     * How a sunrise, sunset or aurora rating is written in an answer.
     *
     * @param rating a served rating, 1 to 5
     * @return the phrase
     * @throws IllegalArgumentException when the rating is off the scale
     */
    public static String phrase(int rating) {
        return switch (rating) {
            case 5 -> WORTH_IT + " (" + STANDOUT + ")";
            case 4 -> WORTH_IT;
            case 3 -> MAYBE;
            case 1, 2 -> POOR;
            default -> throw new IllegalArgumentException("a rating is 1 to 5 but got " + rating);
        };
    }

    /**
     * How a rating of a window of this kind is written in an answer. An astro night is never Standout: any clear,
     * moonless night rates 5, so its 5 is plain {@value #WORTH_IT}.
     *
     * @param rating a served rating, 1 to 5
     * @param kind   the kind of window the rating belongs to
     * @return the phrase
     * @throws IllegalArgumentException when the rating is off the scale
     */
    static String phrase(int rating, AskWindowKind kind) {
        String phrase = phrase(rating);
        return kind == AskWindowKind.ASTRO && rating == 5 ? WORTH_IT : phrase;
    }

    /**
     * The model's prose about a window of this kind, with no Standout in it if the kind has none: for an astro
     * night every "Standout" is removed or reworded so that the sentence still reads. Other kinds are returned as
     * they are.
     *
     * @param text the model's words; may be null
     * @param kind the kind of window they are about
     * @return the words as the reader may be shown them; null for null
     */
    static String withoutAstroStandout(String text, AskWindowKind kind) {
        if (text == null || kind != AskWindowKind.ASTRO) {
            return text;
        }
        String out = BESIDE_WORTH_IT.matcher(text).replaceAll("$1");
        out = AS_A_RATING.matcher(out).replaceAll("$1 " + WORTH_IT);
        out = AS_A_NOUN.matcher(out).replaceAll("$1 top spot");
        out = reworded(PLURAL, out, "top spots");
        return reworded(DESCRIBING, out, "great");
    }

    /** Replaces each match with the plain words, capitalised where the match opens a sentence. */
    private static String reworded(Pattern match, String text, String plain) {
        String capitalised = Character.toUpperCase(plain.charAt(0)) + plain.substring(1);
        return match.matcher(text).replaceAll(found -> opensSentence(text, found.start()) ? capitalised : plain);
    }

    private static boolean opensSentence(String text, int at) {
        String before = text.substring(0, at).stripTrailing();
        return before.isEmpty() || ".!?".indexOf(before.charAt(before.length() - 1)) >= 0;
    }
}
