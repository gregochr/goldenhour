package com.gregochr.goldenhour.service.ask.tools;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.service.ask.AskClock;
import com.gregochr.goldenhour.service.ask.AskEvidence;
import com.gregochr.goldenhour.service.ask.AskSnapshot;
import com.gregochr.goldenhour.service.ask.AskToolResult;
import com.gregochr.goldenhour.service.ask.AskToolSchemas;
import com.gregochr.goldenhour.service.ask.AskTools;
import com.gregochr.goldenhour.service.ask.AskTools.NightSpotInfo;
import com.gregochr.goldenhour.service.ask.AskTools.RankNightSpotsArgs;
import com.gregochr.goldenhour.service.ask.AskTools.RankNightSpotsResult;
import com.gregochr.goldenhour.service.ask.AskUserContext;
import com.gregochr.goldenhour.service.ask.AskWindowKind;
import com.gregochr.goldenhour.util.GeoUtils;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;

import static com.gregochr.goldenhour.service.ask.AskTools.AURORA_NOT_FORECAST_YET;
import static com.gregochr.goldenhour.service.ask.AskTools.AURORA_PRO_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.CLEAR_SKY_CAP;
import static com.gregochr.goldenhour.service.ask.AskTools.DEFAULT_LIMIT;
import static com.gregochr.goldenhour.service.ask.AskTools.DEFAULT_MIN_NIGHT_STARS;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_BORTLE;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_NIGHT_SPOTS;
import static com.gregochr.goldenhour.service.ask.AskTools.MAX_NIGHT_STARS;
import static com.gregochr.goldenhour.service.ask.AskTools.NIGHT_SUMMARY_CAP;
import static com.gregochr.goldenhour.service.ask.AskTools.NOTHING_NIGHT_MATCHES_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.NO_DRIVE_TIMES_NOTE;
import static com.gregochr.goldenhour.service.ask.AskTools.NO_HOME_NOTE;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.cap;
import static com.gregochr.goldenhour.service.ask.tools.AskToolContext.clamp;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.matchArea;
import static com.gregochr.goldenhour.service.ask.tools.PlaceMatching.placeWords;

/**
 * The {@code rank_night_spots} tool: tonight's or tomorrow night's places by the served astro and aurora
 * figures. Stateless over one {@link AskToolContext}, which owns the conversation's accumulators and the one
 * {@code finish}.
 */
public final class RankNightSpotsTool {

    private static final String RANK_NIGHT = AskToolSchemas.RANK_NIGHT_SPOTS;
    private static final Set<String> KINDS = Set.of("astro", "aurora", "any");

    private final AskToolContext ctx;

    /**
     * Creates the tool over the conversation's shared context.
     *
     * @param ctx the conversation's accumulators and shared finishing logic
     */
    public RankNightSpotsTool(AskToolContext ctx) {
        this.ctx = ctx;
    }

    /**
     * {@code rank_night_spots}: tonight's or tomorrow night's places by the astro conditions forecast (cloud,
     * visibility, moon, with the location's Bortle class) and, for an asker who may see them, the aurora
     * forecast, best first (ask-night plan §2.2). Every figure is a served one: no score is derived here.
     *
     * <p><b>The conversation is marked {@linkplain AskTools#uncacheable() uncacheable} the moment this is called,
     * whichever branch runs</b>, beside {@code personal}: a night answer depends on the asker's role (the
     * aurora figures) and on facts that move under the typed cache's TTL (the aurora alert state, the astro
     * refresh), so it is never stored. The aurora figures and the aurora alert state reach only an asker
     * whose role may see them ({@link AskUserContext#canSeeAurora}); the alert state is read for the night
     * that is {@code currentNightDate()} only, because the state cache holds no date-keyed state.
     *
     * @param args the optional filters
     * @return the spots, or an error result for a bad argument
     */
    public AskToolResult<RankNightSpotsResult> rankNightSpots(RankNightSpotsArgs args) {
        ctx.uncacheable = true;
        RankNightSpotsArgs a = args == null
                ? new RankNightSpotsArgs(null, null, null, null, null, null, null, null) : args;
        AskSnapshot.Nights nights = ctx.snapshot.nights();
        if (nights.tonight() == null) {
            return ctx.finish(RANK_NIGHT, new RankNightSpotsResult(null, null, List.of(),
                    "No night forecast is available yet.", null, null, null, null), () -> { });
        }
        Step<Query> parsed = parse(a, nights);
        if (parsed.stopped()) {
            return parsed.stop();
        }
        Query q = parsed.value();
        NightView view = viewOf(q.date(), q.kind(), nights);
        AskToolResult<RankNightSpotsResult> unanswerable = unanswerable(q, view);
        if (unanswerable != null) {
            return unanswerable;
        }
        List<NightRow> inScope = inScope(q, view);
        String emptyNote = emptyNote(q, view, inScope);
        List<NightSpotInfo> spots = ranked(q, view, inScope);
        Integer radius = q.nearHome() ? ctx.user.home().radiusMiles() : null;
        String note = note(q, view, spots, emptyNote, radius);
        return ctx.finish(RANK_NIGHT, nightResult(q.date(), view.when(), spots, note, view.canSeeAurora(),
                view.auroraState(), radius), () -> recordEvidence(q.date(), spots));
    }

