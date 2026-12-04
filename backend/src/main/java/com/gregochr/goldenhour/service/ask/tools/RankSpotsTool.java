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
        int limit = clamp(a.limit(), DEFAULT_LIMIT, MAX_SPOTS);

        List<AskSnapshot.Window> windows = ctx.snapshot.windows();
        boolean windowsNamed = a.windowIds() != null && !a.windowIds().isEmpty();
        if (windowsNamed) {
            List<AskSnapshot.Window> picked = new ArrayList<>();
            for (String id : a.windowIds()) {
                AskSnapshot.Window w = ctx.snapshot.window(id).orElse(null);
                if (w == null) {
                    if (ctx.snapshot.laterWindow(id).isPresent()) {
                        return ctx.fail("rank_spots", cap(id, 40) + " is not rated: use look_up_place for its tide.");
                    }
                    return ctx.fail("rank_spots", "Unknown window id '" + id
                            + "'. Call list_windows for the valid ids.");
                }
                picked.add(w);
            }
            windows = picked;
        }
        if (ctx.windowBound != null) {
            // A Ready pick question may only pick from its own offer's windows (ReadyRelevance.admitsPick),
            // so the tool ranks only those. Ids outside the bound are dropped, not refused: the prompt
            // names a superset of the bound, so a model passing the ids it was given must still be served.
            List<AskSnapshot.Window> inBound = windows.stream()
                    .filter(w -> ctx.windowBound.contains(w.id())).toList();
            if (inBound.isEmpty() && windowsNamed) {
                return ctx.fail("rank_spots", "None of those windows has a place this question can pick."
                        + " Rank within: " + String.join(", ", ctx.windowBound) + ".");
            }
            windows = inBound;
        }

        Set<String> regionFilter = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        if (a.regionNames() != null) {
            for (String name : a.regionNames()) {
                String canonical = ctx.canonicalRegion(name);
                if (canonical == null) {
                    return ctx.fail("rank_spots", ctx.unknownRegionMessage(name));
                }
                if (!ctx.scope.contains(canonical)) {
                    return ctx.fail("rank_spots", "Region '" + canonical
                            + "' is outside the scope of this question.");
                }
                regionFilter.add(canonical);
            }
        }

        Set<Long> areaIds = null;
        if (a.areaName() != null && !a.areaName().isBlank()) {
            // The Ready test is "no user" (ClaudeAskEngine); a named area is a typed-conversation filter only.
            if (!ctx.user.hasUser()) {
                return ctx.fail("rank_spots", "areaName is not available in this conversation.");
            }
            AskSnapshot.Area area = matchArea(ctx.snapshot.areas(), placeWords(a.areaName()));
            if (area == null) {
                return ctx.fail("rank_spots", ctx.unknownAreaMessage(a.areaName()));
            }
            areaIds = area.locationIds();
        }

        String tideState = null;
        if (a.tideState() != null && !a.tideState().isBlank()) {
            tideState = a.tideState().strip().toUpperCase(Locale.ROOT);
            if (!TIDE_STATES.contains(tideState)) {
                return ctx.fail("rank_spots", "tideState must be HIGH, MID or LOW.");
            }
        }

        Integer maxDrive = a.maxDriveMinutes();
        if (maxDrive != null) {
            if (!ctx.user.hasUser()) {
                return ctx.fail("rank_spots", "maxDriveMinutes is not available in this conversation.");
            }
            if (maxDrive < 1) {
                return ctx.fail("rank_spots", "maxDriveMinutes must be at least 1.");
            }
            // The answer now depends on who asked, so it must never be shared.
            ctx.personal = true;
            if (!ctx.user.hasDriveTimes()) {
                return ctx.finish("rank_spots", new RankSpotsResult(List.of(), NO_DRIVE_TIMES_NOTE),
                        () -> { });
            }
        }

        boolean nearHome = Boolean.TRUE.equals(a.nearHome());
        if (nearHome) {
            if (!ctx.user.hasUser()) {
                return ctx.fail("rank_spots", "nearHome is not available in this conversation.");
            }
            // The answer depends on who asked (their home and radius), so it must never be shared.
            ctx.personal = true;
            if (!ctx.user.hasHome()) {
                return ctx.finish("rank_spots", new RankSpotsResult(List.of(), NO_HOME_NOTE), () -> { });
            }
        }

        boolean favouritesAsked = Boolean.TRUE.equals(a.favourites());
        if (favouritesAsked) {
            if (!ctx.user.hasUser()) {
                return ctx.fail("rank_spots", "favourites is not available in this conversation.");
            }
            // The answer depends on who asked (their stars), so it must never be shared.
            ctx.personal = true;
            if (!ctx.user.hasFavourites()) {
                return ctx.finish("rank_spots", new RankSpotsResult(List.of(), NO_FAVOURITES_NOTE), () -> { });
            }
        }

        List<AskSnapshot.Candidate> pool = new ArrayList<>();
        for (AskSnapshot.Window w : windows) {
            // The same in-scope set the BEST anchor consults (AskSnapshot#candidates with a scope).
            for (AskSnapshot.Candidate c : ctx.snapshot.candidates(w, ctx.scope)) {
                if ((regionFilter.isEmpty() || regionFilter.contains(c.region().name()))
                        && (areaIds == null || areaIds.contains(c.slot().locationId()))) {
                    pool.add(c);
                }
            }
        }
        String heldBackNote = heldBackNote(windows, regionFilter, areaIds);
        if (pool.isEmpty()) {
            return ctx.finish("rank_spots", new RankSpotsResult(List.of(),
                    joinNotes(NOTHING_ELIGIBLE_NOTE, heldBackNote)), () -> { });
        }

        boolean coastalOnly = Boolean.TRUE.equals(a.coastalOnly());
        String wantedTide = tideState;
        Map<Long, Integer> minutes = maxDrive == null ? Map.of() : ctx.driveMinutesByLocation();
        Set<Long> nearIds = nearHome ? ctx.locationsNearHome() : Set.of();
        List<AskSnapshot.Candidate> matching = pool.stream()
                .filter(c -> !coastalOnly || c.slot().coastal())
                .filter(c -> wantedTide == null || wantedTide.equals(c.slot().tideState()))
                .filter(c -> maxDrive == null || withinDrive(minutes, c, maxDrive))
                .filter(c -> !nearHome || nearIds.contains(c.slot().locationId()))
                .toList();
        // Both orders over the whole matching set (find-and-favourites-plan D4b): the favourite key breaks ties
        // only, so the two differ solely among places the ratings, picks and tide fit leave level.
        List<AskSnapshot.Candidate> keyed = matching.stream().sorted(rank(ctx.user)).toList();
        List<AskSnapshot.Candidate> blind = matching.stream().sorted(BLIND).toList();
        List<AskSnapshot.Candidate> kept = (favouritesAsked
                ? keyed.stream().filter(c -> ctx.user.isFavourite(c.slot().locationId())) : keyed.stream())
                .limit(limit).toList();
        boolean keyChangedList = !favouritesAsked && !samePlaces(kept, blind.stream().limit(limit).toList());
        Pairing pairing = pairing(favouritesAsked, keyed, blind);
        // The favourite key changed what the reader is shown, or a favourite of theirs must be named beside the
        // lead (find-and-favourites-plan D4b): either way the answer is theirs alone, and only then.
        boolean favouritesShown = keyChangedList || pairing.companion() != null;
        if (favouritesShown) {
            ctx.personal = true;
        }
        boolean marks = favouritesAsked || favouritesShown;

        List<SpotInfo> spots = kept.stream().map(c -> ctx.spotInfo(c, maxDrive == null ? null
                : minutes.get(c.slot().locationId()), marks)).toList();
        SpotInfo lead = null;
        SpotInfo companion = null;
        if (marks && pairing.lead() != null) {
            lead = ctx.spotInfo(pairing.lead(), minutesFor(minutes, maxDrive, pairing.lead()), true);
        }
        if (marks && pairing.companion() != null) {
            companion = ctx.spotInfo(pairing.companion(), minutesFor(minutes, maxDrive, pairing.companion()), true);
        }
        CompanionKind companionKind = companion == null ? null : pairing.kind();
        Integer radius = nearHome ? ctx.user.home().radiusMiles() : null;
        String note = spots.isEmpty()
                ? (nearHome ? "Nothing pick-eligible within " + radius + " miles of home matches those filters."
                        : NOTHING_MATCHES_NOTE)
                : null;
        RankSpotsResult result = new RankSpotsResult(spots, joinNotes(note, heldBackNote), radius, lead,
                companion, companionKind);
        return ctx.finish("rank_spots", result, () -> {
            for (SpotInfo s : spots) {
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
        });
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
                ? "1 place in these windows is rated well above the places beside it and is not offered."
                : held.size() + " places in these windows are rated well above the places beside them and are "
                        + "not offered.";
    }
}
