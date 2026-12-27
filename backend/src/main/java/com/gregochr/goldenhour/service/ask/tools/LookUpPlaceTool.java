package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.service.ask.AskClock;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskToolResult;
import com.gregochr.goldenhour.service.ask.AskToolSchemas;
import com.gregochr.goldenhour.service.ask.AskTools;
import com.gregochr.goldenhour.service.ask.AskTools.LaterTideInfo;
import com.gregochr.goldenhour.service.ask.AskTools.LookUpPlaceArgs;
import com.gregochr.goldenhour.service.ask.AskTools.LookUpPlaceResult;
import com.gregochr.goldenhour.service.ask.AskTools.NameMatch;
import com.gregochr.goldenhour.service.ask.AskTools.PlaceDetail;
import com.gregochr.goldenhour.service.ask.AskTools.PlaceInfo;
import com.gregochr.goldenhour.service.ask.AskTools.PlaceStatus;
import com.gregochr.goldenhour.service.ask.tools.PlaceSpellings.Reach;
import com.gregochr.goldenhour.service.ask.tools.PlaceSpellings.Spelling;
import com.gregochr.goldenhour.util.PlaceNames;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import static com.gregochr.goldenhour.service.ask.AskTools.CLOSEST_TO_CAP;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_DETAIL_ROWS;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_LATER_TIDE_ROWS;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_PLACE_MATCHES;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_PLACE_ROWS;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_PLACE_ROWS_WITH_DETAIL;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_SPELLING_SUGGESTIONS;
import static com.gregochr.goldenhour.service.ask.AskTools.NEAREST_TIDE_CAP;
import static com.gregochr.goldenhour.service.ask.AskTools.NO_SUCH_PLACE_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.PLACE_OUT_OF_SCOPE_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.SPELLING_TIE_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.SUMMARY_CAP;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.cap;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.joinNotes;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.classify;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.matchPlace;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.matchingAreas;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.placeWords;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.statusReason;

/**
 * The {@code look_up_place} tool: one named place's or named area's served rating, never a pick. Stateless
 * over one {@link AskToolContext}, which owns the conversation's accumulators and the one {@code finish}.
 */
public final class LookUpPlaceTool {

    static final String LOOK_UP = AskToolSchemas.LOOK_UP_PLACE;

    private final AskToolContext ctx;
    private final PlaceSpellings placeSpellings;
    private final NamedAreaLookup areas;

    /**
     * Creates the tool over the conversation's shared context.
     *
     * @param ctx the conversation's accumulators and shared finishing logic
     */
    public LookUpPlaceTool(AskToolContext ctx) {
        this.ctx = ctx;
        this.placeSpellings = new PlaceSpellings(ctx);
        this.areas = new NamedAreaLookup(ctx);
    }

    /**
     * {@code look_up_place}: one named place's served rating at each requested window, whether or not PhotoCast
     * would recommend it (look-up plan §4.1). An explanation, never a pick: it adds <em>nothing</em> to the
     * conversation's evidence pairs, so the validator drops any pick made from it, and a place the model wants
     * to recommend must come from {@code rank_spots}. It answers only for places in the question's scope.
     *
     * @param args the place's name and the optional windows
     * @return the places, or an error result for a missing name or an unknown window id
     */
    public AskToolResult<LookUpPlaceResult> lookUpPlace(LookUpPlaceArgs args) {
        if (args == null) {
            return ctx.fail(LOOK_UP, "name is required.");
        }
        List<String> wanted = args.name() == null ? List.of() : placeWords(args.name());
        if (wanted.isEmpty()) {
            return ctx.fail(LOOK_UP, "name is required.");
        }
        Requested requested = requestedWindows(args.windowIds());
        if (requested.unknown()) {
            return ctx.fail(LOOK_UP, "Unknown window id '" + cap(requested.unknownId(), 40)
                    + "'. Call list_windows for the valid ids.");
        }
        Attempt first = attempt(wanted, requested.windows(), requested.later(), null);
        if (first.result() != null) {
            return first.result();
        }
        return closestSpelling(args.name(), wanted, requested.windows(), requested.later());
    }

