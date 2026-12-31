package com.gregochr.goldenhour.service.ask;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Set;

/**
 * The one place a question is cleaned before it goes anywhere near an engine (plan §2.5 step 2).
 * Two entry points share one pass: {@link #sanitise} (the admin dry-run: strip what cannot be seen,
 * collapse whitespace, trim, refuse a blank or over-long question) and {@link #sanitiseTyped} (the
 * reader-facing {@code POST /api/ask}: the same pass, but invisible characters and anything outside
 * the character allow-list are <em>refused</em> rather than stripped, and the cache-key
 * <em>normalised</em> form is derived from the cleaned text).
 *
 * <p>There is deliberately only one sanitiser: the text Claude receives must be exactly the text the
 * cache key is derived from, so a question whose visible form differs from its key cannot plant an
 * answer for everyone (plan §1 #16).
 *
 * <p>What the lenient pass strips: every ISO control character (tab and newline become a single
 * space, the rest vanish) and every Unicode <em>format</em> character (zero-width space and joiner,
 * the bidi overrides, the byte-order mark) — invisible characters a reader cannot see in the box and
 * that could otherwise smuggle a different question past a cache key — plus unpaired surrogates,
 * which are not text at all. The strict pass refuses all of those instead.
 */
public final class AskQuestionSanitiser {

    /** The longest question accepted, in characters (code points) after cleaning. */
    public static final int MAX_LENGTH = 200;

    /**
     * The longest earlier-answer summary accepted from a thread, in code points, counted on the RAW text
     * before any normalising or whitespace collapse, so padding cannot smuggle a longer exchange past it.
     * It is {@link AskAnswerValidator#THREAD_SUMMARY_MAX_CODE_POINTS}, the bound the validator puts on every
     * summary it serves: the two are one constant so that a summary the server served is always accepted back
     * verbatim.
     */
    public static final int MAX_THREAD_SUMMARY_LENGTH = AskAnswerValidator.THREAD_SUMMARY_MAX_CODE_POINTS;

    /**
     * The longest earlier question accepted from a thread, in code points, counted on the RAW text. The live
     * question's own cap ({@value #MAX_LENGTH}) counts after whitespace collapse; a thread question is
     * held to the same figure before it, because the client sends it already collapsed.
     */
    public static final int MAX_THREAD_QUESTION_LENGTH = MAX_LENGTH;

    /** The most UTF-16 units a raw summary within its cap can occupy: a cheap bound before counting. */
    static final int MAX_THREAD_SUMMARY_RAW_LENGTH = 2 * MAX_THREAD_SUMMARY_LENGTH;

    /** The one sentence for any thread summary that cannot be used; it never echoes the text. */
    static final String THREAD_SUMMARY_UNUSABLE = "An earlier answer in the conversation could not be used.";

    /** Where the pictograph planes begin: emoji outside the BMP that are not marked as presentation. */
    private static final int FIRST_PICTOGRAPH_PLANE_CODE_POINT = 0x1F000;

    /**
     * The longest raw input {@link #sanitiseTyped} will look at, in UTF-16 units. A cap taken before
     * any normalising so a megabyte body costs nothing: a question this long is never a question
     * (the cleaned limit is {@value #MAX_LENGTH}, and whitespace collapses).
     */
    static final int MAX_RAW_LENGTH = 1_000;

    /**
     * The punctuation a typed question may contain (plan §2.5 step 2), besides letters, digits and
     * spaces: {@code ? ! ' ’ , . - : / & ( ) * ★ ☆}. The apostrophe's typographic twin is U+2019. The
     * stars are there because places are rated 1 to 5 stars and readers ask in them ("why is Alnmouth
     * 4* on Saturday?"), even though a sunrise or sunset answer is written in words: {@code *} is how a
     * keyboard types one, and ★ (U+2605) and ☆ (U+2606) are what a reader pastes back, from a night
     * answer or an older one. They are text symbols, not emoji. The
     * {@linkplain #normalise normalised} form reads a run of them as the rating it draws ("★★★★☆" is
     * "4star"), unless a digit stands just before it ("4*"), when the run is a plain word break.
     */
    static final String ALLOWED_PUNCTUATION = "?!'’,.-:/&()*★☆";

