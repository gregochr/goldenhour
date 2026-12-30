package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.HttpExchange;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import com.gregochr.goldenhour.util.GeoUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * Fetches Open-Meteo weather for a briefing cycle: the per-location forecast batch and the
 * solar-horizon cloud batch, both deduplicated by Open-Meteo grid cell.
 *
 * <p>This is the vendor-facing half of what used to live on {@link BriefingService}: batching
 * the calls, persisting grid coordinates discovered in the response, and recording API-call
 * metrics. {@code BriefingService} still decides which dates are briefed and which locations are
 * candidates — this class only answers "fetch the weather for these locations". See
 * {@code docs/engineering} (or the PR that introduced this split) for why: an Open-Meteo batching
 * change has no business reopening the class that owns caching, refresh orchestration and
 * briefing assembly.
 */
@Service
public class BriefingWeatherLoader {

    private static final Logger LOG = LoggerFactory.getLogger(BriefingWeatherLoader.class);

    /** Horizon offset distance in metres — geometric horizon for low cloud at ~1 km altitude. */
    private static final double HORIZON_OFFSET_METRES = 113_000.0;

    /** Fallback sunrise bearing (due east), used only when the solar azimuth cannot be computed. */
    private static final double FALLBACK_SUNRISE_BEARING = 90.0;

    /** Fallback sunset bearing (due west), used only when the solar azimuth cannot be computed. */
    private static final double FALLBACK_SUNSET_BEARING = 270.0;

    /** Sun and anti-sun, sunrise and sunset. */
    private static final int POINTS_PER_LOCATION = 4;

    private static final int HOURS_PER_DAY = 24;

    /** Keeps a held cycle cell's key apart from the briefing's own 0.25° keys. */
    private static final String HELD_KEY_PREFIX = "held:";

    private final OpenMeteoClient openMeteoClient;
    private final LocationRepository locationRepository;
    private final JobRunService jobRunService;
    private final ServedBriefingEpoch servedEpoch;
    private final SolarService solarService;
    private final RecentForecastCache recentForecastCache;
    private final RecentCloudCache recentCloudCache;

    /**
     * Constructs a {@code BriefingWeatherLoader}.
     *
     * @param openMeteoClient    resilient Open-Meteo API client
     * @param locationRepository repository for persisting grid coordinates discovered in responses
     * @param jobRunService      service for job run and API-call metrics tracking
     * @param servedEpoch        bumped after each grid-cell write
     * @param solarService       supplies the real sunrise and sunset azimuths for the horizon points
     * @param recentForecastCache the forecasts the cycle's batch prefetch already fetched, reused here
     * @param recentCloudCache    the cloud cells the cycle's batch prefetch already fetched, reused here
     */
    public BriefingWeatherLoader(OpenMeteoClient openMeteoClient,
            LocationRepository locationRepository, JobRunService jobRunService,
            ServedBriefingEpoch servedEpoch, SolarService solarService,
            RecentForecastCache recentForecastCache, RecentCloudCache recentCloudCache) {
        this.recentForecastCache = recentForecastCache;
        this.recentCloudCache = recentCloudCache;
        this.openMeteoClient = openMeteoClient;
        this.locationRepository = locationRepository;
        this.jobRunService = jobRunService;
        this.servedEpoch = servedEpoch;
        this.solarService = solarService;
    }

