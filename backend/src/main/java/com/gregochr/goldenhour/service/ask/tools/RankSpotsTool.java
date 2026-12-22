package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.service.ask.AskEvidence;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskToolResult;
import com.gregochr.goldenhour.service.ask.AskTools.CompanionKind;
import com.gregochr.goldenhour.service.ask.AskTools.CompanionPairing;
import com.gregochr.goldenhour.service.ask.AskTools.RankSpotsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.RankSpotsResult;
import com.gregochr.goldenhour.service.ask.AskTools.SpotInfo;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.IntFunction;

import static com.gregochr.goldenhour.service.ask.AskTools.DEFAULT_LIMIT;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_SPOTS;
import static com.gregochr.goldenhour.service.ask.AskTools.NOTHING_ELIGIBLE_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.NOTHING_MATCHES_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.NO_DRIVE_TIMES_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.NO_FAVOURITES_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.NO_HOME_NOTE;
import static com.gregochr.goldenhour.service.ask.tools.AskPickOrder.BLIND;
import static com.gregochr.goldenhour.service.ask.tools.AskPickOrder.rank;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.cap;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.clamp;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.joinNotes;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.withinDrive;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.matchArea;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.placeWords;

/**
 * The {@code rank_spots} tool: pick-eligible slots, best first, with the favourites pairing. Stateless over
 * one {@link AskToolContext}, which owns the conversation's accumulators and the one {@code finish}.
 */
public final class RankSpotsTool {

    private static final String TOOL = "rank_spots";
    private static final Set<String> TIDE_STATES = Set.of("HIGH", "MID", "LOW");

    private final AskToolContext ctx;

    /**
     * Creates the tool over the conversation's shared context.
     *
     * @param ctx the conversation's accumulators and shared finishing logic
     */
    public RankSpotsTool(AskToolContext ctx) {
        this.ctx = ctx;
    }

    /**
     * {@code rank_spots}: pick-eligible slots, best first (rating, then the forecast's own pick,
     * then tide preference met, then name).
     *
     * @param args the optional filters
     * @return the spots, or an error result for a bad argument
     */
    public AskToolResult<RankSpotsResult> rankSpots(RankSpotsArgs args) {
        // Every call replaces the pairing; only a result that is accepted with a companion sets it again below.
        ctx.lastCompanion = null;
        RankSpotsArgs a = args == null ? new RankSpotsArgs(null, null, null, null, null, null, null, null)
                : args;
        Step<Query> parsed = parse(a);
        if (parsed.stopped()) {
            return parsed.stop();
        }
        Query q = parsed.value();
        List<AskSnapshot.Candidate> pool = poolOf(q);
        String heldBackNote = heldBackNote(q.windows(), q.regionFilter(), q.areaIds());
        if (pool.isEmpty()) {
            return ctx.finish(TOOL, new RankSpotsResult(List.of(),
                    joinNotes(NOTHING_ELIGIBLE_NOTE, heldBackNote)), () -> { });
        }
        IntFunction<Selection> render = select(q, pool);
        IntFunction<RankSpotsResult> resultAt = summaryCap -> assemble(q, render.apply(summaryCap), heldBackNote);
        // The places and ids are the same at every cap, so the evidence is read from the result with no summaries.
        return ctx.finishFitting(TOOL, resultAt, () -> recordEvidence(resultAt.apply(0)));
    }

    /** One validation step's outcome: a value to carry on with, or the finished result that stops the call. */
    private record Step<T>(T value, AskToolResult<RankSpotsResult> stop) {

        static <T> Step<T> ok(T value) {
            return new Step<>(value, null);
        }

        static <T> Step<T> halt(AskToolResult<RankSpotsResult> result) {
            return new Step<>(null, result);
        }

        boolean stopped() {
            return stop != null;
        }
    }

    /** What the arguments resolved to, once every one has been validated. */
    private record Query(List<AskSnapshot.Window> windows, Set<String> regionFilter, Set<Long> areaIds,
            String tideState, Integer maxDrive, boolean nearHome, boolean favouritesAsked, boolean coastalOnly,
            int limit) {
    }

    /** The places the call keeps, as the model reads them, with the lead and companion of a favourites result. */
    private record Selection(List<SpotInfo> spots, SpotInfo lead, SpotInfo companion, CompanionKind kind) {
    }