    /** The typographic apostrophe, which the normalised form treats as the plain one. */
    private static final char RIGHT_SINGLE_QUOTE = '’';

    /** The filled star the app draws a rating with. */
    private static final char FILLED_STAR = '★';

    /** The hollow star that pads a glyph rating to five ("★★★★☆"); it counts for nothing. */
    private static final char HOLLOW_STAR = '☆';

    /**
     * The words the normalised (cache-key) form drops: politeness and filler that carries no part of
     * the question, so "Please, could you tell me the best spot tonight?" and "best spot tonight"
     * share a key. <b>Deliberately conservative and defined only here</b>: a word that changes what
     * is asked (a day, a place, a negation, a modal like "will" or "should", "my", "near") must
     * never be on it, because two different questions sharing a key would share an answer.
     */
    public static final Set<String> FILLER_WORDS = Set.of("please", "pls", "plz", "thanks", "thank",
            "kindly", "hey", "hi", "hello", "um", "uh", "the", "a", "an", "could", "would", "can",
            "you", "tell", "me", "i");

    private AskQuestionSanitiser() {
    }

    /**
     * The outcome of sanitising: the cleaned text, or why there is none.
     *
     * @param sanitised  the cleaned question, or null when it was refused
     * @param normalised the lower-cased, punctuation-free, filler-free cache-key form of
     *                   {@code sanitised}; null from {@link #sanitise} (the dry-run has no cache) and
     *                   when the question was refused
     * @param error      a sentence saying why it was refused, or null when it was accepted
     */
    public record Result(String sanitised, String normalised, String error) {

        /**
         * A result with no normalised form.
         *
         * @param sanitised the cleaned question, or null when refused
         * @param error     why it was refused, or null
         */
        public Result(String sanitised, String error) {
            this(sanitised, null, error);
        }

        /**
         * Whether the question was accepted.
         *
         * @return true when there is a cleaned question
         */
        public boolean ok() {
            return sanitised != null;
        }
    }

    /**
     * Cleans a question leniently, for the admin dry-run: invisible characters are stripped, not
     * refused, and nothing outside an allow-list is rejected.
     *
     * @param raw the question as received; may be null
     * @return the cleaned question, or the reason it was refused (blank, or over
     *         {@value #MAX_LENGTH} characters once cleaned)
     */
    public static Result sanitise(String raw) {
        return clean(raw, false);
    }

    /**
     * Cleans a question strictly, for the reader-facing typed endpoint (plan §2.5 step 2): trims,
     * collapses whitespace, caps at {@value #MAX_LENGTH} code points, and <em>refuses</em> — never
     * strips — any control or format character (zero-width space and joiner, bidi overrides, the
     * byte-order mark) and anything but letters (accented included), digits, spaces and
     * {@code ? ! ' ’ , . - : / & ( ) * ★ ☆}. Emoji, other symbols and combining marks are therefore refused. The
     * text is composed to NFC first, so an accent typed as two code points is the same visible
     * letter as one typed as one. The result carries the {@linkplain #normalise normalised} form.
     *
     * @param raw the question as received; may be null
     * @return the cleaned question with its normalised form, or the sentence saying why it was refused
     */
    public static Result sanitiseTyped(String raw) {
        if (raw != null && raw.length() > MAX_RAW_LENGTH) {
            return new Result(null, tooLong());
        }
        Result cleaned = clean(raw == null ? null : Normalizer.normalize(raw, Normalizer.Form.NFC), true);
        if (!cleaned.ok()) {
            return cleaned;
        }
        String normalised = normalise(cleaned.sanitised());
        if (normalised.isEmpty()) {
            return new Result(null, "The question needs some words in it.");
        }
        return new Result(cleaned.sanitised(), normalised, null);
    }