    /**
     * Fetches Open-Meteo forecast data for all locations sequentially, deduplicating by grid cell and
     * reusing what the cycle's batch prefetch already fetched.
     *
     * <p>Open-Meteo snaps coordinates to the nearest ~2 km grid point, so locations sharing
     * a grid cell get identical weather data. This method groups locations by
     * {@link RecentForecastCache#cellKey} (their stored grid cell, else their exact coordinates),
     * takes each group's forecast from the {@link RecentForecastCache} when the cycle fetched that
     * cell in the last 30 minutes, fetches the remaining groups in one batch, and fans each result
     * out to all members. When every group is reused there is no Open-Meteo call and no API-call
     * row. Fresh results are not written back to the cache. Grid coordinates discovered from a
     * response (reused or fetched) are persisted back to the location entity for future
     * deduplication.
     *
     * <p>Sequential fetching lets the {@code @RateLimiter} on
     * {@link OpenMeteoClient#fetchForecast} throttle calls naturally at 8/s with no
     * queuing pressure.
     *
     * @param locations the locations to fetch weather for
     * @param jobRun    the job run for API call tracking
     * @return list of location-weather pairs (forecast may be null on failure)
     */
    List<BriefingSlotBuilder.LocationWeather> fetchWeatherSequential(
            List<LocationEntity> locations, JobRunEntity jobRun) {

        Map<String, List<LocationEntity>> groups = groupByCell(locations);

        LOG.info("Briefing weather fetch: {} locations → {} grid cells",
                locations.size(), groups.size());

        CellPlan plan = planCells(groups);
        LOG.info("Briefing weather: {} of {} grid cells reused from the cycle's fetch, {} fetched",
                plan.forecasts().size(), groups.size(), plan.missKeys().size());

        if (!plan.coords().isEmpty() && !fetchMissingCells(plan, jobRun)) {
            return withoutGridCapture(locations, plan.forecasts());
        }
        return fanOutAndCaptureGrid(groups, plan.forecasts());
    }

    /** Group locations by cell key (grid cell, else exact coordinates), in first-seen order. */
    private static Map<String, List<LocationEntity>> groupByCell(List<LocationEntity> locations) {
        Map<String, List<LocationEntity>> groups = new LinkedHashMap<>();
        for (LocationEntity loc : locations) {
            groups.computeIfAbsent(RecentForecastCache.cellKey(loc), k -> new ArrayList<>()).add(loc);
        }
        return groups;
    }

    /** Reuse the cycle's forecast where it has one; one representative coordinate per miss. */
    private CellPlan planCells(Map<String, List<LocationEntity>> groups) {
        CellPlan plan = new CellPlan(new HashMap<>(), new ArrayList<>(), new ArrayList<>());
        for (Map.Entry<String, List<LocationEntity>> group : groups.entrySet()) {
            Optional<OpenMeteoForecastResponse> reused = recentForecastCache.get(group.getKey());
            if (reused.isPresent()) {
                plan.forecasts().put(group.getKey(), reused.get());
            } else {
                LocationEntity rep = group.getValue().getFirst();
                plan.missKeys().add(group.getKey());
                plan.coords().add(new double[]{rep.getLat(), rep.getLon()});
            }
        }
        return plan;
    }

