package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.util.PlaceNames;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.matchPlace;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.placeWords;

/**
 * The spelling-correction helpers of {@code look_up_place}: where a set of words matched a place anywhere in
 * the snapshot, and every spelling near the reader's. Stateless over one {@link AskToolContext}.
 */
final class PlaceSpellings {

    private final AskToolContext ctx;

    /**
     * Creates the tool over the conversation's shared context.
     *
     * @param ctx the conversation's accumulators and shared finishing logic
     */
    PlaceSpellings(AskToolContext ctx) {
        this.ctx = ctx;
    }

    /** Where a set of words matched a place anywhere in the snapshot. */
    enum Reach { NONE, OUT_OF_SCOPE_ONLY, IN_SCOPE }

    /**
     * Whether the words match any place or alias in <em>any</em> window of the snapshot, requested or not, and
     * whether any such place is in the question's scope.
     */
    Reach reach(List<String> wanted, List<AskSnapshot.LaterWindow> later) {
        Set<Long> seen = new HashSet<>();
        Reach inLater = reachInLaterWindows(wanted, later, seen);
        if (inLater == Reach.IN_SCOPE) {
            return Reach.IN_SCOPE;
        }
        Reach inWindows = reachInWindows(wanted, seen);
        if (inWindows == Reach.IN_SCOPE) {
            return Reach.IN_SCOPE;
        }
        return inLater == Reach.OUT_OF_SCOPE_ONLY || inWindows == Reach.OUT_OF_SCOPE_ONLY
                ? Reach.OUT_OF_SCOPE_ONLY : Reach.NONE;
    }

    /** The reach of the words over the later windows' tides, each location counted once through {@code seen}. */
    private Reach reachInLaterWindows(List<String> wanted, List<AskSnapshot.LaterWindow> later, Set<Long> seen) {
        Reach reach = Reach.NONE;
        for (AskSnapshot.LaterWindow lw : later) {
            for (AskSnapshot.LaterTide tide : lw.tides()) {
                if (!seen.add(tide.locationId()) || matchPlace(tide.name(),
                        ctx.snapshot.locationAliases().getOrDefault(tide.locationId(), List.of()), wanted) == null) {
                    continue;
                }
                if (ctx.scope.contains(tide.region())) {
                    return Reach.IN_SCOPE;
                }
                reach = Reach.OUT_OF_SCOPE_ONLY;
            }
        }
        return reach;
    }

    /** The reach of the words over the requested windows' slots, each location counted once through {@code seen}. */
    private Reach reachInWindows(List<String> wanted, Set<Long> seen) {
        Reach reach = Reach.NONE;
        for (AskSnapshot.Window w : ctx.snapshot.windows()) {
            for (AskSnapshot.Region r : w.regions()) {
                Reach inRegion = reachInRegion(r, wanted, seen);
                if (inRegion == Reach.IN_SCOPE) {
                    return Reach.IN_SCOPE;
                }
                if (inRegion == Reach.OUT_OF_SCOPE_ONLY) {
                    reach = Reach.OUT_OF_SCOPE_ONLY;
                }
            }
        }
        return reach;
    }

    /** The reach of the words over one region's slots: in scope when the region is visible and a slot matches. */
    private Reach reachInRegion(AskSnapshot.Region r, List<String> wanted, Set<Long> seen) {
        boolean visible = ctx.scope.contains(r.name());
        Reach reach = Reach.NONE;
        for (AskSnapshot.Slot slot : r.slots()) {
            if (!isNewMatchingSlot(slot, wanted, seen)) {
                continue;
            }
            if (visible) {
                return Reach.IN_SCOPE;
            }
            reach = Reach.OUT_OF_SCOPE_ONLY;
        }
        return reach;
    }

    /** Whether the slot has an id and a name, is the first of its location to be seen, and matches the words. */
    private boolean isNewMatchingSlot(AskSnapshot.Slot slot, List<String> wanted, Set<Long> seen) {
        return slot.locationId() != null && slot.name() != null && seen.add(slot.locationId())
                && matchPlace(slot.name(), ctx.snapshot.locationAliases()
                        .getOrDefault(slot.locationId(), List.of()), wanted) != null;
    }

    /** One spelling in the snapshot near the reader's: its distance, and the in-scope places that carry it. */
    static final class Spelling {
        final int distance;
        final Set<String> placeNames = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);

        Spelling(int distance) {
            this.distance = distance;
        }
    }

    /**
     * Every distinct spelling in the snapshot (place names, aliases, area names and aliases, in scope or not)
     * within {@code allowed} edits of the query, keyed by its text: the matched leading run, joined with spaces.
     */
    Map<String, Spelling> nearSpellings(List<String> wanted, int allowed,
            List<AskSnapshot.LaterWindow> later) {
        Map<String, Spelling> out = new LinkedHashMap<>();
        Set<Long> seen = new HashSet<>();
        for (AskSnapshot.LaterWindow lw : later) {
            for (AskSnapshot.LaterTide tide : lw.tides()) {
                if (seen.add(tide.locationId())) {
                    String suggestable = ctx.scope.contains(tide.region()) ? tide.name() : null;
                    addPlaceSpellings(out, tide.name(), tide.locationId(), wanted, allowed, suggestable);
                }
            }
        }
        for (AskSnapshot.Window w : ctx.snapshot.windows()) {
            for (AskSnapshot.Region r : w.regions()) {
                addRegionSpellings(out, r, wanted, allowed, seen);
            }
        }
        for (AskSnapshot.Area area : ctx.snapshot.areas()) {
            addSpelling(out, area.name(), wanted, allowed, null);
            for (String alias : area.aliases()) {
                addSpelling(out, alias, wanted, allowed, null);
            }
        }
        return out;
    }

    /** Records the spellings of one region's slots, each location once through {@code seen}. */
    private void addRegionSpellings(Map<String, Spelling> out, AskSnapshot.Region r, List<String> wanted,
            int allowed, Set<Long> seen) {
        boolean visible = ctx.scope.contains(r.name());
        for (AskSnapshot.Slot slot : r.slots()) {
            if (slot.locationId() == null || slot.name() == null || !seen.add(slot.locationId())) {
                continue;
            }
            String suggestable = visible ? slot.name() : null;
            addPlaceSpellings(out, slot.name(), slot.locationId(), wanted, allowed, suggestable);
        }
    }

    /**
     * Records the place's name, then (looked up only after that) each of its aliases, all carrying the same
     * suggestable place name.
     */
    private void addPlaceSpellings(Map<String, Spelling> out, String name, long locationId, List<String> wanted,
            int allowed, String placeName) {
        addSpelling(out, name, wanted, allowed, placeName);
        for (String alias : ctx.snapshot.locationAliases().getOrDefault(locationId, List.of())) {
            addSpelling(out, alias, wanted, allowed, placeName);
        }
    }

    /** Records {@code name}'s closest leading run when it is within {@code allowed} edits of the query. */
    private static void addSpelling(Map<String, Spelling> out, String name, List<String> wanted, int allowed,
            String placeName) {
        List<String> words = placeWords(name);
        PlaceNames.PrefixMatch match = PlaceNames.prefixMatch(words, wanted);
        if (match.distance() > allowed) {
            return;
        }
        Spelling spelling = out.computeIfAbsent(String.join(" ", words.subList(0, match.words())),
                text -> new Spelling(match.distance()));
        if (placeName != null) {
            spelling.placeNames.add(placeName);
        }
    }
}
