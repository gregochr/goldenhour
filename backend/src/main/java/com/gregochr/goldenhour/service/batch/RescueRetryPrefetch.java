package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.exception.WeatherDataFetchException;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.LowCloudBlendSettings;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.LowCloudBlendSettingsService;
import com.gregochr.goldenhour.service.OpenMeteoService;
import com.gregochr.goldenhour.service.PrefetchedInputs;
import com.gregochr.goldenhour.service.RecentAirQualityCache;
import com.gregochr.goldenhour.service.RecentCloudCache;
import com.gregochr.goldenhour.service.RecentForecastCache;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * What a retry pass needs so that it cannot stand down a slot the low-cloud blend let through
 * (low-cloud-blend-rescue-plan.md §4, low-cloud-blend-all-days-plan.md §3). At {@code RESCUE},
 * or when the further setting swaps, it picks out the failed sky requests whose first attempt used
 * the blend and makes the cycle's own four-model prefetch, once, for those slots alone. An on-demand
 * read has no blend: a slot for today or tomorrow is then left failed, and a slot still two or more
 * days ahead is read on demand and kept only if today's number would not stand it down on low cloud.
 */
@Component
public class RescueRetryPrefetch {

    private static final Logger LOG = LoggerFactory.getLogger(RescueRetryPrefetch.class);

    private final LowCloudBlendSettingsService settingsService;
    private final ForecastEvaluationRepository evaluationRepository;
    private final LocationRepository locationRepository;
    private final JobRunService jobRunService;
    private final BatchWeatherPrefetcher prefetcher;
    private final Clock clock;

    /**
     * Constructs the retry prefetch.
     *
     * @param settingsService       the blend settings, read once per pass
     * @param evaluationRepository  reads a failed request's precursor row
     * @param locationRepository    resolves the rescued slots' locations
     * @param jobRunService         records the prefetch's Open-Meteo calls
     * @param openMeteoService      bulk weather and cloud-point pre-fetch
     * @param solarService          solar azimuth and event time helpers
     * @param clock                 "now" for upwind sampling
     * @param recentForecastCache   receives fetched forecasts, as in a collection
     * @param recentCloudCache      receives fetched cloud cells, as in a collection
     * @param recentAirQualityCache air quality held per grid cell
     */
    public RescueRetryPrefetch(LowCloudBlendSettingsService settingsService,
            ForecastEvaluationRepository evaluationRepository, LocationRepository locationRepository,
            JobRunService jobRunService, OpenMeteoService openMeteoService, SolarService solarService,
            Clock clock, RecentForecastCache recentForecastCache, RecentCloudCache recentCloudCache,
            RecentAirQualityCache recentAirQualityCache) {
        this.settingsService = settingsService;
        this.evaluationRepository = evaluationRepository;
        this.locationRepository = locationRepository;
        this.jobRunService = jobRunService;
        this.clock = clock;
        this.prefetcher = new BatchWeatherPrefetcher(openMeteoService, solarService, clock,
                recentForecastCache, recentCloudCache, recentAirQualityCache);
    }

    /**
     * One retry pass's view of the slots whose first attempt used the blend.
     *
     * @param rescued      custom ids that must be reconstructed with the care {@link #preEval} takes
     * @param furtherAhead those of them still two or more days ahead
     * @param inputs       the prefetched weather and four-model cloud, or {@code null} when there is no
     *                     such slot or the prefetch failed
     */
    public record Prepared(Set<String> rescued, Set<String> furtherAhead, PrefetchedInputs inputs) {

        /** No blend slot: every request is reconstructed on demand. */
        static final Prepared NONE = new Prepared(Set.of(), Set.of(), null);

        /** Copies the ids. */
        public Prepared {
            rescued = Set.copyOf(rescued);
            furtherAhead = Set.copyOf(furtherAhead);
        }

        /**
         * Reconstructs a slot that used the blend, from the prefetch. A slot two or more days ahead
         * that the prefetch cannot serve is read on demand instead.
         *
         * @param forecastService assembles and triages the slot
         * @param location        the slot's location
         * @param failure         the failed request
         * @param model           the model the retry uses
         * @return the result, or {@code null} to leave the slot failed
         */
        ForecastPreEvalResult preEval(ForecastService forecastService, LocationEntity location,
                RetrySelection.RetryFailure failure, EvaluationModel model) {
            boolean further = furtherAhead.contains(failure.customId());
            PrefetchedInputs source = inputs != null ? inputs : further ? PrefetchedInputs.NONE : null;
            ForecastPreEvalResult pre = null;
            if (source != null) {
                try {
                    pre = read(forecastService, location, failure, model, source);
                } catch (WeatherDataFetchException e) {
                    if (!further || source == PrefetchedInputs.NONE) {
                        throw e;
                    }
                    pre = read(forecastService, location, failure, model, PrefetchedInputs.NONE);
                }
            }
            if (pre == null) {
                LOG.warn("RETRY_FAILED: {} used the low-cloud blend and it cannot be retried without it "
                        + "now — stays failed, not stood down", failure.customId());
            }
            return pre;
        }