    /**
     * Cleans the summary of an earlier answer that a client sends back inside a thread (plan §2.1).
     * The text was the model's, but it arrives from the client, so it is the reader's text for every
     * purpose here: composed to NFC, whitespace collapsed, <em>refused</em> (never stripped) when it
     * holds a control, format or unpaired-surrogate character, a combining mark or an emoji (the same
     * refused classes as a question), refused when it is blank or its RAW text is longer than
     * {@value #MAX_THREAD_SUMMARY_LENGTH} code points, counted before any collapse (the validator's own cap
     * counts words, so one very long "word" would pass it, and a padded summary would otherwise be accepted
     * at several times that size), then stripped of a trailing {@link AskNightSkyLine#LINE} (the server's words, not
     * the model's) and given the validator's cleaning: URL-like strings removed,
     * the model's brand names replaced and a cap of {@value AskAnswerValidator#SUMMARY_WORDS} words.
     *
     * <p>Unlike a question it is <em>not</em> held to the letters-and-punctuation allow-list: the
     * model's prose legitimately carries stars, dashes, ellipses, quotes and a degree sign.
     *
     * @param raw the summary as received; may be null
     * @return the cleaned summary, or the sentence saying why it was refused
     */
    public static Result sanitiseThreadSummary(String raw) {
        if (isUnusableRawSummary(raw)) {
            return new Result(null, THREAD_SUMMARY_UNUSABLE);
        }
        String composed = Normalizer.normalize(raw, Normalizer.Form.NFC);
        StringBuilder collapsed = new StringBuilder(composed.length());
        boolean pendingSpace = false;
        int length = 0;
        for (int i = 0; i < composed.length(); ) {
            int cp = composed.codePointAt(i);
            i += Character.charCount(cp);
            if (isSpace(cp)) {
                pendingSpace = collapsed.length() > 0;
                continue;
            }
            if (refusedInProse(cp)) {
                return new Result(null, THREAD_SUMMARY_UNUSABLE);
            }
            if (pendingSpace) {
                collapsed.append(' ');
                length++;
                pendingSpace = false;
            }
            collapsed.appendCodePoint(cp);
            length++;
            if (length > MAX_THREAD_SUMMARY_LENGTH) {
                return new Result(null, THREAD_SUMMARY_UNUSABLE);
            }
        }
        // The server's own night-sky line goes first, so the word cap cannot keep a fragment of it.
        String cleaned = AskAnswerValidator.clean(AskNightSkyLine.strip(collapsed.toString()),
                AskAnswerValidator.SUMMARY_WORDS);
        if (cleaned == null || cleaned.isBlank()) {
            return new Result(null, THREAD_SUMMARY_UNUSABLE);
        }
        return new Result(cleaned, null);
    }

    /**
     * Whether a raw thread summary is refused before any cleaning: null, longer than the cheap UTF-16 bound, or
     * longer than the code-point cap. The checks run in that order, so the code-point count never sees null.
     */
    static boolean isUnusableRawSummary(String raw) {
        return raw == null || raw.length() > MAX_THREAD_SUMMARY_RAW_LENGTH
                || raw.codePointCount(0, raw.length()) > MAX_THREAD_SUMMARY_LENGTH;
    }

    /**
     * The one definition of "a character a thread summary may not hold": the invisible ones a question refuses
     * (control, format, surrogate), combining marks (which includes the variation selector that turns a symbol
     * into an emoji) and emoji themselves. Shared by {@link #sanitiseThreadSummary}, which <em>refuses</em> a
     * summary that holds one, and {@link #stripRefusedInProse}, which the validator applies to every summary it
     * <em>serves</em>, so a served summary is never refused when it is sent back and the two cannot drift.
     * Whitespace is not one (it is collapsed, never refused): callers test {@link #isSpace} first.
     */
    static boolean refusedInProse(int cp) {
        return switch (Character.getType(cp)) {
            case Character.CONTROL, Character.FORMAT, Character.SURROGATE, Character.NON_SPACING_MARK,
                    Character.ENCLOSING_MARK, Character.COMBINING_SPACING_MARK -> true;
            default -> Character.isEmojiPresentation(cp)
                    || (cp >= FIRST_PICTOGRAPH_PLANE_CODE_POINT && Character.isExtendedPictographic(cp));
        };
    }