    /**
     * Fetches the missing cells in one batch, records the API call and files each response under
     * its cell key in the plan's forecasts.
     *
     * @return {@code true} when the batch succeeded, {@code false} when it failed (the failure is
     *         logged and recorded as a failed API call)
     */
    private boolean fetchMissingCells(CellPlan plan, JobRunEntity jobRun) {
        List<String> missKeys = plan.missKeys();
        List<double[]> coords = plan.coords();
        long startMs = System.currentTimeMillis();
        try {
            List<OpenMeteoForecastResponse> responses =
                    openMeteoClient.fetchForecastBriefingBatch(coords);
            long durationMs = System.currentTimeMillis() - startMs;
            int populated = (int) responses.stream().filter(r -> r != null).count();
            LOG.info("Briefing weather fetch complete: {}/{} forecasts returned ({}ms)",
                    populated, coords.size(), durationMs);
            openMeteoClient.logUsageToday();
            boolean complete = populated == coords.size();
            jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_FORECAST,
                    HttpExchange.get("briefing-forecast-batch(" + coords.size() + ")",
                            durationMs, populated > 0 ? 200 : null),
                    CallOutcome.of(complete, complete ? null
                            : (coords.size() - populated) + " of " + coords.size()
                                    + " cells not fetched"));
            for (int i = 0; i < missKeys.size(); i++) {
                plan.forecasts().put(missKeys.get(i), responses.get(i));
            }
            return true;
        } catch (Exception e) {
            long durationMs = System.currentTimeMillis() - startMs;
            LOG.warn("Briefing weather batch fetch failed: {}", e.getMessage());
            jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_FORECAST,
                    HttpExchange.get("briefing-forecast-batch(" + coords.size() + ")", durationMs, null),
                    CallOutcome.failed(e.getMessage()));
            return false;
        }
    }

    /** Failed-batch result: every location paired with whatever the cycle already had for its cell. */
    private static List<BriefingSlotBuilder.LocationWeather> withoutGridCapture(
            List<LocationEntity> locations, Map<String, OpenMeteoForecastResponse> forecasts) {
        List<BriefingSlotBuilder.LocationWeather> failed = new ArrayList<>();
        for (LocationEntity loc : locations) {
            failed.add(new BriefingSlotBuilder.LocationWeather(
                    loc, forecasts.get(RecentForecastCache.cellKey(loc))));
        }
        return failed;
    }

    /** Fans each cell's forecast out to its members, persisting grid coordinates the response revealed. */
    private List<BriefingSlotBuilder.LocationWeather> fanOutAndCaptureGrid(
            Map<String, List<LocationEntity>> groups, Map<String, OpenMeteoForecastResponse> forecasts) {
        List<BriefingSlotBuilder.LocationWeather> results = new ArrayList<>();
        for (Map.Entry<String, List<LocationEntity>> group : groups.entrySet()) {
            OpenMeteoForecastResponse forecast = forecasts.get(group.getKey());
            if (forecast != null) {
                captureGridCoordinates(forecast, group.getValue());
            }
            for (LocationEntity loc : group.getValue()) {
                results.add(new BriefingSlotBuilder.LocationWeather(loc, forecast));
            }
        }
        return results;
    }

    /** Reused forecasts by cell key, plus the miss keys and their representative coordinates (parallel lists). */
    private record CellPlan(Map<String, OpenMeteoForecastResponse> forecasts, List<String> missKeys,
            List<double[]> coords) { }

    /**
     * Captures snapped grid coordinates from the Open-Meteo response and persists them
     * to any location in the group that doesn't yet have grid cell coordinates.
     *
     * @param forecast the Open-Meteo response containing snapped lat/lon
     * @param group    the locations sharing this grid cell
     */
    private void captureGridCoordinates(OpenMeteoForecastResponse forecast,
            List<LocationEntity> group) {
        if (forecast.getLatitude() == null || forecast.getLongitude() == null) {
            return;
        }
        List<LocationEntity> toSave = new ArrayList<>();
        for (LocationEntity loc : group) {
            if (!loc.hasGridCell()) {
                loc.setGridLat(forecast.getLatitude());
                loc.setGridLng(forecast.getLongitude());
                toSave.add(loc);
            }
        }
        if (!toSave.isEmpty()) {
            try {
                // Scoped per location: these entities are detached snapshots from a long-running
                // briefing build and must not rewrite any column but the grid cell.
                for (LocationEntity loc : toSave) {
                    locationRepository.updateGridCell(
                            loc.getId(), forecast.getLatitude(), forecast.getLongitude());
                    servedEpoch.bump();
                }
                LOG.debug("Captured grid cell {},{} for {} location(s)",
                        forecast.getLatitude(), forecast.getLongitude(), toSave.size());
            } catch (Exception e) {
                LOG.warn("Failed to persist grid coordinates: {}", e.getMessage());
            }
        }
    }

    /**
     * Fetches cloud-only data at the solar horizon point for each location+event combination.
     *
     * <p>Per location and event it samples 113 km toward the sun (the real sunrise or sunset
     * azimuth) and 113 km toward the anti-sun point (azimuth + 180°), so four points per
     * location.
     *
     * <p>Each point is first looked up, by {@link CloudPointCache#gridKey} (about 0.1°), in the
     * cloud cells the forecast cycle fetched in the last 30 minutes ({@link RecentCloudCache}). A
     * held cell is used only when it has every hour of the briefing window with all three cloud
     * layers. The other points are de-duplicated by the briefing's own 0.25° cell and fetched in a
     * single batch; when there are none, there is no Open-Meteo call and no API-call row. Fetched
     * responses are not written back to the cache.
     *
     * <p><strong>Declared input change:</strong> a reused reading comes from the cycle's finer
     * 0.1° cell, not the briefing's 0.25° one, so a horizon figure, and with it a verdict, can
     * differ slightly.
     *
     * <p>The azimuth is computed once per location and event on {@code referenceDate} (the first
     * briefing date) and reused for every date in the window: it drifts by under 1° a day, and a
     * per-date point would multiply the fetch. If the azimuth cannot be computed, that event falls
     * back to due east (sunrise) or due west (sunset).
     *
     * @param locations     the colour locations to compute horizon points for
     * @param referenceDate the first briefing date, used to compute the solar azimuths
     * @param jobRun        the job run for API call tracking
     * @return horizon cloud data lookup
     */
    HorizonCloudData fetchHorizonCloud(List<LocationEntity> locations, LocalDate referenceDate,
            JobRunEntity jobRun) {

        HorizonPlan plan = new HorizonPlan(referenceDate);
        Map<Long, Map<TargetType, String>> locationKeys = new HashMap<>();
        Map<Long, Map<TargetType, String>> antiSunKeys = new HashMap<>();

        for (LocationEntity loc : locations) {
            Map<TargetType, String> sunKeys = new HashMap<>();
            Map<TargetType, String> antiKeys = new HashMap<>();
            for (TargetType event : List.of(TargetType.SUNRISE, TargetType.SUNSET)) {
                double sunBearing = sunBearing(loc, event, referenceDate);
                sunKeys.put(event, registerPoint(plan, loc, sunBearing));
                antiKeys.put(event, registerPoint(plan, loc,
                        GeoUtils.antisolarBearing(sunBearing)));
            }
            locationKeys.put(loc.getId(), sunKeys);
            antiSunKeys.put(loc.getId(), antiKeys);
        }

        LOG.info("Horizon cloud: {} of {} points reused from the cycle's fetch, {} grid cells fetched for the rest",
                plan.reusedPoints, locations.size() * POINTS_PER_LOCATION, plan.misses.size());
        if (!plan.misses.isEmpty()) {
            fetchMissingHorizonCells(plan, jobRun);
        }
        return new HorizonCloudData(locationKeys, antiSunKeys, plan.responses);
    }

    /** Fetches the points no held cell covers, in one batch, and files each response under its key. */
    private void fetchMissingHorizonCells(HorizonPlan plan, JobRunEntity jobRun) {
        List<String> keys = new ArrayList<>(plan.misses.keySet());
        List<double[]> coords = keys.stream().map(plan.misses::get).toList();
        String label = "horizon-cloud-batch(" + coords.size() + ")";
        long startMs = System.currentTimeMillis();
        try {
            List<OpenMeteoForecastResponse> responses =
                    openMeteoClient.fetchCloudOnlyBatch(coords);
            long durationMs = System.currentTimeMillis() - startMs;
            int populated = (int) responses.stream().filter(r -> r != null).count();
            LOG.info("Horizon cloud fetch: {}/{} grid cells returned ({}ms)",
                    populated, coords.size(), durationMs);
            boolean complete = populated == coords.size();
            jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_FORECAST,
                    HttpExchange.get(label, durationMs, populated > 0 ? 200 : null),
                    CallOutcome.of(complete, complete ? null
                            : (coords.size() - populated) + " of " + coords.size() + " cells not fetched"));
            for (int i = 0; i < keys.size(); i++) {
                plan.responses.put(keys.get(i), responses.get(i));
            }
        } catch (Exception e) {
            long durationMs = System.currentTimeMillis() - startMs;
            LOG.warn("Horizon cloud batch fetch failed — continuing without the missing horizon data: {}",
                    e.getMessage());
            jobRunService.logApiCall(jobRun.getId(), ServiceName.OPEN_METEO_FORECAST,
                    HttpExchange.get(label, durationMs, null),
                    CallOutcome.failed(e.getMessage()));
        }
    }

    private double sunBearing(LocationEntity loc, TargetType event, LocalDate date) {
        try {
            return event == TargetType.SUNRISE
                    ? solarService.sunriseAzimuthDeg(loc.getLat(), loc.getLon(), date)
                    : solarService.sunsetAzimuthDeg(loc.getLat(), loc.getLon(), date);
        } catch (RuntimeException e) {
            LOG.debug("Solar azimuth unavailable for location {} {} — using fallback bearing: {}",
                    loc.getId(), event, e.getMessage());
            return event == TargetType.SUNRISE ? FALLBACK_SUNRISE_BEARING : FALLBACK_SUNSET_BEARING;
        }
    }

    /**
     * Resolves one horizon point to the key its response is filed under: a held cycle cell when one covers the
     * window, else the briefing's own cell, queued for fetching.
     */
    private String registerPoint(HorizonPlan plan, LocationEntity loc, double bearing) {
        double[] point = GeoUtils.offsetPoint(
                loc.getLat(), loc.getLon(), bearing, HORIZON_OFFSET_METRES);
        String cell = CloudPointCache.gridKey(point[0], point[1]);
        Optional<OpenMeteoForecastResponse> held = recentCloudCache.get(cell)
                .filter(response -> coversWindow(response, plan.from));
        if (held.isPresent()) {
            String key = HELD_KEY_PREFIX + cell;
            plan.responses.put(key, held.get());
            plan.reusedPoints++;
            return key;
        }
        String key = horizonGridKey(point);
        plan.misses.putIfAbsent(key, point);
        return key;
    }

    /** True when the response has every hour of the briefing window from {@code from}, with all three layers. */
    private static boolean coversWindow(OpenMeteoForecastResponse response, LocalDate from) {
        OpenMeteoForecastResponse.Hourly hourly = response.getHourly();
        if (hourly == null || hourly.getTime() == null) {
            return false;
        }
        int start = hourly.getTime().indexOf(from.atStartOfDay().toString());
        int end = start + ForecastHorizon.BRIEFING_WINDOW_DAYS * HOURS_PER_DAY;
        return start >= 0 && end <= hourly.getTime().size()
                && filled(hourly.getCloudCoverLow(), start, end)
                && filled(hourly.getCloudCoverMid(), start, end)
                && filled(hourly.getCloudCoverHigh(), start, end);
    }

    private static boolean filled(List<Integer> values, int start, int end) {
        return values != null && end <= values.size()
                && values.subList(start, end).stream().allMatch(Objects::nonNull);
    }

    /**
     * Rounds a coordinate to the nearest Open-Meteo grid cell (0.25° resolution).
     *
     * @param point [lat, lon] in decimal degrees
     * @return grid cell key string
     */
    static String horizonGridKey(double[] point) {
        return String.format("%.2f,%.2f",
                Math.round(point[0] * 4) / 4.0,
                Math.round(point[1] * 4) / 4.0);
    }

    /** The horizon collect phase: held responses, and the points still to fetch keyed by the 0.25° cell. */
    private static final class HorizonPlan {

        private final LocalDate from;
        private final Map<String, double[]> misses = new LinkedHashMap<>();
        private final Map<String, OpenMeteoForecastResponse> responses = new HashMap<>();
        private int reusedPoints;

        private HorizonPlan(LocalDate from) {
            this.from = from;
        }
    }

    /**
     * Lookup container for horizon cloud forecast data, keyed by location ID and event type.
     */
    record HorizonCloudData(Map<Long, Map<TargetType, String>> locationKeys,
            Map<Long, Map<TargetType, String>> antiSunKeys,
            Map<String, OpenMeteoForecastResponse> responseMap) {

        /**
         * Returns the horizon forecast for a given location and event type.
         *
         * @param locationId the location ID
         * @param eventType  SUNRISE or SUNSET
         * @return the horizon forecast response, or null if unavailable
         */
        OpenMeteoForecastResponse getForLocation(Long locationId, TargetType eventType) {
            return lookup(locationKeys, locationId, eventType);
        }

        /**
         * Returns the anti-sun horizon forecast for a given location and event type: the point
         * 113 km directly away from where that event's sun is.
         *
         * @param locationId the location ID
         * @param eventType  SUNRISE or SUNSET
         * @return the anti-sun horizon forecast response, or null if unavailable
         */
        OpenMeteoForecastResponse getAntiSunForLocation(Long locationId, TargetType eventType) {
            return lookup(antiSunKeys, locationId, eventType);
        }

        private OpenMeteoForecastResponse lookup(Map<Long, Map<TargetType, String>> keyMap,
                Long locationId, TargetType eventType) {
            Map<TargetType, String> keys = keyMap.get(locationId);
            if (keys == null) {
                return null;
            }
            String key = keys.get(eventType);
            return key != null ? responseMap.get(key) : null;
        }
    }
}
