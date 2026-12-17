package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.DispositionCategory;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.repository.LocationPoint;
import com.gregochr.goldenhour.service.evaluation.RatingValidator;
import com.gregochr.goldenhour.util.GeoUtils;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Marks a served sky slot that is rated far above every nearby place that sees the same sky
 * (docs/engineering/neighbour-guard-plan.md §2). A lone high star among several low neighbours is far
 * more likely to be model noise than a real local difference, and the harm is when a surface NAMES
 * that place as the best; the guard only marks it, and the slot keeps its star.
 *
 * <p>A slot is an <b>outlier</b> when all of these hold:
 * <ol>
 *   <li>It is a <b>candidate</b>: not canopy, in a region, in a SUNRISE or SUNSET summary, with a
 *       location id, a known point and a {@code skyRating} of at least {@code min-rating}.</li>
 *   <li><b>No supporter.</b> No other sky slot in the same window (same date and target type, across
 *       every region) within {@code radius-km} is rated within {@code margin - 1} stars below the
 *       candidate, or at or above it. A nearby place that agrees clears the slot at ANY height.</li>
 *   <li><b>Enough witnesses.</b> At least {@code min-neighbours} of the nearby sky slots are at a
 *       similar height: both without an elevation, or both with one and no more than
 *       {@code max-elevation-gap-m} apart. A place with an elevation is judged only against others
 *       with one, so a fell top is never outvoted by places whose height is unknown.</li>
 * </ol>
 *
 * <p>It reads {@code skyRating}, never the served {@code claudeRating}, which averages in each
 * coastal place's own tide score. A slot with no location id, no point or no {@code skyRating} is
 * neither a candidate nor a neighbour (fail open), and neither is a {@code skyRating} outside Claude's
 * 1 to 5 scale (a bad row, read as absent). Pure: no clock, no I/O, no logging.
 *
 * <p>A second rule, the <b>carried-forward</b> rule, marks a slot whose rating the latest cycle did
 * not look at again (served disposition {@code SKIPPED_NO_REFRESH_NEEDED}) when another place in the
 * same window within {@code radius-km} was stood down by that cycle for low cloud
 * ({@code SKIPPED_TRIAGED} on rule 1). It has no height condition and needs only that one witness;
 * the stood-down places are handed in separately, taken before the honesty filter. See
 * docs/engineering/skipped-slot-drift-plan.md §3. Both rules reuse the one mark, so every consumer
 * follows, and the mark clears when the evening cycle rates the slot afresh.
 *
 * <p>A neighbour rated <em>above</em> the candidate also clears it. The plan's wording ("within
 * {@code margin - 1} of it") is silent on direction, but the guard exists for a rating far ABOVE the
 * places beside it; read literally, a 3-star slot with two 5-star neighbours would be flagged.
 */
public final class NeighbourOutlierGuard {

    /** Kilometres to miles; the radius is converted once so distance stays on {@link GeoUtils}. */
    static final double MILES_PER_KM = 0.621371;

    /** Kilometres in one degree of latitude, rounded down so the bounding box is never too small. */
    private static final double KM_PER_DEGREE_LATITUDE = 110.0;

    /** Floor on the cosine used to widen the longitude box, so a polar latitude cannot divide by zero. */
    private static final double MIN_COSINE = 0.01;

    /**
     * The fixed rating below which a pick is never named after an outlier was skipped. It is the
     * least rating any surface will name as a pick (Ask's {@code MIN_PICK_RATING}) and is
     * deliberately NOT the configurable {@code min-rating}: the client mirrors this constant, and a
     * configurable server floor would let the BEST BET destination and the best-reachable line
     * disagree about the same window.
     */
    public static final int NAMED_FLOOR = 3;

    private NeighbourOutlierGuard() {
    }

    /**
     * One flagged slot: a place in a window.
     *
     * @param locationId the flagged location
     * @param date       the window's date
     * @param targetType the window's event, SUNRISE or SUNSET
     */
    public record Key(long locationId, LocalDate date, TargetType targetType) {
    }