    /**
     * Whether a code point is whitespace to the sanitiser: collapsed to one space, never refused.
     *
     * @param cp the code point
     * @return true for white space and for any Unicode space separator
     */
    static boolean isSpace(int cp) {
        return Character.isWhitespace(cp) || Character.isSpaceChar(cp);
    }

    /**
     * Removes from text the model wrote exactly what {@link #sanitiseThreadSummary} would refuse it for: after
     * composing to NFC, every code point {@link #refusedInProse} names is dropped, and every space-like code
     * point becomes a plain space (the caller collapses runs). Stars, dashes, ellipses, quotes, accents, digits
     * and punctuation are kept. Applied to a SERVED summary so the summary round-trips through a thread.
     *
     * @param text the text; may be null
     * @return the text without those characters, or null for null input
     */
    static String stripRefusedInProse(String text) {
        if (text == null) {
            return null;
        }
        StringBuilder kept = new StringBuilder(text.length());
        Normalizer.normalize(text, Normalizer.Form.NFC).codePoints().forEach(cp -> {
            if (isSpace(cp)) {
                kept.append(' ');
            } else if (!refusedInProse(cp)) {
                kept.appendCodePoint(cp);
            }
        });
        return kept.toString();
    }

    /**
     * Cleans an earlier question carried in a thread: refused when its RAW text is longer than
     * {@value #MAX_THREAD_QUESTION_LENGTH} code points (counted before any collapse, so a padded question is
     * never accepted), otherwise exactly {@link #sanitiseTyped}.
     *
     * @param raw the question as received; may be null
     * @return the cleaned question, or the sentence saying why it was refused
     */
    public static Result sanitiseThreadQuestion(String raw) {
        if (raw != null && (raw.length() > 2 * MAX_THREAD_QUESTION_LENGTH
                || raw.codePointCount(0, raw.length()) > MAX_THREAD_QUESTION_LENGTH)) {
            return new Result(null, tooLong());
        }
        return sanitiseTyped(raw);
    }

    /**
     * The cache-key form of an already-cleaned question: lower-cased (root locale), apostrophes
     * removed ("what's" and "whats" agree), a run of stars not after a digit one word naming its filled
     * stars ("★★★★☆" and "****" are "4star"), every other piece of punctuation a word break, the
     * {@linkplain #FILLER_WORDS filler words} dropped and the rest joined by single spaces. A question
     * made of nothing but filler keeps its filler (so two such questions still differ from "").
     *
     * @param sanitised the cleaned question
     * @return the normalised form; empty only when the text holds no letter or digit at all
     */
    public static String normalise(String sanitised) {
        return joinWithoutFiller(spaceOutPunctuation(sanitised));
    }

    /**
     * The first half of {@link #normalise}: lower-cased, apostrophes dropped, a star run turned into its rating
     * word (see {@link #appendStarRun}) and every other character that is not a letter or digit a space.
     */
    static String spaceOutPunctuation(String sanitised) {
        StringBuilder spaced = new StringBuilder(sanitised.length());
        int[] cps = sanitised.toLowerCase(Locale.ROOT).codePoints().toArray();
        for (int i = 0; i < cps.length; i++) {
            int cp = cps[i];
            if (isApostrophe(cp)) {
                continue;
            }
            if (isStar(cp)) {
                i = appendStarRun(cps, i, spaced);
                continue;
            }
            spaced.appendCodePoint(Character.isLetter(cp) || isDigit(cp) ? cp : ' ');
        }
        return spaced.toString();
    }

