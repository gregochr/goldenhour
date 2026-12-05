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
        boolean outOfScope = false;
        for (AskSnapshot.LaterWindow lw : later) {
            for (AskSnapshot.LaterTide tide : lw.tides()) {
                if (!seen.add(tide.locationId()) || matchPlace(tide.name(),
                        ctx.snapshot.locationAliases().getOrDefault(tide.locationId(), List.of()), wanted) == null) {
                    continue;
                }
                if (ctx.scope.contains(tide.region())) {
                    return Reach.IN_SCOPE;
                }
                outOfScope = true;
            }
        }
        for (AskSnapshot.Window w : ctx.snapshot.windows()) {
            for (AskSnapshot.Region r : w.regions()) {
                boolean visible = ctx.scope.contains(r.name());
                for (AskSnapshot.Slot slot : r.slots()) {
                    if (slot.locationId() == null || slot.name() == null || !seen.add(slot.locationId())
                            || matchPlace(slot.name(), ctx.snapshot.locationAliases()
                                    .getOrDefault(slot.locationId(), List.of()), wanted) == null) {
                        continue;
                    }
                    if (visible) {
                        return Reach.IN_SCOPE;
                    }
                    outOfScope = true;
                }
            }
        }
        return outOfScope ? Reach.OUT_OF_SCOPE_ONLY : Reach.NONE;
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
                if (!seen.add(tide.locationId())) {
                    continue;
                }
                String suggestable = ctx.scope.contains(tide.region()) ? tide.name() : null;
                addSpelling(out, tide.name(), wanted, allowed, suggestable);
                for (String alias : ctx.snapshot.locationAliases().getOrDefault(tide.locationId(), List.of())) {
                    addSpelling(out, alias, wanted, allowed, suggestable);
                }
            }
        }
        for (AskSnapshot.Window w : ctx.snapshot.windows()) {
            for (AskSnapshot.Region r : w.regions()) {
                boolean visible = ctx.scope.contains(r.name());
                for (AskSnapshot.Slot slot : r.slots()) {
                    if (slot.locationId() == null || slot.name() == null || !seen.add(slot.locationId())) {
                        continue;
                    }
                    String suggestable = visible ? slot.name() : null;
                    addSpelling(out, slot.name(), wanted, allowed, suggestable);
                    for (String alias : ctx.snapshot.locationAliases().getOrDefault(slot.locationId(), List.of())) {
                        addSpelling(out, alias, wanted, allowed, suggestable);
                    }
                }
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
