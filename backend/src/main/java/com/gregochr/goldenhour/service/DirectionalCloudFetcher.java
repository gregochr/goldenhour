package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.CloudApproachData;
import com.gregochr.goldenhour.model.DirectionalCloudData;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.model.SolarCloudTrend;
import com.gregochr.goldenhour.model.UpwindCloudSample;
import com.gregochr.goldenhour.util.GeoUtils;
import com.gregochr.goldenhour.util.TimeSlotUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * The live directional-cloud and cloud-approach fetches of {@link OpenMeteoService}: the five-point batch
 * (solar cone, antisolar, far solar) with its separate best-effort pressure-level call, and the solar-cone
 * trend with an optional upwind sample. Both record their calls on the job run when one is supplied.
 *
 * <p>Extracted from {@code OpenMeteoService}; behaviour, call order, job-run rows and log text are
 * unchanged, and it logs under the service's logger name so log filters keep matching.
 */
final class DirectionalCloudFetcher {

    private static final Logger LOG = LoggerFactory.getLogger(OpenMeteoService.class);

    private static final String DIRECTIONAL_LABEL = "directional-cloud-batch(5)";

    private final OpenMeteoClient openMeteoClient;
    private final JobRunService jobRunService;

    /**
     * Creates a fetcher over the client and the job-run recorder.
     *
     * @param openMeteoClient resilient client for Open-Meteo API calls
     * @param jobRunService   service for recording API call metrics
     */
    DirectionalCloudFetcher(OpenMeteoClient openMeteoClient, JobRunService jobRunService) {
        this.openMeteoClient = openMeteoClient;
        this.jobRunService = jobRunService;
    }

    /**
     * What a cloud-approach fetch is asked for: the observer, the sun and the wind it is read against.
     *
     * @param lat             observer latitude
     * @param lon             observer longitude
     * @param solarAzimuthDeg compass bearing of the sun
     * @param solarEventTime  UTC time of the solar event
     * @param currentTime     current UTC time (for upwind distance calculation)
     * @param targetType      SUNRISE or SUNSET
     * @param windFromDeg     wind-from bearing in degrees
     * @param windSpeedMs     wind speed in m/s
     */
    record ApproachQuery(double lat, double lon, int solarAzimuthDeg, LocalDateTime solarEventTime,
            LocalDateTime currentTime, TargetType targetType, int windFromDeg, double windSpeedMs) {
    }

    /** The mean low, mid and high cloud over the solar cone. */
    private record ConeCloud(int low, int mid, int high) {
    }

    /** The antisolar hourly block and its best slot; its values are read when the result is built. */
    private record AntisolarSlot(OpenMeteoForecastResponse.Hourly hourly, int index) {

        Integer low() {
            return hourly.getCloudCoverLow().get(index);
        }

        Integer mid() {
            return hourly.getCloudCoverMid().get(index);
        }

        Integer high() {
            return hourly.getCloudCoverHigh().get(index);
        }
    }

    /** The far-solar layers at the event slot and at the dark-side hour; each null when unreadable. */
    private record FarSolarCloud(Integer low, Integer mid, Integer high, Integer lowDark, Integer midDark,
            Integer highDark) {

        static final FarSolarCloud NONE = new FarSolarCloud(null, null, null, null, null, null);
    }

    /** The upwind sampling point (null when none is warranted) and its distance in metres. */
    private record UpwindProbe(double[] point, double distanceM) {

        static final UpwindProbe NONE = new UpwindProbe(null, 0);
    }

