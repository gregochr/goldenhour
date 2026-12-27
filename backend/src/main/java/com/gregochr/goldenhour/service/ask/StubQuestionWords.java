package com.gregochr.goldenhour.service.ask;

import java.time.DayOfWeek;
import java.time.LocalDate;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.IntStream;

/**
 * The stub engine's keyword layer: the deterministic word tests that pick a script and narrow its tool
 * calls. Nothing here calls a tool.
 */
final class StubQuestionWords {

    /** The most picks the stub offers, which is the most an answer may carry. */
    static final int PICKS = AskAnswerValidator.MAX_PICKS;

    private static final Pattern EVENT_WORDS = Pattern.compile(
            "\\b(?:rare|events?|aurora|snow|eclipses?|meteors?)\\b");
    /**
     * The words that make a question one about the night sky. A bare "aurora" is deliberately not among them:
     * the stub has always answered it as an event.
     */
    private static final Pattern NIGHT_WORDS = Pattern.compile(
            "\\b(?:stars?|stargazing|milky way|dark skies|dark sky|night sky|clear skies|clear sky|bortle"
                    + "|northern lights)\\b");
    private static final Pattern AURORA_WORDS = Pattern.compile("\\b(?:aurora|northern lights)\\b");
    private static final Pattern TODAY_WORDS = Pattern.compile("\\b(?:today|tonight|this evening|this morning)\\b");
    private static final Pattern TOMORROW_WORD = Pattern.compile("\\btomorrow\\b");
    private static final Pattern WEEKEND_WORD = Pattern.compile("\\bweekend\\b");
    private static final Pattern WEEKDAY_WORDS = Pattern.compile(
            "\\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\\b");
    private static final Pattern COASTAL_WORDS = Pattern.compile(
            "\\b(?:coast|coastal|tide|tides|tidal|beach|beaches|sea)\\b");
    private static final Pattern HIGH_TIDE = Pattern.compile("\\bhigh (?:tide|water)\\b");
    private static final Pattern LOW_TIDE = Pattern.compile("\\blow (?:tide|water)\\b");
    /** The topical keywords an events question may carry, in the order they are looked for. */
    private static final List<String> TOPICS = List.of("aurora", "snow", "eclipse", "meteor");

    /** Words that point back at the answers already given. */
    private static final Set<String> EARLIER_WORDS = Set.of("rank", "order", "those", "them", "these",
            "either", "both", "closer", "nearer", "earlier", "which");

    private StubQuestionWords() {
    }

    /**
     * Whether the question is about events, rare things, aurora, snow, an eclipse or a meteor shower.
     *
     * @param text the lower-cased question
     * @return true when it names one of the event words
     */
    static boolean isEvents(String text) {
        return EVENT_WORDS.matcher(text).find();
    }

    /**
     * Whether the question is about the night sky.
     *
     * @param text the lower-cased question
     * @return true when it names one of the night words
     */
    static boolean isNight(String text) {
        return NIGHT_WORDS.matcher(text).find();
    }

    /**
     * Whether the question names the northern lights.
     *
     * @param text the lower-cased question
     * @return true when it names aurora or the northern lights
     */
    static boolean isAurora(String text) {
        return AURORA_WORDS.matcher(text).find();
    }

    /**
     * Whether the question says tomorrow.
     *
     * @param text the lower-cased question
     * @return true when it contains the word tomorrow
     */
    static boolean isTomorrow(String text) {
        return TOMORROW_WORD.matcher(text).find();
    }

    /**
     * The coastal filter the question implies.
     *
     * @param text the lower-cased question
     * @return {@link Boolean#TRUE} when the question names the coast or the tide, else null
     */
    static Boolean coastal(String text) {
        return COASTAL_WORDS.matcher(text).find() ? Boolean.TRUE : null;
    }

    /**
     * The tide state the question names.
     *
     * @param text the lower-cased question
     * @return {@code "HIGH"}, {@code "LOW"}, or null when it names neither
     */
    static String tide(String text) {
        return HIGH_TIDE.matcher(text).find() ? "HIGH"
                : LOW_TIDE.matcher(text).find() ? "LOW" : null;
    }

