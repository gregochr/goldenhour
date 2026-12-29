package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.NoaaSwpcClient;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.AuroraRegionSummary;
import com.gregochr.goldenhour.model.AuroraTonightSummary;
import com.gregochr.goldenhour.model.AuroraTomorrowSummary;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.MoonTransitionData;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.aurora.MoonTransitionCalculator;
import com.gregochr.goldenhour.service.evaluation.AuroraGlossService;
import com.gregochr.goldenhour.util.RegionGroupingUtils;
import com.gregochr.solarutils.LunarCalculator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Builds aurora summary sections for the daily briefing.
 *
 * <p>Tonight's summary comes from the in-memory {@link AuroraStateCache} FSM,
 * enriched with weather via {@link AuroraWeatherEnricher}: from the forecasts the briefing build holds,
 * else fetched from Open-Meteo.
 * Tomorrow's summary comes from a NOAA SWPC 3-day Kp forecast lookup with
 * per-region weather and verdicts.
 */
@Component
public class BriefingAuroraSummaryBuilder {

    private static final Logger LOG = LoggerFactory.getLogger(BriefingAuroraSummaryBuilder.class);

    /** How long a fetched answer for tonight's unheld cells is reused (5 minutes). */
    private static final long TONIGHT_CACHE_TTL_MS = 5 * 60 * 1000L;

    /** How long a fetched answer for tomorrow's unheld cells is reused (30 minutes). */
    private static final long TOMORROW_CACHE_TTL_MS = 30 * 60 * 1000L;

    /** Durham, UK — representative UK reference latitude for lunar calculations. */
    private static final double DURHAM_LAT = 54.776;

    /** Durham longitude. */
    private static final double DURHAM_LON = -1.575;

    private final AuroraStateCache auroraStateCache;
    private final NoaaSwpcClient noaaSwpcClient;
    private final AuroraWeatherEnricher weatherEnricher;
    private final LocationRepository locationRepository;
    private final LunarCalculator lunarCalculator;
    private final AuroraGlossService auroraGlossService;

    /** The weather the last fetching build served, read by the no-HTTP serve path. */
    private volatile Map<Long, AuroraWeatherEnricher.AuroraWeather> tonightWeatherCache;
    private volatile Map<Long, AuroraWeatherEnricher.AuroraWeather> tomorrowWeatherCache;

    /** The last Open-Meteo answer for cells a build did not hold, so a quick rebuild does not ask twice. */
    private volatile FetchedWeather tonightFetched;
    private volatile FetchedWeather tomorrowFetched;

    /**
     * Constructs a {@code BriefingAuroraSummaryBuilder}.
     *
     * @param auroraStateCache   aurora FSM cache for tonight's active-alert data
     * @param noaaSwpcClient     NOAA SWPC client for tomorrow's Kp forecast and solar wind
     * @param weatherEnricher    fetches the weather a build does not hold
     * @param locationRepository repository for finding Bortle-eligible locations
     * @param lunarCalculator    lunar position calculator for moon phase/illumination
     * @param auroraGlossService aurora gloss generation service
     */
    public BriefingAuroraSummaryBuilder(AuroraStateCache auroraStateCache,
            NoaaSwpcClient noaaSwpcClient,
            AuroraWeatherEnricher weatherEnricher,
            LocationRepository locationRepository,
            LunarCalculator lunarCalculator,
            AuroraGlossService auroraGlossService) {
        this.auroraStateCache = auroraStateCache;
        this.noaaSwpcClient = noaaSwpcClient;
        this.weatherEnricher = weatherEnricher;
        this.locationRepository = locationRepository;
        this.lunarCalculator = lunarCalculator;
        this.auroraGlossService = auroraGlossService;
    }

    /**
     * Builds tonight's aurora summary, reading weather from the build's forecasts and fetching from
     * Open-Meteo only the cells they cannot answer.
     * Returns {@code null} when the state machine is idle (no active alert), and also when an
     * admin simulation is active — this must never surface fake data as a real summary.
     *
     * @param locationWeathers the build's per-location weather pairings
     * @return tonight's aurora summary, or null
     */
    public AuroraTonightSummary buildAuroraTonight(List<BriefingSlotBuilder.LocationWeather> locationWeathers) {
        return buildAuroraTonight(true, locationWeathers);
    }

