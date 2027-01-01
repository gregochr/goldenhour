package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.model.AtmosphericData;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.ForecastRequest;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.InversionProfile;
import com.gregochr.goldenhour.model.LowCloudBlendSettings;
import com.gregochr.goldenhour.model.OpenMeteoAirQualityResponse;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.PrefetchCall;
import com.gregochr.goldenhour.model.WeatherExtractionResult;
import com.gregochr.goldenhour.util.TimeSlotUtils;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.LocalDateTime;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Supplier;

/**
 * Retrieves atmospheric forecast data from the Open-Meteo Forecast and Air Quality APIs.
 *
 * <p>Delegates HTTP calls to {@link OpenMeteoClient} (which provides declarative retry
 * via Resilience4j {@code @Retry}) and extracts the values nearest to the solar event time.
 * Both APIs are free and require no API key.
 */
@Service
public class OpenMeteoService {

    private static final Logger LOG = LoggerFactory.getLogger(OpenMeteoService.class);

    private final OpenMeteoClient openMeteoClient;
    private final JobRunService jobRunService;
    private final InversionProfileFetcher inversionProfileFetcher;
    private final OpenMeteoPrefetcher prefetcher;
    private final DirectionalCloudFetcher directionalCloudFetcher;

    /**
     * Constructs an {@code OpenMeteoService} with the low-cloud blend off.
     *
     * @param openMeteoClient resilient client for Open-Meteo API calls
     * @param jobRunService   service for recording API call metrics
     */
    public OpenMeteoService(OpenMeteoClient openMeteoClient, JobRunService jobRunService) {
        this(openMeteoClient, jobRunService, () -> LowCloudBlendSettings.ALL_OFF);
    }

    /**
     * Constructs an {@code OpenMeteoService}.
     *
     * @param openMeteoClient resilient client for Open-Meteo API calls
     * @param jobRunService   service for recording API call metrics
     * @param blendSettings   the low-cloud blend settings, read by the batch cloud pre-fetch only
     */
    @Autowired
    public OpenMeteoService(OpenMeteoClient openMeteoClient, JobRunService jobRunService,
            LowCloudBlendSettingsService blendSettings) {
        this(openMeteoClient, jobRunService, blendSettings::current);
    }

    private OpenMeteoService(OpenMeteoClient openMeteoClient, JobRunService jobRunService,
            Supplier<LowCloudBlendSettings> blendSettings) {
        this.openMeteoClient = openMeteoClient;
        this.jobRunService = jobRunService;
        this.inversionProfileFetcher = new InversionProfileFetcher(openMeteoClient);
        this.prefetcher = new OpenMeteoPrefetcher(openMeteoClient, blendSettings);
        this.directionalCloudFetcher = new DirectionalCloudFetcher(openMeteoClient, jobRunService);
    }

    /**
     * The Open-Meteo cool-off in force, so a caller can tell why a fetch came back empty.
     *
     * @return the in-force cool-off, or empty when none is
     */
    public java.util.Optional<OpenMeteoClient.CoolOffState> currentCoolOff() {
        return openMeteoClient.currentCoolOff();
    }

    /**
     * Pre-fetches the v2 inversion valley profile for a run's locations (inversion-v2-plan Phase 1b), one
     * batched request per 20 distinct valley-floor points. Best effort: never throws, and a location with
     * no entry in the result has no profile.
     *
     * @param locations the run's locations; ineligible ones are ignored
     * @return location id to profile, holding only the locations that got one
     */
    public Map<Long, InversionProfile> prefetchInversionProfiles(Collection<LocationEntity> locations) {
        return inversionProfileFetcher.prefetch(locations);
    }

    /**
     * Fetches the v2 inversion valley profile for one location, for callers with no prefetch. Memoised per
     * valley-floor request for a few minutes, so repeated slots of one site cost one request. Never throws.
     *
     * @param location the location
     * @return the profile, or null when the location is ineligible or the fetch failed
     */
    public InversionProfile fetchInversionProfileOnDemand(LocationEntity location) {
        return inversionProfileFetcher.fetchOnDemand(location);
    }

