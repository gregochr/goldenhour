package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.service.evaluation.PromptUtils;
import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Holds a model's submitted answer to what the tools actually returned (plan §2.3 <em>Validation</em>).
 * Pure: no I/O, no clock, and no logging. Why a typed answer was discarded is the {@code reason}
 * it returns, which the caller logs once (see {@code AskService}).
 *
 * <p>The model supplies only a location id, a window id and a reason per pick, and a type and a
 * reason per event. Everything a card shows — name, region, date, event, rating, verdict, label —
 * is joined here from the snapshot, so a card can never state something served data does not.
 *
 * <p><b>Two pick rules, one chosen per answer.</b> A <em>fresh</em> answer carries at most
 * {@value #MAX_PICKS} picks at <em>distinct locations</em>: three different places, never one place
 * three times. A <em>ranking follow-up</em> — a thread offered earlier picks, and <em>every</em> pick the
 * model submitted is one of them — carries at most {@value #MAX_RANKED_PICKS} picks distinct by
 * <em>(location, window)</em>, so "rank those options" can return Bamburgh sunrise, Whitby sunrise, Whitby
 * sunset and Saltburn sunset: the reader's own four options, not two. <b>A mixed answer</b> (any submitted
 * pick that is not one of the thread's offered picks, including one returned by a new
 * {@code rank_spots}) falls under the fresh rule: the relaxation exists to let the reader's own options
 * be ranked whole, and a mixed answer is a "new places" answer, where one place at two windows would
 * crowd out the variety the fresh rule exists to give. The decision reads the submitted pairs only, so
 * it never depends on which picks happen to survive the checks below.
 *
 * <p><b>Residual, stated:</b> the summary's prose is not fact-checked. The cards beside it carry
 * served facts.
 */
@Component
public class AskAnswerValidator {

    /** The most picks an answer may carry. */
    public static final int MAX_PICKS = 3;

    /** The most picks a ranking follow-up may carry: its earlier options, one place at two windows allowed. */
    public static final int MAX_RANKED_PICKS = 4;

    /** Word cap of a summary. */
    public static final int SUMMARY_WORDS = 60;

    /**
     * The most code points a served summary may hold, and the most a thread summary may be sent back with
     * ({@link AskQuestionSanitiser#MAX_THREAD_SUMMARY_LENGTH} is this value). One constant, so the two can
     * never drift: the bound exists for the round trip, so that every summary the server serves is accepted
     * back verbatim as an earlier exchange. The word cap alone bounds nothing in characters (sixty long
     * words is over a thousand).
     */
    public static final int THREAD_SUMMARY_MAX_CODE_POINTS = 500;

    /** The fewest words a summary trimmed back to a sentence end must keep, half of {@link #SUMMARY_WORDS}. */
    static final int SUMMARY_MIN_TRIMMED_WORDS = SUMMARY_WORDS / 2;

    /** Appended to a summary cut mid-sentence. */
    static final String ELLIPSIS = "\u2026";

    /** A sentence end: a full stop, {@code !} or {@code ?} followed by white space or the end of the text. */
    private static final Pattern SUMMARY_SENTENCE_END = Pattern.compile("[.!?](?=\\s|$)");

    /** Short abbreviations whose full stop does not end a sentence (the token just before the stop). */
    private static final Set<String> ABBREVIATIONS = Set.of("St", "Mt", "Dr", "Mr", "Mrs", "Ms", "Ft");

    /** Word cap of one pick's or event's reason. */
    public static final int WHY_WORDS = 24;

    /** Word cap of the {@code missing} phrase. */
    public static final int MISSING_WORDS = 8;

    /** The {@code missing} phrase of a follow-up whose earlier places have left the forecast (8 words). */
    static final String STALE_THREAD_MISSING = "those places are no longer in the forecast";

    /** The summary of that same can't-answer: ours, never the model's, which assumed the places stood. */
    static final String STALE_THREAD_SUMMARY =
            "The places from your earlier answers are no longer in the forecast.";

    /**
     * The {@code missing} phrase when every earlier place is held back by the neighbour guard (6 words).
     * The client reads it after "PhotoCast doesn't have:", so it is a noun phrase.
     */
    static final String HELD_BACK_MISSING = "a trustworthy rating for those places";

    /** The summary of that can't-answer: ours, and true, since the places are still in the forecast. */
    static final String HELD_BACK_SUMMARY =
            "The places from your earlier answers are out of line with the places beside them, "
                    + "so PhotoCast is not suggesting them.";

    /**
     * The {@code missing} phrase when some earlier places are held back and some are gone (4 words); a
     * noun phrase for the client's "PhotoCast doesn't have:" frame.
     */
    static final String MIXED_STALE_MISSING = "those places as suggestions";

    /** The summary of that can't-answer: ours, true of both reasons. */
    static final String MIXED_STALE_SUMMARY =
            "The places from your earlier answers can no longer be suggested.";

    /** The {@code missing} phrase of a follow-up that turned the earlier places down and has nothing else to offer. */
    static final String TURNED_DOWN_MISSING = "the other places are not rated well enough";

    /** The summary of that same can't-answer: ours, never the model's. */
    static final String TURNED_DOWN_SUMMARY =
            "Apart from the places you have turned down, nothing else is rated well enough to suggest.";

    private static final Pattern URL_LIKE = Pattern.compile(
            "(?i)(?:\\b(?:https?|ftp)://\\S+|\\bmailto:\\S+|\\bwww\\.\\S+"
                    + "|\\b[a-z0-9-]+(?:\\.[a-z0-9-]+)*\\.(?:com|net|org|co\\.uk|uk|io|app|dev|info"
                    + "|online|me|ly|gl|be|to)\\b(?:/\\S*)?)");
    private static final Pattern WHITESPACE = Pattern.compile("\\s+");

    /**
     * An answer as the model submitted it, before any check.
     *
     * @param answerable whether the model says the forecast can answer
     * @param summary    the model's summary
     * @param picks      the model's picks, in its order
     * @param events     the model's events
     * @param missing    what the model says PhotoCast lacks
     */
    public record Raw(boolean answerable, String summary, List<RawPick> picks,
            List<RawEvent> events, String missing) {

        /** Canonical constructor: a null list reads as empty. */
        public Raw {
            picks = picks == null ? List.of() : List.copyOf(picks);
            events = events == null ? List.of() : List.copyOf(events);
        }
    }

    /**
     * A pick as the model submitted it.
     *
     * @param locationId the location id
     * @param windowId   the window id
     * @param why        the model's reason
     */
    public record RawPick(long locationId, String windowId, String why) {
    }

    /**
     * An event as the model submitted it.
     *
     * @param type the event type
     * @param date the date the model names, or null to take the served one
     * @param why  the model's reason
     */
    public record RawEvent(String type, LocalDate date, String why) {
    }

    /**
     * The extra rule of a Ready {@code BEST_*} question: it must lead with the Plan tab's own BEST
     * BET (plan §1 #6) — two different "bests" on one screen is the aggregator divergence the
     * project has already paid for.
     *
     * <p>It has no scope of its own: the question's one scope is the {@code scope} argument of
     * {@link #validate}, so the anchor and the pick filter cannot be given two that differ.
     *
     * @param windowIds the windows the question covers
     */
    public record BestAnchor(Set<String> windowIds) {

        /** Canonical constructor: takes an immutable copy; null reads as empty. */
        public BestAnchor {
            windowIds = windowIds == null ? Set.of() : Set.copyOf(windowIds);
        }
    }

    /**
     * What a Ready conversation answers, for the rules that depend on the question and not only on its
     * anchor: the windows it COVERS (never the candidate-bearing {@code windowIds} alone, which leave an
     * all-blue Saturday out of "this weekend") decide whether a no-pick answer stands
     * ({@link ReadyRelevance#mayHaveNoPick}) and whose spreads the answer carries.
     *
     * @param question the Ready question
     * @param offer    what it is asked under
     */
    public record ReadyBasis(ReadyQuestion question, ReadyQuestion.Offer offer) {
    }

    /**
     * The Ready rules a validation may carry, all null for a typed question ({@link #NONE}).
     *
     * @param anchor         the Ready {@code BEST_*} rule, or null for every other question
     * @param eventsQuestion which events question this is ({@link ReadyIntentRules#eventsQuestion}), or null
     *                       when it is not one: an answer to it with no event it admits is discarded while the
     *                       snapshot offers an event the question admits, whatever the model concluded
     * @param basis          the Ready question and offer, or null for a typed question
     */
    public record ReadyContext(BestAnchor anchor, ReadyQuestion eventsQuestion, ReadyBasis basis) {

        /** The context of a typed question: no anchor, no events question, no basis. */
        public static final ReadyContext NONE = new ReadyContext(null, null, null);
    }

    /** The model's summary and {@code missing} phrase after the warning guard (the summary may be emptied). */
    private record CleanedText(String summary, boolean summaryEmptied, String missing) {
    }

    /** What the cleaning stage hands the answerable half: the text, the guard and the validated events. */
    private record Staged(CleanedText text, AskWarningGuard guard, List<AskEvent> events) {
    }

    /**
     * The verdict on a submitted answer.
     *
     * @param answer the validated answer, or null when the answer was discarded
     * @param reason why it was discarded, or null when it was accepted
     * @param turnedDownDropped how many submitted picks were dropped because the reader had turned their
     *                          place down (a count for the log, never a name)
     */
    public record Result(AskAnswer answer, String reason, int turnedDownDropped) {

        /**
         * A verdict that dropped no turned-down pick.
         *
         * @param answer the validated answer, or null when the answer was discarded
         * @param reason why it was discarded, or null when it was accepted
         */
        public Result(AskAnswer answer, String reason) {
            this(answer, reason, 0);
        }

        /**
         * Whether the answer survived.
         *
         * @return true when {@code answer} is present
         */
        public boolean accepted() {
            return answer != null;
        }
    }

    /**
     * Validates an answer.
     *
     * @param raw      the model's submitted answer
     * @param snapshot the snapshot the conversation ran against
     * @param evidence what the conversation's tools returned
     * @param scope    the regions the question is about. Enforced here, not left to the evidence
     *                 being scoped: a pick whose region is outside it is dropped
     * @param anchor   the Ready {@code BEST_*} rule, or null for every other question
     * @param eventsQuestion which events question this is ({@link ReadyIntentRules#eventsQuestion}),
     *                 or null when it is not one: an answer to it with no event it admits is discarded while
     *                 the snapshot offers an event the question admits, whatever the model concluded
     * @param canSeeAurora whether the asker's role may see aurora figures ({@link AskUserContext#canSeeAurora},
     *                 false for a user-less conversation): the snapshot is user-less and holds the aurora
     *                 rows, so a night pick on an AURORA window is eligible only when this is true
     * @return the validated answer, or the reason it was discarded
     */
    public Result validate(Raw raw, AskSnapshot snapshot, AskEvidence evidence,
            AskScope scope, BestAnchor anchor, ReadyQuestion eventsQuestion, boolean canSeeAurora) {
        return validate(raw, snapshot, evidence, scope, canSeeAurora,
                new ReadyContext(anchor, eventsQuestion, null));
    }

    /**
     * Validates an answer given the Ready question behind it (ask-window-context plan §2.3, §2.4).
     * Everything {@link #validate(Raw, AskSnapshot, AskEvidence, AskScope, BestAnchor, ReadyQuestion,
     * boolean)} does, plus: a Ready solar pick question whose covered windows hold no game-on candidate
     * the question admits may be answered with no pick (the anchor then has nothing to lead with), and an
     * accepted answer carries the spread of every window it may have quoted.
     *
     * @param raw      the model's submitted answer
     * @param snapshot the snapshot the conversation ran against
     * @param evidence what the conversation's tools returned
     * @param scope    the regions the question is about
     * @param canSeeAurora whether the asker's role may see aurora figures
     * @param ready    the Ready rules (anchor, events question, basis), or {@link ReadyContext#NONE} for a
     *                 typed question
     * @return the validated answer, or the reason it was discarded
     */
    public Result validate(Raw raw, AskSnapshot snapshot, AskEvidence evidence,
            AskScope scope, boolean canSeeAurora, ReadyContext ready) {
        String bounded = boundedSummary(raw);
        if (bounded == null || bounded.isBlank()) {
            return discard("no summary");
        }
        // Met Office warnings (W6): a sentence that says a warning is in force is kept only when a tool showed the
        // model that warning in this conversation. A no-op while the warnings feature is off.
        AskWarningGuard warningGuard = AskWarningGuard.of(snapshot, evidence);
        CleanedText text = cleanText(raw, bounded, warningGuard);
        if (text.summaryEmptied() && !raw.answerable()) {
            return warningCantAnswer();
        }
        List<AskEvent> events = raw.answerable() ? validEvents(raw.events(), evidence, warningGuard) : List.of();
        Optional<Result> none = noneWhileOffered(ready.eventsQuestion(), events, snapshot, scope);
        if (none.isPresent()) {
            return none.get();
        }
        if (!raw.answerable()) {
            return unanswerable(text, snapshot, scope, ready.anchor(), warningGuard);
        }
        return answerable(raw, snapshot, evidence, scope, canSeeAurora, ready,
                new Staged(text, warningGuard, events));
    }

    /**
     * The answerable half of {@link #validate(Raw, AskSnapshot, AskEvidence, AskScope, boolean, ReadyContext)}:
     * the picks are validated, then the exits run in their fixed order (turned-down, nothing survives,
     * BEST BET lead, emptied summary) and the first that fires is the verdict.
     */
    private Result answerable(Raw raw, AskSnapshot snapshot, AskEvidence evidence, AskScope scope,
            boolean canSeeAurora, ReadyContext ready, Staged staged) {
        int[] turnedDownDropped = {0};
        List<AskPick> picks = validPicks(raw.picks(), snapshot, evidence, scope, turnedDownDropped,
                canSeeAurora, staged.guard());
        List<AskEvent> events = staged.events();
        Optional<Result> exit = turnedDownExit(evidence, picks, events, turnedDownDropped[0])
                .or(() -> nothingSurvivesExit(raw, evidence, picks, events))
                .or(() -> leadMismatch(snapshot, scope, ready, picks))
                .or(() -> emptiedSummaryExit(staged.text(), picks, events));
        if (exit.isPresent()) {
            return exit.get();
        }
        String summary = staged.text().summaryEmptied()
                ? AskWarningGuard.NEUTRAL_SUMMARY : staged.text().summary();
        AskAnswer answer = new AskAnswer(true, summaryFor(picks, summary), picks, events, null,
                carriedWindows(snapshot, evidence, scope, picks, ready.basis()));
        return new Result(staged.guard().attach(answer, snapshot), null, turnedDownDropped[0]);
    }

    /**
     * The summary for these picks. When every pick is an astro night there is no Standout for it to speak of; a
     * summary of any other picks may rightly call a sunrise or an aurora one.
     */
    private static String summaryFor(List<AskPick> picks, String summary) {
        boolean astroOnly = !picks.isEmpty() && picks.stream().allMatch(p -> p.targetType() == AskWindowKind.ASTRO);
        return astroOnly ? boundSummary(AskVerdictWords.withoutAstroStandout(summary, AskWindowKind.ASTRO)) : summary;
    }

    /**
     * The model's summary as the reader may be shown it before the warning guard: stripped of what a
     * follow-up would refuse, THEN the word cap and the code-point bound, so every summary served is
     * accepted back verbatim as an earlier exchange.
     */
    private static String boundedSummary(Raw raw) {
        return boundSummary(clean(AskQuestionSanitiser.stripRefusedInProse(raw.summary()), Integer.MAX_VALUE));
    }

    /** The summary and {@code missing} phrase once the warning guard has had them. */
    private static CleanedText cleanText(Raw raw, String bounded, AskWarningGuard warningGuard) {
        String summary = warningGuard.sanitiseSummary(bounded);
        boolean summaryEmptied = summary == null || summary.isBlank();
        String missing = warningGuard.sanitisePhrase(clean(raw.missing(), MISSING_WORDS));
        if (missing != null && missing.isBlank()) {
            missing = null;
        }
        return new CleanedText(summary, summaryEmptied, missing);
    }

    /** The warning can't-answer: the summary was only an unsupported warning claim and nothing else stands. */
    private static Result warningCantAnswer() {
        return new Result(new AskAnswer(false, AskWarningGuard.UNKNOWN_SUMMARY, List.of(), List.of(),
                AskWarningGuard.UNKNOWN_MISSING), null);
    }

    /**
     * An events question answered with no event it admits is discarded while the snapshot offers one.
     * "None" means no event the question admits: a typed answer is never relevance-filtered afterwards.
     */
    private static Optional<Result> noneWhileOffered(ReadyQuestion eventsQuestion, List<AskEvent> events,
            AskSnapshot snapshot, AskScope scope) {
        if (eventsQuestion == null
                || events.stream().anyMatch(e -> ReadyRelevance.admitsEvent(eventsQuestion, e.type()))) {
            return Optional.empty();
        }
        long offered = offeredEvents(snapshot, scope, eventsQuestion);
        if (offered > 0) {
            return Optional.of(discard("events question answered \"none\" while " + offered
                    + " events were offered"));
        }
        return Optional.empty();
    }

    /** The verdict on a model-declared can't-answer: a BEST BET discard, else the can't-answer with facts. */
    private static Result unanswerable(CleanedText text, AskSnapshot snapshot, AskScope scope,
            BestAnchor anchor, AskWarningGuard warningGuard) {
        if (anchor != null && anchoredWindow(snapshot, anchor, scope).isPresent()) {
            return discard("a BEST question cannot be unanswerable while the forecast has a BEST BET");
        }
        // A can't-answer may still quote a shown warning ("an Amber warning of snow, but no snow depth"): the
        // facts, stale flag and attribution travel with it like any other answer.
        return new Result(warningGuard.attach(
                new AskAnswer(false, text.summary(), List.of(), List.of(), text.missing()), snapshot), null);
    }

    /** The reader turned the earlier places down and nothing else survives. */
    private static Optional<Result> turnedDownExit(AskEvidence evidence, List<AskPick> picks,
            List<AskEvent> events, int turnedDownDropped) {
        if (!evidence.thread().turnedDown().isEmpty() && picks.isEmpty() && events.isEmpty()
                && (turnedDownDropped > 0 || evidence.anyToolCalled())) {
            // An honest can't-answer in our words, the same shape as the stale-thread exit.
            return Optional.of(new Result(new AskAnswer(false, TURNED_DOWN_SUMMARY, List.of(), List.of(),
                    TURNED_DOWN_MISSING), null, turnedDownDropped));
        }
        return Optional.empty();
    }

    /** An answerable answer with no pick, no event and no tool call: a stale-thread can't-answer or a discard. */
    private static Optional<Result> nothingSurvivesExit(Raw raw, AskEvidence evidence, List<AskPick> picks,
            List<AskEvent> events) {
        if (!picks.isEmpty() || !events.isEmpty() || evidence.anyToolCalled()) {
            return Optional.empty();
        }
        Set<AskEvidence.Pair> submitted = submittedPairs(raw.picks());
        if (evidence.thread().staleOnly(submitted)) {
            // A follow-up about places the thread named and the forecast has since lost: an honest
            // can't-answer in our words, not the model's, and not an engine fault.
            return Optional.of(staleThreadResult(evidence, submitted));
        }
        return Optional.of(discard("answerable with no pick, no event and no tool call"));
    }

    /** The can't-answer of a stale-only follow-up, in our words: held back, mixed, or gone. */
    private static Result staleThreadResult(AskEvidence evidence, Set<AskEvidence.Pair> submitted) {
        return switch (evidence.thread().staleKind(submitted)) {
            case HELD_BACK -> new Result(new AskAnswer(false, HELD_BACK_SUMMARY, List.of(),
                    List.of(), HELD_BACK_MISSING), null);
            case MIXED -> new Result(new AskAnswer(false, MIXED_STALE_SUMMARY, List.of(),
                    List.of(), MIXED_STALE_MISSING), null);
            case GONE -> new Result(new AskAnswer(false, STALE_THREAD_SUMMARY, List.of(),
                    List.of(), STALE_THREAD_MISSING), null);
        };
    }

    /** A Ready BEST question's pick 1 must be on the BEST BET window, unless a no-pick answer stands. */
    private static Optional<Result> leadMismatch(AskSnapshot snapshot, AskScope scope, ReadyContext ready,
            List<AskPick> picks) {
        if (ready.anchor() == null) {
            return Optional.empty();
        }
        Optional<AskSnapshot.Window> lead = anchoredWindow(snapshot, ready.anchor(), scope);
        // A no-pick answer stands when the covered windows hold no game-on place at all: there is then
        // nothing to lead with. Read from the one predicate, never inferred from the lead's absence.
        boolean noPickStands = picks.isEmpty() && ready.basis() != null
                && ReadyRelevance.mayHaveNoPick(ready.basis().question(), ready.basis().offer(), snapshot, scope);
        if (lead.isPresent() && !noPickStands
                && (picks.isEmpty() || !picks.getFirst().windowId().equals(lead.get().id()))) {
            return Optional.of(discard("pick 1 is not on the BEST BET window " + lead.get().id()));
        }
        return Optional.empty();
    }

    /**
     * The summary was only an unsupported warning claim. With picks or events the reader keeps them under a
     * neutral line (the caller substitutes it); an answer with nothing else is the warning can't-answer.
     */
    private static Optional<Result> emptiedSummaryExit(CleanedText text, List<AskPick> picks,
            List<AskEvent> events) {
        if (text.summaryEmptied() && picks.isEmpty() && events.isEmpty()) {
            return Optional.of(warningCantAnswer());
        }
        return Optional.empty();
    }

    /**
     * The windows an answer carries the spread of: every solar window {@code list_windows} returned in
     * the conversation, each pick's solar window and, for a Ready question, every window it covers, in
     * window order. Joined from the live snapshot, never from the model, so what is carried is what was
     * served. A night window has no spread and is skipped.
     */
    private static List<AskAnswer.WindowSpread> carriedWindows(AskSnapshot snapshot, AskEvidence evidence,
            AskScope scope, List<AskPick> picks, ReadyBasis basis) {
        Set<String> ids = new HashSet<>(evidence.listedWindows());
        picks.stream().filter(p -> !p.targetType().isNight()).forEach(p -> ids.add(p.windowId()));
        if (basis != null) {
            ids.addAll(basis.offer().coveredWindowIds());
        }
        return snapshot.windows().stream()
                .filter(w -> ids.contains(w.id()))
                .map(w -> new AskAnswer.WindowSpread(w.id(), AskSnapshot.Spread.of(w, scope)))
                .toList();
    }

    /**
     * How many distinct events (type and date) the snapshot offers an events question: the in-scope
     * live hot topics ({@code get_hot_topics}) and the {@code get_coming_up} timeline, of the types
     * the question admits. Read from the snapshot, never from what the model's tool calls returned, so
     * a model that filtered, limited or skipped a tool cannot make "none" true.
     */
    private static long offeredEvents(AskSnapshot snapshot, AskScope scope, ReadyQuestion question) {
        Set<String> offered = new HashSet<>();
        snapshot.hotTopics().stream()
                .filter(t -> t.inScope(scope) && ReadyRelevance.admitsEvent(question, t.type()))
                .forEach(t -> offered.add(AskEventType.offerKey(t.type(), t.date())));
        snapshot.timeline(scope, AskSnapshot.MAX_COMING_UP_DAYS).stream()
                .filter(e -> ReadyRelevance.admitsEvent(question, e.type()))
                .forEach(e -> offered.add(AskEventType.offerKey(e.type(), e.startDate())));
        return offered.size();
    }

    /**
     * The window a BEST question's pick 1 must be on: a covered window carrying the forecast's BEST
     * pick, in scope, that has at least one pick-eligible slot to lead with <em>within the
     * question's scope</em> ({@link AskSnapshot#candidates(AskSnapshot.Window, AskScope)},
     * the same set {@code rank_spots} draws from). Without that last clause a BEST BET whose own
     * location is under 3★, or whose only eligible neighbours sit in a region the question did not
     * ask about, would make every answer unsatisfiable.
     */
    static Optional<AskSnapshot.Window> anchoredWindow(AskSnapshot snapshot,
            BestAnchor anchor, AskScope scope) {
        return snapshot.windows().stream()
                .filter(w -> anchor.windowIds().contains(w.id()))
                .filter(w -> w.pick() != null && w.pick().kind() == BriefingWindow.PickKind.BEST)
                .filter(w -> scope.contains(w.pick().regionName()))
                .filter(w -> !snapshot.candidates(w, scope).isEmpty())
                .findFirst();
    }

    private List<AskPick> validPicks(List<RawPick> raw, AskSnapshot snapshot, AskEvidence evidence,
            AskScope scope, int[] turnedDownDropped, boolean canSeeAurora, AskWarningGuard warningGuard) {
        List<AskPick> out = new ArrayList<>();
        boolean ranking = isRankingFollowUp(raw, evidence);
        int cap = ranking ? MAX_RANKED_PICKS : MAX_PICKS;
        Set<Object> seen = new HashSet<>();
        for (RawPick pick : raw) {
            if (out.size() >= cap) {
                break;
            }
            if (evidence.thread().turnedDown().contains(pick.locationId())) {
                // The reader turned this place down: it is excluded at every window, however it was offered.
                turnedDownDropped[0]++;
                continue;
            }
            Object key = ranking ? new AskEvidence.Pair(pick.locationId(), pick.windowId()) : pick.locationId();
            // Offered by a tool in this conversation or by the thread; either way it must still be a live,
            // in-scope, pick-eligible slot below.
            if (!evidence.offers(new AskEvidence.Pair(pick.locationId(), pick.windowId()))
                    || seen.contains(key)) {
                continue;
            }
            Optional<AskSnapshot.ResolvedPick> live = liveInScope(pick, snapshot, scope, canSeeAurora);
            if (live.isEmpty()) {
                continue;
            }
            seen.add(key);
            out.add(toPick(pick, out.size() + 1, live.get(), warningGuard));
        }
        return out;
    }

    /**
     * The pick's live slot: solar or night, each held to its own eligibility rule (the night's reads
     * {@code canSeeAurora}), and in the question's scope.
     */
    private static Optional<AskSnapshot.ResolvedPick> liveInScope(RawPick pick, AskSnapshot snapshot,
            AskScope scope, boolean canSeeAurora) {
        return snapshot.resolvePick(pick.windowId(), pick.locationId(), canSeeAurora)
                .filter(r -> scope.contains(r.regionName()));
    }

    /** One validated pick: everything shown is joined from the live slot, only the reason is the model's. */
    private static AskPick toPick(RawPick pick, int rank, AskSnapshot.ResolvedPick r,
            AskWarningGuard warningGuard) {
        String words = AskVerdictWords.withoutAstroStandout(pick.why(), r.kind());
        String why = warningGuard.sanitisePhrase(clean(words, WHY_WORDS));
        return new AskPick(rank, pick.locationId(), r.locationName(), r.regionName(),
                r.date(), r.kind(), r.windowId(), why == null ? "" : why, r.rating(), r.verdict());
    }

    /**
     * An event survives only if its type was returned by an events tool. The label, date and safety
     * note shown are the served ones: the model's date picks between served dates of that type and
     * is never trusted on its own, and {@link RawEvent} has no field through which the model could
     * write a safety note. A served warning (the solar eclipse's lens-filter note) therefore always
     * reaches the validated event; no path drops it.
     */
    private List<AskEvent> validEvents(List<RawEvent> raw, AskEvidence evidence, AskWarningGuard warningGuard) {
        List<AskEvent> out = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        for (RawEvent event : raw) {
            Optional<AskEvidence.EventFact> fact = evidence.offeredEvents().stream()
                    .filter(f -> AskEventType.same(f.type(), event.type()))
                    .filter(f -> event.date() == null || event.date().equals(f.date()))
                    .min(Comparator.comparing(AskEvidence.EventFact::date,
                            Comparator.nullsLast(Comparator.naturalOrder()))
                            // Of otherwise equal facts the one carrying a warning wins: never lose it.
                            .thenComparing(f -> f.safetyNote() == null));
            if (fact.isEmpty() || !seen.add(AskEventType.offerKey(fact.get().type(), fact.get().date()))) {
                continue;
            }
            String why = warningGuard.sanitisePhrase(clean(event.why(), WHY_WORDS));
            out.add(new AskEvent(AskEventType.key(fact.get().type()), fact.get().label(), fact.get().date(),
                    why == null ? "" : why, fact.get().safetyNote()));
        }
        return out;
    }

    /**
     * Cleans model text: URL-like strings removed, the model's own brand names replaced, whitespace
     * collapsed, then capped at {@code maxWords} words.
     *
     * @param text     the text; may be null
     * @param maxWords the word cap
     * @return the cleaned text, or null for null input
     */
    static String clean(String text, int maxWords) {
        if (text == null) {
            return null;
        }
        String noUrls = URL_LIKE.matcher(text).replaceAll(" ");
        String branded = PromptUtils.sanitizeBrand(noUrls);
        String collapsed = WHITESPACE.matcher(branded).replaceAll(" ").strip();
        return PromptUtils.truncateToWords(collapsed, maxWords);
    }

    /**
     * Whether a submission is a ranking follow-up: the thread offered earlier picks and every pick the
     * model submitted is one of them. Empty submissions and mixed ones are not.
     */
    private static boolean isRankingFollowUp(List<RawPick> raw, AskEvidence evidence) {
        Set<AskEvidence.Pair> offered = evidence.thread().picks();
        return !offered.isEmpty() && !raw.isEmpty()
                && submittedPairs(raw).stream().allMatch(offered::contains);
    }

    private static Set<AskEvidence.Pair> submittedPairs(List<RawPick> picks) {
        Set<AskEvidence.Pair> pairs = new HashSet<>();
        for (RawPick pick : picks) {
            pairs.add(new AskEvidence.Pair(pick.locationId(), pick.windowId()));
        }
        return pairs;
    }

    /**
     * Cuts already-cleaned text to at most {@code maxCodePoints} code points, at a word boundary: the
     * longest whole-word prefix that fits. A single word longer than the bound is cut at the bound (never
     * inside a surrogate pair). Text already within the bound is returned as it is, byte for byte.
     *
     * @param text          cleaned text with single spaces between words; may be null
     * @param maxCodePoints the bound
     * @return the text, within the bound; null for null input
     */
    static String boundCodePoints(String text, int maxCodePoints) {
        if (text == null || text.codePointCount(0, text.length()) <= maxCodePoints) {
            return text;
        }
        int end = text.offsetByCodePoints(0, maxCodePoints);
        int boundary = text.charAt(end) == ' ' ? end : text.lastIndexOf(' ', end);
        String cut = boundary > 0 ? text.substring(0, boundary) : text.substring(0, end);
        return cut.strip();
    }

    /**
     * Bounds a cleaned summary to {@link #SUMMARY_WORDS} words and {@link #THREAD_SUMMARY_MAX_CODE_POINTS} code
     * points. Text within both is returned untouched. Otherwise it is cut at the caps, then trimmed back to its
     * last full sentence if that keeps at least {@link #SUMMARY_MIN_TRIMMED_WORDS} words; failing that the plain
     * cut is kept and ends in an ellipsis (still within both caps). A full stop after a short abbreviation
     * ("St.") is not a sentence end.
     *
     * @param text cleaned text with single spaces between words, no word cap applied; may be null
     * @return the bounded text; null for null input
     */
    static String boundSummary(String text) {
        if (text == null || text.isBlank()) {
            return text;
        }
        boolean overWords = text.split(" ").length > SUMMARY_WORDS;
        boolean overBound = text.codePointCount(0, text.length()) > THREAD_SUMMARY_MAX_CODE_POINTS;
        if (!overWords && !overBound) {
            return text;
        }
        String cut = boundCodePoints(PromptUtils.truncateToWords(text, SUMMARY_WORDS),
                THREAD_SUMMARY_MAX_CODE_POINTS);
        int end = lastSentenceEnd(cut);
        if (end >= 0 && cut.substring(0, end + 1).split(" ").length >= SUMMARY_MIN_TRIMMED_WORDS) {
            return cut.substring(0, end + 1);
        }
        if (end == cut.length() - 1) {
            return cut;
        }
        String open = cut.replaceAll("[,;:]+$", "");
        if (open.codePointCount(0, open.length()) + ELLIPSIS.length() > THREAD_SUMMARY_MAX_CODE_POINTS) {
            open = boundCodePoints(open, THREAD_SUMMARY_MAX_CODE_POINTS - ELLIPSIS.length());
        }
        return open + ELLIPSIS;
    }

    /** Index of the last sentence-ending stop in the text (abbreviations excluded), or -1. */
    private static int lastSentenceEnd(String text) {
        int last = -1;
        Matcher end = SUMMARY_SENTENCE_END.matcher(text);
        while (end.find()) {
            int start = text.lastIndexOf(' ', end.start()) + 1;
            if (!ABBREVIATIONS.contains(text.substring(start, end.start()))) {
                last = end.start();
            }
        }
        return last;
    }

    private static Result discard(String reason) {
        return new Result(null, reason);
    }
}