    /** One validation step's outcome: a value to carry on with, or the finished result that stops the call. */
    private record Step<T>(T value, AskToolResult<RankNightSpotsResult> stop) {

        static <T> Step<T> ok(T value) {
            return new Step<>(value, null);
        }

        static <T> Step<T> halt(AskToolResult<RankNightSpotsResult> result) {
            return new Step<>(null, result);
        }

        boolean stopped() {
            return stop != null;
        }
    }

    /** What the arguments resolved to, once every one has been validated. */
    private record Query(LocalDate date, String kind, Set<String> regionFilter, AskSnapshot.Area area,
            Integer maxDrive, boolean nearHome, int minStars, Integer maxBortle, int limit) {
    }

    /** What the night asked about holds: the two kinds' nights, the label, and what is missing or the aurora state. */
    private record NightView(String when, boolean canSeeAurora, boolean wantAstro, boolean wantAurora,
            Optional<AskSnapshot.Night> astroNight, Optional<AskSnapshot.Night> auroraNight, String missing,
            String auroraState) {
    }

    private AskToolResult<RankNightSpotsResult> fail(String message) {
        return ctx.fail(RANK_NIGHT, message);
    }

    /** Validates every argument in the order the model is told about them; the first bad one stops the call. */
    private Step<Query> parse(RankNightSpotsArgs a, AskSnapshot.Nights nights) {
        Step<LocalDate> date = resolveDate(a, nights);
        if (date.stopped()) {
            return Step.halt(date.stop());
        }
        Step<String> kind = resolveKind(a);
        if (kind.stopped()) {
            return Step.halt(kind.stop());
        }
        Step<Set<String>> regions = resolveRegions(a);
        if (regions.stopped()) {
            return Step.halt(regions.stop());
        }
        Step<AskSnapshot.Area> area = resolveArea(a);
        if (area.stopped()) {
            return Step.halt(area.stop());
        }
        boolean nearHome = Boolean.TRUE.equals(a.nearHome());
        AskToolResult<RankNightSpotsResult> refused = personalRefusal(a.maxDriveMinutes(), nearHome);
        if (refused != null) {
            return Step.halt(refused);
        }
        return Step.ok(query(a, date.value(), kind.value(), regions.value(), area.value(), nearHome));
    }

    private Step<LocalDate> resolveDate(RankNightSpotsArgs a, AskSnapshot.Nights nights) {
        LocalDate date = nightDate(a.night(), nights);
        return date == null ? Step.halt(fail("Unknown night '" + cap(a.night(), 40)
                + "'. Use tonight, tomorrow, or the date of a night list_windows names.")) : Step.ok(date);
    }

    private Step<String> resolveKind(RankNightSpotsArgs a) {
        String kind = a.kind() == null || a.kind().isBlank() ? "any" : a.kind().strip().toLowerCase(Locale.ROOT);
        return KINDS.contains(kind) ? Step.ok(kind) : Step.halt(fail("kind must be astro, aurora or any."));
    }

    private static Query query(RankNightSpotsArgs a, LocalDate date, String kind, Set<String> regionFilter,
            AskSnapshot.Area area, boolean nearHome) {
        return new Query(date, kind, regionFilter, area, a.maxDriveMinutes(), nearHome,
                a.minStars() == null ? DEFAULT_MIN_NIGHT_STARS : Math.clamp(a.minStars(), 1, MAX_NIGHT_STARS),
                a.maxBortle() == null ? null : Math.clamp(a.maxBortle(), 1, MAX_BORTLE),
                clamp(a.limit(), DEFAULT_LIMIT, MAX_NIGHT_SPOTS));
    }

