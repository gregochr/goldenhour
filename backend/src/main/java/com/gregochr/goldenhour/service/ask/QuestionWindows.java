package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.util.ForecastHorizon;

import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * The facts about a question's own windows that {@link ClaudeAskEngine}'s system prompt states: the night
 * the Map is on, the windows a Ready question covers, its days with nothing worth going to, and whether
 * it is a stay-home or a sunrise-against-sunset one, and which way a question's "tonight" reads. Reads the
 * snapshot (and, for "tonight", the clock) only; holds no state.
 */
final class QuestionWindows {

    /** A window is a stay-home one when fewer than this percent of its rated places are game-on (B9). */
    static final int STAY_HOME_GAME_ON_PCT = 5;

    /** Words and phrases that name the night sky, so a question holding one is left to the night tool. */
    private static final String[] NIGHT_SUBJECTS = {"night sky", "night skies", "star", "stars", "stargazing",
        "star gazing", "milky way", "dark sky", "dark skies", "clear sky", "clear skies", "bortle", "aurora",
        "northern lights", "astro", "astrophotography"};

    private QuestionWindows() {
    }

    /** Which way a question's "tonight" reads. */
    enum Tonight {
        /** No reading: no line is added. */
        NONE,
        /** Tonight's sunset, which is still ahead. */
        SUNSET,
        /** Tonight's night sky. */
        NIGHT_SKY
    }

    /**
     * The reading of a question's "tonight" (sunset first: {@code docs/engineering/ask-tonight-plan.md}).
     *
     * @param kind            which way it reads
     * @param windowId        the sunset's window id for {@link Tonight#SUNSET}, else null
     * @param mentionNightSky whether a sunset answer may offer the night sky: tonight's astro night has a spot in
     *                        scope
     */
    record TonightReading(Tonight kind, String windowId, boolean mentionNightSky) {

        /** No reading. */
        static final TonightReading NONE = new TonightReading(Tonight.NONE, null, false);

        /** The night sky. */
        static final TonightReading NIGHT_SKY = new TonightReading(Tonight.NIGHT_SKY, null, false);
    }

    /**
     * The rows that put the night sky ahead of today's sunset: the Map is on tonight's night row, or, with an
     * astro spot in scope, the latest earlier picks are at night or the night in progress began yesterday.
     */
    private static boolean nightComesFirst(LocalDate tonight, AskSnapshot.Night contextNight, boolean astroInScope,
            AskThread thread, Clock clock) {
        boolean mapOnTonight = contextNight != null && contextNight.date().equals(tonight);
        return mapOnTonight || astroInScope
                && (latestPicksAreAtNight(thread) || tonight.isBefore(ForecastHorizon.today(clock)));
    }

    /** Whether the latest exchange that has picks names an astro or aurora window among them. */
    private static boolean latestPicksAreAtNight(AskThread thread) {
        return thread.exchanges().reversed().stream()
                .filter(exchange -> !exchange.picks().isEmpty())
                .findFirst()
                .map(exchange -> exchange.picks().stream()
                        .anyMatch(pick -> AskWindowId.parse(pick.windowId())
                                .map(parts -> parts.kind().isNight())
                                .orElse(false)))
                .orElse(false);
    }

    /**
     * Whether the question holds the whole word "tonight", or "tonights", which is how normalising writes
     * "tonight's".
     */
    static boolean saysTonight(AskQuestion question) {
        return hasWord(question, "tonight", "tonights");
    }

    /** Whether the question itself names a sunrise or a sunset, which always wins over any reading. */
    private static boolean namesSolarEvent(AskQuestion question) {
        return hasWord(question, "sunset", "sunsets", "sunrise", "sunrises");
    }

    /** Whether the normalised question holds any of these as a whole word or phrase. */
    static boolean hasWord(AskQuestion question, String... words) {
        if (question.normalised() == null) {
            return false;
        }
        String padded = " " + question.normalised() + " ";
        return Arrays.stream(words).anyMatch(word -> padded.contains(" " + word + " "));
    }

    /**
     * Today's sunset window when it is still ahead (now before its event time, never the afterglow grace) and has
     * a region in scope. "Today" and "now" are the injected clock's, not the snapshot's. A window with no event
     * time is not ahead.
     *
     * @param snapshot the snapshot the window is read from
     * @param scope    the regions the question is about
     * @param clock    the application clock
     * @return the window, or empty
     */
    static Optional<AskSnapshot.Window> sunsetAhead(AskSnapshot snapshot, AskScope scope, Clock clock) {
        LocalDate today = ForecastHorizon.today(clock);
        return snapshot.windows().stream()
                .filter(w -> w.targetType() == TargetType.SUNSET && today.equals(w.date()))
                .filter(w -> w.eventTime() != null
                        && clock.instant().isBefore(w.eventTime().toInstant(ZoneOffset.UTC)))
                .filter(w -> w.regions().stream().anyMatch(r -> scope.contains(r.name())))
                .findFirst();
    }

