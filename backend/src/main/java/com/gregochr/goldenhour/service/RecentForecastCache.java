package com.gregochr.goldenhour.service;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Ticker;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * The forecast each grid cell was last fetched with by a forecast cycle's batch prefetch, kept so the
 * cycle's briefing can reuse it instead of fetching the same cells from Open-Meteo again
 * ({@code docs/engineering/open-meteo-budget-plan.md}, Phase 1).
 *
 * <p>The same {@link #cellKey} also indexes the build's own forecasts ({@link #byCell}) for the aurora and
 * meteor steps.
 *
 * <p>One direction only: {@code BatchWeatherPrefetcher} writes; {@code BriefingWeatherLoader} and, at the end of
 * the afternoon and evening cycles, {@code AstroConditionsService} read. Neither writes its own fetches back,
 * and the cycle's ratings never read.
 *
 * <p><strong>Why 30 minutes:</strong> the cycle's batch wait is at most 15 minutes and the evening
 * refresh's was 13, so the briefing the cycle chains always lands inside the window. A briefing built
 * outside a cycle within 30 minutes of one also reuses, which is the same freshness the cycle itself
 * scores with. When a cycle outlasts the window (a long evening batch wait), the astro scoring after it finds
 * nothing held and fetches each dark-sky cell again: an extra Open-Meteo cost, not a different result.
 *
 * <p><strong>Declared input change:</strong> within a {@code cell:} group the cycle fetched at its first
 * candidate's coordinates and the briefing would have fetched at its first location's. With no
 * {@code elevation} parameter Open-Meteo downscales temperature by each point's elevation, so a reused
 * response can shift the briefing's temperature and apparent temperature slightly, and it is some
 * 10 to 15 minutes older than a fresh fetch.
 *
 * <p><strong>Shared and read-only:</strong> a cached response is the very object the cycle holds, so
 * every reader must treat it, and its {@code Hourly} lists, as read-only. The response classes carry
 * setters, but nothing in {@code src/main} calls them on a fetched response.
 *
 * <p>The cache is in memory: a restart empties it and costs one extra fetch.
 */
@Component
public class RecentForecastCache {

    /** How long a response stays reusable after it was written. */
    static final Duration TTL = Duration.ofMinutes(30);

    /** Upper bound on entries: distinct grid cells plus cell-less locations (about 15-25 MB at 209 cells). */
    static final long MAX_ENTRIES = 500;

    private final Cache<String, OpenMeteoForecastResponse> cache;

    /** Creates a cache on the system clock. */
    @Autowired
    public RecentForecastCache() {
        this(Ticker.systemTicker());
    }

    /**
     * Creates a cache on the given ticker (tests).
     *
     * @param ticker the time source that drives expiry
     */
    RecentForecastCache(Ticker ticker) {
        this.cache = Caffeine.newBuilder()
                .expireAfterWrite(TTL)
                .maximumSize(MAX_ENTRIES)
                .ticker(ticker)
                .build();
    }

    /**
     * The cache key for a location's forecast: its stored grid cell when it has one, else its exact
     * coordinates. This is the one definition; the prefetcher and the briefing loader both use it.
     *
     * @param loc the location
     * @return {@code "cell:"} plus the grid cell key, or {@code "coord:"} plus the coordinate key
     */
    public static String cellKey(LocationEntity loc) {
        return loc.hasGridCell()
                ? "cell:" + loc.gridCellKey()
                : "coord:" + OpenMeteoService.coordKey(loc.getLat(), loc.getLon());
    }

    /**
     * Indexes the forecasts a briefing build holds by {@link #cellKey(LocationEntity)}, so a later step of the
     * same build can read a place's cell without asking Open-Meteo again. Pairs with no forecast are left out.
     * This reads nothing from the cache: it covers the cells the briefing fetched itself too.
     *
     * @param pairings the build's location-weather pairs
     * @return forecasts by cell key; read-only for callers, like the cached responses
     */
    static Map<String, OpenMeteoForecastResponse> byCell(List<BriefingSlotBuilder.LocationWeather> pairings) {
        Map<String, OpenMeteoForecastResponse> byCell = new HashMap<>();
        for (BriefingSlotBuilder.LocationWeather pairing : pairings) {
            if (pairing.forecast() != null) {
                byCell.putIfAbsent(cellKey(pairing.location()), pairing.forecast());
            }
        }
        return byCell;
    }

    /**
     * Remembers a response under a cell key.
     *
     * @param cellKey  the key from {@link #cellKey(LocationEntity)}
     * @param response the fetched forecast; {@code null} is ignored
     */
    public void put(String cellKey, OpenMeteoForecastResponse response) {
        if (response != null) {
            cache.put(cellKey, response);
        }
    }

    /**
     * Returns the response remembered for a cell key, if it is still inside the window.
     *
     * @param cellKey the key from {@link #cellKey(LocationEntity)}
     * @return the shared, read-only response, or empty
     */
    public Optional<OpenMeteoForecastResponse> get(String cellKey) {
        return Optional.ofNullable(cache.getIfPresent(cellKey));
    }
}