    /**
     * The windows a call asked about, or the first id that names none of them (then {@code unknown} is set, the
     * id may be null, and the window lists are unused).
     */
    private record Requested(List<AskSnapshot.Window> windows, List<AskSnapshot.LaterWindow> later,
            boolean unknown, String unknownId) {
    }

    /** Every rated window and no later one when no ids are given, else the named ones, in the order they are named. */
    private Requested requestedWindows(List<String> windowIds) {
        if (windowIds == null || windowIds.isEmpty()) {
            return new Requested(ctx.snapshot.windows(), List.of(), false, null);
        }
        List<AskSnapshot.Window> picked = new ArrayList<>();
        List<AskSnapshot.LaterWindow> pickedLater = new ArrayList<>();
        for (String id : windowIds) {
            AskSnapshot.Window w = ctx.snapshot.window(id).orElse(null);
            AskSnapshot.LaterWindow l = w == null ? ctx.snapshot.laterWindow(id).orElse(null) : null;
            if (w == null && l == null) {
                return new Requested(null, null, true, id);
            }
            if (w != null && !picked.contains(w)) {
                picked.add(w);
            }
            if (l != null && !pickedLater.contains(l)) {
                pickedLater.add(l);
            }
        }
        List<AskSnapshot.LaterWindow> sortedLater = pickedLater.stream()
                .sorted(Comparator.comparing(AskSnapshot.LaterWindow::date)
                        .thenComparing(AskSnapshot.LaterWindow::targetType)).toList();
        return new Requested(picked, sortedLater, false, null);
    }

    /** What one exact-and-area pass found: the result, or null when it found nothing in the question's scope. */
    private record Attempt(AskToolResult<LookUpPlaceResult> result, boolean outOfScope) {
    }

    /**
     * The exact pass then the area pass of {@code look_up_place} over the given windows (look-up plan §4.1).
     * {@code closestTo} is the reader's own spelling when the words are a correction of it, else null.
     */
    private Attempt attempt(List<String> wanted, List<AskSnapshot.Window> windows,
            List<AskSnapshot.LaterWindow> later, String closestTo) {
        // Matches by location id, in first-seen order; the same place in several windows is one match.
        Map<Long, PlaceMatch> inScope = new LinkedHashMap<>();
        boolean outOfScope = scanWindows(wanted, windows, inScope);
        // The requested later windows' tides, merged by location id into the same match (ask-place-tide plan T2-7).
        outOfScope |= scanLaterWindows(wanted, later, inScope);
        // An exact place match, by name or alias, always beats a named area, so a place is never hidden by one.
        boolean exactPlace = inScope.values().stream().anyMatch(m -> m.exact);
        List<AskSnapshot.Area> matchedAreas = exactPlace ? List.of() : matchingAreas(ctx.snapshot.areas(), wanted);
        if (!matchedAreas.isEmpty()) {
            return new Attempt(areas.namedAreaResult(matchedAreas.getFirst(),
                    matchedAreas.subList(1, matchedAreas.size()),
                    windows, inScope, closestTo), outOfScope);
        }
        if (inScope.isEmpty()) {
            return new Attempt(null, outOfScope);
        }
        return new Attempt(placeRowsResult(orderMatches(inScope), closestTo), outOfScope);
    }

    /** Adds the places the rated windows' slots match to {@code inScope}; true when one matched outside the scope. */
    private boolean scanWindows(List<String> wanted, List<AskSnapshot.Window> windows,
            Map<Long, PlaceMatch> inScope) {
        boolean outOfScope = false;
        for (AskSnapshot.Window w : windows) {
            for (AskSnapshot.Region r : w.regions()) {
                outOfScope |= scanRegion(wanted, w, r, inScope);
            }
        }
        return outOfScope;
    }

