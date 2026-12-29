package com.gregochr.goldenhour.service;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Ticker;
import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

/**
 * The cloud cells a forecast cycle's batch prefetch last fetched, kept so the cycle's briefing can read its
 * horizon points from them instead of fetching them again ({@code docs/engineering/open-meteo-savings-plan.md},
 * S3).
 *
 * <p>One direction only: {@code BatchWeatherPrefetcher} writes, {@code BriefingWeatherLoader} reads. The
 * briefing never writes its own fetches back, and the cycle never reads.
 *
 * <p><strong>Key:</strong> {@link CloudPointCache#gridKey}, about 0.1 degree. The cells held are every one the
 * cycle sampled: the 113 km solar cone and anti-solar points, the 226 km far-solar points and the upwind points.
 * A briefing horizon point that shares a cell with a sample of another kind reads that response: the weather is
 * the same cell's, whatever the cycle sampled it for. It is the response fetched at the first coordinate the
 * cycle saw in the cell, so it can be up to a cell's width from the briefing's point.
 *
 * <p><strong>Same request:</strong> both sides call {@code OpenMeteoClient.fetchCloudOnlyBatch}, so the
 * variables (low, mid and high cloud), units, UTC hours and day range are the same. A response whose first hour
 * is not today's UTC date is treated as absent: the briefing reads horizon hours by position in the location's
 * forecast, so a response held over midnight UTC would be a day out.
 *
 * <p><strong>Shared and read-only:</strong> a held response is the very object the cycle holds, so every reader
 * must treat it, and its {@code Hourly} lists, as read-only.
 *
 * <p>The cache is in memory: a restart empties it and costs one extra fetch.
 */
@Component
public class RecentCloudCache {

    /** How long a response stays reusable after it was written. */
    static final Duration TTL = Duration.ofMinutes(30);

    /**
     * Upper bound on cells. A cloud-only response holds 168 hourly times and three layers, about 14 KB on the heap
     * (measured on synthetic responses), so a full cache is about 55 MB. A cell evicted by the bound is only
     * fetched again.
     */
    static final long MAX_ENTRIES = 4_000;

    private final Cache<String, OpenMeteoForecastResponse> cache;

    private final Clock clock;

    /**
     * Creates a cache that expires on the system ticker.
     *
     * @param clock supplies today's UTC date
     */
    @Autowired
    public RecentCloudCache(Clock clock) {
        this(clock, Ticker.systemTicker());
    }

    /**
     * Creates a cache on the given ticker (tests).
     *
     * @param clock  supplies today's UTC date
     * @param ticker the time source that drives expiry
     */
    RecentCloudCache(Clock clock, Ticker ticker) {
        this.clock = clock;
        this.cache = Caffeine.newBuilder()
                .expireAfterWrite(TTL)
                .maximumSize(MAX_ENTRIES)
                .ticker(ticker)
                .build();
    }

    /**
     * Remembers every cloud cell of a cycle's prefetch. Pressure levels are not kept.
     *
     * @param fetched the prefetched cloud cells; {@code null} is ignored
     */
    public void putAll(CloudPointCache fetched) {
        if (fetched != null) {
            fetched.cells().forEach(cache::put);
        }
    }

    /**
     * Returns the response remembered for a grid cell, if it is inside the window and starts today (UTC).
     *
     * @param gridKey the key from {@link CloudPointCache#gridKey}
     * @return the shared, read-only response, or empty
     */
    public Optional<OpenMeteoForecastResponse> get(String gridKey) {
        return Optional.ofNullable(cache.getIfPresent(gridKey)).filter(this::startsToday);
    }

    private boolean startsToday(OpenMeteoForecastResponse response) {
        if (response.getHourly() == null) {
            return false;
        }
        List<String> times = response.getHourly().getTime();
        LocalDate today = LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
        return times != null && !times.isEmpty() && times.getFirst().startsWith(today.toString());
    }
}
