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
        LocalDate date = nightDate(a.night(), nights);
        if (date == null) {
            return ctx.fail(RANK_NIGHT, "Unknown night '" + cap(a.night(), 40)
                    + "'. Use tonight, tomorrow, or the date of a night list_windows names.");
        }
        String kind = a.kind() == null || a.kind().isBlank() ? "any" : a.kind().strip().toLowerCase(Locale.ROOT);
        if (!Set.of("astro", "aurora", "any").contains(kind)) {
            return ctx.fail(RANK_NIGHT, "kind must be astro, aurora or any.");
        }
        Set<String> regionFilter = new TreeSet<>(String.CASE_INSENSITIVE_ORDER);
        if (a.regionNames() != null) {
            for (String name : a.regionNames()) {
                String canonical = ctx.canonicalRegion(name);
                if (canonical == null) {
                    return ctx.fail(RANK_NIGHT, ctx.unknownRegionMessage(name));
                }
                if (!ctx.scope.contains(canonical)) {
                    return ctx.fail(RANK_NIGHT, "Region '" + canonical
                            + "' is outside the scope of this question.");
                }
                regionFilter.add(canonical);
            }
        }
        AskSnapshot.Area area = null;
        if (a.areaName() != null && !a.areaName().isBlank()) {
            // The Ready test is "no user" (ClaudeAskEngine); a named area is a typed-conversation filter only.
            if (!ctx.user.hasUser()) {
                return ctx.fail(RANK_NIGHT, "areaName is not available in this conversation.");
            }
            area = matchArea(ctx.snapshot.areas(), placeWords(a.areaName()));
            if (area == null) {
                return ctx.fail(RANK_NIGHT, ctx.unknownAreaMessage(a.areaName()) + " Or use regionNames.");
            }
        }
        Set<Long> areaIds = area == null ? null : area.locationIds();
        Integer maxDrive = a.maxDriveMinutes();
        if (maxDrive != null) {
            if (!ctx.user.hasUser()) {
                return ctx.fail(RANK_NIGHT, "maxDriveMinutes is not available in this conversation.");
            }
            if (maxDrive < 1) {
                return ctx.fail(RANK_NIGHT, "maxDriveMinutes must be at least 1.");
            }
            ctx.personal = true;
        }
        boolean nearHome = Boolean.TRUE.equals(a.nearHome());
        if (nearHome) {
            if (!ctx.user.hasUser()) {
                return ctx.fail(RANK_NIGHT, "nearHome is not available in this conversation.");
            }
            ctx.personal = true;
        }

        boolean canSeeAurora = ctx.user.canSeeAurora();
        boolean wantAstro = !"aurora".equals(kind);
        boolean wantAurora = canSeeAurora && !"astro".equals(kind);
        Optional<AskSnapshot.Night> astroNight = nights.night(date, AskWindowKind.ASTRO);
        Optional<AskSnapshot.Night> auroraNight = canSeeAurora
                ? nights.night(date, AskWindowKind.AURORA) : Optional.empty();
        String when = nightLabel(date, nights);
        Runnable consulted = () -> ctx.nightsConsulted.add(date);
        String missing = missingNote(when, wantAstro && astroNight.isEmpty(), wantAurora && auroraNight.isEmpty(),
                wantAstro, wantAurora);
        String auroraState = auroraState(date, nights, wantAurora, auroraNight.isPresent());

        if (maxDrive != null && !ctx.user.hasDriveTimes()) {
            return ctx.finish(RANK_NIGHT, nightResult(date, when, List.of(), NO_DRIVE_TIMES_NOTE, canSeeAurora,
                    auroraState, null), consulted);
        }
        if (nearHome && !ctx.user.hasHome()) {
            return ctx.finish(RANK_NIGHT, nightResult(date, when, List.of(), NO_HOME_NOTE, canSeeAurora, auroraState,
                    null), consulted);
        }

        Map<Long, NightRow> pool = new LinkedHashMap<>();
        if (wantAstro) {
            astroNight.ifPresent(n -> n.spots().forEach(s -> pool.put(s.locationId(),
                    new NightRow(s, astroNight.get().id(), null))));
        }
        if (wantAurora) {
            auroraNight.ifPresent(n -> n.spots().forEach(s -> pool.put(s.locationId(), new NightRow(s,
                    s.astroStars() == null ? null : astroNight.map(AskSnapshot.Night::id).orElse(null),
                    n.id()))));
        } else if (!wantAstro) {
            // A kind the asker may not see: nothing is listed and the result says why.
            return ctx.finish(RANK_NIGHT, nightResult(date, when, List.of(), null, canSeeAurora, auroraState, null),
                    consulted);
        }
        // A wood's star is the light under the trees, never a sky star: defence only, as the builder drops woods.
        List<NightRow> inScope = pool.values().stream().filter(r -> ctx.scope.contains(r.spot().regionName()))
                .filter(r -> !r.spot().canopy())
                .filter(r -> areaIds == null || areaIds.contains(r.spot().locationId())).toList();

        String emptyNote = missing;
        if (!regionFilter.isEmpty() && inScope.stream().noneMatch(r -> regionFilter.contains(r.spot().regionName()))) {
            emptyNote = "no night-scored places in " + String.join(", ", regionFilter);
        } else if (area != null && inScope.isEmpty()) {
            emptyNote = "no night-scored places in " + area.name();
        }
        int minStars = a.minStars() == null ? DEFAULT_MIN_NIGHT_STARS : Math.clamp(a.minStars(), 1, MAX_NIGHT_STARS);
        Integer maxBortle = a.maxBortle() == null ? null : Math.clamp(a.maxBortle(), 1, MAX_BORTLE);
        Map<Long, Integer> minutes = maxDrive == null ? Map.of() : ctx.driveMinutesByLocation();
        int limit = clamp(a.limit(), DEFAULT_LIMIT, MAX_NIGHT_SPOTS);
        List<NightSpotInfo> spots = inScope.stream()
                .filter(r -> regionFilter.isEmpty() || regionFilter.contains(r.spot().regionName()))
                .filter(r -> r.best() >= minStars)
                .filter(r -> maxBortle == null || r.spot().bortleClass() != null && r.spot().bortleClass() <= maxBortle)
                .filter(r -> maxDrive == null || minutes.get(r.spot().locationId()) != null
                        && minutes.get(r.spot().locationId()) <= maxDrive)
                .filter(r -> !nearHome || withinHomeRadius(r.spot()))
                .sorted(nightOrder(minutes))
                .limit(limit)
                .map(r -> nightSpotInfo(r, astroNight.orElse(null),
                        maxDrive == null ? null : minutes.get(r.spot().locationId())))
                .toList();
        Integer radius = nearHome ? ctx.user.home().radiusMiles() : null;
        String note;
        if (!spots.isEmpty()) {
            note = missing;
        } else if (emptyNote != null) {
            note = emptyNote;
        } else if (nearHome) {
            note = "Nothing within " + radius + " miles of home matches those filters.";
        } else if (area != null) {
            note = "Nothing in " + area.name() + " matches those filters. Try fewer filters or a lower minStars.";
        } else {
            note = NOTHING_NIGHT_MATCHES_NOTE;
        }
        return ctx.finish(RANK_NIGHT, nightResult(date, when, spots, note, canSeeAurora, auroraState, radius), () -> {
            consulted.run();
            for (NightSpotInfo s : spots) {
                if (s.astroWindowId() != null) {
                    ctx.pairs.add(new AskEvidence.Pair(s.locationId(), s.astroWindowId()));
                }
                if (s.auroraWindowId() != null) {
                    ctx.pairs.add(new AskEvidence.Pair(s.locationId(), s.auroraWindowId()));
                }
            }
        });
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
        return new NightSpotInfo(s.locationId(), s.name(), s.regionName(), astro ? row.astroWindowId() : null,
                aurora ? row.auroraWindowId() : null,
                astroNight == null ? null : AskClock.londonHHmm(astroNight.start()),
                astroNight == null ? null : AskClock.londonHHmm(astroNight.end()),
                s.bortleClass() == null ? 0 : s.bortleClass(),
                astro ? s.astroStars() : null, astro ? cap(s.cloudExplanation(), CLEAR_SKY_CAP) : null,
                astro ? cap(s.astroSummary(), NIGHT_SUMMARY_CAP) : null, astro ? moonText(s) : null,
                aurora ? s.auroraStars() : null, aurora ? cap(s.auroraSummary(), NIGHT_SUMMARY_CAP) : null,
                aurora ? s.alertLevel() : null, aurora ? s.maxKp() : null, minutes);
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