    /** One region's slots: the matches go to {@code inScope} when the region is in scope; true when one did not. */
    private boolean scanRegion(List<String> wanted, AskSnapshot.Window w, AskSnapshot.Region r,
            Map<Long, PlaceMatch> inScope) {
        boolean visible = ctx.scope.contains(r.name());
        boolean outOfScope = false;
        for (AskSnapshot.Slot slot : r.slots()) {
            if (slot.locationId() == null || slot.name() == null) {
                continue;
            }
            NameMatch found = matchPlace(slot.name(),
                    ctx.snapshot.locationAliases().getOrDefault(slot.locationId(), List.of()), wanted);
            if (found == null) {
                continue;
            }
            if (!visible) {
                outOfScope = true;
                continue;
            }
            matchOf(inScope, slot.locationId(), slot.name(), found).rows.add(new PlaceRow(w, r, slot));
        }
        return outOfScope;
    }

    /** Adds the places the requested later windows' tides match to {@code inScope}; true when one is out of scope. */
    private boolean scanLaterWindows(List<String> wanted, List<AskSnapshot.LaterWindow> later,
            Map<Long, PlaceMatch> inScope) {
        boolean outOfScope = false;
        for (AskSnapshot.LaterWindow lw : later) {
            for (AskSnapshot.LaterTide tide : lw.tides()) {
                NameMatch found = matchPlace(tide.name(),
                        ctx.snapshot.locationAliases().getOrDefault(tide.locationId(), List.of()), wanted);
                if (found == null) {
                    continue;
                }
                if (!ctx.scope.contains(tide.region())) {
                    outOfScope = true;
                    continue;
                }
                PlaceMatch match = matchOf(inScope, tide.locationId(), tide.name(), found);
                if (tide.tideState() != null) {
                    match.laterRows.add(new LaterRow(lw, tide));
                }
            }
        }
        return outOfScope;
    }

    /** The place's match, created on first sight, with this spelling's exactness and alias recorded on it. */
    private static PlaceMatch matchOf(Map<Long, PlaceMatch> inScope, long locationId, String name, NameMatch found) {
        PlaceMatch match = inScope.computeIfAbsent(locationId, id -> new PlaceMatch(name));
        match.exact |= found.exact();
        match.matchedAlias = found.matchedAlias();
        return match;
    }

    /** The matched places, exact ones first, then by name and id. */
    private static List<Map.Entry<Long, PlaceMatch>> orderMatches(Map<Long, PlaceMatch> inScope) {
        return inScope.entrySet().stream()
                .sorted(Comparator.<Map.Entry<Long, PlaceMatch>>comparingInt(e -> e.getValue().exact ? 0 : 1)
                        .thenComparing(e -> e.getValue().name, String.CASE_INSENSITIVE_ORDER)
                        .thenComparingLong(Map.Entry::getKey))
                .toList();
    }

    /** The rows of the matched places, each a (place, window) with the lists the answer's caps and reasons read. */
    private static final class Rows {
        final List<PlaceInfo> all = new ArrayList<>();
        final List<PlaceStatus> statuses = new ArrayList<>();
        final List<AskSnapshot.Region> regions = new ArrayList<>();
        boolean anyDetail;
        int detailRows;
    }

    /** The answer for the matched places: the capped rows, the reasons, the notes and the later tides. */
    private AskToolResult<LookUpPlaceResult> placeRowsResult(List<Map.Entry<Long, PlaceMatch>> ordered,
            String closestTo) {
        // The forecast's reason goes only on the rows of the one place the answer is about: the first when it is
        // exact, or when it is the only place matched (ask-place-explain plan X5).
        boolean aboutOnePlace = ordered.getFirst().getValue().exact || ordered.size() == 1;
        // The first place's later tides, chronological, at most MAX_LATER_TIDE_ROWS; they are kept first, so the
        // rated rows are cut to leave room (ask-place-tide plan T2-9).
        List<LaterTideInfo> laterTides = aboutOnePlace ? laterTideInfos(ordered.getFirst().getValue()) : List.of();
        // Deliberately nothing recorded as evidence: a looked-up place is explained, never offered as a pick.
        // A later window becomes rated when its sunrise passes and the horizon shifts, so an answer built from a
        // later tide is never stored (ask-place-tide plan T2-10).
        return ctx.finishFitting(LOOK_UP,
                summaryCap -> rowsAt(ordered, closestTo, aboutOnePlace, laterTides, summaryCap), () -> {
                    if (!laterTides.isEmpty()) {
                        ctx.uncacheable = true;
                    }
                });
    }

