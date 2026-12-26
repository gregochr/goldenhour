package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LunarTideType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TideExtremeEntity;
import com.gregochr.goldenhour.entity.TideState;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.BriefingWindowTide;
import com.gregochr.goldenhour.model.TideDerivation;
import com.gregochr.goldenhour.repository.TideExtremeRepository;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.List;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;

/**
 * Derives the tide facts one briefing slot carries: the gated king/spring flags, the nearest
 * extreme of either kind against the light, and the map tab's tide-fit curve facts.
 *
 * <p>Split out of {@link BriefingSlotBuilder}, which owns the slot's weather, verdict and assembly;
 * this class owns the one question "what is the water doing at the light", and the build-wide
 * snapshot of tide extremes that answers it. It is a plain collaborator the builder constructs from
 * its own dependencies (not a bean), so the builder's constructor is unchanged.
 */
final class BriefingSlotTideFacts {

    /** Minutes within which a high tide is considered coincident with the solar event. */
    private static final long TIDE_WINDOW_MINUTES = 90;

    /**
     * Days either side of the solar event to fetch extremes for the tide-fit curve — the identical
     * window {@code TideService}'s own extremes fetch for this location and event uses, so this
     * second fetch (see {@link #curveFacts}) sees the same rows rather than a differently-shaped
     * one; on the null-snapshot (or snapshot-fallback) path it is still a second query, not a
     * reuse of the first.
     */
    private static final long CURVE_QUERY_WINDOW_DAYS = TideExtremeSnapshot.READ_WINDOW_DAYS;

    private final LocationService locationService;
    private final TideFactDeriver tideFactDeriver;
    private final TideExtremeRepository tideExtremeRepository;

    /**
     * Constructs the collaborator.
     *
     * @param locationService       location metadata (coastal checks)
     * @param tideFactDeriver       the single seam for deriving tide facts
     * @param tideExtremeRepository stored tide extrema for the tide-fit curve
     */
    BriefingSlotTideFacts(LocationService locationService, TideFactDeriver tideFactDeriver,
            TideExtremeRepository tideExtremeRepository) {
        this.locationService = locationService;
        this.tideFactDeriver = tideFactDeriver;
        this.tideExtremeRepository = tideExtremeRepository;
    }

