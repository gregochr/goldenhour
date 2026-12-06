package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.CoastalMistProperties;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CoastalMistBand;
import com.gregochr.goldenhour.model.CoastalMistResult;
import com.gregochr.goldenhour.model.MistPotential;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.LocalDate;

/**
 * The mist half of {@link ForecastDataAugmentor}: the valley mist score for a {@code mist_prone} site and the
 * coastal sea mist band for a tidal site.
 *
 * <p>A plain class the augmentor constructs from the switch it already holds, so no bean and no constructor
 * injection changes. It logs under {@link ForecastDataAugmentor}'s logger so the mist log lines keep their
 * source.
 */
final class MistAugmentation {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastDataAugmentor.class);

    private final CoastalMistProperties coastalMistProperties;

    /**
     * Creates the mist enrichment over the augmentor's coastal mist switch.
     *
     * @param coastalMistProperties the coastal mist switch ({@code photocast.coastal-mist})
     */
    MistAugmentation(CoastalMistProperties coastalMistProperties) {
        this.coastalMistProperties = coastalMistProperties;
    }

    /**
     * Returns a copy of {@code base} with a valley mist score and band, or {@code base} unchanged when the
     * site is not {@code mist_prone} or {@link ValleyMistCalculator} cannot score for want of inputs.
     *
     * @param base      atmospheric data to augment
     * @param mistProne whether the location is flagged as one where mist forms around the camera
     * @return a new {@link AtmosphericData} with the mist reading populated where applicable
     */
    AtmosphericData withValleyMist(AtmosphericData base, boolean mistProne) {
        if (!mistProne) {
            return base;
        }
        Double score = ValleyMistCalculator.calculate(base);
        if (score == null) {
            return base;
        }
        MistPotential potential = ValleyMistCalculator.classify(base, score);
        LOG.debug("Valley mist score for {}: {}/10 ({})", base.locationName(), score, potential);
        return base.withValleyMist(score, potential);
    }

    /**
     * Bands the event slot for a light sea mist, or returns {@code base} unchanged when the switch is off or
     * {@link CoastalMistCalculator#appliesTo} does not hold. Logs one {@code [COASTAL MIST]} line per slot:
     * INFO when the band is not NONE, DEBUG for NONE.
     *
     * @param base     atmospheric data to augment
     * @param location the location being forecast
     * @param date     the forecast date (for the log line)
     * @return a new {@link AtmosphericData} carrying the coastal mist result, or {@code base} unchanged
     */
    AtmosphericData withCoastalMist(AtmosphericData base, LocationEntity location, LocalDate date) {
        if (!coastalMistProperties.isEnabled() || !CoastalMistCalculator.appliesTo(location)) {
            return base;
        }
        CoastalMistResult result = CoastalMistCalculator.calculate(base);
        if (result.band() == CoastalMistBand.NONE) {
            LOG.debug("[COASTAL MIST] {} {} {} vis={} gap={} low={} band={}", base.locationName(), date,
                    base.targetType(), result.visibilityMetres(), result.gapC(), result.lowCloudPct(),
                    result.band());
        } else {
            LOG.info("[COASTAL MIST] {} {} {} vis={} gap={} low={} band={}", base.locationName(), date,
                    base.targetType(), result.visibilityMetres(), result.gapC(), result.lowCloudPct(),
                    result.band());
        }
        return base.withCoastalMist(result);
    }
}