    /**
     * Fetches atmospheric data from the Open-Meteo APIs and extracts values
     * for the slot nearest to the solar event time.
     *
     * @param request        the forecast request (location, date, target type)
     * @param solarEventTime UTC time of the sunrise or sunset being evaluated
     * @return pre-processed atmospheric data for the ±30-minute window
     */
    public AtmosphericData getAtmosphericData(ForecastRequest request, LocalDateTime solarEventTime) {
        return getAtmosphericData(request, solarEventTime, null);
    }

    /**
     * Fetches atmospheric data from the Open-Meteo APIs and extracts values
     * for the slot nearest to the solar event time, with optional job run tracking.
     *
     * @param request        the forecast request (location, date, target type)
     * @param solarEventTime UTC time of the sunrise or sunset being evaluated
     * @param jobRun         the parent job run for metrics tracking, or {@code null}
     * @return pre-processed atmospheric data for the ±30-minute window
     */
    public AtmosphericData getAtmosphericData(ForecastRequest request, LocalDateTime solarEventTime,
            JobRunEntity jobRun) {
        return getAtmosphericDataWithResponse(request, solarEventTime, jobRun).atmosphericData();
    }

    /**
     * Fetches atmospheric data and returns both the extracted data and the raw forecast response.
     *
     * <p>The raw response is needed by callers that must extract values at times other than
     * the solar event (e.g. storm surge calculation at high-tide time).
     *
     * <p>Air quality is optional: if only its fetch fails, the data is returned with no aerosol
     * readings and the job run records that call as failed. A forecast failure propagates.
     *
     * @param request        the forecast request (location, date, target type)
     * @param solarEventTime UTC time of the sunrise or sunset being evaluated
     * @param jobRun         the parent job run for metrics tracking, or {@code null}
     * @return extraction result containing atmospheric data and raw forecast response
     */
    public WeatherExtractionResult getAtmosphericDataWithResponse(ForecastRequest request,
            LocalDateTime solarEventTime, JobRunEntity jobRun) {
        LOG.info("Open-Meteo <- {} {} {}", request.locationName(), request.targetType(),
                solarEventTime.toLocalDate());
        long startMs = System.currentTimeMillis();
        RuntimeException airQualityFailure = null;

        try {
            OpenMeteoForecastResponse forecast = openMeteoClient.fetchForecast(
                    request.latitude(), request.longitude());
            OpenMeteoAirQualityResponse airQuality = null;
            try {
                airQuality = openMeteoClient.fetchAirQuality(request.latitude(), request.longitude());
            } catch (RuntimeException e) {
                airQualityFailure = e;
                LOG.warn("Open-Meteo air quality failed for {}, continuing without it: {}",
                        request.locationName(), OpenMeteoFailures.describe(e));
            }

            AtmosphericData data = OpenMeteoResponseParser.extractAtmosphericData(forecast, airQuality,
                    request.locationName(), solarEventTime, request.targetType());

            long durationMs = System.currentTimeMillis() - startMs;
            logForecastCall(jobRun, request, durationMs, 200, CallOutcome.ok());
            if (airQualityFailure == null) {
                logAirQualityCall(jobRun, request, durationMs, 200, CallOutcome.ok());
            } else {
                logFailedAirQualityCall(jobRun, request, durationMs, airQualityFailure);
            }

            LOG.info("Open-Meteo -> {} {}: {}ms", request.locationName(), request.targetType(),
                    durationMs);
            return new WeatherExtractionResult(data, forecast);
        } catch (Exception e) {
            long durationMs = System.currentTimeMillis() - startMs;
            if (airQualityFailure == null) {
                logFailedForecastCalls(jobRun, request, durationMs, e);
            } else {
                // The forecast arrived but could not be read; air quality keeps its own failure.
                logFailedForecastCall(jobRun, request, durationMs, e);
                logFailedAirQualityCall(jobRun, request, durationMs, airQualityFailure);
            }
            throw e;
        }
    }

