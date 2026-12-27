package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link RecentForecastCache}: put/get, the 30-minute window, and the cell key.
 */
class RecentForecastCacheTest {

    private final AtomicLong nanos = new AtomicLong();
    private RecentForecastCache cache;

    @BeforeEach
    void setUp() {
        cache = new RecentForecastCache(nanos::get);
    }

    @Test
    @DisplayName("a stored response comes back as the same object")
    void putThenGet_returnsSameInstance() {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();

        cache.put("cell:54.5000,-1.5000", response);

        assertThat(cache.get("cell:54.5000,-1.5000")).containsSame(response);
        assertThat(cache.get("cell:other")).isEmpty();
    }

    @Test
    @DisplayName("a null response is ignored")
    void putNull_isIgnored() {
        cache.put("cell:54.5000,-1.5000", null);

        assertThat(cache.get("cell:54.5000,-1.5000")).isEmpty();
    }

    @Test
    @DisplayName("a response is reusable for 29:59 and gone at 30:00")
    void entry_expiresAtThirtyMinutes() {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        cache.put("cell:a", response);

        nanos.set(Duration.ofMinutes(30).minusSeconds(1).toNanos());
        assertThat(cache.get("cell:a")).containsSame(response);

        nanos.set(Duration.ofMinutes(30).toNanos());
        assertThat(cache.get("cell:a")).isEmpty();
    }

    @Test
    @DisplayName("the key of a location with a grid cell is the cell key")
    void cellKey_gridCellLocation() {
        LocationEntity loc = LocationEntity.builder().id(1L).lat(54.51).lon(-1.51)
                .gridLat(54.5).gridLng(-1.5).build();

        assertThat(RecentForecastCache.cellKey(loc)).isEqualTo("cell:54.5000,-1.5000");
    }

    @Test
    @DisplayName("the key of a cell-less location is its exact coordinates")
    void cellKey_cellLessLocation() {
        LocationEntity loc = LocationEntity.builder().id(2L).lat(55.0).lon(-2.0).build();

        assertThat(RecentForecastCache.cellKey(loc)).isEqualTo("coord:55.0,-2.0");
    }

    @Test
    @DisplayName("the public constructor builds a working cache on the system clock")
    void publicConstructor_works() {
        RecentForecastCache real = new RecentForecastCache();
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();

        real.put("cell:x", response);

        assertThat(real.get("cell:x")).containsSame(response);
    }
}