    /**
     * What one pass found.
     *
     * @param flagged          the slots marked as outliers by either rule
     * @param ratedSkySlots    regioned sky slots in SUNRISE or SUNSET windows carrying a Claude rating
     * @param withSkyRating    how many of those also carry a {@code skyRating}
     * @param windows          the windows holding at least one such slot
     * @param flaggedRatings   each flagged slot's sky rating, for the log
     * @param carriedForward   the slots the carried-forward rule marked (a slot may be in both rules' sets)
     */
    public record Result(Set<Key> flagged, int ratedSkySlots, int withSkyRating, int windows,
            Map<Key, Integer> flaggedRatings, Set<Key> carriedForward) {

        /**
         * A result with no carried-forward marks (the first rule only).
         *
         * @param flagged        the slots marked as outliers
         * @param ratedSkySlots  regioned sky slots carrying a Claude rating
         * @param withSkyRating  how many of those also carry a {@code skyRating}
         * @param windows        the windows holding at least one such slot
         * @param flaggedRatings each flagged slot's sky rating, for the log
         */
        public Result(Set<Key> flagged, int ratedSkySlots, int withSkyRating, int windows,
                Map<Key, Integer> flaggedRatings) {
            this(flagged, ratedSkySlots, withSkyRating, windows, flaggedRatings, Set.of());
        }

        /**
         * How many slots the first rule (the lone high star) marked.
         *
         * @return the flagged count outside the carried-forward set
         */
        public int neighbourCount() {
            return (int) flagged.stream().filter(key -> !carriedForward.contains(key)).count();
        }

        /**
         * The share of rated sky slots that carry a sky rating, as a whole percent.
         *
         * @return 0 to 100; 100 when there are no rated sky slots
         */
        public int coveragePercent() {
            return ratedSkySlots == 0 ? 100 : Math.round(100f * withSkyRating / ratedSkySlots);
        }
    }

    /**
     * A low-cloud stand-down: a place the latest cycle stood down for low cloud in a window.
     *
     * @param locationId the stood-down location
     * @param date       the window's date
     * @param targetType the window's event, SUNRISE or SUNSET
     */
    public record StoodDown(long locationId, LocalDate date, TargetType targetType) {
    }

    /** A sky slot that can take part: id, sky rating, point and whether its rating was carried forward. */
    private record Entry(long id, int rating, double lat, double lon, Integer elevation,
            boolean carriedForward) {
    }

    /**
     * The low-cloud stand-downs of a response, to be taken BEFORE the honesty filter (which empties
     * every region with no rated place, exactly the regions that stood down entirely).
     *
     * @param days the stamped, pre-filter days
     * @return each regioned, non-canopy SUNRISE/SUNSET slot with a location id whose latest
     *         disposition is a low-cloud {@code SKIPPED_TRIAGED}
     */
    public static List<StoodDown> lowCloudStandDowns(List<BriefingDay> days) {
        List<StoodDown> stoodDown = new ArrayList<>();
        for (BriefingDay day : days) {
            for (BriefingEventSummary summary : day.eventSummaries()) {
                if (summary.targetType() != TargetType.SUNRISE
                        && summary.targetType() != TargetType.SUNSET) {
                    continue;
                }
                for (BriefingRegion region : summary.regions()) {
                    for (BriefingSlot slot : region.slots()) {
                        if (!slot.canopy() && slot.locationId() != null && isLowCloudStandDown(slot)) {
                            stoodDown.add(new StoodDown(slot.locationId(), day.date(), summary.targetType()));
                        }
                    }
                }
            }
        }
        return stoodDown;
    }

    private static boolean isLowCloudStandDown(BriefingSlot slot) {
        return slot.disposition() != null
                && slot.disposition().category() == DispositionCategory.SKIPPED_TRIAGED
                && slot.disposition().lowCloud();
    }

