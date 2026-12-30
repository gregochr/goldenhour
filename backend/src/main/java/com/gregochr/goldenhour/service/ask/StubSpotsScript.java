package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.service.ask.AskAnswerValidator.BestAnchor;
import com.gregochr.goldenhour.service.ask.AskAnswerValidator.RawPick;
import com.gregochr.goldenhour.service.ask.AskTools.RankSpotsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.RankSpotsResult;
import com.gregochr.goldenhour.service.ask.AskTools.SpotInfo;
import com.gregochr.goldenhour.util.DayLabels;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;

/** The stub's where-and-when script: {@code rank_spots} answered with templated text. */
final class StubSpotsScript {

    /**
     * The share of rated places at 4★ or better from which the stub calls a window broadly game on.
     * A stub-only template threshold: the real engine is given the spread and the owner's criteria and
     * judges it; nothing in the server applies a threshold (ask-window-context plan §2.3).
     */
    private static final int STUB_BROADLY_GAME_ON_PCT = 40;

    private StubSpotsScript() {
    }

    /**
     * A where-or-when question: the top different game-on spots from {@code rank_spots}, narrowed to the
     * windows, the coast or the tide the question names, led by the forecast's own BEST BET when a Ready
     * anchor names one.
     *
     * @param text         the lower-cased question
     * @param question     the question, for its context window
     * @param snapshot     the snapshot the question is answered from
     * @param conversation the conversation, for its tools, anchor, options, scope and thread
     * @return the raw answer
     * @throws StubFailure when a tool returns an error
     */
    static AskAnswerValidator.Raw spotsAnswer(String text, AskQuestion question,
            AskSnapshot snapshot, AskConversation conversation) throws StubFailure {
        AskTools tools = conversation.tools();
        BestAnchor anchor = conversation.anchor();
        List<String> windowIds = askedWindows(text, question, snapshot, anchor);
        Boolean coastal = StubQuestionWords.coastal(text);
        String tide = StubQuestionWords.tide(text);

        List<SpotInfo> lead = leadSpots(conversation, snapshot, anchor, tools);
        List<SpotInfo> ranked = spots(tools.rankSpots(
                new RankSpotsArgs(windowIds, null, coastal, tide, null, AskTools.MAX_SPOTS)));

        List<SpotInfo> chosen = choose(lead, ranked, conversation.thread().fact().turnedDown());
        List<RawPick> picks = chosen.stream()
                .map(s -> new RawPick(s.locationId(), s.windowId(), why(s, snapshot.today())))
                .toList();
        AskAnswerValidator.ReadyBasis basis = conversation.options().readyBasis();
        List<String> quoted = quotedWindows(basis, windowIds, snapshot);
        List<AskSnapshot.Spread> spreads = quoted.stream()
                .flatMap(id -> snapshot.spread(id, conversation.scope()).stream()).toList();
        return new AskAnswerValidator.Raw(true, spotsSummary(chosen, spreads, snapshot.today()), picks,
                List.of(), null);
    }

    /** The windows the question is asked about, or null for all of them. */
    private static List<String> askedWindows(String text, AskQuestion question, AskSnapshot snapshot,
            BestAnchor anchor) {
        // A context window not in the window set is ignored, as it is everywhere else. With none, a
        // Ready anchor names the windows the question is about, and failing that a day word in the
        // question ("tonight", "tomorrow", "on Saturday", "this weekend") narrows them, so the
        // catalogue's day-worded Ready questions answer about the right day locally.
        return question.windowId() != null
                && snapshot.window(question.windowId()).isPresent()
                ? List.of(question.windowId())
                : anchor != null && !anchor.windowIds().isEmpty()
                ? anchor.windowIds().stream().sorted().toList()
                : StubQuestionWords.dayWindows(text, snapshot).orElse(null);
    }