    /** The result with summary headlines at most {@code summaryCap} long (0: none). */
    private LookUpPlaceResult rowsAt(List<Map.Entry<Long, PlaceMatch>> ordered, String closestTo,
            boolean aboutOnePlace, List<LaterTideInfo> laterTides, int summaryCap) {
        // The exact match's rows first, then the others', each place's in window order; then the row cap.
        Rows rows = collectRows(ordered, aboutOnePlace, summaryCap);
        int rowCap = rows.anyDetail || !laterTides.isEmpty() ? MAX_PLACE_ROWS_WITH_DETAIL : MAX_PLACE_ROWS;
        rowCap -= laterTides.size();
        Map<String, String> reasons = statusReasons(rows, rowCap);
        List<PlaceInfo> places = rows.all.stream().limit(rowCap).toList();
        String note = rowNote(ordered.size(), rows.all.size(), rowCap);
        return new LookUpPlaceResult(places, reasons.isEmpty() ? null : reasons, note, null, closestTo, null,
                laterTides.isEmpty() ? null : laterTides);
    }

    /** The rows of the first {@code MAX_PLACE_MATCHES} places; detail and the nearest tide only on the first. */
    private Rows collectRows(List<Map.Entry<Long, PlaceMatch>> ordered, boolean aboutOnePlace, int summaryCap) {
        Rows rows = new Rows();
        boolean firstPlace = true;
        for (Map.Entry<Long, PlaceMatch> entry : ordered.stream().limit(MAX_PLACE_MATCHES).toList()) {
            for (PlaceRow row : entry.getValue().rows) {
                addRow(rows, entry, row, firstPlace && aboutOnePlace, summaryCap);
            }
            firstPlace = false;
        }
        return rows;
    }

    /** One row, with the reason and the nearest tide when it is a row of the one place the answer is about. */
    private void addRow(Rows rows, Map.Entry<Long, PlaceMatch> entry, PlaceRow row, boolean aboutThisPlace,
            int summaryCap) {
        PlaceStatus status = classify(row.region(), row.slot());
        PlaceDetail detail = null;
        String nearestTide = null;
        if (aboutThisPlace && rows.detailRows < MAX_DETAIL_ROWS) {
            detail = detail(row.slot(), status);
            if (detail != null) {
                rows.detailRows++;
                rows.anyDetail = true;
            }
        }
        // The nearest high or low water goes only on a tide miss of the one place the answer is about: a
        // match's fit sentence already carries it (ask-place-tide plan T-2).
        if (aboutThisPlace && row.slot().coastal() && !row.slot().tideGood()
                && row.slot().nearestTide() != null && !row.slot().nearestTide().isBlank()) {
            nearestTide = cap(row.slot().nearestTide(), NEAREST_TIDE_CAP);
            rows.anyDetail = true;
        }
        rows.all.add(placeInfo(entry.getKey(), row, status, entry.getValue().matchedAlias, detail, nearestTide,
                summaryCap));
        rows.statuses.add(status);
        rows.regions.add(row.region());
    }

    /** Each status's reason, once, over the rows that survive the cap. */
    private static Map<String, String> statusReasons(Rows rows, int rowCap) {
        Map<String, String> reasons = new LinkedHashMap<>();
        for (int i = 0; i < Math.min(rows.all.size(), rowCap); i++) {
            String reason = statusReason(rows.statuses.get(i), rows.regions.get(i));
            if (reason != null) {
                reasons.putIfAbsent(rows.statuses.get(i).name(), reason);
            }
        }
        return reasons;
    }

    /** The note for places or rows left out by their caps, or null when nothing was. */
    private static String rowNote(int placesMatched, int rowsFound, int rowCap) {
        String note = null;
        int more = placesMatched - MAX_PLACE_MATCHES;
        if (more > 0) {
            note = more + " more places match; use a longer name.";
        }
        if (rowsFound > rowCap) {
            note = joinNotes(note, "Showing " + rowCap + " of " + rowsFound
                    + " place-windows; pass windowIds to narrow.");
        }
        return note;
    }

