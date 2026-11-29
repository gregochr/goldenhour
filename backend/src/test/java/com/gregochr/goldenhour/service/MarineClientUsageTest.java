package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.OpenMeteoMarineApi;
import com.gregochr.goldenhour.model.OpenMeteoMarineResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.when;

/**
 * The Open-Meteo usage count at {@link MarineClient#fetchMarineBatch}: one record per request sent, five
 * variables over seven days weighing one per coordinate.
 */
@ExtendWith(MockitoExtension.class)
class MarineClientUsageTest {

    private static final String HOURLY =
            "wave_height,swell_wave_height,wave_direction,wave_period,swell_wave_period";

    @Mock
    private OpenMeteoMarineApi marineApi;

    private OpenMeteoUsage usage;
    private MarineClient client;

    @BeforeEach
    void setUp() {
        usage = OpenMeteoUsageTestSupport.usage();
        client = new MarineClient(marineApi, usage);
    }

    @Test
    @DisplayName("a single-point request records one")
    void singlePoint_recordsOne() {
        when(marineApi.getMarine(54.0, -1.0, HOURLY, "UTC", 7)).thenReturn(new OpenMeteoMarineResponse());

        client.fetchMarineBatch(List.of(new MarineClient.Point(54.0, -1.0)));

        assertThat(usage.used()).isEqualTo(1.0);
    }

    @Test
    @DisplayName("a batch request records its coordinate count")
    void batch_recordsCoordinateCount() {
        when(marineApi.getMarineBatch("54.0,55.0,56.0", "-1.0,-2.0,-3.0", HOURLY, "UTC", 7))
                .thenReturn(List.of(new OpenMeteoMarineResponse(), new OpenMeteoMarineResponse(),
                        new OpenMeteoMarineResponse()));

        client.fetchMarineBatch(List.of(new MarineClient.Point(54.0, -1.0), new MarineClient.Point(55.0, -2.0),
                new MarineClient.Point(56.0, -3.0)));

        assertThat(usage.used()).isEqualTo(3.0);
    }

    @Test
    @DisplayName("a request that fails was still sent, and a retry sends it again")
    void failedRequest_stillCounts() {
        when(marineApi.getMarine(54.0, -1.0, HOURLY, "UTC", 7)).thenThrow(new IllegalStateException("boom"));
        List<MarineClient.Point> only = List.of(new MarineClient.Point(54.0, -1.0));

        assertThatThrownBy(() -> client.fetchMarineBatch(only)).isInstanceOf(IllegalStateException.class);
        assertThatThrownBy(() -> client.fetchMarineBatch(only)).isInstanceOf(IllegalStateException.class);

        assertThat(usage.used()).isEqualTo(2.0);
    }
}