    /**
     * Intermediate result of tide data calculation for a coastal location.
     *
     * @param nearestSolarOffsetMinutes signed minutes from the solar event to whichever tide
     *                                  extreme (high or low) lands nearest it — tide minus light,
     *                                  positive when the water comes after the sun — or null when
     *                                  no extreme of either kind was found near this event. See
     *                                  {@link #nearestTideEitherKind}
     * @param nearestExtremeKind        {@code "HW"} or {@code "LW"} for whichever extreme
     *                                  {@code nearestSolarOffsetMinutes} names, or null
     * @param tideOnTheLight            true when that nearest extreme falls inside
     *                                  {@link TideFactDeriver}'s dynamic tight alignment window for
     *                                  this location, date and event; null when no extreme was
     *                                  found. Deliberately not {@code tideAligned}, which tests the
     *                                  location's configured {@code TideType} preference — a
     *                                  different question (CLAUDE.md's tide-axis rule)
     * @param nearestSolarOffsetPhrase  the same fact in words, e.g. {@code "HW 19:52 · 36m before
     *                                  sunset"}, built from {@link TideWording} so the map tab never
     *                                  formats a tide clock time itself; null alongside the three
     *                                  fields above
     * @param tideLevel                 the water level at the light, 0.0–1.0 on the sampled
     *                                  series' own span — the same normalisation the Plan tab's
     *                                  window rollup uses; null for inland or no stored extremes
     * @param tideDirection             {@code "RISING"} or {@code "FALLING"} at the light, null
     *                                  alongside {@link #tideLevel}
     * @param tideHeight                the interpolated height at the light, formatted, e.g.
     *                                  {@code "2.6 m"}; null alongside {@link #tideLevel}
     * @param tideShortfall             {@code "HIGHER"}/{@code "LOWER"}/null — see {@code
     *                                  BriefingSlot.TideInfo#tideShortfall}
     * @param tideFitPhrase             the map tab's tide-fit block body, formatted; null
     *                                  alongside {@link #tideLevel}
     * @param tideAlignmentQuality      how well-centred the water is in the wanted state at the
     *                                  light (C0's served figure) — see {@link
     *                                  BriefingSlot.TideInfo#tideAlignmentQuality}; relayed
     *                                  unchanged from {@link com.gregochr.goldenhour.model.TideDerivation}
     * @param tideMatch                 closeness of the event to the wanted water, 0 to 100, or
     *                                  null; relayed unchanged from the derivation
     * @param tideGood                  whether the water is good here (aligned, or a top-quarter level
     *                                  at the light); null when there is no tide
     */
    record TideResult(String tideState, boolean tideAligned,
            LocalDateTime nearestHighTime, BigDecimal nearestHighHeight,
            boolean heightAboveP95, boolean heightAboveSpringThreshold,
            LunarTideType lunarTideType, String lunarPhase, Boolean moonAtPerigee,
            Integer nearestSolarOffsetMinutes, String nearestExtremeKind, Boolean tideOnTheLight,
            String nearestSolarOffsetPhrase, Double tideLevel, String tideDirection,
            String tideHeight, String tideShortfall, String tideFitPhrase,
            Double tideAlignmentQuality, Integer tideMatch, Boolean tideGood) {

        static final TideResult NONE =
                new TideResult(null, false, null, null, false, false, null, null, null,
                        null, null, null, null, null, null, null, null, null, null, null, null);

        /**
         * The verdict evaluator's view of these facts, for building the slot's flags.
         *
         * @param tidesNotAligned whether the slot was stood down for a tide mismatch
         * @return the tide context
         */
        BriefingVerdictEvaluator.TideContext toContext(boolean tidesNotAligned) {
            return new BriefingVerdictEvaluator.TideContext(
                    tideState, tideAligned, heightAboveP95, heightAboveSpringThreshold,
                    lunarTideType, tidesNotAligned);
        }

        /**
         * The slot's served tide block.
         *
         * @return the tide info carrying every field of this result
         */
        BriefingSlot.TideInfo toTideInfo() {
            return new BriefingSlot.TideInfo(
                    tideState, tideAligned, nearestHighTime, nearestHighHeight,
                    heightAboveP95, heightAboveSpringThreshold, lunarTideType, lunarPhase,
                    moonAtPerigee, nearestSolarOffsetMinutes, nearestExtremeKind, tideOnTheLight,
                    nearestSolarOffsetPhrase, tideLevel, tideDirection, tideHeight,
                    tideShortfall, tideFitPhrase, tideAlignmentQuality, tideMatch, tideGood);
        }
    }

    /**
     * One coastal location's day-shape curve facts at one solar event.
     *
     * @param level        the water level at the light, 0.0–1.0 on the sampled series' own span
     * @param direction    which way the water is moving at the light
     * @param heightMetres the interpolated height at the light, raw metres, unformatted
     */
    record CurveFacts(double level, BriefingWindowTide.Direction direction, double heightMetres) {
    }

    /**
     * The tide extreme (of either kind) sitting closest to a solar event, paired with its signed
     * offset in minutes.
     *
     * @param kind           {@code "HW"} or {@code "LW"}
     * @param offsetMinutes  signed minutes from the event to this extreme (positive = after)
     * @param time           the extreme's own UTC time, kept for the earlier-wins tie-break
     */
    record NearestTide(String kind, int offsetMinutes, LocalDateTime time) {
    }

    /**
     * The king/spring height flags after the briefing's high-tide alignment gate.
     *
     * @param aboveP95            height above the 95th-percentile threshold, gated
     * @param aboveSpringThreshold height above the spring threshold, gated
     */
    record GatedHeightFlags(boolean aboveP95, boolean aboveSpringThreshold) {
    }

    /**
     * The nearest-extreme-of-either-kind facts against the light; every field is null when no
     * extreme was found.
     *
     * @param offsetMinutes signed minutes from the event to the nearest extreme
     * @param kind          {@code "HW"} or {@code "LW"}
     * @param onTheLight    whether that extreme is inside the tight alignment window
     * @param phrase        the same fact in words
     */
    record NearestFacts(Integer offsetMinutes, String kind, Boolean onTheLight, String phrase) {

        static final NearestFacts NONE = new NearestFacts(null, null, null, null);
    }

    /**
     * The tide-fit display facts derived from the curve; level, direction, height and fit phrase are
     * null when there is no curve, while the shortfall is independent of it.
     *
     * @param level     water level at the light
     * @param direction {@code "RISING"} or {@code "FALLING"}
     * @param height    formatted height at the light
     * @param shortfall {@code "HIGHER"}/{@code "LOWER"}/null
     * @param fitPhrase the formatted tide-fit phrase
     */
    record FitDisplay(Double level, String direction, String height, String shortfall,
            String fitPhrase) {
    }