    private AskToolResult<RankSpotsResult> fail(String message) {
        return ctx.fail(TOOL, message);
    }

    private AskToolResult<RankSpotsResult> noResult(String note) {
        return ctx.finish(TOOL, new RankSpotsResult(List.of(), note), () -> { });
    }

    /** Validates every argument in the order the model is told about them; the first bad one stops the call. */
    private Step<Query> parse(RankSpotsArgs a) {
        Step<List<AskSnapshot.Window>> windows = resolveWindows(a);
        if (windows.stopped()) {
            return Step.halt(windows.stop());
        }
        Step<Set<String>> regions = resolveRegions(a);
        if (regions.stopped()) {
            return Step.halt(regions.stop());
        }
        Step<Set<Long>> area = resolveArea(a);
        if (area.stopped()) {
            return Step.halt(area.stop());
        }
        Step<String> tide = resolveTide(a);
        if (tide.stopped()) {
            return Step.halt(tide.stop());
        }
        boolean nearHome = Boolean.TRUE.equals(a.nearHome());
        boolean favouritesAsked = Boolean.TRUE.equals(a.favourites());
        AskToolResult<RankSpotsResult> gate = personalGate(a.maxDriveMinutes(), nearHome, favouritesAsked);
        if (gate != null) {
            return Step.halt(gate);
        }
        return Step.ok(new Query(windows.value(), regions.value(), area.value(), tide.value(), a.maxDriveMinutes(),
                nearHome, favouritesAsked, Boolean.TRUE.equals(a.coastalOnly()),
                clamp(a.limit(), DEFAULT_LIMIT, MAX_SPOTS)));
    }

    /** The windows asked about (every window when none is named), confined to a Ready question's own offer. */
    private Step<List<AskSnapshot.Window>> resolveWindows(RankSpotsArgs a) {
        List<AskSnapshot.Window> windows = ctx.snapshot.windows();
        boolean windowsNamed = a.windowIds() != null && !a.windowIds().isEmpty();
        if (windowsNamed) {
            Step<List<AskSnapshot.Window>> picked = namedWindows(a.windowIds());
            if (picked.stopped()) {
                return picked;
            }
            windows = picked.value();
        }
        return ctx.windowBound == null ? Step.ok(windows) : confineToBound(windows, windowsNamed);
    }

    private Step<List<AskSnapshot.Window>> namedWindows(List<String> ids) {
        List<AskSnapshot.Window> picked = new ArrayList<>();
        for (String id : ids) {
            AskSnapshot.Window w = ctx.snapshot.window(id).orElse(null);
            if (w == null) {
                return Step.halt(ctx.snapshot.laterWindow(id).isPresent()
                        ? fail(cap(id, 40) + " is not rated: use look_up_place for its tide.")
                        : fail("Unknown window id '" + id + "'. Call list_windows for the valid ids."));
            }
            picked.add(w);
        }
        return Step.ok(picked);
    }

    private Step<List<AskSnapshot.Window>> confineToBound(List<AskSnapshot.Window> windows, boolean windowsNamed) {
        // A Ready pick question may only pick from its own offer's windows (ReadyRelevance.admitsPick),
        // so the tool ranks only those. Ids outside the bound are dropped, not refused: the prompt
        // names a superset of the bound, so a model passing the ids it was given must still be served.
        List<AskSnapshot.Window> inBound = windows.stream()
                .filter(w -> ctx.windowBound.contains(w.id())).toList();
        if (inBound.isEmpty() && windowsNamed) {
            return Step.halt(fail("None of those windows has a place this question can pick."
                    + " Rank within: " + String.join(", ", ctx.windowBound) + "."));
        }
        return Step.ok(inBound);
    }

    private Step<Set<String>> resolveRegions(RankSpotsArgs a) {
        Set<String> regionFilter = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        if (a.regionNames() == null) {
            return Step.ok(regionFilter);
        }
        for (String name : a.regionNames()) {
            String canonical = ctx.canonicalRegion(name);
            if (canonical == null) {
                return Step.halt(fail(ctx.unknownRegionMessage(name)));
            }
            if (!ctx.scope.contains(canonical)) {
                return Step.halt(fail("Region '" + canonical + "' is outside the scope of this question."));
            }
            regionFilter.add(canonical);
        }
        return Step.ok(regionFilter);
    }