    /**
     * Builds tonight's aurora summary using only cached weather data (no HTTP calls).
     * Safe to call on the GET request path without blocking.
     *
     * @return tonight's aurora summary, or null
     */
    public AuroraTonightSummary buildAuroraTonightCached() {
        return buildAuroraTonight(false, List.of());
    }

    private AuroraTonightSummary buildAuroraTonight(boolean allowFetch,
            List<BriefingSlotBuilder.LocationWeather> locationWeathers) {
        // An admin's aurora simulation must never surface as a real tonight summary — not on the
        // (currently write-only) briefing payload, and not to AuroraHotTopicStrategy, which reads
        // this method's cached variant for the Plan cards' clear-location count and moon data.
        if (!auroraStateCache.isActive() || auroraStateCache.getSimulatedData() != null) {
            return null;
        }
        try {
            AlertLevel alertLevel = auroraStateCache.getCurrentLevel();
            Double kp = auroraStateCache.getLastTriggerKp();
            List<AuroraForecastScore> scores = auroraStateCache.getCachedScores();

            Map<Long, AuroraWeatherEnricher.AuroraWeather> weatherMap =
                    fetchTonightWeather(scores, allowFetch, locationWeathers);

            List<AuroraRegionSummary> regions = tonightRegions(scores, weatherMap);

            // Derive total clear count from the region summaries (which use fresh weather)
            int clearCount = regions.stream()
                    .mapToInt(AuroraRegionSummary::clearLocationCount)
                    .sum();
            // ...and the dark-sky total across the same regions — the "clear at X of Y" denominator.
            int totalDarkSkyCount = regions.stream()
                    .mapToInt(AuroraRegionSummary::totalDarkSkyLocations)
                    .sum();

            // Solar wind speed from NOAA cache
            Double solarWindSpeed = extractLatestSolarWindSpeed();

            // Moon transition data across tonight's dark window
            MoonTransitionData moon = computeMoonTransition();
            if (moon == null) {
                LOG.warn("Tonight moon transition returned null — aurora summary "
                        + "will have no moon data");
            }

            // Enrich GO regions with Claude-generated glosses
            if (allowFetch) {
                regions = enrichGlosses(regions, moon, alertLevel, kp);
            }

            return tonightSummary(alertLevel, kp, clearCount, totalDarkSkyCount, regions,
                    solarWindSpeed, moon);
        } catch (Exception e) {
            LOG.warn("Tonight aurora summary build failed: {}", e.getMessage());
            return null;
        }
    }

    /** Groups tonight's scores by region (falling back to the location name) and summarises each. */
    private List<AuroraRegionSummary> tonightRegions(List<AuroraForecastScore> scores,
            Map<Long, AuroraWeatherEnricher.AuroraWeather> weatherMap) {
        RegionGroupingUtils.GroupResult<AuroraForecastScore> grouped =
                RegionGroupingUtils.groupByRegion(scores, score ->
                        score.location().getRegion() != null
                                ? score.location().getRegion().getName()
                                : score.location().getName());

        return grouped.grouped().entrySet().stream()
                .map(e -> AuroraRegionAggregator.tonightRegion(e.getKey(), e.getValue(), weatherMap))
                .collect(Collectors.toList());
    }

    /** Enriches the regions with glosses; a failure is logged and the regions returned unchanged. */
    private List<AuroraRegionSummary> enrichGlosses(List<AuroraRegionSummary> regions,
            MoonTransitionData moon, AlertLevel alertLevel, Double kp) {
        try {
            return auroraGlossService.enrichGlosses(regions, moon, alertLevel, kp);
        } catch (Exception e) {
            LOG.warn("Aurora gloss enrichment failed — continuing without glosses: {}",
                    e.getMessage());
            return regions;
        }
    }

    /** Assembles tonight's summary; the moon fields are null when no moon data is available. */
    private static AuroraTonightSummary tonightSummary(AlertLevel alertLevel, Double kp,
            int clearCount, int totalDarkSkyCount, List<AuroraRegionSummary> regions,
            Double solarWindSpeed, MoonTransitionData moon) {
        return new AuroraTonightSummary(alertLevel, kp, clearCount, totalDarkSkyCount, regions,
                solarWindSpeed,
                moon != null ? moon.phase().name() : null,
                moon != null ? moon.illuminationPct() : null,
                moon != null ? moon.moonUpAtStart() : null,
                moon != null ? moon.windowQuality().name() : null,
                moon != null ? moon.moonRiseTime() : null,
                moon != null ? moon.moonSetTime() : null);
    }