    /**
     * Loads one build's tide snapshot: one query for every coastal location over the window the
     * dates need.
     *
     * @param locations the build's locations (inland ones are skipped)
     * @param dates     the build's dates, ascending
     * @return the snapshot, covering no locations when none is coastal or there are no dates
     */
    TideExtremeSnapshot snapshotFor(Collection<LocationEntity> locations, List<LocalDate> dates) {
        List<Long> ids = dates.isEmpty() ? List.of() : locations.stream()
                .filter(locationService::isCoastal)
                .map(LocationEntity::getId)
                .filter(Objects::nonNull)
                .toList();
        TideExtremeSnapshot.Window window = dates.isEmpty()
                ? new TideExtremeSnapshot.Window(LocalDateTime.MIN, LocalDateTime.MIN)
                : TideExtremeSnapshot.windowFor(dates);
        return TideExtremeSnapshot.load(tideExtremeRepository, ids, window);
    }

    /**
     * Calculates tide data for a location at a given solar event time.
     * Returns {@link TideResult#NONE} for inland locations or when no tide data is available.
     *
     * @param loc       the location entity
     * @param solarTime the UTC time of the solar event
     * @param eventType SUNRISE or SUNSET
     * @param snapshot  the build's tide snapshot, or {@code null} to query per slot
     * @return tide calculation result
     */
    TideResult calculate(LocationEntity loc, LocalDateTime solarTime, TargetType eventType,
            TideExtremeSnapshot snapshot) {
        if (!locationService.isCoastal(loc)) {
            return TideResult.NONE;
        }
        Optional<TideDerivation> derived = tideFactDeriver.derive(
                loc.getId(), solarTime, loc.getTideType(), loc.getLat(), loc.getLon(), eventType,
                snapshot);
        if (derived.isEmpty()) {
            return TideResult.NONE;
        }
        TideDerivation d = derived.get();
        GatedHeightFlags flags = gatedHeightFlags(d, solarTime);
        NearestFacts nearest = nearestFacts(loc, d, solarTime, eventType);
        FitDisplay fit = fitDisplay(loc, d, solarTime, snapshot, nearest.phrase());

        return new TideResult(d.tideState().name(), d.tideAligned(), d.nearestHighTideTime(),
                d.nextHighTideHeightMetres(), flags.aboveP95(), flags.aboveSpringThreshold(),
                d.lunarTideType(), d.lunarPhase(), d.moonAtPerigee(),
                nearest.offsetMinutes(), nearest.kind(), nearest.onTheLight(), nearest.phrase(),
                fit.level(), fit.direction(), fit.height(), fit.shortfall(), fit.fitPhrase(),
                d.tideAlignmentQuality(), d.tideMatch(), d.tideGood());
    }

    /**
     * Applies the briefing's high-tide alignment gate around the raw statistical signals from the
     * single derivation. The deriver returns ungated king/spring height flags; the briefing only
     * surfaces them when a high tide falls within +/-90 minutes of the solar event.
     *
     * @param d         the derivation
     * @param solarTime the UTC time of the solar event
     * @return the gated flags, both false when the gate is closed
     */
    static GatedHeightFlags gatedHeightFlags(TideDerivation d, LocalDateTime solarTime) {
        if (d.tideState() == TideState.HIGH && d.nearestHighTideTime() != null
                && Math.abs(ChronoUnit.MINUTES.between(d.nearestHighTideTime(), solarTime))
                        <= TIDE_WINDOW_MINUTES) {
            return new GatedHeightFlags(d.heightAboveP95(), d.heightAboveSpringThreshold());
        }
        return new GatedHeightFlags(false, false);
    }