    private Step<Set<String>> resolveRegions(RankNightSpotsArgs a) {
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

    private Step<AskSnapshot.Area> resolveArea(RankNightSpotsArgs a) {
        if (a.areaName() == null || a.areaName().isBlank()) {
            return Step.ok(null);
        }
        // The Ready test is "no user" (ClaudeAskEngine); a named area is a typed-conversation filter only.
        if (!ctx.user.hasUser()) {
            return Step.halt(fail("areaName is not available in this conversation."));
        }
        AskSnapshot.Area area = matchArea(ctx.snapshot.areas(), placeWords(a.areaName()));
        if (area == null) {
            return Step.halt(fail(ctx.unknownAreaMessage(a.areaName()) + " Or use regionNames."));
        }
        return Step.ok(area);
    }

    /** The filters that depend on who asked, each marking the answer personal; the first one refused, else null. */
    private AskToolResult<RankNightSpotsResult> personalRefusal(Integer maxDrive, boolean nearHome) {
        if (maxDrive != null) {
            if (!ctx.user.hasUser()) {
                return fail("maxDriveMinutes is not available in this conversation.");
            }
            if (maxDrive < 1) {
                return fail("maxDriveMinutes must be at least 1.");
            }
            ctx.personal = true;
        }
        if (nearHome) {
            if (!ctx.user.hasUser()) {
                return fail("nearHome is not available in this conversation.");
            }
            ctx.personal = true;
        }
        return null;
    }

    private NightView viewOf(LocalDate date, String kind, AskSnapshot.Nights nights) {
        boolean canSeeAurora = ctx.user.canSeeAurora();
        boolean wantAstro = !"aurora".equals(kind);
        boolean wantAurora = canSeeAurora && !"astro".equals(kind);
        Optional<AskSnapshot.Night> astroNight = nights.night(date, AskWindowKind.ASTRO);
        Optional<AskSnapshot.Night> auroraNight = canSeeAurora
                ? nights.night(date, AskWindowKind.AURORA) : Optional.empty();
        String when = nightLabel(date, nights);
        String missing = missingNote(when, wantAstro && astroNight.isEmpty(), wantAurora && auroraNight.isEmpty(),
                wantAstro, wantAurora);
        String auroraState = auroraState(date, nights, wantAurora, auroraNight.isPresent());
        return new NightView(when, canSeeAurora, wantAstro, wantAurora, astroNight, auroraNight, missing,
                auroraState);
    }

    /** The answers that need no ranking: no drive times, no home, or a kind the asker may not see; else null. */
    private AskToolResult<RankNightSpotsResult> unanswerable(Query q, NightView v) {
        String note = null;
        if (q.maxDrive() != null && !ctx.user.hasDriveTimes()) {
            note = NO_DRIVE_TIMES_NOTE;
        } else if (q.nearHome() && !ctx.user.hasHome()) {
            note = NO_HOME_NOTE;
        } else if (!v.wantAstro() && !v.wantAurora()) {
            // A kind the asker may not see: nothing is listed and the result says why (no note of its own).
            return finishEmpty(q, v, null);
        }
        return note == null ? null : finishEmpty(q, v, note);
    }

    private AskToolResult<RankNightSpotsResult> finishEmpty(Query q, NightView v, String note) {
        return ctx.finish(RANK_NIGHT, nightResult(q.date(), v.when(), List.of(), note, v.canSeeAurora(),
                v.auroraState(), null), () -> ctx.nightsConsulted.add(q.date()));
    }

    /** The night's places of the kinds asked about, in scope, never a wood, and in the named area when one is. */
    private List<NightRow> inScope(Query q, NightView v) {
        Map<Long, NightRow> pool = new LinkedHashMap<>();
        if (v.wantAstro()) {
            v.astroNight().ifPresent(n -> n.spots().forEach(s -> pool.put(s.locationId(),
                    new NightRow(s, n.id(), null))));
        }
        if (v.wantAurora()) {
            v.auroraNight().ifPresent(n -> n.spots().forEach(s -> pool.put(s.locationId(), new NightRow(s,
                    s.astroStars() == null ? null : v.astroNight().map(AskSnapshot.Night::id).orElse(null),
                    n.id()))));
        }
        Set<Long> areaIds = q.area() == null ? null : q.area().locationIds();
        // A wood's star is the light under the trees, never a sky star: defence only, as the builder drops woods.
        return pool.values().stream().filter(r -> ctx.scope.contains(r.spot().regionName()))
                .filter(r -> !r.spot().canopy())
                .filter(r -> areaIds == null || areaIds.contains(r.spot().locationId())).toList();
    }

    /** What the answer says when a region or the named area holds no night-scored place, else what is missing. */
    private static String emptyNote(Query q, NightView v, List<NightRow> inScope) {
        if (!q.regionFilter().isEmpty()
                && inScope.stream().noneMatch(r -> q.regionFilter().contains(r.spot().regionName()))) {
            return "no night-scored places in " + String.join(", ", q.regionFilter());
        }
        if (q.area() != null && inScope.isEmpty()) {
            return "no night-scored places in " + q.area().name();
        }
        return v.missing();
    }

    /** Applies the star, Bortle, drive and home filters, orders best first and renders the places kept. */
    private List<NightSpotInfo> ranked(Query q, NightView v, List<NightRow> inScope) {
        Map<Long, Integer> minutes = q.maxDrive() == null ? Map.of() : ctx.driveMinutesByLocation();
        return inScope.stream()
                .filter(r -> q.regionFilter().isEmpty() || q.regionFilter().contains(r.spot().regionName()))
                .filter(r -> r.best() >= q.minStars())
                .filter(r -> q.maxBortle() == null
                        || r.spot().bortleClass() != null && r.spot().bortleClass() <= q.maxBortle())
                .filter(r -> q.maxDrive() == null || minutes.get(r.spot().locationId()) != null
                        && minutes.get(r.spot().locationId()) <= q.maxDrive())
                .filter(r -> !q.nearHome() || withinHomeRadius(r.spot()))
                .sorted(nightOrder(minutes))
                .limit(q.limit())
                .map(r -> nightSpotInfo(r, v.astroNight().orElse(null),
                        q.maxDrive() == null ? null : minutes.get(r.spot().locationId())))
                .toList();
    }

    /** The note: what is missing beside the places, or why there are none. */
    private static String note(Query q, NightView v, List<NightSpotInfo> spots, String emptyNote, Integer radius) {
        if (!spots.isEmpty()) {
            return v.missing();
        }
        if (emptyNote != null) {
            return emptyNote;
        }
        if (q.nearHome()) {
            return "Nothing within " + radius + " miles of home matches those filters.";
        }
        if (q.area() != null) {
            return "Nothing in " + q.area().name() + " matches those filters. Try fewer filters or a lower minStars.";
        }
        return NOTHING_NIGHT_MATCHES_NOTE;
    }

    /** What an accepted result adds to the conversation: the night consulted and each place's windows as evidence. */
    private void recordEvidence(LocalDate date, List<NightSpotInfo> spots) {
        ctx.nightsConsulted.add(date);
        for (NightSpotInfo s : spots) {
            if (s.astroWindowId() != null) {
                ctx.pairs.add(new AskEvidence.Pair(s.locationId(), s.astroWindowId()));
            }
            if (s.auroraWindowId() != null) {
                ctx.pairs.add(new AskEvidence.Pair(s.locationId(), s.auroraWindowId()));
            }
        }
    }

    /** The night a {@code night} argument names: tonight by default, tomorrow, or an ISO date of one of the two. */
    private static LocalDate nightDate(String night, AskSnapshot.Nights nights) {
        LocalDate tonight = nights.tonight();
        String text = night == null ? "" : night.strip().toLowerCase(Locale.ROOT);
        if (text.isEmpty() || "tonight".equals(text)) {
            return tonight;
        }
        if ("tomorrow".equals(text) || "tomorrow night".equals(text)) {
            return tonight.plusDays(1);
        }
        try {
            LocalDate date = LocalDate.parse(text);
            return date.equals(tonight) || date.equals(tonight.plusDays(1)) ? date : null;
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    private static String nightLabel(LocalDate date, AskSnapshot.Nights nights) {
        return date.equals(nights.tonight()) ? "tonight" : "tomorrow night";
    }

    /** What is missing beside, or instead of, the spots: the per-kind empty answer (plan §2.2), never a blanket one. */
    private static String missingNote(String when, boolean astroMissing, boolean auroraMissing, boolean wantAstro,
            boolean wantAurora) {
        if (wantAstro && wantAurora) {
            if (astroMissing && auroraMissing) {
                return "no night forecast for " + when + " yet";
            }
            return astroMissing ? "no astro forecast for " + when + " yet" : null;
        }
        if (wantAstro) {
            return astroMissing ? "no astro forecast for " + when + " yet" : null;
        }
        return wantAurora && auroraMissing ? "no aurora forecast for " + when + " yet" : null;
    }

    /**
     * The aurora alert state for a PRO/ADMIN asker, <em>for the night that is {@code currentNightDate()}
     * only</em>: the state cache holds "the rest of tonight" and no date-keyed state, so a later night is
     * never given tonight's state relabelled; with no result rows it reads "not forecast yet". Null for an
     * asker without aurora access, for a question that did not ask about aurora, and whenever the snapshot
     * holds no state (an admin simulation is active).
     */
    private String auroraState(LocalDate date, AskSnapshot.Nights nights, boolean wantAurora, boolean auroraRows) {
        if (!wantAurora) {
            return null;
        }
        if (date.equals(nights.tonight())) {
            AskSnapshot.AuroraState state = nights.aurora();
            if (state == null) {
                return null;
            }
            if (AlertLevel.QUIET.name().equals(state.level())) {
                return "quiet: no aurora alert is active";
            }
            return "alert " + state.level().toLowerCase(Locale.ROOT)
                    + (state.kp() == null ? "" : String.format(Locale.ROOT, ", Kp %.1f", state.kp()));
        }
        return auroraRows ? null : AURORA_NOT_FORECAST_YET;
    }

    private static RankNightSpotsResult nightResult(LocalDate date, String when, List<NightSpotInfo> spots,
            String note, boolean canSeeAurora, String auroraState, Integer radius) {
        return new RankNightSpotsResult(date.toString(), when, spots, note,
                canSeeAurora ? null : Boolean.FALSE, canSeeAurora ? null : AURORA_PRO_NOTE, auroraState, radius);
    }

    /** One place on the night being ranked, with the window of each kind its figures belong to. */
    private record NightRow(AskSnapshot.NightSpot spot, String astroWindowId, String auroraWindowId) {

        /** The best figure the row shows: the astro rating, or the aurora one when it has that. */
        int best() {
            int astro = astroWindowId == null || spot.astroStars() == null ? 0 : spot.astroStars();
            int aurora = auroraWindowId == null || spot.auroraStars() == null ? 0 : spot.auroraStars();
            return Math.max(astro, aurora);
        }
    }

    /** Best figure first, then the shorter drive when one was asked for, then name and id. */
    private static Comparator<NightRow> nightOrder(Map<Long, Integer> minutes) {
        return Comparator.<NightRow>comparingInt(r -> -r.best())
                .thenComparing(r -> minutes.get(r.spot().locationId()), Comparator.nullsLast(Comparator.naturalOrder()))
                .thenComparing(r -> r.spot().name(), Comparator.nullsLast(String.CASE_INSENSITIVE_ORDER))
                .thenComparingLong(r -> r.spot().locationId());
    }

    private boolean withinHomeRadius(AskSnapshot.NightSpot spot) {
        AskUserContext.Home home = ctx.user.home();
        return GeoUtils.distanceMiles(home.latitude(), home.longitude(), spot.lat(), spot.lon())
                <= home.radiusMiles();
    }

    private NightSpotInfo nightSpotInfo(NightRow row, AskSnapshot.Night astroNight, Integer minutes) {
        AskSnapshot.NightSpot s = row.spot();
        boolean astro = row.astroWindowId() != null && s.astroStars() != null;
        boolean aurora = row.auroraWindowId() != null && s.auroraStars() != null;
        return new NightSpotInfo(s.locationId(), s.name(), s.regionName(), only(astro, row.astroWindowId()),
                only(aurora, row.auroraWindowId()),
                astroNight == null ? null : AskClock.londonHHmm(astroNight.start()),
                astroNight == null ? null : AskClock.londonHHmm(astroNight.end()),
                s.bortleClass() == null ? 0 : s.bortleClass(),
                only(astro, s.astroStars()), only(astro, cap(s.cloudExplanation(), CLEAR_SKY_CAP)),
                only(astro, cap(s.astroSummary(), NIGHT_SUMMARY_CAP)), (astro ? moonText(s) : null),
                only(aurora, s.auroraStars()), only(aurora, cap(s.auroraSummary(), NIGHT_SUMMARY_CAP)),
                only(aurora, s.alertLevel()), only(aurora, s.maxKp()), minutes);
    }

    /**
     * The value when the figure it belongs to is shown, else null. The value is evaluated eagerly, so it must be
     * pure and null-safe.
     */
    private static <T> T only(boolean shown, T value) {
        return shown ? value : null;
    }

    /** {@code Waxing gibbous, 85% lit}, from the served phase name and illumination. */
    private static String moonText(AskSnapshot.NightSpot s) {
        if (s.moonPhase() == null) {
            return null;
        }
        String phase = s.moonPhase().toLowerCase(Locale.ROOT).replace('_', ' ');
        String text = Character.toUpperCase(phase.charAt(0)) + phase.substring(1);
        return s.moonIlluminationPct() == null ? text : text + ", " + Math.round(s.moonIlluminationPct()) + "% lit";
    }
}
