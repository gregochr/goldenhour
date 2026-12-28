package com.gregochr.goldenhour.service.ask;

/**
 * The words Ask's answers say about a sunrise or sunset rating, the backend's copy of the frontend's
 * {@code utils/verdictWords.js} ({@code AskVerdictWordsTest} fails when the two differ). Night figures (astro
 * and aurora) keep their stars and never come through here.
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
     * How a rating is written in an answer.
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
}