    private Step<Set<Long>> resolveArea(RankSpotsArgs a) {
        if (a.areaName() == null || a.areaName().isBlank()) {
            return Step.ok(null);
        }
        // The Ready test is "no user" (ClaudeAskEngine); a named area is a typed-conversation filter only.
        if (!ctx.user.hasUser()) {
            return Step.halt(fail("areaName is not available in this conversation."));
        }
        AskSnapshot.Area area = matchArea(ctx.snapshot.areas(), placeWords(a.areaName()));
        if (area == null) {
            return Step.halt(fail(ctx.unknownAreaMessage(a.areaName())));
        }
        return Step.ok(area.locationIds());
    }

    private Step<String> resolveTide(RankSpotsArgs a) {
        if (a.tideState() == null || a.tideState().isBlank()) {
            return Step.ok(null);
        }
        String tideState = a.tideState().strip().toUpperCase(Locale.ROOT);
        return TIDE_STATES.contains(tideState) ? Step.ok(tideState)
                : Step.halt(fail("tideState must be HIGH, MID or LOW."));
    }

    /**
     * The filters that depend on who asked, each marking the answer personal so it is never shared: the first one
     * that cannot be applied (no user, no drive times, no home, no favourites) finishes the call, else null.
     */
    private AskToolResult<RankSpotsResult> personalGate(Integer maxDrive, boolean nearHome,
            boolean favouritesAsked) {
        AskToolResult<RankSpotsResult> gate = driveGate(maxDrive);
        if (gate == null && nearHome) {
            gate = homeGate();
        }
        if (gate == null && favouritesAsked) {
            gate = favouritesGate();
        }
        return gate;
    }

    private AskToolResult<RankSpotsResult> driveGate(Integer maxDrive) {
        if (maxDrive == null) {
            return null;
        }
        if (!ctx.user.hasUser()) {
            return fail("maxDriveMinutes is not available in this conversation.");
        }
        if (maxDrive < 1) {
            return fail("maxDriveMinutes must be at least 1.");
        }
        // The answer now depends on who asked, so it must never be shared.
        ctx.personal = true;
        return ctx.user.hasDriveTimes() ? null : noResult(NO_DRIVE_TIMES_NOTE);
    }

    private AskToolResult<RankSpotsResult> homeGate() {
        if (!ctx.user.hasUser()) {
            return fail("nearHome is not available in this conversation.");
        }
        // The answer depends on who asked (their home and radius), so it must never be shared.
        ctx.personal = true;
        return ctx.user.hasHome() ? null : noResult(NO_HOME_NOTE);
    }

    private AskToolResult<RankSpotsResult> favouritesGate() {
        if (!ctx.user.hasUser()) {
            return fail("favourites is not available in this conversation.");
        }
        // The answer depends on who asked (their stars), so it must never be shared.
        ctx.personal = true;
        return ctx.user.hasFavourites() ? null : noResult(NO_FAVOURITES_NOTE);
    }

    /** Every in-scope candidate of the windows, narrowed to the regions and the named area. */
    private List<AskSnapshot.Candidate> poolOf(Query q) {
        List<AskSnapshot.Candidate> pool = new ArrayList<>();
        for (AskSnapshot.Window w : q.windows()) {
            // The same in-scope set the BEST anchor consults (AskSnapshot#candidates with a scope).
            for (AskSnapshot.Candidate c : ctx.snapshot.candidates(w, ctx.scope)) {
                if ((q.regionFilter().isEmpty() || q.regionFilter().contains(c.region().name()))
                        && (q.areaIds() == null || q.areaIds().contains(c.slot().locationId()))) {
                    pool.add(c);
                }
            }
        }
        return pool;
    }