    /** The spots that lead the answer: the anchored window's, BEST first; empty when there is nothing to lead with. */
    private static List<SpotInfo> leadSpots(AskConversation conversation, AskSnapshot snapshot,
            BestAnchor anchor, AskTools tools) throws StubFailure {
        List<SpotInfo> lead = new ArrayList<>();
        // A Ready question whose covered windows hold nothing game on is answered with no pick, so there is
        // nothing to lead with: the very set test the validator, the relevance rule and the freshness check
        // consult (ReadyRelevance.mayHaveNoPick).
        AskAnswerValidator.ReadyBasis basis = conversation.options().readyBasis();
        boolean nothingGameOn = basis != null
                && ReadyRelevance.mayHaveNoPick(basis.question(), basis.offer(), snapshot, conversation.scope());
        if (anchor != null && !nothingGameOn) {
            Optional<AskSnapshot.Window> leadWindow =
                    AskAnswerValidator.anchoredWindow(snapshot, anchor, conversation.scope());
            if (leadWindow.isPresent()) {
                // The forecast's own BEST BET leads when it is the window's pick; the validator only
                // requires the window, but the Plan tab names a location and so does the stub.
                lead = new ArrayList<>(spots(tools.rankSpots(new RankSpotsArgs(
                        List.of(leadWindow.get().id()), null, null, null, null, StubQuestionWords.PICKS))));
                lead.sort((a, b) -> Boolean.compare(!"BEST".equals(a.pick()), !"BEST".equals(b.pick())));
            }
        }
        return lead;
    }

    /** The picks: the lead then the ranked spots, at distinct places the reader has not turned down. */
    private static List<SpotInfo> choose(List<SpotInfo> lead, List<SpotInfo> ranked, Set<Long> turnedDown) {
        List<SpotInfo> chosen = new ArrayList<>();
        Set<Long> seen = new HashSet<>();
        // Picks are the game-on places only (the owner's scale: 3★ is marginal, never filler). The one
        // exception is the forecast's own BEST BET, which an anchored Ready answer must lead with.
        SpotInfo crown = lead.isEmpty() ? null : lead.getFirst();
        for (SpotInfo spot : concat(lead, ranked)) {
            boolean gameOn = spot.rating() >= AskSnapshot.Spread.GAME_ON_FROM;
            if (chosen.size() < StubQuestionWords.PICKS && !turnedDown.contains(spot.locationId())
                    && (gameOn || spot == crown) && seen.add(spot.locationId())) {
                chosen.add(spot);
            }
        }
        return chosen;
    }

    /** The windows whose figures the summary quotes. */
    private static List<String> quotedWindows(AskAnswerValidator.ReadyBasis basis, List<String> windowIds,
            AskSnapshot snapshot) {
        // The figures quoted are over the windows the question COVERS when it is a Ready one (an all-blue
        // Saturday is part of "this weekend"), else the windows asked about; the carried set is the same.
        return basis != null ? basis.offer().coveredWindowIds()
                : windowIds != null ? windowIds
                : snapshot.windows().stream().map(AskSnapshot.Window::id).toList();
    }

    /**
     * How the asked windows read from their spreads, in the words the criteria use, or empty when the
     * snapshot holds none of them. Summed over the windows asked about; the figures are the served
     * ones, never recomputed from the picks.
     */
    private static Optional<String> framing(List<AskSnapshot.Spread> spreads) {
        if (spreads.isEmpty()) {
            return Optional.empty();
        }
        int rated = spreads.stream().mapToInt(AskSnapshot.Spread::rated).sum();
        int gameOn = spreads.stream().mapToInt(AskSnapshot.Spread::gameOn).sum();
        String over = spreads.getFirst().over();
        String area = AskSnapshot.Spread.EVERY_REGION.equals(over) ? "across every region" : "in " + over;
        if (rated == 0) {
            return Optional.of(unratedFraming(allStoodDown(spreads), area));
        }
        return Optional.of(ratedFraming(rated, gameOn, area));
    }

    /**
     * "Every region stood down" only when nothing else was in scope: regions that are thin or not scored
     * are missing evidence, never bad weather.
     */
    private static boolean allStoodDown(List<AskSnapshot.Spread> spreads) {
        return spreads.stream().allMatch(sp -> sp.regions().stoodDown() != null
                && sp.regions().counted() == 0 && sp.regions().thin() == null && sp.regions().notScored() == null);
    }

    /** The framing of windows with nothing rated. */
    private static String unratedFraming(boolean allStoodDown, String area) {
        return allStoodDown
                ? "Every region is ruled out by the weather for that window, so it is poor " + area + "."
                : "That window is mostly not scored yet, so there is nothing to say about it " + area + ".";
    }

