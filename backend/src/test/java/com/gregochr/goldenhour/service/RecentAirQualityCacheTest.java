package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.OpenMeteoAirQualityResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Tests for {@link RecentAirQualityCache}: the settle margin, the age limit, and what is never held.
 */
@ExtendWith(MockitoExtension.class)
class RecentAirQualityCacheTest {

    private static final String CELL = "cell:55.0100,-1.5100";
    private static final Instant FETCHED = Instant.parse("2026-06-01T13:00:00Z");

    @Mock
    private AirQualityModelRuns modelRuns;

    private Instant now = Instant.parse("2026-06-01T14:00:00Z");

    private final Clock clock = new Clock() {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    };

    private RecentAirQualityCache cache() {
        return new RecentAirQualityCache(clock, modelRuns);
    }

    private static OpenMeteoAirQualityResponse response(List<String> times) {
        OpenMeteoAirQualityResponse response = new OpenMeteoAirQualityResponse();
        OpenMeteoAirQualityResponse.Hourly hourly = new OpenMeteoAirQualityResponse.Hourly();
        hourly.setTime(times);
        response.setHourly(hourly);
        return response;
    }

    private RecentAirQualityCache holding(OpenMeteoAirQualityResponse held) {
        RecentAirQualityCache cache = cache();
        cache.put(CELL, held, FETCHED);
        return cache;
    }

    @Test
    @DisplayName("a run published exactly 30 minutes before the fetch began is in it")
    void publishedThirtyMinutesBeforeTheFetch_reused() {
        OpenMeteoAirQualityResponse held = response(List.of("2026-06-01T00:00"));
        when(modelRuns.newestRunAvailableAt()).thenReturn(Optional.of(Instant.parse("2026-06-01T12:30:00Z")));

        assertThat(holding(held).reusable(List.of(CELL))).containsOnly(entry(CELL, held));
    }

    @Test
    @DisplayName("a run published 29 minutes 59 seconds before the fetch began means fetching again")
    void publishedOneSecondInsideTheMargin_notReused() {
        when(modelRuns.newestRunAvailableAt()).thenReturn(Optional.of(Instant.parse("2026-06-01T12:30:01Z")));

        assertThat(holding(response(List.of("2026-06-01T00:00"))).reusable(List.of(CELL))).isEmpty();
    }

    @Test
    @DisplayName("a response 12 hours old is not reused, and one a moment younger is")
    void twelveHourLimit() {
        OpenMeteoAirQualityResponse held = response(List.of("2026-06-01T00:00"));
        when(modelRuns.newestRunAvailableAt()).thenReturn(Optional.of(Instant.parse("2026-06-01T11:36:00Z")));
        RecentAirQualityCache cache = holding(held);

        now = FETCHED.plusSeconds(12 * 3600).minusNanos(1);
        assertThat(cache.reusable(List.of(CELL))).containsKey(CELL);
        now = FETCHED.plusSeconds(12 * 3600);
        assertThat(cache.reusable(List.of(CELL))).isEmpty();
        verify(modelRuns, times(1)).newestRunAvailableAt();
    }

    @Test
    @DisplayName("nothing held for the cells asked about: the publication times are not read")
    void nothingHeld_noRead() {
        RecentAirQualityCache cache = holding(response(List.of("2026-06-01T00:00")));

        assertThat(cache.reusable(List.of("cell:other"))).isEmpty();

        verify(modelRuns, never()).newestRunAvailableAt();
    }

    @Test
    @DisplayName("a null response, or one with no hourly times, is never held")
    void nothingWithoutTimesIsHeld() {
        RecentAirQualityCache cache = cache();

        cache.put("null", null, FETCHED);
        cache.put("no-hourly", new OpenMeteoAirQualityResponse(), FETCHED);
        cache.put("no-time", response(null), FETCHED);
        cache.put("empty-time", response(List.of()), FETCHED);

        assertThat(cache.reusable(List.of("null", "no-hourly", "no-time", "empty-time"))).isEmpty();
        verify(modelRuns, never()).newestRunAvailableAt();
    }
}