    /**
     * The first topical keyword the question carries, in {@link #TOPICS} order.
     *
     * @param text the lower-cased question
     * @return the topic, or null when it carries none
     */
    static String topic(String text) {
        return TOPICS.stream().filter(text::contains).findFirst().orElse(null);
    }

    /**
     * The windows a day word in the question names, or empty when it names none that exist.
     *
     * @param text     the lower-cased question
     * @param snapshot the snapshot whose windows are matched
     * @return the matching window ids, or empty
     */
    static Optional<List<String>> dayWindows(String text, AskSnapshot snapshot) {
        Predicate<LocalDate> wanted = null;
        LocalDate today = snapshot.today();
        if (TODAY_WORDS.matcher(text).find()) {
            wanted = today::equals;
        } else if (TOMORROW_WORD.matcher(text).find()) {
            wanted = today.plusDays(1)::equals;
        } else if (WEEKEND_WORD.matcher(text).find()) {
            wanted = d -> d.getDayOfWeek() == DayOfWeek.SATURDAY || d.getDayOfWeek() == DayOfWeek.SUNDAY;
        } else {
            Matcher day = WEEKDAY_WORDS.matcher(text);
            if (day.find()) {
                DayOfWeek weekday = DayOfWeek.valueOf(day.group(1).toUpperCase(Locale.ROOT));
                wanted = d -> d.getDayOfWeek() == weekday;
            }
        }
        if (wanted == null) {
            return Optional.empty();
        }
        Predicate<LocalDate> onDay = wanted;
        List<String> ids = snapshot.windows().stream().filter(w -> onDay.test(w.date()))
                .map(AskSnapshot.Window::id).toList();
        return ids.isEmpty() ? Optional.empty() : Optional.of(ids);
    }

    /**
     * Whether the question is about the earlier options rather than a request for new places: it
     * points back at them (a deterministic word test, whole words) and names no day, coast, tide or
     * window of its own, since any of those asks the forecast a new question.
     *
     * @param text     the lower-cased question
     * @param question the question, for its context window
     * @param snapshot the snapshot the window is looked up in
     * @return true when the question is about the earlier picks
     */
    static boolean asksAboutEarlierPicks(String text, AskQuestion question, AskSnapshot snapshot) {
        List<String> words = PhraseAskPreFilter.words(text);
        if (ReadyIntentRules.turnsDownEarlierPlaces(words)) {
            // "Neither of those", "something else": the reader wants new places, never the earlier ones ranked.
            return false;
        }
        return pointsBack(words) && !namesNewPlaces(text, question, snapshot);
    }

    /**
     * Whether the words point back at the earlier answers: one of the earlier words, or "the other".
     *
     * @param words the question's words
     * @return true when they point back
     */
    static boolean pointsBack(List<String> words) {
        return words.stream().anyMatch(EARLIER_WORDS::contains)
                || IntStream.range(0, words.size() - 1)
                        .anyMatch(i -> "the".equals(words.get(i)) && "other".equals(words.get(i + 1)));
    }

    /**
     * Whether the question asks the forecast something new: a day, the coast, a tide or a context window
     * that exists.
     *
     * @param text     the lower-cased question
     * @param question the question, for its context window
     * @param snapshot the snapshot the window is looked up in
     * @return true when it names new places
     */
    static boolean namesNewPlaces(String text, AskQuestion question, AskSnapshot snapshot) {
        return TODAY_WORDS.matcher(text).find() || TOMORROW_WORD.matcher(text).find()
                || WEEKEND_WORD.matcher(text).find() || WEEKDAY_WORDS.matcher(text).find()
                || COASTAL_WORDS.matcher(text).find() || HIGH_TIDE.matcher(text).find()
                || LOW_TIDE.matcher(text).find()
                || question.windowId() != null && snapshot.window(question.windowId()).isPresent();
    }
}