    /**
     * Builds tomorrow night's aurora forecast summary, fetching from NOAA if needed. Weather is read from the
     * build's forecasts; Open-Meteo is asked only for the cells they cannot answer.
     *
     * @param locationWeathers the build's per-location weather pairings
     * @return tomorrow's aurora forecast summary, or null
     */
    public AuroraTomorrowSummary buildAuroraTomorrow(
            List<BriefingSlotBuilder.LocationWeather> locationWeathers) {
        return buildAuroraTomorrow(true, locationWeathers);
    }

    /**
     * Builds tomorrow night's aurora forecast summary using only cached data (no HTTP calls).
     * Safe to call on the GET request path without blocking.
     *
     * @return tomorrow's aurora forecast summary, or null
     */
    public AuroraTomorrowSummary buildAuroraTomorrowCached() {
        return buildAuroraTomorrow(false, List.of());
    }

    private AuroraTomorrowSummary buildAuroraTomorrow(boolean allowFetch,
            List<BriefingSlotBuilder.LocationWeather> locationWeathers) {
        try {
            List<KpForecast> forecast = allowFetch
                    ? noaaSwpcClient.fetchKpForecast()
                    : noaaSwpcClient.getCachedKpForecast();
            if (forecast == null || forecast.isEmpty()) {
                return null;
            }
            ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
            ZonedDateTime windowStart = now.plusHours(20);
            ZonedDateTime windowEnd = now.plusHours(48);

            double peakKp = forecast.stream()
                    .filter(f -> f.from().isBefore(windowEnd) && f.to().isAfter(windowStart))
                    .mapToDouble(KpForecast::kp)
                    .max()
                    .orElse(0.0);

            String label;
            if (peakKp >= 6) {
                label = "Potentially strong";
            } else if (peakKp >= 4) {
                label = "Worth watching";
            } else {
                label = "Quiet";
            }

            List<AuroraRegionSummary> regions = buildTomorrowRegions(now, allowFetch,
                    locationWeathers);

            // Moon data for tomorrow night's dark window
            MoonTransitionData moon = computeTomorrowMoonTransition();

            return new AuroraTomorrowSummary(peakKp, label,
                    AlertLevel.fromKp(peakKp).name(), regions,
                    moon != null ? moon.phase().name() : null,
                    moon != null ? moon.illuminationPct() : null);
        } catch (Exception e) {
            LOG.debug("Could not fetch tomorrow Kp forecast for briefing: {}", e.getMessage());
            return null;
        }
    }

    /**
     * Extracts the latest solar wind speed from NOAA cached data.
     *
     * @return solar wind speed in km/s, or {@code null} if unavailable
     */
    private Double extractLatestSolarWindSpeed() {
        List<SolarWindReading> readings = noaaSwpcClient.getCachedSolarWind();
        if (readings == null || readings.isEmpty()) {
            return null;
        }
        double speed = readings.get(readings.size() - 1).speedKmPerSec();
        return speed > 0 ? speed : null;
    }

    /**
     * Computes moon transition data across tonight's approximate dark window.
     * Uses 21:00–04:00 UTC as a reasonable heuristic when exact dusk/dawn
     * times are not available.
     *
     * @return moon transition data, or {@code null} on error
     */
    private MoonTransitionData computeMoonTransition() {
        try {
            ZonedDateTime utcNow = ZonedDateTime.now(ZoneOffset.UTC);
            ZonedDateTime dusk;
            ZonedDateTime dawn;
            if (utcNow.getHour() >= 6) {
                dusk = utcNow.toLocalDate().atTime(21, 0).atZone(ZoneOffset.UTC);
                dawn = utcNow.toLocalDate().plusDays(1).atTime(4, 0).atZone(ZoneOffset.UTC);
            } else {
                dusk = utcNow.toLocalDate().minusDays(1).atTime(21, 0).atZone(ZoneOffset.UTC);
                dawn = utcNow.toLocalDate().atTime(4, 0).atZone(ZoneOffset.UTC);
            }
            TonightWindow window = new TonightWindow(dusk, dawn);
            return MoonTransitionCalculator.calculate(
                    lunarCalculator, window, DURHAM_LAT, DURHAM_LON);
        } catch (Exception e) {
            LOG.warn("Tonight moon transition calculation failed: {}", e.getMessage(), e);
            return null;
        }
    }

