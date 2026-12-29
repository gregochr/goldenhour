package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.CloudPointCache;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link RecentCloudCache}: what is kept, the 30-minute window, and the UTC-date check.
 */
class RecentCloudCacheTest {

    private static final Clock CLOCK = Clock.fixed(Instant.parse("2026-11-16T13:00:00Z"), ZoneOffset.UTC);

    private final AtomicLong nanos = new AtomicLong();
    private final RecentCloudCache cache = new RecentCloudCache(CLOCK, nanos::get);

    private static OpenMeteoForecastResponse startingAt(String firstHour) {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        OpenMeteoForecastResponse.Hourly hourly = new OpenMeteoForecastResponse.Hourly();
        hourly.setTime(List.of(firstHour));
        response.setHourly(hourly);
        return response;
    }

    @Test
    @DisplayName("holds each cloud cell under its grid key, and not the pressure levels")
    void putAll_keepsCloudCellsOnly() {
        OpenMeteoForecastResponse cloud = startingAt("2026-11-16T00:00");
        OpenMeteoForecastResponse levels = startingAt("2026-11-16T00:00");

        cache.putAll(new CloudPointCache(Map.of("550_-15", cloud), Map.of("560_-25", levels)));

        assertThat(cache.get("550_-15")).containsSame(cloud);
        assertThat(cache.get("560_-25")).isEmpty();
    }

    @Test
    @DisplayName("ignores a null prefetch")
    void putAll_null_isIgnored() {
        cache.putAll(null);

        assertThat(cache.get("550_-15")).isEmpty();
    }

    @Test
    @DisplayName("a cell is held at 29:59.999999999 and gone at 30:00")
    void expiresThirtyMinutesAfterWrite() {
        OpenMeteoForecastResponse cloud = startingAt("2026-11-16T00:00");
        cache.putAll(new CloudPointCache(Map.of("550_-15", cloud)));

        nanos.set(Duration.ofMinutes(30).toNanos() - 1);
        assertThat(cache.get("550_-15")).containsSame(cloud);

        nanos.set(Duration.ofMinutes(30).toNanos());
        assertThat(cache.get("550_-15")).isEmpty();
    }

    @Test
    @DisplayName("a response that starts on another UTC date, or has no hours, is treated as absent")
    void get_refusesAResponseThatDoesNotStartToday() {
        cache.putAll(new CloudPointCache(Map.of(
                "yesterday", startingAt("2026-11-15T00:00"),
                "noHourly", new OpenMeteoForecastResponse())));
        OpenMeteoForecastResponse noTimes = startingAt("2026-11-16T00:00");
        noTimes.getHourly().setTime(List.of());
        OpenMeteoForecastResponse nullTimes = startingAt("2026-11-16T00:00");
        nullTimes.getHourly().setTime(null);
        cache.putAll(new CloudPointCache(Map.of("noTimes", noTimes, "nullTimes", nullTimes)));

        assertThat(cache.get("yesterday")).isEmpty();
        assertThat(cache.get("noHourly")).isEmpty();
        assertThat(cache.get("noTimes")).isEmpty();
        assertThat(cache.get("nullTimes")).isEmpty();
    }
}
