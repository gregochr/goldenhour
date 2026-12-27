package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.InversionClearance;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.InversionRegime;
import com.gregochr.goldenhour.model.InversionV2Result;
import com.gregochr.goldenhour.service.InversionLayerFinder.Layer;

import java.util.ArrayList;
import java.util.List;

/**
 * Computes the v2 cloud inversion score (0-10) from a valley-floor profile (inversion-v2-plan Phase 1b).
 *
 * <p>The old {@link InversionScoreCalculator} compares the 925 hPa temperature with the viewpoint cell's own
 * 2 m temperature, which on a fell top is the fell, not the valley the cloud sits in. This calculator walks
 * the temperature profile UP from the valley floor and asks where the warm layer starts and ends and whether
 * the viewpoint stands above it. It is pure: the inputs are the profile slice carried on
 * {@link AtmosphericData#inversionV2()}, the viewpoint cell's own cloud and visibility, and the viewpoint
 * height.
 *
 * <p><b>The walk.</b> Per hour: start at (h0, T0), the valley floor height and the valley cell's 2 m
 * temperature, then take the pressure levels whose geopotential height is at least
 * {@value #MIN_LEVEL_ABOVE_FLOOR_M} m above h0 (the summit trap: below that a level is under the ground),
 * skipping any level with a null reading. The profile is kept if at least one level is valid. Every maximal
 * strictly increasing run along the points is a candidate layer (equal adjacent temperatures are not a rise).
 * Strength is the top's temperature minus the base's, rounded to 0.1 degC; a run weaker than
 * {@value #MIN_LAYER_STRENGTH_C} degC is discarded, and the hour's layer is its strongest remaining run (a
 * tie keeps the lower one), so a small surface blip cannot mask a deeper layer above it.
 * <ul>
 *   <li><b>Surface-based:</b> the run starts at the valley floor and its top is the FIRST valid level (a
 *       shallow radiation-fog layer). Base is h0.</li>
 *   <li><b>Elevated:</b> anything else. A run that starts at the floor and goes on past the first level has
 *       base = the first valid level; any other run has base at its own start.</li>
 * </ul>
 * Known discontinuity, deliberately conservative for the first winter: a viewpoint between h0 + 100 m and
 * the first level can flip between edge (surface-based) and inside (elevated, base = the first level) on a
 * small change at the 950 hPa level.
 *
 * <p><b>Hours examined</b> are anchored to the event SLOT: for a sunrise the slot and the four hours before
 * it, for a sunset the slot and the two hours after it. The hour with the strongest layer supplies the
 * layer; a tie goes to the hour nearest the slot. Surface terms and fog evidence come from the valley cell at
 * the event slot or its window as stated below, whichever hour supplied the layer.
 *
 * <p><b>Clearance</b> (E is the viewpoint height):
 * <ul>
 *   <li>Elevated: E below the base is inside (cap {@value InversionScoreCalculator#VETOED_CEILING}); E from
 *       the base up to the next level above it is the edge (cap
 *       {@value InversionScoreCalculator#MARGINAL_CEILING}); E at or above that level is clear.</li>
 *   <li>Surface-based: needs fog evidence in the same window (valley visibility under
 *       {@value #FOG_VISIBILITY_METRES} m at any hour, or a gap of at most {@value #FOG_GAP_CELSIUS} degC with
 *       wind of at most {@value #FOG_CALM_WIND_MS} m/s in the SAME hour). With it, E at least
 *       {@value #SURFACE_EDGE_MIN_ABOVE_FLOOR_M} m above h0 is the edge (cap 8), else cap 6. Without it,
 *       cap 6.</li>
 *   <li>Viewpoint in cloud: the viewpoint's own cell at the event slot with low cloud of at least
 *       {@value #VIEWPOINT_CLOUD_PERCENT} percent AND visibility under {@value #FOG_VISIBILITY_METRES} m caps
 *       at 6.</li>
 * </ul>
 *
 * <p><b>Surface terms</b> come from the valley cell at the event slot: moisture
 * ({@link MoistureScoring#gapScore}, called and not changed), wind 0-3 (the old steps), and sea evidence 0-2
 * (2 for valley low cloud of at least {@value #SEA_LOW_CLOUD_PERCENT} percent at the event or event-window
 * visibility under {@value #DENSE_FOG_VISIBILITY_METRES} m; 1 for event-window visibility under
 * {@value #FOG_VISIBILITY_METRES} m; else 0). A layer of at least
 * {@value InversionScoreCalculator#STRONG_REVERSAL_CELSIUS} degC allows 10, a weaker one caps at 8, no layer
 * caps at 6.
 *
 * <p>Every term and cap is a whole number and the score is a {@code Math.min} of them, so the score is whole
 * and the prompt's rounding and a reader's raw {@code >= 9} cannot disagree.
 *
 * <p><b>Consequence for the roster.</b> An elevated "clear" needs E at or above the level above the base,
 * which is never below about 640 m, so no site below 600 m can exceed 8 here; the STRONG band comes only from
 * summits. That is intended: a low site cannot see a deep sea.
 *
 * <p><b>The clear night</b> (Phase 2, sunrise only; a sunset and a profile with no night side have none). A
 * clear night is what lets valley air cool and a sea form; a cloudy one holds it back. Per night hour
 * ({@link InversionProfile#nightHours()}, 21:00 local the evening before to 05:00 local) the measure is
 * max(mid cloud, {@value #NIGHT_HIGH_WEIGHT} of high cloud, lid), where the lid is that hour's valley low
 * cloud when its valley visibility is at least {@value #FOG_VISIBILITY_METRES} m, else 0: a low deck over
 * good visibility stops the cooling, while low cloud with poor visibility is the fog or sea itself. Only
 * hours with both mid and high cloud count, and the mean is of the unrounded values. Fewer than
 * {@value #NIGHT_MIN_HOURS} counted hours, or none before local midnight (a half night), is "no night data"
 * and changes nothing. A night only ever lowers the score, by regime:
 * <ul>
 *   <li>Surface-based: the full measure, at least {@value #NIGHT_OVERCAST_PERCENT} caps at 6, at least
 *       {@value #NIGHT_PARTLY_PERCENT} caps at 8.</li>
 *   <li>Elevated: only the night's mean MID cloud, at least {@value #NIGHT_MID_ELEVATED_PERCENT} caps at 8
 *       (an elevated sea survives cirrus, frontal altostratus is what threatens it).</li>
 *   <li>No layer: nothing, it is already capped at 6.</li>
 * </ul>
 * A night cap enters {@code caps} only when it binds.
 *
 * <p><b>Wind at summit height</b> (Phase 3, an elevated layer only). A surface-based layer is already covered
 * by the 10 m valley wind term (a low-level jet over a surface inversion is the classic fog set-up) and no
 * layer is already capped at 6. For an elevated layer the wind is read at the EVENT SLOT hour, as the larger of
 * the wind at the level at the layer's base and at the next valid level above it: the churn that erodes a sea
 * is at the cloud top, in the layer's lower part, and wind above a strong inversion does not mix down. The
 * layer may have been chosen from another hour of the window, so the chosen layer's base HEIGHT is matched to
 * the nearest valid level of the slot hour's profile (a tie goes to the higher level). A level is valid when
 * its height is at least {@value #MIN_LEVEL_ABOVE_FLOOR_M} m above h0, the walk's own filter; a level with no
 * wind is skipped, and with no wind at either level there is no wind cap. A wind of at least
 * {@value #SUMMIT_WIND_MARGINAL_MS} m/s caps at 8 and one of at least {@value #SUMMIT_WIND_VETO_MS} m/s caps
 * at 6. Like the night cap it enters {@code caps} (as {@code summit-wind}) only when it binds.
 *
 * <p><b>Option B</b> reads a clear, calm, moist night: night measure under {@value #NIGHT_PARTLY_PERCENT},
 * valley wind of at most {@value #WIND_LIGHT_MS} m/s in at least half the night hours that have a wind
 * reading, and a valley gap of at most {@value #FOG_GAP_CELSIUS} degC in at least one night hour. Its only
 * effect is to count as fog evidence for a surface-based layer: an unconfirmed viewpoint at least
 * {@value #SURFACE_EDGE_MIN_ABOVE_FLOOR_M} m above h0 becomes an edge (cap 8, recorded as
 * {@code night-fog(8)}). It never touches the sea term and never lifts another cap.
 *
 * <p><b>Known fragile thresholds</b> (priors from four mornings, not tuned): the {@value #FOG_VISIBILITY_METRES}
 * m visibility test (Thirlmere's 4,960 m sits 40 m under the line); the 975 hPa level
 * height against a 451 m viewpoint such as Cat Bells (the level sat at 432-471 m, so whether the level is
 * under or over the viewpoint flips with the model run); and Blencathra at 868 m against the 925 hPa level
 * at 861-910 m (inside the edge band one run and clear the next).
 */
