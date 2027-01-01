package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.config.LowCloudBlendProperties;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.ForecastEvaluationEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.repository.ForecastEvaluationRepository;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.JobRunService;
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
 * What a retry pass needs so that it cannot undo a rescue (low-cloud-blend-rescue-plan.md §4). In
 * {@code rescue} mode only: it picks out the failed sky requests whose first attempt used the
 * low-cloud blend and makes the cycle's own four-model prefetch, once, for those slots alone. An
 * on-demand read has no blend, so without it such a slot would be read on today's number and stood down.
 * A slot two or more days ahead is never treated as rescued: the blend swaps nothing there.
 */
@Component
public class RescueRetryPrefetch {

    private static final Logger LOG = LoggerFactory.getLogger(RescueRetryPrefetch.class);

    private final LowCloudBlendProperties properties;
    private final ForecastEvaluationRepository evaluationRepository;
    private final LocationRepository locationRepository;
    private final JobRunService jobRunService;
    private final BatchWeatherPrefetcher prefetcher;
    private final Clock clock;

    /**
     * Constructs the retry prefetch.
     *
     * @param properties            the blend mode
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
    public RescueRetryPrefetch(LowCloudBlendProperties properties,
            ForecastEvaluationRepository evaluationRepository, LocationRepository locationRepository,
            JobRunService jobRunService, OpenMeteoService openMeteoService, SolarService solarService,
            Clock clock, RecentForecastCache recentForecastCache, RecentCloudCache recentCloudCache,
            RecentAirQualityCache recentAirQualityCache) {
        this.properties = properties;
        this.evaluationRepository = evaluationRepository;
        this.locationRepository = locationRepository;
        this.jobRunService = jobRunService;
        this.clock = clock;
        this.prefetcher = new BatchWeatherPrefetcher(openMeteoService, solarService, clock,
                recentForecastCache, recentCloudCache, recentAirQualityCache);
    }

    /**
     * One retry pass's view of its rescued slots.
     *
     * @param rescued custom ids that must be reconstructed with the blend or left failed
     * @param inputs  the prefetched weather and four-model cloud, or {@code null} when there is no
     *                rescued slot or the prefetch failed
     */
    public record Prepared(Set<String> rescued, PrefetchedInputs inputs) {

        /** No rescued slot: every request is reconstructed on demand. */
        static final Prepared NONE = new Prepared(Set.of(), null);

        /** Copies the ids. */
        public Prepared {
            rescued = Set.copyOf(rescued);
        }

        /**
         * Reconstructs a rescued slot from the prefetch.
         *
         * @param forecastService assembles and triages the slot
         * @param location        the slot's location
         * @param failure         the failed request
         * @param model           the model the retry uses
         * @return the result, or {@code null} to leave the slot failed because the blend could not answer
         */
        ForecastPreEvalResult preEval(ForecastService forecastService, LocationEntity location,
                RetrySelection.RetryFailure failure, EvaluationModel model) {
            ForecastPreEvalResult pre = inputs == null ? null : forecastService.fetchWeatherAndTriageRescued(
                    location, failure.date(), failure.targetType(), location.getTideType(), model, inputs)
                    .orElse(null);
            if (pre == null) {
                LOG.warn("RETRY_FAILED: {} used the low-cloud blend and there is none for it now "
                        + "— stays failed, not stood down", failure.customId());
            }
            return pre;
        }
    }

    /**
     * Finds the rescued slots among a retry pass's failures and prefetches for them. Never throws: a
     * request whose precursor row cannot be read counts as rescued, so that it is left failed rather
     * than stood down when the blend cannot answer.
     *
     * @param failures the failures the pass is about to reconstruct
     * @param jobRunId the job run the prefetch's calls are recorded on, or {@code null}
     * @return the rescued custom ids and their prefetched inputs
     */
    Prepared prepare(List<RetrySelection.RetryFailure> failures, Long jobRunId) {
        if (!properties.isRescuing()) {
            return Prepared.NONE;
        }
        Set<String> rescued = new HashSet<>();
        List<RetrySelection.RetryFailure> slots = new ArrayList<>();
        for (RetrySelection.RetryFailure failure : failures) {
            if (usedBlend(failure)) {
                rescued.add(failure.customId());
                slots.add(failure);
            }
        }
        if (rescued.isEmpty()) {
            return Prepared.NONE;
        }
        return new Prepared(rescued, prefetch(slots, jobRunId));
    }

    /**
     * Whether the failed request's precursor row used the blend. Woodland requests carry no row, and a
     * slot still two or more days ahead cannot have been rescued when it was submitted.
     */
    private boolean usedBlend(RetrySelection.RetryFailure failure) {
        if (failure.precursorRowId() == null
                || LowCloudBlendProperties.isFurtherAhead(ForecastHorizon.daysAhead(failure.date(), clock))) {
            return false;
        }
        try {
            return evaluationRepository.findById(failure.precursorRowId())
                    .map(ForecastEvaluationEntity::usedLowCloudBlend).orElse(false);
        } catch (RuntimeException e) {
            LOG.warn("RETRY_FAILED: precursor row of {} could not be read, treating it as rescued: {}",
                    failure.customId(), e.getMessage());
            return true;
        }
    }

    /** The cycle's weather and four-model cloud prefetch for the rescued slots, or {@code null}. */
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
            LOG.warn("RETRY_FAILED: prefetch for {} rescued slot(s) failed, leaving them failed: {}",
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
