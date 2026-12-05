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
        List<AreaWindow> windows = new ArrayList<>();
        Map<String, String> reasons = new LinkedHashMap<>();
        Set<Long> inScopeMembers = new HashSet<>();
        boolean anyOutOfScope = false;
        boolean placesCut = false;
        for (AskSnapshot.Window w : shown) {
            List<AreaMember> members = new ArrayList<>();
            int rated = 0;
            int fourPlus = 0;
            for (AskSnapshot.Region r : w.regions()) {
                boolean visible = ctx.scope.contains(r.name());
                for (AskSnapshot.Slot slot : r.slots()) {
                    if (slot.locationId() == null || slot.name() == null
                            || !area.locationIds().contains(slot.locationId())) {
                        continue;
                    }
                    if (!visible) {
                        anyOutOfScope = true;
                        continue;
                    }
                    inScopeMembers.add(slot.locationId());
                    PlaceStatus status = classify(r, slot);
                    members.add(new AreaMember(new AreaPlace(slot.locationId(), slot.name(),
                            status == PlaceStatus.UNRATED ? null : slot.rating(), status.name()), r));
                    if (status != PlaceStatus.UNRATED && status != PlaceStatus.CANOPY) {
                        rated++;
                        fourPlus += slot.rating() >= AskSnapshot.Spread.GAME_ON_FROM ? 1 : 0;
                    }
                }
            }
            if (members.isEmpty()) {
                continue;
            }
            members.sort(Comparator.<AreaMember, Integer>comparing(m -> m.place().rating(),
                            Comparator.nullsLast(Comparator.reverseOrder()))
                    .thenComparing(m -> m.place().name(), String.CASE_INSENSITIVE_ORDER)
                    .thenComparingLong(m -> m.place().locationId()));
            placesCut |= members.size() > MAX_AREA_PLACES;
            List<AreaMember> listed = members.stream().limit(MAX_AREA_PLACES).toList();
            for (AreaMember member : listed) {
                String reason = statusReason(PlaceStatus.valueOf(member.place().status()), member.region());
                if (reason != null) {
                    reasons.putIfAbsent(member.place().status(), reason);
                }
            }
            windows.add(new AreaWindow(w.id(), ctx.dayWord(w.date()), w.targetType().name().toLowerCase(Locale.ROOT),
                    rated, fourPlus, listed.stream().map(AreaMember::place).toList()));
        }
        String note = null;
        if (requested.size() > MAX_AREA_WINDOWS) {
            note = "Showing " + MAX_AREA_WINDOWS + " of " + requested.size()
                    + " windows; pass windowIds to narrow.";
        }
        if (placesCut) {
            note = joinNotes(note, AREA_PLACES_CUT_NOTE);
        }
        List<String> alsoMatched = partialPlaces.values().stream().map(m -> m.name)
                .sorted(String.CASE_INSENSITIVE_ORDER).limit(MAX_ALSO_MATCHED).toList();
        if (!alsoMatched.isEmpty()) {
            note = joinNotes(note, "Also matched places: " + String.join(", ", alsoMatched)
                    + "; ask about one by name.");
        }
        if (!otherAreas.isEmpty()) {
            note = joinNotes(note, "Also matched areas: "
                    + String.join(", ", otherAreas.stream().map(AskSnapshot.Area::name).limit(MAX_ALSO_AREAS)
                    .toList())
                    + "; this result is for " + area.name() + " only, so call look_up_place once per area.");
        }
        if (windows.isEmpty()) {
            note = joinNotes(note, anyOutOfScope ? AREA_OUT_OF_SCOPE_NOTE : AREA_NO_PLACES_NOTE);
        }
        note = joinNotes(note, AREA_SUGGEST_NOTE);
        AreaInfo info = new AreaInfo(area.name(), inScopeMembers.size(), windows);
        // Deliberately nothing recorded as evidence: a named area is explained, never offered as a pick.
        return ctx.finish(LOOK_UP, new LookUpPlaceResult(List.of(), reasons.isEmpty() ? null : reasons, note, info,
                closestTo, null), () -> { });
    }
}