public final class InversionScoreCalculatorV2 {

    /** A level must sit at least this far above the valley floor to count (the summit trap). */
    static final double MIN_LEVEL_ABOVE_FLOOR_M = 50.0;

    /** A rising run weaker than this (rounded to 0.1 degC) is noise, not a warm layer. */
    static final double MIN_LAYER_STRENGTH_C = 0.3;

    /** Visibility in metres under which valley fog is taken as present. */
    static final double FOG_VISIBILITY_METRES = 5000.0;

    /** Visibility in metres under which valley fog is taken as dense, the strongest sea evidence. */
    static final double DENSE_FOG_VISIBILITY_METRES = 1000.0;

    /** Valley low cloud percentage at the event slot that counts as a sea in place. */
    static final int SEA_LOW_CLOUD_PERCENT = 50;

    /** Temperature-dew point gap in degC at or under which a calm valley hour counts as fog evidence. */
    static final double FOG_GAP_CELSIUS = 1.0;

    /** Wind speed in m/s at or under which a saturated valley hour counts as fog evidence. */
    static final double FOG_CALM_WIND_MS = 2.0;

    /** A surface-based layer lets the viewpoint stand at its edge only this far above the floor. */
    static final double SURFACE_EDGE_MIN_ABOVE_FLOOR_M = 100.0;

