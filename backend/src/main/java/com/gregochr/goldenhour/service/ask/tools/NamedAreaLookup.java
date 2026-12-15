package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskToolResult;
import com.gregochr.goldenhour.service.ask.AskTools.AreaInfo;
import com.gregochr.goldenhour.service.ask.AskTools.AreaPlace;
import com.gregochr.goldenhour.service.ask.AskTools.AreaWindow;
import com.gregochr.goldenhour.service.ask.AskTools.LookUpPlaceResult;
import com.gregochr.goldenhour.service.ask.AskTools.PlaceStatus;
import com.gregochr.goldenhour.service.ask.tools.LookUpPlaceTool.PlaceMatch;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import static com.gregochr.goldenhour.service.ask.AskTools.AREA_NO_PLACES_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.AREA_OUT_OF_SCOPE_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.AREA_PLACES_CUT_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.AREA_SUGGEST_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_ALSO_AREAS;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_ALSO_MATCHED;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_AREA_PLACES;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_AREA_WINDOWS;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.joinNotes;
import static com.gregochr.goldenhour.service.ask.tools.LookUpPlaceTool.LOOK_UP;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.classify;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.statusReason;

/**
 * The named-area branch of {@code look_up_place}: how an area's places rate in each requested window.
 * Stateless over one {@link AskToolContext}.
 */
final class NamedAreaLookup {

    private final AskToolContext ctx;

    /**
     * Creates the tool over the conversation's shared context.
     *
     * @param ctx the conversation's accumulators and shared finishing logic
     */
    NamedAreaLookup(AskToolContext ctx) {
        this.ctx = ctx;
    }

    /** One named-area member at one window: what is listed, and the region its reason is read from. */
    private record AreaMember(AreaPlace place, AskSnapshot.Region region) {
    }

    /**
     * The named-area branch of {@code look_up_place}: how the area's places rate in each of (at most four of) the
     * requested windows. An explanation, never evidence: nothing here can become a pick. Only the single
     * longest match is answered; {@code otherAreas} (the rest, in match order) are named in a note, so
     * "Swaledale or Wensleydale?" is not silently answered as Swaledale alone.
     */
    AskToolResult<LookUpPlaceResult> namedAreaResult(AskSnapshot.Area area,
            List<AskSnapshot.Area> otherAreas, List<AskSnapshot.Window> requested,
            Map<Long, PlaceMatch> partialPlaces, String closestTo) {
        List<AskSnapshot.Window> shown = requested.stream().limit(MAX_AREA_WINDOWS).toList();
        Walk walk = new Walk();
        for (AskSnapshot.Window w : shown) {
            addWindow(area, w, walk);
        }
        String note = windowsNote(requested.size(), walk.placesCut);
        note = alsoMatchedNote(note, partialPlaces, otherAreas, area);
        if (walk.windows.isEmpty()) {
            note = joinNotes(note, walk.anyOutOfScope ? AREA_OUT_OF_SCOPE_NOTE : AREA_NO_PLACES_NOTE);
        }
        note = joinNotes(note, AREA_SUGGEST_NOTE);
        AreaInfo info = new AreaInfo(area.name(), walk.inScopeMembers.size(), walk.windows);
        // Deliberately nothing recorded as evidence: a named area is explained, never offered as a pick.
        return ctx.finish(LOOK_UP, new LookUpPlaceResult(List.of(), walk.reasons.isEmpty() ? null : walk.reasons,
                note, info, closestTo, null), () -> { });
    }

    /** What the walk over the shown windows accumulates: the answered windows, reasons, members and flags. */
    private static final class Walk {
        final List<AreaWindow> windows = new ArrayList<>();
        final Map<String, String> reasons = new LinkedHashMap<>();
        final Set<Long> inScopeMembers = new HashSet<>();
        boolean anyOutOfScope;
        boolean placesCut;
    }

    /** One window's members and the counts of its rated and four-plus places. */
    private static final class WindowMembers {
        final List<AreaMember> members = new ArrayList<>();
        int rated;
        int fourPlus;
    }

