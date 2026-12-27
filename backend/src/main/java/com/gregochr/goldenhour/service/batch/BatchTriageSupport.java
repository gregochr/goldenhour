package com.gregochr.goldenhour.service.batch;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.ForecastPreEvalResult;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.service.ForecastService;
import com.gregochr.goldenhour.service.PrefetchedInputs;
import com.gregochr.goldenhour.service.TideExtremeSnapshot;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.List;
import java.util.Map;

/**
 * The fetch-and-triage helpers both collection paths share: the tide snapshot, the inversion
 * profile pre-fetch and the per-candidate fetch and triage.
 *
 * <p>Split out of {@link ForecastTaskCollector} so the scheduled pass and the region-filtered path
 * call one implementation. It is wired from the collector's own collaborators and logs through the
 * collector's logger.
 */
final class BatchTriageSupport {

    private static final Logger LOG = LoggerFactory.getLogger(ForecastTaskCollector.class);

    private final ForecastService forecastService;
    private final BatchWeatherPrefetcher batchWeatherPrefetcher;

    /**
     * Creates the helpers over the collector's collaborators.
     *
     * @param forecastService        the weather fetch and triage service
     * @param batchWeatherPrefetcher the batch pre-fetcher the inversion profiles come from
     */
    BatchTriageSupport(ForecastService forecastService, BatchWeatherPrefetcher batchWeatherPrefetcher) {
        this.forecastService = forecastService;
        this.batchWeatherPrefetcher = batchWeatherPrefetcher;
    }

    /**
     * Loads one tide snapshot for this collection's coastal candidates over their dates, so the
     * per-candidate tide derivation reads from memory instead of one query per candidate (and
     * more). A failed load returns {@code null}, which leaves every candidate on the live query.
     *
     * @param candidates the collection's candidates
     * @return the snapshot, or {@code null} when the load failed
     */
    TideExtremeSnapshot loadTideSnapshot(List<ForecastCandidate> candidates) {
        try {
            return forecastService.tideSnapshotFor(
                    candidates.stream().map(ForecastCandidate::location).toList(),
                    candidates.stream().map(ForecastCandidate::date).distinct().toList());
        } catch (Exception e) {
            LOG.warn("Forecast batch: tide snapshot load failed — candidates use live tide reads: {}",
                    e.getMessage());
            return null;
        }
    }

    /**
     * Pre-fetches the v2 inversion valley profiles for the candidate set (inversion-v2-plan Phase 1b), after the
     * weather and cloud pre-fetches. Never throws and never returns null: a switched-off or failed
     * prefetch is an empty map, which the per-candidate call reads as "no profile" and does NOT replace with
     * an on-demand fetch per slot.
     *
     * @param candidates the collection's candidates
     * @return the profiles by location id, empty when switched off or failed
     */
    Map<Long, InversionProfile> prefetchInversionProfiles(List<ForecastCandidate> candidates) {
        try {
            if (!forecastService.inversionV2Enabled()) {
                return Map.of();
            }
            return batchWeatherPrefetcher.prefetchInversionProfiles(candidates);
        } catch (Exception e) {
            LOG.warn("Forecast batch: inversion profile pre-fetch failed — continuing without v2 profiles: {}",
                    e.getMessage());
            return Map.of();
        }
    }

    /**
     * Fetches and triages one candidate, passing the collection's tide snapshot (null for live reads) and
     * the run's inversion profiles (a map, never null, so no slot fetches a profile of its own).
     *
     * @param candidate         the candidate
     * @param model             the model the triage fetch runs under
     * @param prefetchedWeather the pre-fetched weather
     * @param cloudCache        the cloud-point cache, or {@code null}
     * @param tideSnapshot      the tide snapshot, or {@code null}
     * @param inversionProfiles the pre-fetched inversion profiles
     * @return the fetched and triaged conditions
     */
    ForecastPreEvalResult triageCandidate(ForecastCandidate candidate,
            EvaluationModel model, Map<String, WeatherExtractionResult> prefetchedWeather,
            CloudPointCache cloudCache, TideExtremeSnapshot tideSnapshot,
            Map<Long, InversionProfile> inversionProfiles) {
        return forecastService.fetchWeatherAndTriage(
                candidate.location(), candidate.date(), candidate.targetType(),
                candidate.location().getTideType(), model, null,
                new PrefetchedInputs(prefetchedWeather, cloudCache, tideSnapshot, inversionProfiles));
    }
}