    /** Viewpoint-cell low cloud percentage at or over which, with poor visibility, the viewpoint is in cloud. */
    static final int VIEWPOINT_CLOUD_PERCENT = 80;

    /** Wind speed in m/s at or under which the stability term scores 3. */
    static final double WIND_STILL_MS = 1.5;

    /** Wind speed in m/s at or under which the stability term scores 2. */
    static final double WIND_LIGHT_MS = 3.0;

    /** Wind speed in m/s at or under which the stability term scores 1. */
    static final double WIND_BREEZE_MS = 5.0;

    /** Night measure at or over which a surface-based layer is capped at 6. */
    static final double NIGHT_OVERCAST_PERCENT = 70.0;

    /** Night measure at or over which a surface-based layer is capped at 8; under it Option B may apply. */
    static final double NIGHT_PARTLY_PERCENT = 40.0;

    /** Mean night MID cloud at or over which an elevated layer is capped at 8. */
    static final double NIGHT_MID_ELEVATED_PERCENT = 70.0;

    /** Weight of high cloud (thin cirrus) in the night measure. */
    static final double NIGHT_HIGH_WEIGHT = 0.5;

    /** Fewest counted night hours (mid and high both present) that make "night data". */
    static final int NIGHT_MIN_HOURS = 6;

    /**
     * Wind in m/s across the top of an elevated layer at or over which the score is capped at 8. A prior, not a
     * tuned figure: the confirmed Helvellyn morning (15 Jan 2025) had 10 to 12 m/s at 925 hPa from 05:00 to
     * 08:00 and the sea held; we have no observed case of wind destroying one.
     */
    static final double SUMMIT_WIND_MARGINAL_MS = 12.0;

    /** Wind in m/s across the top of an elevated layer at or over which the score is capped at 6 (a prior). */
    static final double SUMMIT_WIND_VETO_MS = 18.0;

    /** Top of the score range, allowed only by a layer of at least the strong threshold. */
    static final double MAX_SCORE = 10.0;

    /** Sea evidence points for dense fog or an established low cloud deck. */
    static final double SEA_FULL = 2.0;

    /** Sea evidence points for fog in the valley. */
    static final double SEA_PARTIAL = 1.0;

    /** Wind points at the stillest step. */
    static final double WIND_FULL = 3.0;