    /**
     * Applies the rule to every window of a response.
     *
     * @param days   the served days (after the honesty filter, so zero-coverage regions are empty)
     * @param points the enabled locations' points by id
     * @param config the rule's thresholds
     * @return the flagged slots and the counts the log reports
     */
    public static Result flag(List<BriefingDay> days, Map<Long, LocationPoint> points,
            NeighbourGuardProperties config) {
        return flag(days, points, config, List.of());
    }

    /**
     * Applies both rules to every window of a response.
     *
     * @param days      the served days (after the honesty filter, so zero-coverage regions are empty)
     * @param points    the enabled locations' points by id
     * @param config    the rules' thresholds and the carried-forward switch
     * @param stoodDown the low-cloud stand-downs taken before the honesty filter; ignored when the
     *                  carried-forward rule is off
     * @return the flagged slots and the counts the log reports
     */
    public static Result flag(List<BriefingDay> days, Map<Long, LocationPoint> points,
            NeighbourGuardProperties config, List<StoodDown> stoodDown) {
        Map<Key, List<Entry>> standDownsByWindow = standDownEntries(stoodDown, points);
        Set<Key> carried = new HashSet<>();
        Set<Key> flagged = new HashSet<>();
        Map<Key, Integer> ratings = new HashMap<>();
        int rated = 0;
        int withSky = 0;
        int windows = 0;
        for (BriefingDay day : days) {
            for (BriefingEventSummary summary : day.eventSummaries()) {
                if (summary.targetType() != TargetType.SUNRISE
                        && summary.targetType() != TargetType.SUNSET) {
                    continue;
                }
                List<Entry> entries = new ArrayList<>();
                boolean any = false;
                for (BriefingRegion region : summary.regions()) {
                    for (BriefingSlot slot : region.slots()) {
                        if (slot.canopy()) {
                            continue;
                        }
                        if (slot.claudeRating() != null) {
                            rated++;
                            any = true;
                            if (RatingValidator.isInRange(slot.skyRating())) {
                                withSky++;
                            }
                        }
                        Entry entry = entryOf(slot, points);
                        if (entry != null) {
                            entries.add(entry);
                        }
                    }
                }
                if (any) {
                    windows++;
                }
                Key window = new Key(0, day.date(), summary.targetType());
                markWindow(entries, standDownsByWindow.getOrDefault(window, List.of()), config, window,
                        flagged, carried, ratings);
            }
        }
        flagged.addAll(carried);
        return new Result(Set.copyOf(flagged), rated, withSky, windows, Map.copyOf(ratings),
                Set.copyOf(carried));
    }

    /** Applies both rules to one window's entries, recording the marks (keyed by the window's date and type). */
    private static void markWindow(List<Entry> entries, List<Entry> standDowns,
            NeighbourGuardProperties config, Key window, Set<Key> flagged, Set<Key> carried,
            Map<Key, Integer> ratings) {
        double radiusMiles = config.getRadiusKm() * MILES_PER_KM;
        for (Entry outlier : outliersIn(entries, config, radiusMiles)) {
            Key key = new Key(outlier.id(), window.date(), window.targetType());
            flagged.add(key);
            ratings.put(key, outlier.rating());
        }
        for (Entry held : carriedForwardIn(entries, standDowns, config)) {
            Key key = new Key(held.id(), window.date(), window.targetType());
            carried.add(key);
            ratings.put(key, held.rating());
        }
    }

    /** The stood-down places with a known point, grouped by window (keyed with a zero location id). */
    private static Map<Key, List<Entry>> standDownEntries(List<StoodDown> stoodDown,
            Map<Long, LocationPoint> points) {
        Map<Key, List<Entry>> byWindow = new HashMap<>();
        for (StoodDown down : stoodDown) {
            LocationPoint point = points.get(down.locationId());
            if (point != null) {
                byWindow.computeIfAbsent(new Key(0, down.date(), down.targetType()), k -> new ArrayList<>())
                        .add(new Entry(down.locationId(), 0, point.lat(), point.lon(),
                                point.elevationMetres(), false));
            }
        }
        return byWindow;
    }