    /**
     * Computes moon transition data for tomorrow night's approximate dark window
     * (21:00–04:00 UTC, one day ahead of tonight's window).
     *
     * @return moon transition data, or {@code null} on error
     */
    private MoonTransitionData computeTomorrowMoonTransition() {
        try {
            ZonedDateTime utcNow = ZonedDateTime.now(ZoneOffset.UTC);
            ZonedDateTime dusk;
            ZonedDateTime dawn;
            if (utcNow.getHour() >= 6) {
                dusk = utcNow.toLocalDate().plusDays(1).atTime(21, 0)
                        .atZone(ZoneOffset.UTC);
                dawn = utcNow.toLocalDate().plusDays(2).atTime(4, 0)
                        .atZone(ZoneOffset.UTC);
            } else {
                dusk = utcNow.toLocalDate().atTime(21, 0).atZone(ZoneOffset.UTC);
                dawn = utcNow.toLocalDate().plusDays(1).atTime(4, 0)
                        .atZone(ZoneOffset.UTC);
            }
            TonightWindow window = new TonightWindow(dusk, dawn);
            return MoonTransitionCalculator.calculate(
                    lunarCalculator, window, DURHAM_LAT, DURHAM_LON);
        } catch (Exception e) {
            LOG.warn("Tomorrow moon transition calculation failed: {}",
                    e.getMessage(), e);
            return null;
        }
    }

    /**
     * Returns tonight's weather: for a build, from its forecasts plus any cells that must be fetched; for the
     * serve path, whatever the last build served.
     *
     * @param scores           aurora forecast scores with location references
     * @param allowFetch       if false, returns stale/empty data instead of making HTTP calls
     * @param locationWeathers the build's per-location weather pairings
     */
    private Map<Long, AuroraWeatherEnricher.AuroraWeather> fetchTonightWeather(
            List<AuroraForecastScore> scores, boolean allowFetch,
            List<BriefingSlotBuilder.LocationWeather> locationWeathers) {
        if (!allowFetch) {
            Map<Long, AuroraWeatherEnricher.AuroraWeather> cached = tonightWeatherCache;
            return cached != null ? cached : Map.of();
        }
        try {
            List<LocationEntity> locations = scores.stream()
                    .map(AuroraForecastScore::location)
                    .toList();
            // Use midnight UTC tonight — the middle of the aurora viewing window
            ZonedDateTime utcNow = ZonedDateTime.now(ZoneOffset.UTC);
            ZonedDateTime targetHour = utcNow.getHour() >= 6
                    ? utcNow.toLocalDate().plusDays(1).atStartOfDay(ZoneOffset.UTC)
                    : utcNow.toLocalDate().atStartOfDay(ZoneOffset.UTC);
            Weather weather = weatherFor(locations, targetHour, locationWeathers,
                    tonightFetched, TONIGHT_CACHE_TTL_MS);
            tonightFetched = weather.fetched();
            tonightWeatherCache = weather.byLocation();
            return weather.byLocation();
        } catch (Exception e) {
            LOG.debug("Tonight aurora weather enrichment failed: {}", e.getMessage());
            return Map.of();
        }
    }

