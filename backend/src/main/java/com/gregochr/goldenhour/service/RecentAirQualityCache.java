package com.gregochr.goldenhour.service;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.gregochr.goldenhour.model.OpenMeteoAirQualityResponse;
import org.springframework.stereotype.Component;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Collection;
import java.util.HashMap;
import java.util.Map;
import java.util.Optional;

/**
 * The air-quality response each grid cell was last fetched with by a forecast cycle's batch prefetch, kept so a
 * later cycle can reuse it while neither model behind it has published a newer run.
 *
 * <p>Open-Meteo's answer combines CAMS Europe and CAMS global. A held response is reusable only if both sources'
 * publication times were just read ({@link AirQualityModelRuns}) and each is at least {@link #SETTLE_TIME} before
 * the instant the response's fetch began: a newer run, or one that landed so shortly before the fetch that
 * Open-Meteo's servers may still have been catching up, means fetching again. No response is reused
 * {@link #MAX_AGE} or more after its fetch began.
 *
 * <p>Keyed by {@link RecentForecastCache#cellKey}. Responses are shared and read-only, as in
 * {@link RecentForecastCache}. The cache is in memory: a restart empties it and costs one extra fetch.
 */
@Component
public class RecentAirQualityCache {

    /** How long after a run's publication a fetch is trusted to hold it. */
    static final Duration SETTLE_TIME = Duration.ofMinutes(30);

    /** No response is reused this long after its fetch began, whatever the metadata says. */
    static final Duration MAX_AGE = Duration.ofHours(12);

    /** Upper bound on entries: distinct grid cells plus cell-less locations. */
    private static final long MAX_ENTRIES = 500;

    private final Cache<String, Held> cache = Caffeine.newBuilder()
            .expireAfterWrite(MAX_AGE)
            .maximumSize(MAX_ENTRIES)
            .build();

    private final Clock clock;
    private final AirQualityModelRuns modelRuns;

    /** A response and the instant its fetch began. */
    private record Held(OpenMeteoAirQualityResponse response, Instant fetchStartedAt) {
    }

    /**
     * Creates the cache.
     *
     * @param clock     the application clock that ages entries
     * @param modelRuns reads when the model runs were last published
     */
    public RecentAirQualityCache(Clock clock, AirQualityModelRuns modelRuns) {
        this.clock = clock;
        this.modelRuns = modelRuns;
    }

    /**
     * Remembers a response under a cell key. A {@code null} response, or one with no hourly times, is ignored, so
     * the next cycle asks again.
     *
     * @param cellKey        the key from {@link RecentForecastCache#cellKey}
     * @param response       the fetched response
     * @param fetchStartedAt when the fetch that returned it began
     */
    public void put(String cellKey, OpenMeteoAirQualityResponse response, Instant fetchStartedAt) {
        if (response == null || response.getHourly() == null || response.getHourly().getTime() == null
                || response.getHourly().getTime().isEmpty()) {
            return;
        }
        cache.put(cellKey, new Held(response, fetchStartedAt));
    }

    /**
     * The held responses that are still current for any of the cell keys. The publication times are read once,
     * and only when something is held.
     *
     * @param cellKeys keys from {@link RecentForecastCache#cellKey}
     * @return cell key to shared, read-only response; only the reusable ones
     */
    public Map<String, OpenMeteoAirQualityResponse> reusable(Collection<String> cellKeys) {
        Instant now = clock.instant();
        Map<String, Held> young = new HashMap<>();
        for (String cellKey : cellKeys) {
            Held held = cache.getIfPresent(cellKey);
            if (held != null && now.isBefore(held.fetchStartedAt().plus(MAX_AGE))) {
                young.put(cellKey, held);
            }
        }
        if (young.isEmpty()) {
            return Map.of();
        }
        Optional<Instant> newestRun = modelRuns.newestRunAvailableAt();
        if (newestRun.isEmpty()) {
            return Map.of();
        }
        Instant trustedFrom = newestRun.get().plus(SETTLE_TIME);
        Map<String, OpenMeteoAirQualityResponse> current = new HashMap<>();
        young.forEach((cellKey, held) -> {
            if (!held.fetchStartedAt().isBefore(trustedFrom)) {
                current.put(cellKey, held.response());
            }
        });
        return current;
    }
}
