package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.model.BriefingWindow;

import java.time.LocalDate;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;

/**
 * The facts about a question's own windows that {@link ClaudeAskEngine}'s system prompt states: the night
 * the Map is on, the windows a Ready question covers, its days with nothing worth going to, and whether
 * it is a stay-home or a sunrise-against-sunset one. Reads the snapshot only; holds no state.
 */
final class QuestionWindows {

    /** A window is a stay-home one when fewer than this percent of its rated places are game-on (B9). */
    static final int STAY_HOME_GAME_ON_PCT = 5;

    private QuestionWindows() {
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