    /**
     * Which way a question's "tonight" reads, in this order: the Map on tonight's night row is the night sky;
     * an earlier answer about the night (the latest exchange with picks holds an astro or aurora window) is the
     * night sky, with an astro spot in scope; before dawn (the night in progress began yesterday) with an astro
     * spot in scope it is the night sky; today's sunset, ahead and in scope, is the sunset; else tonight's astro
     * night, with a spot in scope, is the night sky; else nothing. A question without the word "tonight" (or
     * "tonight's") has no reading, and nor has one that names a sunrise, a sunset or a night subject itself.
     *
     * @param question     the question
     * @param snapshot     the snapshot read
     * @param scope        the regions the question is about
     * @param contextNight the night the Map is on, or null
     * @param thread       the conversation's earlier exchanges; {@link AskThread#EMPTY} for a fresh question
     * @param clock        the application clock
     * @return the reading; never null
     */
    static TonightReading tonightReading(AskQuestion question, AskSnapshot snapshot, AskScope scope,
            AskSnapshot.Night contextNight, AskThread thread, Clock clock) {
        if (!saysTonight(question) || namesSolarEvent(question) || hasWord(question, NIGHT_SUBJECTS)) {
            return TonightReading.NONE;
        }
        boolean astroInScope = snapshot.nights().tonightAstro()
                .map(n -> n.spots().stream().anyMatch(spot -> scope.contains(spot.regionName())))
                .orElse(false);
        if (nightComesFirst(snapshot.nights().tonight(), contextNight, astroInScope, thread, clock)) {
            return TonightReading.NIGHT_SKY;
        }
        Optional<AskSnapshot.Window> sunset = sunsetAhead(snapshot, scope, clock);
        if (sunset.isPresent()) {
            return new TonightReading(Tonight.SUNSET, sunset.get().id(), astroInScope);
        }
        return astroInScope ? TonightReading.NIGHT_SKY : TonightReading.NONE;
    }

    /** The windows a Ready conversation's question covers, which its prompt names; none for a typed one. */
    static List<String> coveredWindows(AskConversation conversation) {
        AskAnswerValidator.ReadyBasis basis = conversation.options().readyBasis();
        // A night question's window is a night, which has no spread to read: it names no covered windows.
        return basis == null || basis.question().nightBound() ? List.of() : basis.offer().coveredWindowIds();
    }

    /**
     * The covered dates of a Ready conversation's question with no place rated 4★ or better in scope, and
     * mostly scored, which its prompt names so the answer says there is nothing that day (ask regression
     * triage, B2). The BEST BET's date is left out, and a typed question or a night one has none.
     */
    static List<LocalDate> emptyCoveredDates(AskConversation conversation, AskSnapshot snapshot) {
        AskAnswerValidator.ReadyBasis basis = conversation.options().readyBasis();
        if (basis == null || basis.question().nightBound()) {
            return List.of();
        }
        return emptyCoveredDates(basis.offer().coveredWindowIds(), snapshot, conversation.scope());
    }

    /**
     * The dates of the covered windows that have no place rated 4★ or better in scope, in date order,
     * leaving out the date of the window that carries the BEST BET. A date is empty only when every covered
     * window on it has a spread over {@code scope} with no game-on place and mostly scored regions: the
     * thin and not-scored regions are fewer than half of the in-scope regions (a region the weather stood
     * down counts as scored and poor). A covered window with no spread makes its date not empty. The
     * offer's candidate ids are not read: a question's candidates are filtered further than "worth going
     * to" (a coastal-high one keeps only high-water windows, a best one drops thin regions), so absence
     * from them says nothing about the day.
     *
     * @param coveredWindowIds the windows the question is about
     * @param snapshot         the snapshot the windows are read from
     * @param scope            the regions the conversation is about
     * @return the dates, earliest first
     */
    static List<LocalDate> emptyCoveredDates(List<String> coveredWindowIds, AskSnapshot snapshot,
            AskScope scope) {
        Set<LocalDate> notEmpty = new HashSet<>();
        Set<LocalDate> seen = new HashSet<>();
        for (String id : coveredWindowIds) {
            Optional<AskSnapshot.Window> window = snapshot.window(id);
            if (window.isEmpty()) {
                continue;
            }
            LocalDate date = window.get().date();
            seen.add(date);
            boolean bestBet = window.get().pick() != null
                    && window.get().pick().kind() == BriefingWindow.PickKind.BEST;
            if (bestBet || !isEmptySpread(snapshot.spread(id, scope))) {
                notEmpty.add(date);
            }
        }
        return seen.stream().filter(d -> !notEmpty.contains(d)).sorted().toList();
    }

