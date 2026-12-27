package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.InversionProperties;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.InversionV2Result;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * The cloud inversion half of {@link ForecastDataAugmentor}: decides which of the old and v2 calculators'
 * scores is stored for an elevated water-overlook slot, applies the first-winter raise cap, and writes the one
 * INFO line per scored slot.
 *
 * <p>A plain class the augmentor constructs from the properties it already holds, so no bean and no
 * constructor injection changes. It logs under {@link ForecastDataAugmentor}'s logger so the inversion log
 * lines keep their source.
 */
final class InversionAugmentation {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastDataAugmentor.class);

    private final InversionProperties inversionProperties;

    /**
     * The score a v2 slot stores and the caps note that explains it.
     *
     * @param stored the value written to the inversion score
     * @param caps   the v2 caps note, extended with any cap applied here
     */
    private record StoredScore(double stored, String caps) {
    }

    /**
     * Creates the inversion scoring over the augmentor's v2 switches.
     *
     * @param inversionProperties the v2 inversion switches ({@code photocast.inversion})
     */
    InversionAugmentation(InversionProperties inversionProperties) {
        this.inversionProperties = inversionProperties;
    }

    /**
     * Whether the v2 inversion score is switched on.
     *
     * @return true when v2 drives the stored inversion score for sites that have a valley profile
     */
    boolean v2Enabled() {
        return inversionProperties.getV2().isEnabled();
    }

    /**
     * Returns a copy of {@code base} with a cloud inversion score, or {@code base} unchanged when the location
     * does not meet the elevation and water criteria or neither calculator can score.
     *
     * @param base            atmospheric data to augment
     * @param elevationMetres location elevation in metres, or null
     * @param overlooksWater  whether the location overlooks water
     * @return a new {@link AtmosphericData} with inversion score populated where applicable
     */
    AtmosphericData score(AtmosphericData base, Integer elevationMetres, boolean overlooksWater) {
        if (!eligible(elevationMetres, overlooksWater)) {
            return base;
        }
        warnIfNoVerticalProfile(base);
        Double old = InversionScoreCalculator.calculate(base, elevationMetres);
        InversionV2Result v2 = v2Enabled()
                ? InversionScoreCalculatorV2.calculate(base, elevationMetres) : null;
        if (v2 == null) {
            return withOldScore(base, old);
        }
        StoredScore decided = decideStored(v2, old, elevationMetres);
        InversionV2Result scored = v2.withCaps(decided.caps()).withStorage(old, decided.stored(), true);
        logInversionV2(base, scored);
        return base.withInversionScore(decided.stored()).withInversionV2(scored);
    }

    private static boolean eligible(Integer elevationMetres, boolean overlooksWater) {
        return elevationMetres != null
                && elevationMetres >= InversionScoreCalculator.MIN_ELEVATION_METRES
                && overlooksWater;
    }

    /** Stores the old calculator's score alone (no v2 reading), or leaves {@code base} when it cannot score. */
    private static AtmosphericData withOldScore(AtmosphericData base, Double old) {
        if (old == null) {
            return base;
        }
        LOG.debug("Inversion score for {}: {}/10", base.locationName(), old);
        return base.withInversionScore(old);
    }

    /**
     * Picks the stored value once v2 has scored: with no old score v2 is capped at the vetoed ceiling; with
     * one, a low site (below the raise-cap elevation, switch on) may be raised by at most the cap points.
     */
    private StoredScore decideStored(InversionV2Result v2, Double old, Integer elevationMetres) {
        double stored = v2.v2Raw();
        String caps = v2.caps();
        if (old == null) {
            if (stored > InversionScoreCalculator.VETOED_CEILING) {
                stored = InversionScoreCalculator.VETOED_CEILING;
                caps = appendCap(caps, "no-v1", stored);
            }
        } else if (inversionProperties.getV2().isRaiseCapEnabled()
                && elevationMetres < ForecastDataAugmentor.RAISE_CAP_MAX_ELEVATION_M
                && stored > old + ForecastDataAugmentor.RAISE_CAP_POINTS) {
            stored = old + ForecastDataAugmentor.RAISE_CAP_POINTS;
            caps = appendCap(caps, "raise", stored);
        }
        return new StoredScore(stored, caps);
    }

    private static String appendCap(String caps, String name, double value) {
        String cap = name + "(" + (int) value + ")";
        return "-".equals(caps) ? cap : caps + "," + cap;
    }

    /** The one INFO line per scored slot that lets the old and new scores be compared in the logs. */
    private static void logInversionV2(AtmosphericData base, InversionV2Result r) {
        LOG.info("[INVERSION v2] {} {} {} old={} new={} regime={} base={} top={} strength={} viewpoint={} "
                        + "valley={} caps={} night={} optionB={} wind={}@{}",
                base.locationName(), base.solarEventTime().toLocalDate(), base.targetType(),
                formatScore(r.v1Score()), formatScore(r.stored()), r.regime(),
                formatMetres(r.baseMetres()), formatMetres(r.topMetres()),
                r.strengthCelsius() == null ? "-" : String.format("%.1f", r.strengthCelsius()),
                r.viewpointMetres(), r.valleyFloorMetres(), r.caps(),
                r.nightPercent() == null ? "-" : String.format("%.1f", r.nightPercent()), r.optionB(),
                r.windMs() == null ? "-" : String.format("%.1f", r.windMs()),
                r.windLevelHpa() == null ? "-" : r.windLevelHpa());
    }

    private static String formatScore(Double score) {
        if (score == null) {
            return "-";
        }
        return score == Math.rint(score) ? String.valueOf((int) Math.rint(score)) : String.format("%.1f", score);
    }

    private static String formatMetres(Double metres) {
        return metres == null ? "-" : String.valueOf(Math.round(metres));
    }

    /**
     * Warns when an inversion-eligible location arrives with no pressure-level temperature.
     *
     * <p>Without one the calculator caps the score below the STRONG band, so the inversion hot
     * topic stops firing entirely. That is the right call — STRONG should not be claimed without
     * a measured reversal — but it would otherwise be indistinguishable from a spell of genuinely
     * poor conditions, so it is logged rather than left to be inferred from an empty strip.
     *
     * @param base the atmospheric data about to be scored
     */
    private static void warnIfNoVerticalProfile(AtmosphericData base) {
        if (base.weather() == null
                || base.weather().temperature925hPaCelsius() != null
                || base.weather().temperature850hPaCelsius() != null) {
            return;
        }
        LOG.warn("No pressure-level temperature for inversion-eligible location {} — "
                + "inversion score capped at {} (STRONG needs a measured reversal)",
                base.locationName(), InversionScoreCalculator.MARGINAL_CEILING);
    }
}