    /** Wind points at the light step. */
    static final double WIND_LIGHT = 2.0;

    /** Wind points at the breezy step. */
    static final double WIND_BREEZY = 1.0;


    private InversionScoreCalculatorV2() {
    }

    /**
     * Where the viewpoint stands, and whether Option B is what made it an edge.
     */
    private record Standing(InversionClearance clearance, boolean byNightFog) {
    }

    /**
     * The viewpoint in its profile: the slice, the valley floor and the viewpoint height.
     */
    private record Site(InversionProfile profile, int valleyFloorMetres, int elevationMetres) {
    }

    /**
     * What the cap steps settled: the capped score and the facts the result reports about how it got there.
     */
    private record Scored(double score, Standing standing, boolean nightCapBound, InversionSummitWind summitWind,
            boolean windCapBound) {
    }

    /**
     * Scores the slot from the profile carried on {@code data}.
     *
     * @param data            the slot's atmospheric data, carrying the v2 profile and the viewpoint cell's
     *                        cloud and visibility
     * @param elevationMetres the viewpoint elevation E in metres
     * @return the result with {@code v2Raw} set, or null when there is no usable profile or the event slot
     *         lacks the valley readings the surface terms need
     */
    public static InversionV2Result calculate(AtmosphericData data, Integer elevationMetres) {
        InversionProfile profile = profileOf(data, elevationMetres);
        if (profile == null) {
            return null;
        }
        InversionProfile.Hour slot = profile.slotHour();
        if (!slotReadable(data, slot)) {
            return null;
        }
        Site site = new Site(profile, profile.valleyFloorMetres(), elevationMetres);
        InversionLayerFinder.Scan scan = InversionLayerFinder.scan(profile, site.valleyFloorMetres());
        if (!scan.usable()) {
            return null;
        }
        Layer best = scan.best();
        InversionNightReading night = InversionNightReading.of(profile);
        boolean optionB = night != null && night.percent() < NIGHT_PARTLY_PERCENT
                && InversionNightReading.calm(profile) && InversionNightReading.moist(profile);
        List<String> caps = new ArrayList<>();
        Scored scored = capScore(data, slot, site, best, night, optionB, caps);
        return result(site, best, night, optionB, caps, scored);
    }

    /** The profile slice to score, or null when the data, the elevation or the profile is missing. */
    private static InversionProfile profileOf(AtmosphericData data, Integer elevationMetres) {
        if (data == null || elevationMetres == null || data.inversionV2() == null
                || data.inversionV2().profile() == null) {
            return null;
        }
        return data.inversionV2().profile();
    }

    /** Whether the event slot carries the valley readings the surface terms need. */
    private static boolean slotReadable(AtmosphericData data, InversionProfile.Hour slot) {
        return slot != null && data.targetType() != null && slot.temperatureCelsius() != null
                && slot.dewPointCelsius() != null && slot.windSpeedMs() != null;
    }

    /** The surface terms before any cap: moisture, wind and sea evidence from the valley at the event slot. */
    private static double surfaceScore(InversionProfile.Hour slot, InversionProfile profile) {
        double moisture = MoistureScoring.gapScore(slot.temperatureCelsius() - slot.dewPointCelsius());
        double wind = windScore(slot.windSpeedMs());
        Double minVisibility = minVisibility(profile);
        double sea = seaScore(slot, minVisibility);
        return moisture + wind + sea;
    }

    /**
     * Applies every cap in order (layer and clearance, in-cloud, night, summit wind, then the score ceiling),
     * recording each one that applies in {@code caps}.
     */
    private static Scored capScore(AtmosphericData data, InversionProfile.Hour slot, Site site, Layer best,
            InversionNightReading night, boolean optionB, List<String> caps) {
        double score = surfaceScore(slot, site.profile());
        Standing standing = standingFor(best, site, optionB);
        score = applyLayerCaps(score, best, standing, caps);
        if (viewpointInCloud(data)) {
            score = applyCap(score, InversionScoreCalculator.VETOED_CEILING, "in-cloud", caps);
        }
        double afterNight = applyNightStep(score, best, night, caps);
        InversionSummitWind summitWind = summitWindFor(best, slot, site);
        double afterWind = summitWind == null
                ? afterNight
                : applyWindCap(afterNight, summitWind.metresPerSecond(), caps);
        return new Scored(Math.min(afterWind, MAX_SCORE), standing, afterNight < score, summitWind,
                afterWind < afterNight);
    }