    /** Whether a window's spread holds no game-on place and is mostly scored; a missing spread is not empty. */
    private static boolean isEmptySpread(Optional<AskSnapshot.Spread> spread) {
        return spread.isPresent() && spread.get().gameOn() == 0 && isMostlyScored(spread.get());
    }

    /**
     * Whether a spread is mostly scored: the thin and not-scored regions are fewer than half of the in-scope
     * regions (a region the weather stood down counts as scored). The unlooked-at rule B2 and B9 share.
     */
    private static boolean isMostlyScored(AskSnapshot.Spread spread) {
        AskSnapshot.Spread.Regions regions = spread.regions();
        int unlooked = orZero(regions.thin()) + orZero(regions.notScored());
        int total = regions.counted() + orZero(regions.stoodDown()) + unlooked;
        return total > 0 && unlooked * 2 < total;
    }

    /**
     * Whether a spread is a stay-home one: it rates places, is mostly scored, and fewer than
     * {@link #STAY_HOME_GAME_ON_PCT} percent of the rated places are game-on.
     */
    private static boolean isStayHomeSpread(AskSnapshot.Spread spread) {
        return spread.rated() > 0 && spread.gameOn() * 100 < STAY_HOME_GAME_ON_PCT * spread.rated()
                && isMostlyScored(spread);
    }

    /**
     * Which stay-home line an anchored Ready question is told (ask regression triage, B9). Every covered window
     * must be a stay-home one ({@link #isStayHomeSpread} over the conversation's scope). Then, when some covered
     * window carries the BEST BET and at least one has a game-on place,
     * {@link AskPromptBuilder.StayHome#WITH_PICK}; when none carries it and a pickable game-on place exists
     * ({@link ReadyRelevance#mayHaveNoPick} is false), {@link AskPromptBuilder.StayHome#WITHOUT_PICK}. Otherwise
     * none: with no game-on place at all, B2's empty-day lines apply instead. A window with no spread makes it
     * none, and so does a typed, night-bound, coastal-high or AM-or-PM question.
     */
    static AskPromptBuilder.StayHome stayHome(AskConversation conversation, AskSnapshot snapshot) {
        AskAnswerValidator.ReadyBasis basis = conversation.options().readyBasis();
        if (basis == null || !basis.question().anchored() || basis.offer().coveredWindowIds().isEmpty()) {
            return AskPromptBuilder.StayHome.NONE;
        }
        boolean best = false;
        boolean anyGameOn = false;
        for (String id : basis.offer().coveredWindowIds()) {
            Optional<AskSnapshot.Window> window = snapshot.window(id);
            Optional<AskSnapshot.Spread> spread = snapshot.spread(id, conversation.scope());
            if (window.isEmpty() || spread.isEmpty() || !isStayHomeSpread(spread.get())) {
                return AskPromptBuilder.StayHome.NONE;
            }
            best |= window.get().pick() != null && window.get().pick().kind() == BriefingWindow.PickKind.BEST;
            anyGameOn |= spread.get().gameOn() > 0;
        }
        if (best) {
            return anyGameOn ? AskPromptBuilder.StayHome.WITH_PICK : AskPromptBuilder.StayHome.NONE;
        }
        return ReadyRelevance.mayHaveNoPick(basis.question(), basis.offer(), snapshot, conversation.scope())
                ? AskPromptBuilder.StayHome.NONE : AskPromptBuilder.StayHome.WITHOUT_PICK;
    }

    /**
     * Whether a "Sunrise or sunset?" Ready question must carry picks: its basis is {@link ReadyQuestion#AM_OR_PM}
     * and a no-pick answer would be discarded ({@link ReadyRelevance#mayHaveNoPick} is the very predicate the
     * store-time check uses, so the line is said exactly when a prose-only answer would be thrown away).
     */
    static boolean comparisonPicks(AskConversation conversation, AskSnapshot snapshot) {
        AskAnswerValidator.ReadyBasis basis = conversation.options().readyBasis();
        return basis != null && basis.question() == ReadyQuestion.AM_OR_PM
                && !ReadyRelevance.mayHaveNoPick(basis.question(), basis.offer(), snapshot, conversation.scope());
    }

    private static int orZero(Integer n) {
        return n == null ? 0 : n;
    }

    /**
     * A night the Map is on (its Ask-local id): only a night the snapshot holds, and an aurora one only for
     * an asker who may see aurora; anything else is no context, as an unresolved solar id is.
     *
     * @param question the question, whose window id may name a night
     * @param snapshot the snapshot the night is read from
     * @param user     the asker, who decides whether an aurora night is visible
     * @return the night, or null when there is none to name
     */
    static AskSnapshot.Night contextNight(AskQuestion question, AskSnapshot snapshot, AskUserContext user) {
        return question.windowId() == null ? null
                : snapshot.nights().night(question.windowId())
                        .filter(n -> n.kind() != AskWindowKind.AURORA || user.canSeeAurora()).orElse(null);
    }
}
