package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.LightPollutionClient;
import com.gregochr.goldenhour.client.OpenMeteoForecastApi;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.anything;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * The Open-Meteo usage count at {@link LocationEnrichmentService}'s calls: one record per request sent, the
 * elevation API weighing one per coordinate and the minimal forecast calls one per request.
 */
@ExtendWith(MockitoExtension.class)
class LocationEnrichmentServiceUsageTest {

    private static final double LAT = 54.6124;
    private static final double LON = -3.1179;

    @Mock
    private LightPollutionClient lightPollutionClient;

    @Mock
    private AuroraProperties auroraProperties;

    @Mock
    private OpenMeteoForecastApi openMeteoForecastApi;

    private MockRestServiceServer server;
    private OpenMeteoUsage usage;
    private LocationEnrichmentService service;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        usage = OpenMeteoUsageTestSupport.usage();
        service = new LocationEnrichmentService(lightPollutionClient, auroraProperties, builder.build(),
                openMeteoForecastApi, usage, Runnable::run);
    }

    private static String heights(int count) {
        return IntStream.range(0, count).mapToObj(i -> String.valueOf(100 + i))
                .collect(Collectors.joining(",", "{\"elevation\":[", "]}"));
    }

    private static List<double[]> points(int count) {
        List<double[]> points = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            points.add(new double[]{54.0 + i * 0.001, -3.0});
        }
        return points;
    }

    private static OpenMeteoForecastResponse cell() {
        OpenMeteoForecastResponse response = new OpenMeteoForecastResponse();
        response.setLatitude(54.6);
        response.setLongitude(-3.1);
        response.setElevation(120.0);
        return response;
    }

    @Test
    @DisplayName("enrich records its elevation request and its grid-cell request, one each")
    void enrich_recordsElevationAndGridCell() {
        when(auroraProperties.getLightPollutionApiKey()).thenReturn(null);
        server.expect(once(), anything())
                .andRespond(withSuccess("{\"elevation\":[368.0]}", MediaType.APPLICATION_JSON));
        when(openMeteoForecastApi.getForecast(LAT, LON, "temperature_2m", "ms", "UTC")).thenReturn(cell());

        service.enrich(LAT, LON);

        server.verify();
        assertThat(usage.used()).isEqualTo(2.0);
    }

    @Test
    @DisplayName("a grid-cell lookup that fails was still sent, so it still counts")
    void gridCell_failureStillCounts() {
        when(openMeteoForecastApi.getForecast(LAT, LON, "temperature_2m", "ms", "UTC"))
                .thenThrow(new IllegalStateException("boom"));

        assertThat(service.fetchGridCell(LAT, LON)).isNull();

        assertThat(usage.used()).isEqualTo(1.0);
    }

    @Test
    @DisplayName("a valley-floor cell lookup records one")
    void valleyFloorCell_recordsOne() {
        when(openMeteoForecastApi.getForecastAtElevation(LAT, LON, "temperature_2m", "ms", "UTC", 120.0))
                .thenReturn(cell());

        service.valleyFloorCell(LAT, LON, 120.0);

        assertThat(usage.used()).isEqualTo(1.0);
    }

    @Test
    @DisplayName("surface heights weigh one per coordinate, chunked at 100 points per request")
    void surfaceHeights_recordPerChunk() {
        server.expect(once(), anything()).andRespond(withSuccess(heights(100), MediaType.APPLICATION_JSON));
        server.expect(once(), anything()).andRespond(withSuccess(heights(50), MediaType.APPLICATION_JSON));

        List<Double> result = service.lookupSurfaceHeights(points(150));

        server.verify();
        assertThat(result).hasSize(150).doesNotContainNull();
        assertThat(usage.used()).isEqualTo(150.0);
    }

    @Test
    @DisplayName("a failed elevation chunk was still sent and counts; the next chunk counts too")
    void surfaceHeights_failedChunkStillCounts() {
        server.expect(once(), anything()).andRespond(withServerError());
        server.expect(once(), anything()).andRespond(withSuccess(heights(50), MediaType.APPLICATION_JSON));

        List<Double> result = service.lookupSurfaceHeights(points(150));

        server.verify();
        assertThat(result.subList(0, 100)).containsOnlyNulls();
        assertThat(usage.used()).isEqualTo(150.0);
    }

    @Test
    @DisplayName("valley-floor candidates make one 97-point elevation request")
    void valleyFloorCandidates_recordsNinetySeven() {
        server.expect(once(), anything())
                .andRespond(withSuccess(heights(LocationEnrichmentService.VALLEY_SAMPLE_COUNT),
                        MediaType.APPLICATION_JSON));

        service.valleyFloorCandidates(LAT, LON);

        server.verify();
        assertThat(usage.used()).isEqualTo(97.0);
    }
}