    /**
     * Held forecasts first, so a build never shows older weather than it holds. Places they cannot answer
     * take the last fetched answer when it covers them, for the same hour, inside {@code ttlMs}; otherwise
     * they are fetched.
     */
    private Weather weatherFor(List<LocationEntity> locations, ZonedDateTime targetHour,
            List<BriefingSlotBuilder.LocationWeather> locationWeathers, FetchedWeather last, long ttlMs) {
        Map<Long, AuroraWeatherEnricher.AuroraWeather> byLocation = new HashMap<>(
                AuroraWeatherEnricher.fromForecasts(locations, targetHour,
                        RecentForecastCache.byCell(locationWeathers)));
        List<LocationEntity> missing = locations.stream()
                .filter(loc -> !byLocation.containsKey(loc.getId()))
                .toList();
        if (missing.isEmpty()) {
            return new Weather(byLocation, last);
        }
        Set<Long> missingIds = missing.stream().map(LocationEntity::getId).collect(Collectors.toSet());
        long nowMs = System.currentTimeMillis();
        FetchedWeather fetched = last;
        if (fetched == null || nowMs - fetched.atMs() >= ttlMs || !fetched.targetHour().equals(targetHour)
                || !fetched.asked().containsAll(missingIds)) {
            fetched = new FetchedWeather(targetHour, missingIds,
                    weatherEnricher.fetchWeather(missing, targetHour), nowMs);
        }
        for (Long id : missingIds) {
            AuroraWeatherEnricher.AuroraWeather w = fetched.byLocation().get(id);
            if (w != null) {
                byLocation.put(id, w);
            }
        }
        return new Weather(byLocation, fetched);
    }

    /** One Open-Meteo answer: the hour and places asked for, what came back, and when. */
    private record FetchedWeather(ZonedDateTime targetHour, Set<Long> asked,
            Map<Long, AuroraWeatherEnricher.AuroraWeather> byLocation, long atMs) {
    }

    /** A build's weather, with the fetched answer to remember. */
    private record Weather(Map<Long, AuroraWeatherEnricher.AuroraWeather> byLocation, FetchedWeather fetched) {
    }

    /**
     * Builds per-region summaries for tomorrow using Bortle-eligible locations
     * with weather enrichment.
     */
    private List<AuroraRegionSummary> buildTomorrowRegions(ZonedDateTime now,
            boolean allowFetch, List<BriefingSlotBuilder.LocationWeather> locationWeathers) {
        try {
            List<LocationEntity> bortleLocations =
                    locationRepository.findByBortleClassIsNotNullAndEnabledTrue();
            if (bortleLocations.isEmpty()) {
                return null;
            }

            Map<Long, AuroraWeatherEnricher.AuroraWeather> weatherMap =
                    fetchTomorrowWeather(bortleLocations, now, allowFetch, locationWeathers);

            RegionGroupingUtils.GroupResult<LocationEntity> grouped =
                    RegionGroupingUtils.groupByRegion(bortleLocations, loc ->
                            loc.getRegion() != null
                                    ? loc.getRegion().getName() : loc.getName());

            return grouped.grouped().entrySet().stream()
                    .map(e -> AuroraRegionAggregator.tomorrowRegion(
                            e.getKey(), e.getValue(), weatherMap))
                    .collect(Collectors.toList());
        } catch (Exception e) {
            LOG.debug("Tomorrow aurora region enrichment failed: {}", e.getMessage());
            return null;
        }
    }

    /**
     * Returns tomorrow's weather: for a build, from its forecasts plus any cells that must be fetched; for the
     * serve path, whatever the last build served.
     *
     * @param locations        Bortle-eligible locations
     * @param now              current UTC time
     * @param allowFetch       if false, returns stale/empty data instead of making HTTP calls
     * @param locationWeathers the build's per-location weather pairings
     */
    private Map<Long, AuroraWeatherEnricher.AuroraWeather> fetchTomorrowWeather(
            List<LocationEntity> locations, ZonedDateTime now, boolean allowFetch,
            List<BriefingSlotBuilder.LocationWeather> locationWeathers) {
        if (!allowFetch) {
            Map<Long, AuroraWeatherEnricher.AuroraWeather> cached = tomorrowWeatherCache;
            return cached != null ? cached : Map.of();
        }
        // Use midnight UTC of tomorrow night (2 nights ahead if afternoon, 1 if early morning)
        ZonedDateTime targetHour = now.getHour() >= 6
                ? now.toLocalDate().plusDays(2).atStartOfDay(ZoneOffset.UTC)
                : now.toLocalDate().plusDays(1).atStartOfDay(ZoneOffset.UTC);
        Weather weather = weatherFor(locations, targetHour, locationWeathers,
                tomorrowFetched, TOMORROW_CACHE_TTL_MS);
        tomorrowFetched = weather.fetched();
        tomorrowWeatherCache = weather.byLocation();
        return weather.byLocation();
    }
}