    /** Where the viewpoint stands against the layer; no layer is its own standing. */
    private static Standing standingFor(Layer best, Site site, boolean optionB) {
        if (best == null) {
            return new Standing(InversionClearance.NO_LAYER, false);
        }
        return clearanceFor(best, site.elevationMetres(), site.valleyFloorMetres(), site.profile(), optionB);
    }

    /** The clearance cap, then the weak-layer cap; with no layer the only cap is {@code none}. */
    private static double applyLayerCaps(double score, Layer best, Standing standing, List<String> caps) {
        if (best == null) {
            return applyCap(score, InversionScoreCalculator.VETOED_CEILING, "none", caps);
        }
        double capped = applyClearanceCap(score, standing.clearance(), standing.byNightFog(), caps);
        if (best.strength() < InversionScoreCalculator.STRONG_REVERSAL_CELSIUS) {
            capped = applyCap(capped, InversionScoreCalculator.MARGINAL_CEILING, "weak", caps);
        }
        return capped;
    }

    /** The night cap, which needs both a layer and a night reading. */
    private static double applyNightStep(double score, Layer best, InversionNightReading night,
            List<String> caps) {
        if (best == null || night == null) {
            return score;
        }
        return applyNightCap(score, best.regime(), night, caps);
    }

    /** The wind at the top of an elevated layer, or null for any other regime or when no level has wind. */
    private static InversionSummitWind summitWindFor(Layer best, InversionProfile.Hour slot, Site site) {
        if (best == null || best.regime() != InversionRegime.ELEVATED) {
            return null;
        }
        return InversionSummitWind.at(slot, best.base().height(), site.valleyFloorMetres());
    }

    private static InversionV2Result result(Site site, Layer best, InversionNightReading night, boolean optionB,
            List<String> caps, Scored scored) {
        InversionSummitWind summitWind = scored.summitWind();
        return new InversionV2Result(site.profile(), null, scored.score(), null,
                best == null ? InversionRegime.NONE : best.regime(),
                best == null ? null : best.base().height(),
                best == null ? null : best.top().height(),
                best == null ? null : best.strength(),
                site.valleyFloorMetres(), site.elevationMetres(), scored.standing().clearance(),
                caps.isEmpty() ? "-" : String.join(",", caps), false,
                night == null ? null : night.percent(), night == null ? null : night.midPercent(), optionB,
                scored.nightCapBound(), scored.standing().byNightFog(),
                summitWind == null ? null : summitWind.metresPerSecond(),
                summitWind == null ? null : summitWind.levelHpa(), scored.windCapBound());
    }

    /** The summit-wind cap: 8 from the marginal wind, 6 from the veto wind, recorded only when it binds. */
    private static double applyWindCap(double score, double windMs, List<String> caps) {
        if (windMs >= SUMMIT_WIND_VETO_MS) {
            return applyBindingCap(score, InversionScoreCalculator.VETOED_CEILING, "summit-wind", caps);
        }
        if (windMs >= SUMMIT_WIND_MARGINAL_MS) {
            return applyBindingCap(score, InversionScoreCalculator.MARGINAL_CEILING, "summit-wind", caps);
        }
        return score;
    }

    /**
     * Applies the night cap for the layer's regime, recording it only when it lowers the score.
     */
    private static double applyNightCap(double score, InversionRegime regime, InversionNightReading night,
            List<String> caps) {
        if (regime == InversionRegime.SURFACE_BASED) {
            if (night.percent() >= NIGHT_OVERCAST_PERCENT) {
                return applyBindingCap(score, InversionScoreCalculator.VETOED_CEILING, "overcast-night", caps);
            }
            if (night.percent() >= NIGHT_PARTLY_PERCENT) {
                return applyBindingCap(score, InversionScoreCalculator.MARGINAL_CEILING, "cloudy-night", caps);
            }
        } else if (regime == InversionRegime.ELEVATED && night.midPercent() >= NIGHT_MID_ELEVATED_PERCENT) {
            return applyBindingCap(score, InversionScoreCalculator.MARGINAL_CEILING, "night-mid", caps);
        }
        return score;
    }

