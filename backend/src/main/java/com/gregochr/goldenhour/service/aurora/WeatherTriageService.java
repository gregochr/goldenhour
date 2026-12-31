package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.service.CloudScoringRules;
import com.gregochr.goldenhour.service.NorthwardTransectSampler;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Triages aurora candidate locations by cloud cover, separating those worth
 * including in the Claude evaluation from those that should receive an automatic 1-star rating.
 *
 * <p>Cloud is sampled along a northward transect (50/100/150 km due north) via the shared
 * {@link NorthwardTransectSampler} — aurora appears low on the poleward horizon, so cloud between
 * the observer and the north matters more than cloud overhead. The triage rule is intentionally
 * lenient: <strong>reject only when every hour of the judged {@link TriagePeriod}
 * reaches the shared overcast boundary.</strong> If any single hour counts as clear (see
 * {@link CloudScoringRules#isClear}), the location passes — a gap in the clouds is all you need for
 * aurora photography.
 *
 * <p>The caller says which hours to judge — the dark hours of the night being scored — and this class
 * reads no clock.
 */
@Service
public class WeatherTriageService {

    private static final Logger LOG = LoggerFactory.getLogger(WeatherTriageService.class);

    private static final DateTimeFormatter HOUR_FORMAT =
            DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm").withZone(ZoneOffset.UTC);

    private final NorthwardTransectSampler transectSampler;

    /**
     * Constructs the triage service.
     *
     * @param transectSampler shared northward-transect cloud sampler
     */
    public WeatherTriageService(NorthwardTransectSampler transectSampler) {
        this.transectSampler = transectSampler;
    }

    /**
     * Runs weather triage for a list of aurora candidate locations.
     *
     * <p>Samples the northward transect's total (low+mid+high, capped) cloud for each hour of
     * {@code period}. Separates the list into viable locations (any hour below
     * {@value CloudScoringRules#OVERCAST_PERCENT}%) and rejected locations (completely overcast
     * across the period).
     *
     * @param candidates locations that have already passed the Bortle filter
     * @param period     the hours to judge: the dark hours of the night being scored
     * @return triage result with viable/rejected lists and cloud data per location
     */
    public TriageResult triage(List<LocationEntity> candidates, TriagePeriod period) {
        List<Instant> hours = period.hours();
        List<String> hourKeys = hours.stream().map(HOUR_FORMAT::format).toList();
        Map<LocationEntity, int[]> cloudByLocationHours = transectSampler.sampleMeasured(
                candidates, hourKeys, NorthwardTransectSampler.LayerCombiner.SUM_CAPPED);

        List<LocationEntity> viable = new ArrayList<>();
        List<LocationEntity> rejected = new ArrayList<>();
        List<LocationEntity> unsampled = new ArrayList<>();
        Map<LocationEntity, Integer> cloudByLocation = new HashMap<>();

        for (LocationEntity loc : candidates) {
            int[] hourly = cloudByLocationHours.get(loc);
            if (hourly == null) {
                // No cloud was ever read for this place (its forecast fetch failed): that is no
                // decision against it, so it is neither viable nor "overcast".
                unsampled.add(loc);
                LOG.debug("Triage could not sample {} — cloud forecast unavailable", loc.getName());
                continue;
            }
            int avgCloud = averageCloud(hourly);
            cloudByLocation.put(loc, avgCloud);

            if (hasViableHour(hourly)) {
                viable.add(loc);
            } else {
                rejected.add(loc);
                LOG.debug("Triage rejected {} — overcast every hour (avg {}%)",
                        loc.getName(), avgCloud);
            }
        }

        LOG.info("Aurora weather triage over {} hour(s) from {}Z to {}Z inclusive: {}/{} locations viable, "
                        + "{} rejected, {} unsampled (cloud forecast unavailable)",
                hourKeys.size(), hourKeys.get(0), hourKeys.get(hourKeys.size() - 1),
                viable.size(), candidates.size(), rejected.size(), unsampled.size());
        return new TriageResult(viable, rejected, cloudByLocation, unsampled);
    }

    /**
     * Returns true if any hour in the window is below the overcast threshold.
     *
     * @param hourlyCloud hourly cloud cover array
     * @return true if any hour is viable for aurora photography
     */
    private boolean hasViableHour(int[] hourlyCloud) {
        for (int cloud : hourlyCloud) {
            if (CloudScoringRules.isClear(cloud)) {
                return true;
            }
        }
        return false;
    }

    private int averageCloud(int[] hourlyCloud) {
        if (hourlyCloud.length == 0) {
            return CloudScoringRules.OVERCAST_PERCENT;
        }
        int sum = 0;
        for (int v : hourlyCloud) {
            sum += v;
        }
        return sum / hourlyCloud.length;
    }

    /**
     * Result of the weather triage pass.
     *
     * @param viable          locations that passed triage and should be sent to Claude
     * @param rejected         locations rejected (completely overcast) — auto-assign 1★
     * @param cloudByLocation  average transect cloud cover per location (0–100); sampled places only
     * @param unsampled        locations whose cloud forecast could not be fetched — not assessed:
     *                         neither viable nor rejected, and never given a star rating
     */
    public record TriageResult(
            List<LocationEntity> viable,
            List<LocationEntity> rejected,
            Map<LocationEntity, Integer> cloudByLocation,
            List<LocationEntity> unsampled) {

        /**
         * Convenience constructor for a triage with every location sampled.
         *
         * @param viable          locations that passed triage
         * @param rejected        locations rejected as overcast
         * @param cloudByLocation average transect cloud per location
         */
        public TriageResult(List<LocationEntity> viable, List<LocationEntity> rejected,
                Map<LocationEntity, Integer> cloudByLocation) {
            this(viable, rejected, cloudByLocation, List.of());
        }
    }

}
