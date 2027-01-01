package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.BlendedCloud;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.LowCloudBlendRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.Optional;

/**
 * Decides what the low-cloud blend says about one slot, records it, and in {@code rescue} mode swaps
 * a rescued slot's sun-side low cloud for the blend's (low-cloud-blend-rescue-plan.md §2 and §3). In
 * {@code record} mode, for every slot not rescued, and for every slot two or three days ahead
 * (low-cloud-blend-all-days-plan.md, step T1), no reading changes. Never throws; a failure never
 * leaves half a swap.
 */
@Service
public class LowCloudBlendStep {

    private static final Logger LOG = LoggerFactory.getLogger(LowCloudBlendStep.class);

    /** The blended cone must be this or less for a rescue. */
    private static final int RESCUE_MAX_CONE = 60;

    private final LowCloudBlendProperties properties;
    private final WeatherTriageEvaluator triageEvaluator;

    /**
     * Constructs the step.
     *
     * @param properties      the blend mode
     * @param triageEvaluator supplies triage rule 1's answer on today's figure
     */
    public LowCloudBlendStep(LowCloudBlendProperties properties, WeatherTriageEvaluator triageEvaluator) {
        this.properties = properties;
        this.triageEvaluator = triageEvaluator;
    }

    /**
     * Attaches the blend record to the slot's data and, for a rescued slot in {@code rescue} mode,
     * replaces the sun-side low cloud with the blend's. A wood, a slot its day's setting does not
     * record ({@link LowCloudBlendProperties#recordsSlot}) and a slot with no directional reading are
     * returned unchanged. A slot two or three days ahead is only ever recorded: its rescue flag is
     * {@code null}.
     *
     * @param data       the augmented data, as triage will read it
     * @param location   the place
     * @param daysAhead  UK-civil days from today to the event
     * @param sunPoint   observer, solar azimuth and event time
     * @param now        the "now" the cloud approach was read with (places the upwind point)
     * @param cloudCache the cycle's cloud cache, or {@code null} when none was prefetched
     * @return {@code data}, with the record attached when there is one to attach, and the blend's
     *         readings for a rescued slot in {@code rescue} mode
     */
    public AtmosphericData apply(AtmosphericData data, LocationEntity location, int daysAhead,
            ForecastDataAugmentor.SolarPoint sunPoint, LocalDateTime now, CloudPointCache cloudCache) {
        if (!properties.recordsSlot(daysAhead)) {
            return data;
        }
        try {
            if (location.isWoodlandOnly() || data.directionalCloud() == null) {
                return data;
            }
            Optional<BlendedCloud> blend = cloudCache == null ? Optional.empty()
                    : LowCloudBlendReader.read(cloudCache, query(data, sunPoint, now), daysAhead);
            int met = data.directionalCloud().solarLowCloudPercent();
            if (blend.isEmpty()) {
                return data.withLowCloudBlend(new LowCloudBlendRecord(met, null, null, null));
            }
            return recordBlend(data, location, daysAhead, met, blend.get());
        } catch (Exception e) {
            LOG.warn("Low-cloud blend not recorded for {}: {}", location.getName(), e.getMessage());
            return data;
        }
    }

    /** Records the blend, and swaps it in for a rescued slot in {@code rescue} mode. */
    private AtmosphericData recordBlend(AtmosphericData data, LocationEntity location, int daysAhead, int met,
            BlendedCloud cloud) {
        Boolean rescue = LowCloudBlendProperties.isFurtherAhead(daysAhead) ? null
                : wouldRescue(data, daysAhead, cloud);
        AtmosphericData recorded = data.withLowCloudBlend(new LowCloudBlendRecord(met, cloud.cone(),
                cloud.far(), rescue, LowCloudBlendRecord.Approach.of(cloud)));
        return Boolean.TRUE.equals(rescue) && properties.isRescuing() ? swap(recorded, cloud, location) : recorded;
    }

    /**
     * Every sun-side low-cloud reading from the blend at once: the cone, the far point, the trend and
     * the upwind point. Approach data that is null today stays null, as does a null trend or upwind
     * sample; an upwind sample the blend lacks is dropped. A failure returns {@code recorded} whole.
     */
    static AtmosphericData swap(AtmosphericData recorded, BlendedCloud blend, LocationEntity location) {
        try {
            AtmosphericData swapped = recorded.withDirectionalCloud(
                    recorded.directionalCloud().withSolarSideLowCloud(blend.cone(), blend.far()));
            CloudApproachData approach = recorded.cloudApproach();
            if (approach == null) {
                return swapped;
            }
            return swapped.withCloudApproach(new CloudApproachData(
                    approach.solarTrend() == null ? null : blend.trend(),
                    approach.upwindSample() == null ? null : blend.upwind()));
        } catch (Exception e) {
            LOG.warn("Low-cloud blend not used for {}: {}", location.getName(), e.getMessage());
            return recorded;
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