    /**
     * Map tab tide-alignment glyph/tiebreaker: the nearest extreme of EITHER kind vs the
     * light, type-blind on purpose — matching TideSolarAlignment.waterInTheLight's shape. Never
     * tideAligned, which is gated on this location's configured TideType PREFERENCE, a
     * different question (CLAUDE.md's tide-axis rule: "never OR the height test / preference
     * test into an astronomical one").
     *
     * @param loc       the location
     * @param d         the derivation
     * @param solarTime the UTC time of the solar event
     * @param eventType SUNRISE or SUNSET
     * @return the nearest-extreme facts, {@link NearestFacts#NONE} when no extreme was found
     */
    private NearestFacts nearestFacts(LocationEntity loc, TideDerivation d, LocalDateTime solarTime,
            TargetType eventType) {
        NearestTide nearest = nearestTideEitherKind(
                d.nearestHighTideTime(), d.nearestLowTideTime(), solarTime);
        if (nearest == null) {
            return NearestFacts.NONE;
        }
        long tightWindowMinutes = tideFactDeriver.tightAlignmentWindowMinutes(
                loc.getLat(), loc.getLon(), solarTime, eventType);
        boolean onTheLight = Math.abs(nearest.offsetMinutes()) <= tightWindowMinutes;
        String solarWord = eventType == TargetType.SUNRISE ? "sunrise" : "sunset";
        String phrase = nearest.kind() + " "
                + TideWording.clock(TideWording.londonMinutesOfDay(nearest.time()))
                + " · " + TideWording.offsetPhrase(nearest.offsetMinutes(), solarWord);
        return new NearestFacts(nearest.offsetMinutes(), nearest.kind(), onTheLight, phrase);
    }

    /**
     * Map tab tide-fit block: level, direction and height at the light, the shortfall arrow
     * and the formatted fit phrase — the display facts the chip, callout and sheet need.
     * Never a second definition of "good": d.tideGood() (aligned, or a top-quarter water level,
     * as TideFactDeriver already derived it) is the one input the shortfall and the fit phrase
     * are built from.
     *
     * @param loc           the location
     * @param d             the derivation
     * @param solarTime     the UTC time of the solar event
     * @param snapshot      the build's tide snapshot, or {@code null} to query
     * @param nearestPhrase the nearest-extreme phrase, or null
     * @return the display facts
     */
    private FitDisplay fitDisplay(LocationEntity loc, TideDerivation d, LocalDateTime solarTime,
            TideExtremeSnapshot snapshot, String nearestPhrase) {
        CurveFacts curve = curveFacts(loc.getId(), solarTime, snapshot);
        String shortfall = tideShortfall(d.tideGood(), d.tideState(), loc.getTideType());
        if (curve == null) {
            return new FitDisplay(null, null, null, shortfall, null);
        }
        String direction = curve.direction().name();
        String height = TideWording.metres(curve.heightMetres());
        String fitPhrase = TideWording.tideFitPhrase(
                d.tideGood(), loc.getTideType(), d.tideState().name(), direction,
                nearestPhrase, solarTime);
        return new FitDisplay(curve.level(), direction, height, shortfall, fitPhrase);
    }

    /**
     * The day's tide-shape curve facts at a solar event: the water level and direction at the
     * light (on the same 0–1 normalisation {@code BriefingWindowTide.windowLevel} uses), the
     * interpolated height, and the day's own high water — or null when no extremes are stored in
     * the window, or none of them fall close enough to the light to draw a shape from.
     *
     * <p>Fetches independently of {@link TideFactDeriver#derive}, through the identical
     * repository method and an identical ±{@value #CURVE_QUERY_WINDOW_DAYS}-day window to {@code
     * TideService}'s own extremes fetch for the same location and event — no new query shape, and
     * since both fetches run against the same location and instant they see the same rows in the
     * common case. Kept as a second fetch rather than threading the raw extremes through {@code
     * TideDerivation} because that type is shared with the scoring path, which has no use for a
     * display curve.
     *
     * <p><b>Two empty checks, not one.</b> {@link TideCurveCalculator#seriesAround} narrows the
     * fetched rows to a one-day-either-side window of the event's own local date, which can drop
     * every row the ±{@value #CURVE_QUERY_WINDOW_DAYS}-day fetch found (a location's last stored
     * extreme sitting right at the ingestion horizon, briefed two days past it). An empty {@code
     * series} is not survivable: {@link TideCurveCalculator#heightAt} demands a non-empty,
     * bracket-widened series and indexes into it unconditionally, so skipping this second check
     * would throw {@code IndexOutOfBoundsException} out of the whole briefing build rather than
     * degrade this one slot's display facts to null.
     *
     * @param locationId the location primary key
     * @param solarTime  UTC time of the solar event
     * @param snapshot   the build's tide snapshot, or {@code null} to query
     * @return the curve facts, or null when no extremes were found close enough to draw from
     */
    CurveFacts curveFacts(Long locationId, LocalDateTime solarTime,
            TideExtremeSnapshot snapshot) {
        LocalDateTime from = solarTime.minusDays(CURVE_QUERY_WINDOW_DAYS);
        LocalDateTime to = solarTime.plusDays(CURVE_QUERY_WINDOW_DAYS);
        List<TideExtremeEntity> extremes = snapshot == null
                ? tideExtremeRepository.findByLocationIdAndEventTimeBetweenOrderByEventTimeAsc(
                        locationId, from, to)
                : snapshot.between(tideExtremeRepository, locationId, from, to);
        if (extremes.isEmpty()) {
            return null;
        }
        LocalDate localDate = TideCurveCalculator.localDate(solarTime);
        List<TideCurveCalculator.Point> series =
                TideCurveCalculator.seriesAround(extremes, localDate);
        if (series.isEmpty()) {
            return null;
        }
        TideCurveCalculator.Shape shape = TideCurveCalculator.shape(series);
        int eventMinutes = TideCurveCalculator.clockMinutesFrom(solarTime, localDate);
        double heightMetres = TideCurveCalculator.heightAt(series, eventMinutes);
        return new CurveFacts(shape.levelOf(heightMetres),
                TideCurveCalculator.directionAt(series, eventMinutes), heightMetres);
    }