    /**
     * Fetches cloud cover at the solar and antisolar horizon points, plus the far-field solar sample and, in
     * a separate best-effort call, its pressure-level cloud values. Returns {@code null} if the core
     * fetches fail; the far fetch failing leaves only the far fields {@code null}.
     *
     * @param lat             observer latitude in decimal degrees
     * @param lon             observer longitude in decimal degrees
     * @param solarAzimuthDeg compass bearing of the sun
     * @param solarEventTime  UTC time of the solar event
     * @param targetType      SUNRISE or SUNSET
     * @param jobRun          the parent job run for metrics tracking, or {@code null}
     * @return directional cloud data, or {@code null} if the fetch fails
     */
    DirectionalCloudData fetchDirectional(double lat, double lon, int solarAzimuthDeg,
            LocalDateTime solarEventTime, TargetType targetType, JobRunEntity jobRun) {
        // Build batch: [cone0, cone1, cone2, antisolar, far-solar] via the shared geometry.
        List<double[]> coords =
                DirectionalSamplingGeometry.computeDirectionalCloudPoints(lat, lon, solarAzimuthDeg);

        LOG.info("Directional cloud batch fetch: 5 points (solar cone {}±{}deg, antisolar, far-solar)",
                solarAzimuthDeg, DirectionalSamplingGeometry.SOLAR_CONE_HALF_ANGLE_DEG);

        long startMs = System.currentTimeMillis();
        try {
            List<OpenMeteoForecastResponse> responses = openMeteoClient.fetchCloudOnlyBatch(coords);

            ConeCloud solar = coneCloud(responses, solarEventTime, targetType);
            AntisolarSlot antisolar = antisolarSlot(responses, solarEventTime, targetType);
            FarSolarCloud far = farSolarCloud(responses, solarEventTime, targetType);

            long durationMs = System.currentTimeMillis() - startMs;
            if (jobRun != null) {
                jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_FORECAST,
                        HttpExchange.get(DIRECTIONAL_LABEL, durationMs, 200),
                        CallOutcome.ok());
            }

            // Pressure-level cloud at the far point: one separate best-effort call, never fatal.
            Integer[] levels = fetchFarPressureLevels(
                    DirectionalSamplingGeometry.computeDirectionalCloudPoints(lat, lon, solarAzimuthDeg)
                            .get(DirectionalSamplingGeometry.FAR_SOLAR_POINT_INDEX),
                    solarEventTime, targetType, jobRun);

            DirectionalCloudData result = new DirectionalCloudData(
                    solar.low(), solar.mid(), solar.high(),
                    antisolar.low(), antisolar.mid(), antisolar.high(),
                    far.low(), far.mid(), far.high(), far.lowDark(), far.midDark(), far.highDark(),
                    levels[0], levels[1], levels[2], levels[3], levels[4], levels[5],
                    levels[6], levels[7]);

            logDirectional(result, durationMs);
            return result;
        } catch (Exception e) {
            long durationMs = System.currentTimeMillis() - startMs;
            LOG.warn("Directional cloud batch fetch failed ({}ms), falling back to layer inference: {}",
                    durationMs, e.getMessage());
            if (jobRun != null) {
                jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_FORECAST,
                        HttpExchange.get(DIRECTIONAL_LABEL, durationMs, OpenMeteoFailures.responseStatus(e)),
                        CallOutcome.failed(e.getMessage()));
            }
            return null;
        }
    }

    /** The integer mean of the solar cone points' low, mid and high cloud at the event's best slot. */
    private static ConeCloud coneCloud(List<OpenMeteoForecastResponse> responses,
            LocalDateTime solarEventTime, TargetType targetType) {
        int solarLowSum = 0;
        int solarMidSum = 0;
        int solarHighSum = 0;
        for (int i = 0; i < DirectionalSamplingGeometry.SOLAR_CONE_POINT_COUNT; i++) {
            OpenMeteoForecastResponse f = responses.get(i);
            int idx = TimeSlotUtils.findBestIndex(f.getHourly().getTime(), solarEventTime, targetType);
            OpenMeteoForecastResponse.Hourly h = f.getHourly();
            solarLowSum += h.getCloudCoverLow().get(idx);
            solarMidSum += h.getCloudCoverMid().get(idx);
            solarHighSum += h.getCloudCoverHigh().get(idx);
        }
        return new ConeCloud(solarLowSum / DirectionalSamplingGeometry.SOLAR_CONE_POINT_COUNT,
                solarMidSum / DirectionalSamplingGeometry.SOLAR_CONE_POINT_COUNT,
                solarHighSum / DirectionalSamplingGeometry.SOLAR_CONE_POINT_COUNT);
    }

    /** The antisolar point (index 3) and the slot nearest the event; its values are read later. */
    private static AntisolarSlot antisolarSlot(List<OpenMeteoForecastResponse> responses,
            LocalDateTime solarEventTime, TargetType targetType) {
        OpenMeteoForecastResponse antisolarForecast =
                responses.get(DirectionalSamplingGeometry.ANTISOLAR_POINT_INDEX);
        int antisolarIdx = TimeSlotUtils.findBestIndex(antisolarForecast.getHourly().getTime(),
                solarEventTime, targetType);
        return new AntisolarSlot(antisolarForecast.getHourly(), antisolarIdx);
    }

    /**
     * The far solar point (index 4) at the event slot and the dark-side hour. Parse failures are treated
     * gracefully: whatever was read before the failure is kept, the rest is null.
     */
    private static FarSolarCloud farSolarCloud(List<OpenMeteoForecastResponse> responses,
            LocalDateTime solarEventTime, TargetType targetType) {
        Integer farSolarLow = null;
        try {
            OpenMeteoForecastResponse farForecast =
                    responses.get(DirectionalSamplingGeometry.FAR_SOLAR_POINT_INDEX);
            OpenMeteoForecastResponse.Hourly fh = farForecast.getHourly();
            int farIdx = TimeSlotUtils.findBestIndex(fh.getTime(), solarEventTime, targetType);
            farSolarLow = fh.getCloudCoverLow().get(farIdx);
            // Recorded, never prompted: null-safe reads that cannot throw.
            int darkIdx = TimeSlotUtils.darkSideIndex(farIdx, targetType);
            return new FarSolarCloud(farSolarLow,
                    OpenMeteoResponseParser.integerAt(fh.getCloudCoverMid(), farIdx),
                    OpenMeteoResponseParser.integerAt(fh.getCloudCoverHigh(), farIdx),
                    OpenMeteoResponseParser.integerAt(fh.getCloudCoverLow(), darkIdx),
                    OpenMeteoResponseParser.integerAt(fh.getCloudCoverMid(), darkIdx),
                    OpenMeteoResponseParser.integerAt(fh.getCloudCoverHigh(), darkIdx));
        } catch (Exception e) {
            LOG.warn("Far solar extraction failed, strip detection unavailable: {}", e.getMessage());
            return new FarSolarCloud(farSolarLow, null, null, null, null, null);
        }
    }

    private static void logDirectional(DirectionalCloudData result, long durationMs) {
        LOG.info("Directional cloud -> solar(avg3): L{}% M{}% H{}%, antisolar: L{}% M{}% H{}%, "
                + "farSolar: L{}% M{}% H{}%, farSolar dark hour: L{}% M{}% H{}%, "
                + "farSolar levels 850/700/600/500/400/300/250/200 hPa: {}/{}/{}/{}/{}/{}/{}/{}% "
                + "({}ms for the cloud calls, excluding the separate pressure-level call)",
                result.solarLowCloudPercent(), result.solarMidCloudPercent(),
                result.solarHighCloudPercent(),
                result.antisolarLowCloudPercent(), result.antisolarMidCloudPercent(),
                result.antisolarHighCloudPercent(),
                result.farSolarLowCloudPercent(), result.farSolarMidCloudPercent(),
                result.farSolarHighCloudPercent(),
                result.farSolarLowCloudPercentDarkHour(),
                result.farSolarMidCloudPercentDarkHour(),
                result.farSolarHighCloudPercentDarkHour(),
                result.farSolarCloud850hPa(), result.farSolarCloud700hPa(),
                result.farSolarCloud600hPa(), result.farSolarCloud500hPa(),
                result.farSolarCloud400hPa(), result.farSolarCloud300hPa(),
                result.farSolarCloud250hPa(), result.farSolarCloud200hPa(), durationMs);
    }

    /**
     * Best-effort pressure-level cloud fetch for the single far point. Never throws: any exception
     * or null response yields eight nulls.
     */
    private Integer[] fetchFarPressureLevels(double[] farPoint, LocalDateTime solarEventTime,
            TargetType targetType, JobRunEntity jobRun) {
        String endpoint = "pressure-level-cloud(1)";
        long startMs = System.currentTimeMillis();
        try {
            List<OpenMeteoForecastResponse> responses =
                    openMeteoClient.fetchPressureLevelCloudBatch(List.of(farPoint));
            long durationMs = System.currentTimeMillis() - startMs;
            Integer[] levels = responses == null || responses.isEmpty()
                    ? new Integer[CloudPointCacheReader.PRESSURE_LEVEL_COUNT]
                    : CloudPointCacheReader.readPressureLevels(responses.get(0), solarEventTime,
                            targetType);
            boolean gotCell = responses != null && !responses.isEmpty() && responses.get(0) != null;
            try {
                if (responses == null || responses.isEmpty()) {
                    // An empty answer carries no levels: record it as a failed call.
                    logPressureLevelCall(jobRun, endpoint, durationMs, 200, false,
                            "empty pressure-level response");
                } else if (gotCell) {
                    logPressureLevelCall(jobRun, endpoint, durationMs, 200, true, null);
                } else {
                    logPressureLevelCall(jobRun, endpoint, durationMs, 200, false,
                            "no pressure-level data");
                }
            } catch (Exception logFailure) {
                LOG.warn("Pressure-level cloud call could not be logged: {}", logFailure.getMessage());
            }
            return levels;
        } catch (Exception e) {
            long durationMs = System.currentTimeMillis() - startMs;
            LOG.warn("Pressure-level cloud fetch failed ({}ms), no levels recorded: {}",
                    durationMs, e.getMessage());
            try {
                logPressureLevelCall(jobRun, endpoint, durationMs, OpenMeteoFailures.responseStatus(e), false,
                        e.getMessage());
            } catch (Exception logFailure) {
                LOG.warn("Pressure-level cloud call could not be logged: {}", logFailure.getMessage());
            }
            return new Integer[CloudPointCacheReader.PRESSURE_LEVEL_COUNT];
        }
    }

    private void logPressureLevelCall(JobRunEntity jobRun, String endpoint, long durationMs,
            Integer status, boolean succeeded, String error) {
        if (jobRun != null) {
            jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_FORECAST,
                    HttpExchange.get(endpoint, durationMs, status),
                    CallOutcome.of(succeeded, error));
        }
    }

    /**
     * Fetches cloud approach risk data: a temporal trend across the solar cone and an upwind spatial
     * sample. Makes up to 2 additional Open-Meteo calls and returns {@code null} gracefully on failure.
     *
     * @param query  the observer, sun and wind the approach is read against
     * @param jobRun the parent job run for metrics tracking, or {@code null}
     * @return cloud approach risk data, or {@code null} if the fetch fails
     */
    CloudApproachData fetchApproach(ApproachQuery query, JobRunEntity jobRun) {
        try {
            // Sample the trend across the whole solar cone rather than the centre bearing alone —
            // isBuilding() feeds an absolute rating ceiling, so it must not turn on one grid cell.
            List<double[]> conePoints = DirectionalSamplingGeometry.computeSolarConePoints(
                    query.lat(), query.lon(), query.solarAzimuthDeg());
            UpwindProbe upwind = upwindProbe(query);

            // Batch fetch: solar cone points + optional upwind point
            List<double[]> coords = new ArrayList<>(conePoints);
            if (upwind.point() != null) {
                coords.add(upwind.point());
            }

            long startMs = System.currentTimeMillis();
            List<OpenMeteoForecastResponse> responses = openMeteoClient.fetchCloudOnlyBatch(coords);
            long durationMs = System.currentTimeMillis() - startMs;
            if (jobRun != null) {
                jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_FORECAST,
                        HttpExchange.get("cloud-approach-batch(" + coords.size() + ")", durationMs, 200),
                        CallOutcome.ok());
            }

            SolarCloudTrend trend = coneTrend(conePoints.size(), responses, query);
            if (trend == null) {
                return null;
            }
            return new CloudApproachData(trend, upwindSample(conePoints.size(), upwind, responses, query));
        } catch (Exception e) {
            LOG.warn("Cloud approach data fetch failed, continuing without: {}", e.getMessage());
            if (jobRun != null) {
                jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_FORECAST,
                        HttpExchange.get("cloud-approach-batch", 0L, OpenMeteoFailures.responseStatus(e)),
                        CallOutcome.failed(e.getMessage()));
            }
            return null;
        }
    }

    /** Whether an upwind sample is wanted (the event is ahead, the wind blows, far enough) and where. */
    private static UpwindProbe upwindProbe(ApproachQuery query) {
        long secondsToEvent = Duration.between(query.currentTime(), query.solarEventTime()).getSeconds();
        if (secondsToEvent <= 0 || query.windSpeedMs() <= 0) {
            return UpwindProbe.NONE;
        }
        double upwindDistanceM = Math.min(query.windSpeedMs() * secondsToEvent,
                DirectionalSamplingGeometry.MAX_UPWIND_DISTANCE_M);
        if (upwindDistanceM < DirectionalSamplingGeometry.MIN_UPWIND_DISTANCE_M) {
            return new UpwindProbe(null, upwindDistanceM);
        }
        return new UpwindProbe(GeoUtils.offsetPoint(query.lat(), query.lon(), query.windFromDeg(),
                upwindDistanceM), upwindDistanceM);
    }

    /** The average trend over the cone's responses, or null when none of them gave a slot. */
    private static SolarCloudTrend coneTrend(int conePointCount, List<OpenMeteoForecastResponse> responses,
            ApproachQuery query) {
        List<SolarCloudTrend> coneTrends = new ArrayList<>(conePointCount);
        for (int i = 0; i < conePointCount && i < responses.size(); i++) {
            coneTrends.add(OpenMeteoResponseParser.extractSolarTrend(
                    responses.get(i), query.solarEventTime(), query.targetType()));
        }
        return SolarCloudTrend.average(coneTrends);
    }

    /** The upwind sample read from the response after the cone's, or null when none was asked for or came back. */
    private static UpwindCloudSample upwindSample(int conePointCount, UpwindProbe upwind,
            List<OpenMeteoForecastResponse> responses, ApproachQuery query) {
        if (upwind.point() == null || responses.size() <= conePointCount) {
            return null;
        }
        return OpenMeteoResponseParser.extractUpwindSample(responses.get(conePointCount),
                query.solarEventTime(), query.currentTime(),
                query.targetType(), (int) (upwind.distanceM() / 1000), query.windFromDeg());
    }
}