        private static ForecastPreEvalResult read(ForecastService forecastService, LocationEntity location,
                RetrySelection.RetryFailure failure, EvaluationModel model, PrefetchedInputs source) {
            return forecastService.fetchWeatherAndTriageRescued(location, failure.date(), failure.targetType(),
                    location.getTideType(), model, source).orElse(null);
        }
    }

    /**
     * Finds the blend slots among a retry pass's failures and prefetches for them. Never throws: a
     * request whose precursor row cannot be read counts as one, so that it is not stood down when the
     * blend cannot answer.
     *
     * @param failures the failures the pass is about to reconstruct
     * @param jobRunId the job run the prefetch's calls are recorded on, or {@code null}
     * @return the custom ids that used the blend and their prefetched inputs
     */
    Prepared prepare(List<RetrySelection.RetryFailure> failures, Long jobRunId) {
        LowCloudBlendSettings settings = settingsService.current();
        if (!settings.isRescuing() && !settings.isSwappingFurther()) {
            return Prepared.NONE;
        }
        Set<String> rescued = new HashSet<>();
        Set<String> furtherAhead = new HashSet<>();
        List<RetrySelection.RetryFailure> slots = new ArrayList<>();
        for (RetrySelection.RetryFailure failure : failures) {
            if (usedBlend(failure)) {
                rescued.add(failure.customId());
                slots.add(failure);
                if (LowCloudBlendSettings.isFurtherAhead(ForecastHorizon.daysAhead(failure.date(), clock))) {
                    furtherAhead.add(failure.customId());
                }
            }
        }
        if (rescued.isEmpty()) {
            return Prepared.NONE;
        }
        return new Prepared(rescued, furtherAhead, prefetch(slots, jobRunId));
    }

    /**
     * Whether the failed request's precursor row used the blend. Woodland requests carry no row.
     */
    private boolean usedBlend(RetrySelection.RetryFailure failure) {
        if (failure.precursorRowId() == null) {
            return false;
        }
        try {
            return evaluationRepository.findById(failure.precursorRowId())
                    .map(ForecastEvaluationEntity::usedLowCloudBlend).orElse(false);
        } catch (RuntimeException e) {
            LOG.warn("RETRY_FAILED: precursor row of {} could not be read, treating it as on the blend: {}",
                    failure.customId(), e.getMessage());
            return true;
        }
    }

    /** The cycle's weather and four-model cloud prefetch for the blend slots, or {@code null}. */
    private PrefetchedInputs prefetch(List<RetrySelection.RetryFailure> slots, Long jobRunId) {
        List<PrefetchCall> calls = new ArrayList<>();
        try {
            List<ForecastCandidate> candidates = new ArrayList<>(slots.size());
            for (RetrySelection.RetryFailure slot : slots) {
                LocationEntity location = locationRepository.findById(slot.locationId()).orElse(null);
                if (location != null) {
                    candidates.add(new ForecastCandidate(location, slot.date(), slot.targetType()));
                }
            }
            Map<String, WeatherExtractionResult> weather =
                    prefetcher.prefetchBatchWeather(candidates, calls::add);
            CloudPointCache cloud = prefetcher.prefetchBatchCloudPoints(candidates, weather, calls::add);
            return new PrefetchedInputs(weather, cloud, null, null);
        } catch (Exception e) {
            LOG.warn("RETRY_FAILED: prefetch for {} blend slot(s) failed: {}",
                    slots.size(), e.getMessage());
            return null;
        } finally {
            record(jobRunId, calls);
        }
    }

    private void record(Long jobRunId, List<PrefetchCall> calls) {
        if (jobRunId == null || calls.isEmpty()) {
            return;
        }
        try {
            jobRunService.logPrefetchCalls(jobRunId, calls);
        } catch (RuntimeException e) {
            LOG.warn("RETRY_FAILED: prefetch calls could not be recorded: {}", e.getMessage());
        }
    }
}