    /**
     * Applies the drive, tide, coastal and home filters and ranks; returns the rendering of the places the call
     * keeps, given the longest summary that may stand in for a headline.
     */
    private IntFunction<Selection> select(Query q, List<AskSnapshot.Candidate> pool) {
        Map<Long, Integer> minutes = q.maxDrive() == null ? Map.of() : ctx.driveMinutesByLocation();
        List<AskSnapshot.Candidate> matching = matching(q, pool, minutes);
        // Both orders over the whole matching set (find-and-favourites-plan D4b): the favourite key breaks ties
        // only, so the two differ solely among places the ratings, picks and tide fit leave level.
        List<AskSnapshot.Candidate> keyed = matching.stream().sorted(rank(ctx.user)).toList();
        List<AskSnapshot.Candidate> blind = matching.stream().sorted(BLIND).toList();
        List<AskSnapshot.Candidate> kept = (q.favouritesAsked()
                ? keyed.stream().filter(c -> ctx.user.isFavourite(c.slot().locationId())) : keyed.stream())
                .limit(q.limit()).toList();
        boolean keyChangedList = !q.favouritesAsked()
                && !samePlaces(kept, blind.stream().limit(q.limit()).toList());
        Pairing pairing = pairing(q.favouritesAsked(), keyed, blind);
        // The favourite key changed what the reader is shown, or a favourite of theirs must be named beside the
        // lead (find-and-favourites-plan D4b): either way the answer is theirs alone, and only then.
        boolean favouritesShown = keyChangedList || pairing.companion() != null;
        if (favouritesShown) {
            ctx.personal = true;
        }
        boolean marks = q.favouritesAsked() || favouritesShown;
        return summaryCap -> render(q, kept, pairing, minutes, marks, summaryCap);
    }

    private List<AskSnapshot.Candidate> matching(Query q, List<AskSnapshot.Candidate> pool,
            Map<Long, Integer> minutes) {
        Set<Long> nearIds = q.nearHome() ? ctx.locationsNearHome() : Set.of();
        return pool.stream()
                .filter(c -> !q.coastalOnly() || c.slot().coastal())
                .filter(c -> q.tideState() == null || q.tideState().equals(c.slot().tideState()))
                .filter(c -> q.maxDrive() == null || withinDrive(minutes, c, q.maxDrive()))
                .filter(c -> !q.nearHome() || nearIds.contains(c.slot().locationId()))
                .toList();
    }

    private Selection render(Query q, List<AskSnapshot.Candidate> kept, Pairing pairing,
            Map<Long, Integer> minutes, boolean marks, int summaryCap) {
        List<SpotInfo> spots = kept.stream()
                .map(c -> ctx.spotInfo(c, minutesFor(minutes, q.maxDrive(), c), marks, summaryCap)).toList();
        SpotInfo lead = null;
        SpotInfo companion = null;
        if (marks && pairing.lead() != null) {
            lead = ctx.spotInfo(pairing.lead(), minutesFor(minutes, q.maxDrive(), pairing.lead()), true,
                    summaryCap);
        }
        if (marks && pairing.companion() != null) {
            companion = ctx.spotInfo(pairing.companion(), minutesFor(minutes, q.maxDrive(), pairing.companion()),
                    true, summaryCap);
        }
        return new Selection(spots, lead, companion, companion == null ? null : pairing.kind());
    }

    /** The result the model reads: the places, the notes, the radius asked about and the pairing. */
    private RankSpotsResult assemble(Query q, Selection selection, String heldBackNote) {
        Integer radius = q.nearHome() ? ctx.user.home().radiusMiles() : null;
        String note = selection.spots().isEmpty()
                ? (q.nearHome() ? "Nothing pick-eligible within " + radius + " miles of home matches those filters."
                        : NOTHING_MATCHES_NOTE)
                : null;
        return new RankSpotsResult(selection.spots(), joinNotes(note, heldBackNote), radius, selection.lead(),
                selection.companion(), selection.kind());
    }

    /** What an accepted result adds to the conversation: its places as evidence, and the pairing it names. */
    private void recordEvidence(RankSpotsResult result) {
        for (SpotInfo s : result.spots()) {
            ctx.pairs.add(new AskEvidence.Pair(s.locationId(), s.windowId()));
        }
        // The pair is named to the reader, so each of its places is evidence the answer may pick.
        for (SpotInfo s : Arrays.asList(result.lead(), result.companion())) {
            if (s != null) {
                ctx.pairs.add(new AskEvidence.Pair(s.locationId(), s.windowId()));
            }
        }
        if (result.lead() != null && result.companion() != null && result.companionKind() != null) {
            ctx.lastCompanion = new CompanionPairing(result.lead(), result.companion(), result.companionKind());
        }
    }

    /** The lead and the one companion of a result that shows favourites, and why the companion is named. */
    private record Pairing(AskSnapshot.Candidate lead, AskSnapshot.Candidate companion, CompanionKind kind) {
    }