    /**
     * Appends what the run of stars starting at {@code start} stands for, and returns the index of its last star.
     * A run of stars carries the rating itself when no digit stands before it ("★★★★☆", "****"): it becomes one
     * word, "4star", so two different glyph ratings never share a cache key. After a digit ("4*", "4★") the digit
     * already says it, and the run is a plain break, as before.
     */
    static int appendStarRun(int[] cps, int start, StringBuilder spaced) {
        int filled = 0;
        int i = start;
        while (i < cps.length && isStar(cps[i])) {
            filled += cps[i] == HOLLOW_STAR ? 0 : 1;
            i++;
        }
        boolean afterDigit = start > 0 && isDigit(cps[start - 1]);
        spaced.append(afterDigit ? " " : " " + filled + "star ");
        return i - 1;
    }

    /**
     * The second half of {@link #normalise}: the words of the spaced text joined by single spaces with the
     * {@linkplain #FILLER_WORDS filler words} dropped, or all of them when nothing but filler remains.
     */
    static String joinWithoutFiller(String spaced) {
        StringBuilder kept = new StringBuilder();
        StringBuilder everything = new StringBuilder();
        for (String word : spaced.split(" +")) {
            if (word.isEmpty()) {
                continue;
            }
            append(everything, word);
            if (!FILLER_WORDS.contains(word)) {
                append(kept, word);
            }
        }
        return kept.length() > 0 ? kept.toString() : everything.toString();
    }

    private static boolean isApostrophe(int cp) {
        return cp == '\'' || cp == RIGHT_SINGLE_QUOTE;
    }

    private static void append(StringBuilder words, String word) {
        if (words.length() > 0) {
            words.append(' ');
        }
        words.append(word);
    }

    private static String tooLong() {
        return "The question must be at most " + MAX_LENGTH + " characters.";
    }

    /** Whether a code point is one of the star characters: {@code *}, ★ or ☆. */
    private static boolean isStar(int cp) {
        return cp == '*' || cp == FILLED_STAR || cp == HOLLOW_STAR;
    }

    private static boolean isDigit(int cp) {
        return Character.getType(cp) == Character.DECIMAL_DIGIT_NUMBER;
    }

    private static boolean allowed(int cp) {
        return Character.isLetter(cp) || isDigit(cp) || ALLOWED_PUNCTUATION.indexOf(cp) >= 0;
    }

    /** Whether a code point is one the reader cannot see: control, format or an unpaired surrogate. */
    static boolean isInvisible(int cp) {
        int type = Character.getType(cp);
        return type == Character.CONTROL || type == Character.FORMAT || type == Character.SURROGATE;
    }

    /** Whether the lenient pass silently drops this (non-space) code point. */
    static boolean strippedByLenientPass(int cp, boolean strict) {
        return !strict && isInvisible(cp);
    }

    /** Whether the strict pass refuses the whole question because of this (non-space) code point. */
    static boolean refusedByStrictPass(int cp, boolean strict) {
        return strict && (isInvisible(cp) || !allowed(cp));
    }

    /** The one cleaning pass. {@code strict} refuses what the lenient pass strips or lets through. */
    private static Result clean(String raw, boolean strict) {
        if (raw == null) {
            return new Result(null, "The question must not be blank.");
        }
        StringBuilder cleaned = new StringBuilder(raw.length());
        boolean pendingSpace = false;
        int length = 0;
        for (int i = 0; i < raw.length(); ) {
            int cp = raw.codePointAt(i);
            i += Character.charCount(cp);
            if (isSpace(cp)) {
                pendingSpace = cleaned.length() > 0;
                continue;
            }
            if (strippedByLenientPass(cp, strict)) {
                continue;
            }
            if (refusedByStrictPass(cp, strict)) {
                return new Result(null, "Questions can only use letters, numbers and ordinary "
                        + "punctuation (? ! ' , . - : / & * ★ and brackets).");
            }
            if (pendingSpace) {
                cleaned.append(' ');
                length++;
                pendingSpace = false;
            }
            cleaned.appendCodePoint(cp);
            length++;
            if (length > MAX_LENGTH) {
                return new Result(null, tooLong());
            }
        }
        if (cleaned.length() == 0) {
            return new Result(null, "The question must not be blank.");
        }
        return new Result(cleaned.toString(), null);
    }
}