    /** Answers one window: its members sorted and cut, the status reasons they need, and the window's line. */
    private void addWindow(AskSnapshot.Area area, AskSnapshot.Window w, Walk walk) {
        WindowMembers found = new WindowMembers();
        for (AskSnapshot.Region r : w.regions()) {
            collectRegion(area, r, found, walk);
        }
        List<AreaMember> members = found.members;
        if (members.isEmpty()) {
            return;
        }
        sortMembers(members);
        walk.placesCut |= members.size() > MAX_AREA_PLACES;
        List<AreaMember> listed = members.stream().limit(MAX_AREA_PLACES).toList();
        for (AreaMember member : listed) {
            String reason = statusReason(PlaceStatus.valueOf(member.place().status()), member.region());
            if (reason != null) {
                walk.reasons.putIfAbsent(member.place().status(), reason);
            }
        }
        walk.windows.add(new AreaWindow(w.id(), ctx.dayWord(w.date()), w.targetType().name().toLowerCase(Locale.ROOT),
                found.rated, found.fourPlus, listed.stream().map(AreaMember::place).toList()));
    }

    /** Reads one region's slots into the window's members; a region out of scope only raises the flag. */
    private void collectRegion(AskSnapshot.Area area, AskSnapshot.Region r, WindowMembers found, Walk walk) {
        boolean visible = ctx.scope.contains(r.name());
        for (AskSnapshot.Slot slot : r.slots()) {
            if (!isAreaMember(area, slot)) {
                continue;
            }
            if (!visible) {
                walk.anyOutOfScope = true;
                continue;
            }
            walk.inScopeMembers.add(slot.locationId());
            PlaceStatus status = classify(r, slot);
            found.members.add(new AreaMember(new AreaPlace(slot.locationId(), slot.name(),
                    status == PlaceStatus.UNRATED ? null : slot.rating(), status.name()), r));
            if (status != PlaceStatus.UNRATED && status != PlaceStatus.CANOPY) {
                found.rated++;
                found.fourPlus += slot.rating() >= AskSnapshot.Spread.GAME_ON_FROM ? 1 : 0;
            }
        }
    }

    /** Whether the slot has an id and a name and is one of the area's locations. */
    private static boolean isAreaMember(AskSnapshot.Area area, AskSnapshot.Slot slot) {
        return slot.locationId() != null && slot.name() != null && area.locationIds().contains(slot.locationId());
    }

    /** Best rating first (unrated last), then name ignoring case, then location id. */
    private static void sortMembers(List<AreaMember> members) {
        members.sort(Comparator.<AreaMember, Integer>comparing(m -> m.place().rating(),
                        Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(m -> m.place().name(), String.CASE_INSENSITIVE_ORDER)
                .thenComparingLong(m -> m.place().locationId()));
    }

    /** The note for windows beyond the cap and for places cut from a window; null when neither happened. */
    private static String windowsNote(int requestedCount, boolean placesCut) {
        String note = null;
        if (requestedCount > MAX_AREA_WINDOWS) {
            note = "Showing " + MAX_AREA_WINDOWS + " of " + requestedCount
                    + " windows; pass windowIds to narrow.";
        }
        if (placesCut) {
            note = joinNotes(note, AREA_PLACES_CUT_NOTE);
        }
        return note;
    }

    /** Appends the notes naming the other places and the other areas the words also matched. */
    private static String alsoMatchedNote(String note, Map<Long, PlaceMatch> partialPlaces,
            List<AskSnapshot.Area> otherAreas, AskSnapshot.Area area) {
        String result = note;
        List<String> alsoMatched = partialPlaces.values().stream().map(m -> m.name)
                .sorted(String.CASE_INSENSITIVE_ORDER).limit(MAX_ALSO_MATCHED).toList();
        if (!alsoMatched.isEmpty()) {
            result = joinNotes(result, "Also matched places: " + String.join(", ", alsoMatched)
                    + "; ask about one by name.");
        }
        if (!otherAreas.isEmpty()) {
            result = joinNotes(result, "Also matched areas: "
                    + String.join(", ", otherAreas.stream().map(AskSnapshot.Area::name).limit(MAX_ALSO_AREAS)
                    .toList())
                    + "; this result is for " + area.name() + " only, so call look_up_place once per area.");
        }
        return result;
    }
}