    /**
     * Records the forecast call and the air-quality call of one location on the job run, in that order,
     * both with the same duration, status and outcome. Does nothing without a job run.
     */
    private void logForecastCalls(JobRunEntity jobRun, ForecastRequest request, long durationMs,
            Integer status, CallOutcome outcome) {
        logForecastCall(jobRun, request, durationMs, status, outcome);
        logAirQualityCall(jobRun, request, durationMs, status, outcome);
    }

    /** Records the forecast call of one location on the job run; does nothing without a job run. */
    private void logForecastCall(JobRunEntity jobRun, ForecastRequest request, long durationMs,
            Integer status, CallOutcome outcome) {
        if (jobRun == null) {
            return;
        }
        String forecastUrl = "https://api.open-meteo.com/v1/forecast?latitude=" + request.latitude()
                + "&longitude=" + request.longitude()
                + "&hourly=" + OpenMeteoClient.FORECAST_PARAMS
                + "&wind_speed_unit=ms&timezone=UTC";
        jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_FORECAST,
                HttpExchange.get(forecastUrl, durationMs, status), outcome);
    }

    /** Records the air-quality call of one location on the job run; does nothing without a job run. */
    private void logAirQualityCall(JobRunEntity jobRun, ForecastRequest request, long durationMs,
            Integer status, CallOutcome outcome) {
        if (jobRun == null) {
            return;
        }
        String airQualityUrl = "https://air-quality-api.open-meteo.com/v1/air-quality?latitude="
                + request.latitude() + "&longitude=" + request.longitude()
                + "&hourly=" + OpenMeteoClient.AIR_QUALITY_PARAMS + "&timezone=UTC";
        jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_AIR_QUALITY,
                HttpExchange.get(airQualityUrl, durationMs, status), outcome);
    }

    /** As {@link #logForecastCalls}, for a failed fetch: both rows carry the failure's status and message. */
    private void logFailedForecastCalls(JobRunEntity jobRun, ForecastRequest request, long durationMs,
            Exception e) {
        logFailedForecastCall(jobRun, request, durationMs, e);
        logFailedAirQualityCall(jobRun, request, durationMs, e);
    }

    /** The forecast row of a failed fetch, with the failure's status and message. */
    private void logFailedForecastCall(JobRunEntity jobRun, ForecastRequest request, long durationMs,
            Exception e) {
        logForecastCall(jobRun, request, durationMs, OpenMeteoFailures.responseStatus(e),
                CallOutcome.failed(OpenMeteoFailures.describe(e)));
    }

    /** The air-quality row of a failed fetch, with the failure's status and message. */
    private void logFailedAirQualityCall(JobRunEntity jobRun, ForecastRequest request, long durationMs,
            Exception e) {
        logAirQualityCall(jobRun, request, durationMs, OpenMeteoFailures.responseStatus(e),
                CallOutcome.failed(OpenMeteoFailures.describe(e)));
    }

    /**
     * Resilient batch prefetch for use by the overnight batch.
     *
     * <p>Uses briefing-grade chunk retry and isolation so that a single timed-out chunk
     * does not abort the entire pre-fetch. Returns partial results — callers must handle
     * locations missing from the returned map (typically by skipping them during triage).
     *
     * <p>Every Open-Meteo call is reported to {@code sink} as a {@link PrefetchCall}. A call that
     * fails before the client method body runs (an open circuit breaker, a rate-limiter
     * rejection) leaves no chunk row, so one call-level failure row is recorded for it.
     *
     * @param coords         list of unique [lat, lon] pairs
     * @param heldAirQuality coordinate key to an air-quality response still current; those coordinates are not
     *                       asked for again
     * @param sink           receives the Open-Meteo calls made
     * @return map from coordinate key ("lat,lon") to the paired responses; may be smaller
     *         than the input if some chunks failed
     */
    public Map<String, WeatherExtractionResult> prefetchWeatherBatchResilient(
            List<double[]> coords, Map<String, OpenMeteoAirQualityResponse> heldAirQuality,
            Consumer<PrefetchCall> sink) {
        return prefetcher.weatherBatchResilient(coords, heldAirQuality, sink);
    }

    /**
     * Extracts atmospheric data from pre-fetched responses (no API call).
     *
     * @param request        the forecast request (location, date, target type)
     * @param solarEventTime UTC time of the solar event
     * @param prefetched     pre-fetched weather data keyed by coordinate key
     * @return extraction result, or {@code null} if no data for this location
     */
    public WeatherExtractionResult getAtmosphericDataFromCache(ForecastRequest request,
            LocalDateTime solarEventTime,
            Map<String, WeatherExtractionResult> prefetched) {
        String key = coordKey(request.latitude(), request.longitude());
        WeatherExtractionResult cached = prefetched.get(key);
        if (cached == null) {
            return null;
        }
        AtmosphericData data = OpenMeteoResponseParser.extractAtmosphericData(cached.forecastResponse(),
                cached.airQualityResponse(), request.locationName(), solarEventTime,
                request.targetType());
        return new WeatherExtractionResult(data, cached.forecastResponse(),
                cached.airQualityResponse());
    }

    /**
     * Returns a coordinate key for cache lookups.
     *
     * @param lat latitude
     * @param lon longitude
     * @return coordinate key string
     */
    public static String coordKey(double lat, double lon) {
        return lat + "," + lon;
    }

    /**
     * Computes the 5 directional cloud sampling points for a given observer and solar azimuth:
     * 3 solar cone points (azimuth ± 15°), 1 antisolar, 1 far-solar (226 km).
     *
     * @param lat             observer latitude
     * @param lon             observer longitude
     * @param solarAzimuthDeg compass bearing of the sun
     * @return list of 5 [lat, lon] pairs
     */
    public List<double[]> computeDirectionalCloudPoints(double lat, double lon,
            int solarAzimuthDeg) {
        return DirectionalSamplingGeometry.computeDirectionalCloudPoints(lat, lon, solarAzimuthDeg);
    }

    /**
     * Computes the upwind sampling point, or {@code null} if conditions don't warrant it.
     *
     * @param lat           observer latitude
     * @param lon           observer longitude
     * @param windFromDeg   wind-from bearing in degrees
     * @param windSpeedMs   wind speed in m/s
     * @param currentTime   current UTC time
     * @param eventTime     UTC time of the solar event
     * @return [lat, lon] pair, or {@code null} if wind is calm or event has passed
     */
    public double[] computeUpwindPoint(double lat, double lon, int windFromDeg,
            double windSpeedMs, LocalDateTime currentTime, LocalDateTime eventTime) {
        return DirectionalSamplingGeometry.computeUpwindPoint(lat, lon, windFromDeg, windSpeedMs,
                currentTime, eventTime);
    }

    /**
     * Batch pre-fetches cloud-only data for a set of sampling points.
     *
     * <p>Deduplicates by Open-Meteo's ~0.1° grid resolution and makes a single batch
     * API call. Returns a {@link CloudPointCache} for lookup during augmentation.
     *
     * <p>Makes no pressure-level call; see
     * {@link #prefetchCloudBatch(List, List, Consumer)}.
     *
     * @param allCoords raw [lat, lon] pairs (may contain duplicates)
     * @param sink      receives the call made, or {@code null} to record nothing
     * @return a cache of cloud-only responses keyed by grid cell
     */
    public CloudPointCache prefetchCloudBatch(List<double[]> allCoords, Consumer<PrefetchCall> sink) {
        return prefetchCloudBatch(allCoords, List.of(), sink);
    }

    /**
     * Batch pre-fetches cloud-only data, then pressure-level cloud at the far points.
     *
     * <p>The cloud fetch is exactly that of the two-argument method, including its failure
     * behaviour. When it succeeds, the far points' pressure levels (850 to 200 hPa) are then
     * requested in a separate best-effort call, deduplicated by grid cell: any exception or null
     * response means no levels for that cell, and can never affect the cloud map. When the cloud
     * fetch fails, no pressure-level request is made and the empty cache is returned.
     *
     * @param allCoords raw [lat, lon] pairs (may contain duplicates)
     * @param farCoords the far-solar [lat, lon] points (may contain duplicates, may be empty)
     * @param sink      receives one call-level row for the cloud fetch and one for the pressure-level
     *                  fetch, or {@code null} to record nothing
     * @return a cache of cloud-only responses keyed by grid cell, with pressure levels attached
     */
    public CloudPointCache prefetchCloudBatch(List<double[]> allCoords, List<double[]> farCoords,
            Consumer<PrefetchCall> sink) {
        return prefetcher.cloudBatch(allCoords, farCoords, sink);
    }

    /**
     * Extracts directional cloud data from a pre-fetched {@link CloudPointCache}.
     * Falls back to {@code null} if any required point is missing from the cache.
     *
     * @param lat              observer latitude
     * @param lon              observer longitude
     * @param solarAzimuthDeg  compass bearing of the sun
     * @param solarEventTime   UTC time of the solar event
     * @param targetType       SUNRISE or SUNSET
     * @param cloudCache       pre-fetched cloud data cache
     * @return directional cloud data, or {@code null} if cache is incomplete
     */
    public DirectionalCloudData fetchDirectionalCloudDataFromCache(double lat, double lon,
            int solarAzimuthDeg, LocalDateTime solarEventTime, TargetType targetType,
            CloudPointCache cloudCache) {
        return CloudPointCacheReader.fetchDirectionalCloudDataFromCache(lat, lon, solarAzimuthDeg,
                solarEventTime, targetType, cloudCache);
    }

    /**
     * Extracts cloud approach data from a pre-fetched {@link CloudPointCache}.
     *
     * @param query      the observer, sun and wind the approach is read against
     * @param cloudCache pre-fetched cloud data cache
     * @return cloud approach data, or {@code null} if cache is incomplete
     */
    public CloudApproachData fetchCloudApproachDataFromCache(DirectionalCloudFetcher.ApproachQuery query,
            CloudPointCache cloudCache) {
        return CloudPointCacheReader.fetchCloudApproachDataFromCache(query, cloudCache);
    }

    /**
     * Fetches atmospheric data from the Open-Meteo APIs and extracts values for each full UTC
     * hour between {@code from} and {@code to} (both inclusive, truncated to the hour).
     *
     * <p>Makes a single pair of API calls for the full day and extracts data for each
     * hourly slot, so the cost is one request regardless of how many hours are covered.
     *
     * @param request  the forecast request (location, date, target type)
     * @param from     start of the window (truncated to hour)
     * @param to       end of the window (truncated to hour)
     * @return pre-processed atmospheric data for each full UTC hour in [from, to]
     */
    public List<AtmosphericData> getHourlyAtmosphericData(ForecastRequest request,
            LocalDateTime from, LocalDateTime to) {
        return getHourlyAtmosphericData(request, from, to, null);
    }

    /**
     * Fetches atmospheric data from the Open-Meteo APIs and extracts values for each full UTC
     * hour between {@code from} and {@code to} (both inclusive, truncated to the hour),
     * with optional job run tracking.
     *
     * <p>Makes a single pair of API calls for the full day and extracts data for each
     * hourly slot, so the cost is one request regardless of how many hours are covered.
     *
     * @param request  the forecast request (location, date, target type)
     * @param from     start of the window (truncated to hour)
     * @param to       end of the window (truncated to hour)
     * @param jobRun   the parent job run for metrics tracking, or {@code null}
     * @return pre-processed atmospheric data for each full UTC hour in [from, to]
     */
    public List<AtmosphericData> getHourlyAtmosphericData(ForecastRequest request,
            LocalDateTime from, LocalDateTime to, JobRunEntity jobRun) {
        LOG.info("Open-Meteo (hourly) <- {} {} to {}", request.locationName(), from, to);
        long startMs = System.currentTimeMillis();

        try {
            OpenMeteoForecastResponse forecast = openMeteoClient.fetchForecast(
                    request.latitude(), request.longitude());
            OpenMeteoAirQualityResponse airQuality = openMeteoClient.fetchAirQuality(
                    request.latitude(), request.longitude());

            LocalDateTime startHour = from.truncatedTo(ChronoUnit.HOURS);
            LocalDateTime endHour = to.truncatedTo(ChronoUnit.HOURS);
            List<AtmosphericData> slots = new ArrayList<>();
            LocalDateTime current = startHour;
            while (!current.isAfter(endHour)) {
                slots.add(OpenMeteoResponseParser.extractAtmosphericData(forecast, airQuality,
                        request.locationName(), current, request.targetType()));
                current = current.plusHours(1);
            }

            long durationMs = System.currentTimeMillis() - startMs;
            logForecastCalls(jobRun, request, durationMs, 200, CallOutcome.ok());

            LOG.info("Open-Meteo (hourly) -> {}: {} slots, {}ms",
                    request.locationName(), slots.size(), durationMs);
            return slots;
        } catch (Exception e) {
            logFailedForecastCalls(jobRun, request, System.currentTimeMillis() - startMs, e);
            throw e;
        }
    }

    /**
     * Fetches cloud cover at the solar and antisolar horizon points (113 km from observer),
     * plus a far-field solar sample at 226 km for horizon cloud structure detection.
     *
     * <p>Makes up to five additional Open-Meteo calls (cloud layers only): three for the
     * solar cone, one for the antisolar point, and one for the far solar point, plus one
     * separate best-effort call for the far point's eight pressure-level cloud values (850 to
     * 200 hPa, recorded, never prompted). That call's failure leaves only those eight
     * {@code null}. Returns
     * {@code null} if the core solar/antisolar fetches fail; the far fetch failing leaves
     * every far field (low, mid, high and the dark-hour trio) {@code null} and nothing else, not the
     * whole result.
     *
     * <p>From the same far-point response it also records, never prompted, the far mid and high
     * at the event's slot and the far low, mid and high at the dark-side hour (see
     * {@link TimeSlotUtils#darkSideIndex}), each read null-safely so a malformed series nulls
     * only that value.
     *
     * @param lat              observer latitude in decimal degrees
     * @param lon              observer longitude in decimal degrees
     * @param solarAzimuthDeg  compass bearing of the sun (sunrise or sunset azimuth)
     * @param solarEventTime   UTC time of the solar event (for finding the best hourly slot)
     * @param targetType       SUNRISE or SUNSET (determines slot selection direction)
     * @param jobRun           the parent job run for metrics tracking, or {@code null}
     * @return directional cloud data, or {@code null} if the fetch fails
     */
    public DirectionalCloudData fetchDirectionalCloudData(double lat, double lon,
            int solarAzimuthDeg, LocalDateTime solarEventTime, TargetType targetType,
            JobRunEntity jobRun) {
        return directionalCloudFetcher.fetchDirectional(lat, lon, solarAzimuthDeg, solarEventTime, targetType,
                jobRun);
    }

    /**
     * Fetches cloud approach risk data: a temporal trend at the solar horizon and an
     * upwind spatial sample.
     *
     * <p>Makes up to 2 additional Open-Meteo calls. Returns {@code null} gracefully on failure.
     *
     * @param query  the observer, sun and wind the approach is read against
     * @param jobRun the parent job run for metrics tracking, or {@code null}
     * @return cloud approach risk data, or {@code null} if the fetch fails
     */
    public CloudApproachData fetchCloudApproachData(DirectionalCloudFetcher.ApproachQuery query,
            JobRunEntity jobRun) {
        return directionalCloudFetcher.fetchApproach(query, jobRun);
    }

}