    /** Candidates whose rating was carried forward and that have a stood-down place within the radius. */
    private static List<Entry> carriedForwardIn(List<Entry> entries, List<Entry> standDowns,
            NeighbourGuardProperties config) {
        List<Entry> held = new ArrayList<>();
        if (standDowns.isEmpty() || !config.getCarriedForward().isEnabled()) {
            return held;
        }
        double radiusKm = config.getRadiusKm();
        double radiusMiles = radiusKm * MILES_PER_KM;
        double latBox = radiusKm / KM_PER_DEGREE_LATITUDE;
        for (Entry candidate : entries) {
            if (candidate.carriedForward() && candidate.rating() >= config.getMinRating()
                    && standDowns.stream().anyMatch(down -> down.id() != candidate.id()
                            && withinBox(candidate, down, radiusKm, latBox)
                            && GeoUtils.distanceMiles(candidate.lat(), candidate.lon(), down.lat(),
                                    down.lon()) <= radiusMiles)) {
                held.add(candidate);
            }
        }
        return held;
    }

    private static Entry entryOf(BriefingSlot slot, Map<Long, LocationPoint> points) {
        if (slot.locationId() == null || !RatingValidator.isInRange(slot.skyRating())) {
            return null;
        }
        LocationPoint point = points.get(slot.locationId());
        if (point == null) {
            return null;
        }
        boolean carriedForward = slot.disposition() != null
                && slot.disposition().category() == DispositionCategory.SKIPPED_NO_REFRESH_NEEDED;
        return new Entry(slot.locationId(), slot.skyRating(), point.lat(), point.lon(),
                point.elevationMetres(), carriedForward);
    }

    private static List<Entry> outliersIn(List<Entry> entries, NeighbourGuardProperties config,
            double radiusMiles) {
        List<Entry> outliers = new ArrayList<>();
        for (Entry candidate : entries) {
            if (candidate.rating() >= config.getMinRating()
                    && isOutlier(candidate, entries, config, radiusMiles)) {
                outliers.add(candidate);
            }
        }
        return outliers;
    }

    private static boolean isOutlier(Entry candidate, List<Entry> entries,
            NeighbourGuardProperties config, double radiusMiles) {
        double radiusKm = config.getRadiusKm();
        double latBox = radiusKm / KM_PER_DEGREE_LATITUDE;
        int witnesses = 0;
        for (Entry other : entries) {
            if (other.id() == candidate.id() || !withinBox(candidate, other, radiusKm, latBox)
                    || GeoUtils.distanceMiles(candidate.lat(), candidate.lon(), other.lat(), other.lon())
                            > radiusMiles) {
                continue;
            }
            // Supporter: rated at or above the candidate, or fewer than `margin` stars below it.
            // Any height; one is enough to clear the slot.
            if (candidate.rating() - other.rating() < config.getMargin()) {
                return false;
            }
            if (similarHeight(candidate, other, config.getMaxElevationGapM())) {
                witnesses++;
            }
        }
        return witnesses >= config.getMinNeighbours();
    }

    /** The cheap rectangle test; wider than the radius everywhere, so it never rejects a true neighbour. */
    private static boolean withinBox(Entry a, Entry b, double radiusKm, double latBox) {
        if (Math.abs(a.lat() - b.lat()) > latBox) {
            return false;
        }
        double widest = Math.max(Math.abs(a.lat()), Math.abs(b.lat()));
        double cosine = Math.max(Math.cos(Math.toRadians(widest)), MIN_COSINE);
        double lonBox = radiusKm / (KM_PER_DEGREE_LATITUDE * cosine);
        return Math.abs(a.lon() - b.lon()) <= lonBox;
    }

    private static boolean similarHeight(Entry a, Entry b, int maxGapMetres) {
        if (a.elevation() == null || b.elevation() == null) {
            return a.elevation() == null && b.elevation() == null;
        }
        return Math.abs(a.elevation() - b.elevation()) <= maxGapMetres;
    }
}