    /** The framing of windows with rated places. */
    private static String ratedFraming(int rated, int gameOn, String area) {
        String places = rated + " rated " + (rated == 1 ? "place" : "places");
        if (gameOn == 0) {
            return "Nothing worth going out for " + area + ": of " + places
                    + " none is " + AskVerdictWords.WORTH_IT + ".";
        }
        String verb = gameOn == 1 ? " is" : " are";
        if (100 * gameOn / rated < STUB_BROADLY_GAME_ON_PCT) {
            return "Not a window to go out for " + area + ": of " + places + ", " + gameOn + verb
                    + " " + AskVerdictWords.WORTH_IT + ".";
        }
        return "Broadly worth going " + area + ": " + gameOn + " of " + places
                + verb + " " + AskVerdictWords.WORTH_IT + ".";
    }

    private static String spotsSummary(List<SpotInfo> chosen, List<AskSnapshot.Spread> spreads,
            LocalDate today) {
        Optional<String> framing = framing(spreads);
        if (framing.isPresent()) {
            if (chosen.isEmpty()) {
                return framing.get();
            }
            List<String> names = chosen.stream().filter(s -> s.rating() >= AskSnapshot.Spread.GAME_ON_FROM)
                    .map(SpotInfo::name).toList();
            boolean exceptions = framing.get().startsWith("Not a window") && !names.isEmpty();
            return framing.get() + (exceptions
                    ? " The " + (names.size() == 1 ? "exception is " : "exceptions are ")
                            + String.join(" and ", names) + "."
                    : " " + spotsSummary(chosen, List.of(), today));
        }
        if (chosen.isEmpty()) {
            return "No spot in scope is rated " + AskVerdictWords.MAYBE + " or better in the current forecast.";
        }
        SpotInfo top = chosen.getFirst();
        StringBuilder summary = new StringBuilder(top.name()).append(" at ")
                .append(windowWords(top.windowId(), today)).append(" looks strongest, rated ")
                .append(AskVerdictWords.phrase(top.rating()));
        if (chosen.size() > 1) {
            summary.append(", followed by ").append(chosen.get(1).name());
            if (chosen.size() > 2) {
                summary.append(" and ").append(chosen.get(2).name());
            }
        }
        return summary.append('.').toString();
    }

    /**
     * Why a spot was picked: its rating at the window, and the tide when it matters.
     *
     * @param spot  the picked spot
     * @param today the snapshot's today, for the window's day word
     * @return the reason
     */
    static String why(SpotInfo spot, LocalDate today) {
        StringBuilder why = new StringBuilder("Rated ").append(AskVerdictWords.phrase(spot.rating())).append(" for ")
                .append(windowWords(spot.windowId(), today)).append('.');
        if (Boolean.TRUE.equals(spot.tideAligned())) {
            why.append(" The tide suits it.");
        } else if (spot.tideState() != null) {
            why.append(" The tide is ").append(spot.tideState().toLowerCase(Locale.ROOT))
                    .append(" at the event.");
        }
        return why.toString();
    }

    /**
     * {@code today sunrise}, {@code tomorrow sunset}, {@code Thursday sunrise}.
     *
     * @param windowId the window id
     * @param today    the snapshot's today
     * @return the words, or the id itself when it does not parse
     */
    static String windowWords(String windowId, LocalDate today) {
        return AskWindowId.parse(windowId).map(parts -> {
            return DayLabels.relative(parts.date(), today) + " "
                    + parts.kind().name().toLowerCase(Locale.ROOT);
        }).orElse(windowId);
    }

    // -- helpers ------------------------------------------------------------------------------

    /** The spots of a {@code rank_spots} result; a tool error stops the stub, loudly. */
    private static List<SpotInfo> spots(AskToolResult<RankSpotsResult> result) throws StubFailure {
        if (result.error()) {
            throw new StubFailure("rank_spots returned an error: " + result.content());
        }
        return result.payload().spots();
    }

    private static List<SpotInfo> concat(List<SpotInfo> first, List<SpotInfo> second) {
        List<SpotInfo> all = new ArrayList<>(first);
        all.addAll(second);
        return all;
    }
}
