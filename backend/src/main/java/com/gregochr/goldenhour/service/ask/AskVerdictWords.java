package com.gregochr.goldenhour.service.ask;

/**
 * The words Ask's answers say about a rating, for a sunrise, a sunset or a night, the backend's copy of the
 * frontend's {@code utils/verdictWords.js} ({@code AskVerdictWordsTest} fails when the two differ). The one
 * difference between kinds of window is that an astro night has no Standout.
 *
 * <p>It lives under {@code service/ask/} and not {@code model/}: a change in {@code model/} counts as a change to
 * the sky prompt's inputs.
 */
final class AskVerdictWords {

    static final String WORTH_IT = "Worth it";
    static final String MAYBE = "Maybe";
    static final String POOR = "Poor";

    /** The mark a 5 adds to {@link #WORTH_IT}. */
    static final String STANDOUT = "Standout";

    private AskVerdictWords() {
    }

    /**
     * How a sunrise, sunset or aurora rating is written in an answer.
     *
     * @param rating a served rating, 1 to 5
     * @return the phrase
     * @throws IllegalArgumentException when the rating is off the scale
     */
    static String phrase(int rating) {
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
}
