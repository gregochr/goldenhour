package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The weather and cloud-point pre-fetch stage both collect flows share, and the scheduled flow's
 * abort gate. Extracted from {@link ForecastTaskCollector}; logs through that class's logger.
 */
final class PrefetchStage {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastTaskCollector.class);

    private final BatchWeatherPrefetcher batchWeatherPrefetcher;
    private final double minPrefetchSuccessRatio;

    /**
     * @param batchWeatherPrefetcher  the bulk weather and cloud-point pre-fetcher
     * @param minPrefetchSuccessRatio minimum ratio of successful pre-fetches the scheduled path accepts
     */
    PrefetchStage(BatchWeatherPrefetcher batchWeatherPrefetcher, double minPrefetchSuccessRatio) {
        this.batchWeatherPrefetcher = batchWeatherPrefetcher;
        this.minPrefetchSuccessRatio = minPrefetchSuccessRatio;
    }

    /**
     * The weather pre-fetch stage's output: the Open-Meteo calls made, how many distinct locations
     * were asked for, and what came back.
     *
     * @param calls               the Open-Meteo calls the pre-fetch recorded
     * @param uniqueLocationCount distinct locations requested
     * @param weather             the weather returned, keyed as the pre-fetcher keys it
     */
    record Prefetch(List<PrefetchCall> calls, int uniqueLocationCount,
            Map<String, WeatherExtractionResult> weather) {

        /**
         * @return the success-path report: calls made, locations asked for and returned, no abort
         */
        WeatherPrefetchReport report() {
            return new WeatherPrefetchReport(calls, uniqueLocationCount, weather.size(), null);
        }

        /**
         * @param reason  why the pre-fetch was abandoned
         * @param coolOff the Open-Meteo cool-off in force, or {@code null}
         * @return the abort report
         */
        WeatherPrefetchReport abortReport(String reason, OpenMeteoClient.CoolOffState coolOff) {
            return new WeatherPrefetchReport(calls, uniqueLocationCount, weather.size(), reason, coolOff);
        }
    }

    /**
     * Runs the bulk weather pre-fetch. The cloud-point step is separate because both collect paths
     * can abort between the two.
     *
     * @param candidates the candidates to pre-fetch weather for
     * @return the calls, counts and weather
     */
    Prefetch prefetchWeather(List<ForecastCandidate> candidates) {
        List<PrefetchCall> prefetchCalls = new ArrayList<>();
        int uniqueLocationCount = batchWeatherPrefetcher.countUniqueLocations(candidates);
        Map<String, WeatherExtractionResult> prefetchedWeather =
                batchWeatherPrefetcher.prefetchBatchWeather(candidates, prefetchCalls::add);
        return new Prefetch(prefetchCalls, uniqueLocationCount, prefetchedWeather);
    }

    /**
     * Runs the cloud-point pre-fetch; a failure is logged and reads as "no cloud cache".
     *
     * @param prefetch   the weather stage's output
     * @param candidates the candidates the cache covers
     * @param failureLog the warning to log on failure, with one placeholder for the message
     * @return the cloud cache, or {@code null} when the pre-fetch failed
     */
    CloudPointCache prefetchCloudPoints(Prefetch prefetch, List<ForecastCandidate> candidates,
            String failureLog) {
        try {
            return batchWeatherPrefetcher.prefetchBatchCloudPoints(
                    candidates, prefetch.weather(), prefetch.calls()::add);
        } catch (Exception e) {
            LOG.warn(failureLog, e.getMessage());
            return null;
        }
    }

    /**
     * The scheduled path's weather gate: abort on zero results, abort below the configured success
     * ratio, warn (and carry on) on a partial result.
     *
     * @param prefetch the weather stage's output
     * @return the abort report, or {@code null} when collection should continue
     */
    WeatherPrefetchReport scheduledPrefetchAbort(Prefetch prefetch) {
        int uniqueLocationCount = prefetch.uniqueLocationCount();
        int returned = prefetch.weather().size();
        double successRatio = uniqueLocationCount > 0 ? (double) returned / uniqueLocationCount : 0.0;
        if (prefetch.weather().isEmpty()) {
            LOG.error("Forecast batch: weather pre-fetch returned 0/{} locations "
                    + "— aborting (likely Open-Meteo outage)", uniqueLocationCount);
            return prefetch.abortReport("0/" + uniqueLocationCount + " locations returned",
                    batchWeatherPrefetcher.currentCoolOff().orElse(null));
        }
        if (successRatio < minPrefetchSuccessRatio) {
            LOG.error("Forecast batch: weather pre-fetch too degraded — {}/{} locations "
                            + "(ratio {}, threshold {}) — aborting (likely Open-Meteo outage)",
                    returned, uniqueLocationCount,
                    String.format("%.2f", successRatio),
                    String.format("%.2f", minPrefetchSuccessRatio));
            return prefetch.abortReport(
                    returned + "/" + uniqueLocationCount
                            + " locations returned, ratio "
                            + String.format("%.2f", successRatio) + " below threshold "
                            + String.format("%.2f", minPrefetchSuccessRatio),
                    batchWeatherPrefetcher.currentCoolOff().orElse(null));
        }
        if (returned < uniqueLocationCount) {
            LOG.warn("Forecast batch: weather pre-fetch partial — {}/{} locations fetched, "
                            + "continuing with available data",
                    returned, uniqueLocationCount);
        }
        return null;
    }
}
