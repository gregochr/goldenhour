package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.BlendedCloud;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.Optional;

/**
 * Decides, and records, what the low-cloud blend says about one slot
 * (low-cloud-blend-rescue-plan.md §2). In {@code record} mode only; it changes no reading, so triage
 * and the prompt are what they would have been. Never throws.
 */
@Service
public class LowCloudBlendRecorder {

    private static final Logger LOG = LoggerFactory.getLogger(LowCloudBlendRecorder.class);

    /** The blended cone must be this or less for a rescue. */
    private static final int RESCUE_MAX_CONE = 60;

    private final LowCloudBlendProperties properties;
    private final WeatherTriageEvaluator triageEvaluator;

    /**
     * Constructs the recorder.
     *
     * @param properties      the blend mode
     * @param triageEvaluator supplies triage rule 1's answer on today's figure
     */
    public LowCloudBlendRecorder(LowCloudBlendProperties properties, WeatherTriageEvaluator triageEvaluator) {
        this.properties = properties;
        this.triageEvaluator = triageEvaluator;
    }

    /**
     * Attaches the blend record to the slot's data. A wood, a mode other than {@code record} and a slot
     * with no directional reading are returned unchanged.
     *
     * @param data       the augmented data, as triage will read it
     * @param location   the place
     * @param daysAhead  UK-civil days from today to the event
     * @param sunPoint   observer, solar azimuth and event time
     * @param now        the "now" the cloud approach was read with (places the upwind point)
     * @param cloudCache the cycle's cloud cache, or {@code null} when none was prefetched
     * @return {@code data}, with the record attached when there is one to attach
     */
    public AtmosphericData record(AtmosphericData data, LocationEntity location, int daysAhead,
            ForecastDataAugmentor.SolarPoint sunPoint, LocalDateTime now, CloudPointCache cloudCache) {
        if (!properties.isRecording()) {
            return data;
        }
        try {
            if (location.isWoodlandOnly() || data.directionalCloud() == null) {
                return data;
            }
            Optional<BlendedCloud> blend = cloudCache == null ? Optional.empty()
                    : LowCloudBlendReader.read(cloudCache, query(data, sunPoint, now));
            int met = data.directionalCloud().solarLowCloudPercent();
            return data.withLowCloudBlend(blend
                    .map(b -> new LowCloudBlendRecord(met, b.cone(), b.far(),
                            wouldRescue(data, daysAhead, b)))
                    .orElseGet(() -> new LowCloudBlendRecord(met, null, null, null)));
        } catch (Exception e) {
            LOG.warn("Low-cloud blend not recorded for {}: {}", location.getName(), e.getMessage());
            return data;
        }
    }

    /** Today or tomorrow, rule 1 refuses today's figure, and the blended cone is 60 or less. */
    private boolean wouldRescue(AtmosphericData data, int daysAhead, BlendedCloud blend) {
        return daysAhead >= 0 && daysAhead <= WeatherTriageEvaluator.NEAR_TERM_MAX_DAYS
                && triageEvaluator.refusesLowCloud(data, daysAhead)
                && blend.cone() <= RESCUE_MAX_CONE;
    }

    /** The same query {@code CloudAugmentation} builds for today's approach figures. */
    private static DirectionalCloudFetcher.ApproachQuery query(AtmosphericData data,
            ForecastDataAugmentor.SolarPoint sunPoint, LocalDateTime now) {
        return new DirectionalCloudFetcher.ApproachQuery(sunPoint.lat(), sunPoint.lon(), sunPoint.solarAzimuth(),
                sunPoint.eventTime(), now, data.targetType(), data.weather().windDirectionDegrees(),
                data.weather().windSpeedMs().doubleValue());
    }
}