    /** A cap that enters {@code caps} only when it changes the value. */
    private static double applyBindingCap(double score, double cap, String name, List<String> caps) {
        if (score <= cap) {
            return score;
        }
        return applyCap(score, cap, name, caps);
    }

    private static Standing clearanceFor(Layer layer, int elevation, int h0, InversionProfile profile,
            boolean optionB) {
        boolean aboveEdge = elevation >= h0 + SURFACE_EDGE_MIN_ABOVE_FLOOR_M;
        if (layer.regime() == InversionRegime.SURFACE_BASED) {
            if (!fogEvidence(profile)) {
                // Option B: a clear, calm, moist night stands in for the fog evidence.
                return optionB && aboveEdge
                        ? new Standing(InversionClearance.EDGE, true)
                        : new Standing(InversionClearance.UNCONFIRMED, false);
            }
            return new Standing(aboveEdge ? InversionClearance.EDGE : InversionClearance.INSIDE, false);
        }
        if (elevation < layer.base().height()) {
            return new Standing(InversionClearance.INSIDE, false);
        }
        if (layer.nextLevelHeight() != null && elevation >= layer.nextLevelHeight()) {
            return new Standing(InversionClearance.CLEAR, false);
        }
        return new Standing(InversionClearance.EDGE, false);
    }

    private static double applyClearanceCap(double score, InversionClearance clearance, boolean byNightFog,
            List<String> caps) {
        return switch (clearance) {
            case INSIDE -> applyCap(score, InversionScoreCalculator.VETOED_CEILING, "inside", caps);
            case UNCONFIRMED -> applyCap(score, InversionScoreCalculator.VETOED_CEILING, "unconfirmed", caps);
            case EDGE -> applyCap(score, InversionScoreCalculator.MARGINAL_CEILING,
                    byNightFog ? "night-fog" : "edge", caps);
            default -> score;
        };
    }

    private static double applyCap(double score, double cap, String name, List<String> caps) {
        caps.add(name + "(" + (int) cap + ")");
        return Math.min(score, cap);
    }

    /** Valley fog in the window: poor visibility at any hour, or a saturated calm valley in one hour. */
    private static boolean fogEvidence(InversionProfile profile) {
        Double min = minVisibility(profile);
        if (min != null && min < FOG_VISIBILITY_METRES) {
            return true;
        }
        return profile.hours().stream().anyMatch(h -> h.temperatureCelsius() != null
                && h.dewPointCelsius() != null && h.windSpeedMs() != null
                && h.temperatureCelsius() - h.dewPointCelsius() <= FOG_GAP_CELSIUS
                && h.windSpeedMs() <= FOG_CALM_WIND_MS);
    }

    private static Double minVisibility(InversionProfile profile) {
        return profile.hours().stream()
                .map(InversionProfile.Hour::visibilityMetres)
                .filter(v -> v != null)
                .min(Double::compare)
                .orElse(null);
    }

    private static double seaScore(InversionProfile.Hour slot, Double minVisibility) {
        boolean lowCloud = slot.lowCloudPercent() != null && slot.lowCloudPercent() >= SEA_LOW_CLOUD_PERCENT;
        if (lowCloud || (minVisibility != null && minVisibility < DENSE_FOG_VISIBILITY_METRES)) {
            return SEA_FULL;
        }
        if (minVisibility != null && minVisibility < FOG_VISIBILITY_METRES) {
            return SEA_PARTIAL;
        }
        return 0.0;
    }

    private static double windScore(double windSpeed) {
        if (windSpeed <= WIND_STILL_MS) {
            return WIND_FULL;
        }
        if (windSpeed <= WIND_LIGHT_MS) {
            return WIND_LIGHT;
        }
        if (windSpeed <= WIND_BREEZE_MS) {
            return WIND_BREEZY;
        }
        return 0.0;
    }

    private static boolean viewpointInCloud(AtmosphericData data) {
        return data.cloud() != null && data.weather() != null
                && data.cloud().lowCloudPercent() >= VIEWPOINT_CLOUD_PERCENT
                && data.weather().visibilityMetres() < FOG_VISIBILITY_METRES;
    }
}