    /**
     * The pair for {@code rank_spots} (find-and-favourites-plan D4b), from the whole matching set in both orders.
     * Asked about the reader's own places, the lead is their best matching favourite (none matched: no lead and no
     * companion) and the favourite-blind winner is the companion when it is another place: {@code TIED} when it
     * scores the same, else {@code HIGHER_ELSEWHERE}. Otherwise the lead is the favourite-keyed winner, and the
     * companion is the blind winner when that is another place ({@code TIED}: the lead won only on a star), else
     * the reader's best favourite when it ranks below the lead ({@code YOUR_FAVOURITE}). None of either, and a null
     * kind, when the lead is both the blind winner and the best favourite, or the reader has no favourite here.
     */
    private Pairing pairing(boolean favouritesAsked, List<AskSnapshot.Candidate> keyed,
            List<AskSnapshot.Candidate> blind) {
        if (keyed.isEmpty()) {
            return new Pairing(null, null, null);
        }
        AskSnapshot.Candidate blindWinner = blind.getFirst();
        AskSnapshot.Candidate bestFavourite = keyed.stream()
                .filter(c -> ctx.user.isFavourite(c.slot().locationId())).findFirst().orElse(null);
        if (favouritesAsked) {
            if (bestFavourite == null) {
                return new Pairing(null, null, null);
            }
            if (sameLocation(blindWinner, bestFavourite)) {
                return new Pairing(bestFavourite, null, null);
            }
            CompanionKind kind = Objects.equals(blindWinner.slot().rating(), bestFavourite.slot().rating())
                    ? CompanionKind.TIED : CompanionKind.HIGHER_ELSEWHERE;
            return new Pairing(bestFavourite, blindWinner, kind);
        }
        AskSnapshot.Candidate lead = keyed.getFirst();
        if (!sameLocation(blindWinner, lead)) {
            return new Pairing(lead, blindWinner, CompanionKind.TIED);
        }
        if (bestFavourite != null && !sameLocation(bestFavourite, lead)) {
            return new Pairing(lead, bestFavourite, CompanionKind.YOUR_FAVOURITE);
        }
        return new Pairing(lead, null, null);
    }

    private static boolean sameLocation(AskSnapshot.Candidate x, AskSnapshot.Candidate y) {
        return Objects.equals(x.slot().locationId(), y.slot().locationId());
    }

    private static Integer minutesFor(Map<Long, Integer> minutes, Integer maxDrive, AskSnapshot.Candidate c) {
        return maxDrive == null ? null : minutes.get(c.slot().locationId());
    }

    /** Whether two ranked lists hold the same (place, window) slots in the same order. */
    private static boolean samePlaces(List<AskSnapshot.Candidate> first, List<AskSnapshot.Candidate> second) {
        if (first.size() != second.size()) {
            return false;
        }
        for (int i = 0; i < first.size(); i++) {
            AskSnapshot.Candidate x = first.get(i);
            AskSnapshot.Candidate y = second.get(i);
            if (!Objects.equals(x.slot().locationId(), y.slot().locationId())
                    || !x.window().id().equals(y.window().id())) {
                return false;
            }
        }
        return true;
    }

    /**
     * The note {@code rank_spots} adds when the neighbour guard withheld places from the windows and regions it
     * searched: how many, never which. Counted over the distinct locations in scope that are refused for the mark
     * alone ({@link AskSnapshot#isHeldBack}); null when there are none. A named-area filter ({@code areaIds}, null
     * for none) counts only that area's members. A tool-result note, so a fresh question
     * about such a place is not told it is simply "not in the forecast", and no name, id or star is given.
     */
    private String heldBackNote(List<AskSnapshot.Window> windows, Set<String> regionFilter, Set<Long> areaIds) {
        Set<Long> held = new java.util.HashSet<>();
        for (AskSnapshot.Window w : windows) {
            for (AskSnapshot.Region r : w.regions()) {
                if (!ctx.scope.contains(r.name()) || !(regionFilter.isEmpty() || regionFilter.contains(r.name()))) {
                    continue;
                }
                for (AskSnapshot.Slot s : r.slots()) {
                    if (AskSnapshot.isHeldBack(r, s) && (areaIds == null || areaIds.contains(s.locationId()))) {
                        held.add(s.locationId());
                    }
                }
            }
        }
        if (held.isEmpty()) {
            return null;
        }
        return held.size() == 1
                ? "1 place in these windows is out of line with the places beside it and is not offered."
                : held.size() + " places in these windows are out of line with the places beside them and are "
                        + "not offered.";
    }
}