    /** The later tide rows of a matched place: at most {@value AskTools#MAX_LATER_TIDE_ROWS}, in window order. */
    private List<LaterTideInfo> laterTideInfos(PlaceMatch match) {
        List<LaterTideInfo> out = new ArrayList<>();
        for (LaterRow row : match.laterRows) {
            if (out.size() >= MAX_LATER_TIDE_ROWS) {
                break;
            }
            AskSnapshot.LaterTide t = row.tide();
            AskSnapshot.LaterWindow w = row.window();
            String nearest = t.coastal() && !t.tideGood() && t.nearestTide() != null
                    && !t.nearestTide().isBlank() ? cap(t.nearestTide(), NEAREST_TIDE_CAP) : null;
            out.add(new LaterTideInfo(w.id(), ctx.dayWord(w.date()), w.targetType().name().toLowerCase(Locale.ROOT),
                    t.tideState(), t.tideGood(), t.tideFitPhrase(), nearest));
        }
        return out;
    }

    /** A result with no place, only a note. */
    private AskToolResult<LookUpPlaceResult> noPlace(String note) {
        return ctx.finish(LOOK_UP, new LookUpPlaceResult(List.of(), note), () -> { });
    }

    /**
     * The fallback when the words matched nothing exactly (ask-place-explain plan §5.2, E2): a name the reader
     * misspelt is corrected and looked up again, once, with the corrected words.
     *
     * <p>Runs only when no place or alias anywhere in the snapshot carries the words (X9), so a correct spelling is
     * never "corrected" into a different place. A clear winner is looked up with its words and the result carries
     * {@code closestTo}; a tie returns the in-scope names as {@code suggestions}; an out-of-scope winner returns
     * the scope note and no name.
     */
    private AskToolResult<LookUpPlaceResult> closestSpelling(String given, List<String> wanted,
            List<AskSnapshot.Window> windows, List<AskSnapshot.LaterWindow> later) {
        // A later window's names are seen only when a later window was asked for, so a call without one is unchanged.
        List<AskSnapshot.LaterWindow> seenLater = later.isEmpty() ? List.of() : ctx.snapshot.laterWindows();
        Reach exact = placeSpellings.reach(wanted, seenLater);
        if (exact != Reach.NONE) {
            return noPlace(reachNote(exact));
        }
        int allowed = PlaceNames.allowedEdits(String.join("", wanted).length());
        Map<String, Spelling> spellings = allowed == 0 ? Map.of()
                : placeSpellings.nearSpellings(wanted, allowed, seenLater);
        if (spellings.isEmpty()) {
            return noPlace(NO_SUCH_PLACE_NOTE);
        }
        int least = spellings.values().stream().mapToInt(s -> s.distance).min().orElseThrow();
        // Two edits or more are common enough that a near neighbour is a real doubt; one edit is not.
        int doubtUpTo = least >= 2 ? least + 1 : least;
        List<Map.Entry<String, Spelling>> contenders = spellings.entrySet().stream()
                .filter(e -> e.getValue().distance <= doubtUpTo).toList();
        if (contenders.size() == 1) {
            return lookUpCorrection(given, contenders.getFirst().getKey(), windows, later, seenLater);
        }
        return suggestions(contenders);
    }

    /** The scope note for a place only out of scope, else the no-such-place note. */
    private static String reachNote(Reach reach) {
        return reach == Reach.OUT_OF_SCOPE_ONLY ? PLACE_OUT_OF_SCOPE_NOTE : NO_SUCH_PLACE_NOTE;
    }

    /** The one clear winner's words looked up again, saying what the reader's spelling was read as. */
    private AskToolResult<LookUpPlaceResult> lookUpCorrection(String given, String correctedWords,
            List<AskSnapshot.Window> windows, List<AskSnapshot.LaterWindow> later,
            List<AskSnapshot.LaterWindow> seenLater) {
        List<String> corrected = List.of(correctedWords.split(" "));
        String closestTo = cap(given.strip().replace('"', '\'').replace("\\", ""), CLOSEST_TO_CAP);
        Attempt again = attempt(corrected, windows, later, closestTo);
        if (again.result() != null) {
            return again.result();
        }
        // Found, but not in the windows asked about; a place found only out of scope is never confirmed.
        Reach found = placeSpellings.reach(corrected, seenLater);
        if (found == Reach.IN_SCOPE) {
            return ctx.finish(LOOK_UP, new LookUpPlaceResult(List.of(), null, NO_SUCH_PLACE_NOTE, null, closestTo,
                    null), () -> { });
        }
        return noPlace(reachNote(found));
    }