    /**
     * Whether the location wants more water than it is getting, less, or neither can be said.
     *
     * <p>{@code "HIGHER"} when every wanted state ranks above the served state (LOW &lt; MID &lt;
     * HIGH), {@code "LOWER"} when every wanted state ranks below it, and null on a good slot
     * or when the wanted set straddles the state — a {@code {HIGH, LOW}} location reading MID
     * wants both more and less water, so no single arrow applies and the chip draws the plain
     * miss wave rather than guess (CLAUDE.md's tide-window rule: the server owns this formula,
     * never re-derived on the client from state and set).
     *
     * @param good      whether the water is good here
     * @param tideState the state at the event, or null for inland
     * @param wanted    the location's acceptable tide states
     * @return {@code "HIGHER"}, {@code "LOWER"}, or null
     */
    static String tideShortfall(boolean good, TideState tideState, Set<TideType> wanted) {
        if (good || tideState == null || wanted == null || wanted.isEmpty()) {
            return null;
        }
        int stateRank = tideRank(tideState.name());
        boolean allWantedHigher = wanted.stream().allMatch(w -> tideRank(w.name()) > stateRank);
        boolean allWantedLower = wanted.stream().allMatch(w -> tideRank(w.name()) < stateRank);
        if (allWantedHigher) {
            return "HIGHER";
        }
        if (allWantedLower) {
            return "LOWER";
        }
        return null;
    }

    /** {@code LOW = 0}, {@code MID = 1}, {@code HIGH = 2} — the water-level ordering. */
    private static int tideRank(String state) {
        return switch (state) {
            case "LOW" -> 0;
            case "HIGH" -> 2;
            default -> 1;
        };
    }

    /**
     * The extreme of EITHER kind sitting closest to a solar event.
     *
     * <p>Ties break toward the earlier water, not toward a type — the same rule
     * {@code TideSolarAlignment.nearestSolar} uses, so two surfaces asking "which water is nearest"
     * cannot disagree on a tie.
     *
     * @param highTime  the nearest HIGH extreme to the event (within the ±12h search window
     *                  {@link TideService#buildTideData} already applied), or null if none found
     * @param lowTime   the nearest LOW extreme to the event, or null if none found
     * @param eventTime the solar event, UTC
     * @return the nearer of the two, or null when neither a high nor a low extreme was found
     */
    static NearestTide nearestTideEitherKind(LocalDateTime highTime, LocalDateTime lowTime,
            LocalDateTime eventTime) {
        NearestTide high = highTime == null ? null
                : new NearestTide("HW",
                        (int) ChronoUnit.MINUTES.between(eventTime, highTime), highTime);
        NearestTide low = lowTime == null ? null
                : new NearestTide("LW",
                        (int) ChronoUnit.MINUTES.between(eventTime, lowTime), lowTime);
        if (high == null) {
            return low;
        }
        if (low == null) {
            return high;
        }
        long highAbs = Math.abs(high.offsetMinutes());
        long lowAbs = Math.abs(low.offsetMinutes());
        if (highAbs != lowAbs) {
            return highAbs < lowAbs ? high : low;
        }
        return high.time().isBefore(low.time()) ? high : low;
    }
}