    /** A tie: the in-scope names the contenders carry, nearest first then alphabetical, with the tie note. */
    private AskToolResult<LookUpPlaceResult> suggestions(List<Map.Entry<String, Spelling>> contenders) {
        Map<String, Integer> nearest = new HashMap<>();
        for (Map.Entry<String, Spelling> contender : contenders) {
            for (String place : contender.getValue().placeNames) {
                nearest.merge(place, contender.getValue().distance, Math::min);
            }
        }
        List<String> suggestions = nearest.entrySet().stream()
                .sorted(Map.Entry.<String, Integer>comparingByValue()
                        .thenComparing(Map.Entry.comparingByKey(String.CASE_INSENSITIVE_ORDER)))
                .map(Map.Entry::getKey).limit(MAX_SPELLING_SUGGESTIONS).toList();
        if (suggestions.isEmpty()) {
            return noPlace(PLACE_OUT_OF_SCOPE_NOTE);
        }
        return ctx.finish(LOOK_UP, new LookUpPlaceResult(List.of(), null, SPELLING_TIE_NOTE, null, null, suggestions),
                () -> { });
    }

    /** The places one name matched: whether any spelling was exact, and each (window, region, slot) it sits in. */
    static final class PlaceMatch {
        final String name;
        private boolean exact;
        private String matchedAlias;
        private final List<PlaceRow> rows = new ArrayList<>();
        private final List<LaterRow> laterRows = new ArrayList<>();

        PlaceMatch(String name) {
            this.name = name;
        }
    }

    private record PlaceRow(AskSnapshot.Window window, AskSnapshot.Region region, AskSnapshot.Slot slot) {
    }

    /** One place's tide at one requested later window. */
    private record LaterRow(AskSnapshot.LaterWindow window, AskSnapshot.LaterTide tide) {
    }

    /**
     * The forecast's reason for a row, or null when the row carries none: an unrated or neighbour-outlier row, a
     * row whose summary is the "not forecast" placeholder (it names Claude), or a row with no summary served. A wood
     * keeps its summary only, because its potentials and sky score read the opposite way round.
     */
    private static PlaceDetail detail(AskSnapshot.Slot s, PlaceStatus status) {
        if (status == PlaceStatus.UNRATED || status == PlaceStatus.NEIGHBOUR_OUTLIER) {
            return null;
        }
        String summary = AskToolContext.quoteSafeSummary(s.summary(), SUMMARY_CAP);
        // The scores explain nothing without the reason they came with, and a row of them costs row budget.
        if (summary == null) {
            return null;
        }
        if (status == PlaceStatus.CANOPY) {
            return new PlaceDetail(summary, null, null, null);
        }
        return new PlaceDetail(summary, s.skyRating(), s.fierySky(), s.goldenHour());
    }

    private PlaceInfo placeInfo(long locationId, PlaceRow row, PlaceStatus status, String matchedAlias,
            PlaceDetail detail, String nearestTide, int summaryCap) {
        AskSnapshot.Slot s = row.slot();
        Integer rating = status == PlaceStatus.UNRATED ? null : s.rating();
        return new PlaceInfo(locationId, s.name(), row.region().name(), row.window().id(),
                ctx.dayWord(row.window().date()), row.window().targetType().name().toLowerCase(Locale.ROOT),
                rating, s.verdict() == null ? null : s.verdict().name(),
                // A row carrying detail already has the summary; an unrated or outlier row never gets it.
                AskToolContext.spotHeadline(s, detail == null && status != PlaceStatus.UNRATED
                        && status != PlaceStatus.NEIGHBOUR_OUTLIER && !s.neighbourOutlier() ? summaryCap : 0),
                s.tideState(), s.coastal() ? s.tideGood() : null, s.tideFitPhrase(), status.name(),
                matchedAlias, detail, nearestTide, AskClock.londonHHmm(s.solarEventTime()));
    }
}
