package com.gregochr.goldenhour.client;

import com.gregochr.goldenhour.client.OpenRouteServiceClient.RouteProbe;
import com.gregochr.goldenhour.config.OrsProperties;
import com.gregochr.goldenhour.util.CapturedWarnings;
import com.gregochr.goldenhour.util.RestClientMocks;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * What {@link OpenRouteServiceClient#probe} makes of short, long, holed and odd answers, and what it logs. The
 * routing service is a {@link MockRestServiceServer}; nothing is called.
 */
class OpenRouteServiceClientProbeShapeTest {

    private static final String MATRIX_URL = "https://api.openrouteservice.org/v2/matrix/driving-car";
    private static final List<double[]> TWO = List.of(new double[] {52.0, -1.0}, new double[] {54.0, -2.0});

    private final OrsProperties properties = new OrsProperties();
    private CapturedWarnings logged;
    private MockRestServiceServer server;
    private OpenRouteServiceClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder();
        server = MockRestServiceServer.bindTo(builder).build();
        properties.setEnabled(true);
        properties.setApiKey("placeholder-not-a-real-key");
        client = new OpenRouteServiceClient(builder.build(), properties, new OrsRateLimiter());
        logged = new CapturedWarnings(OpenRouteServiceClient.class);
    }

    @AfterEach
    void detach() {
        logged.close();
    }

    private Optional<RouteProbe> probe(String body) {
        server.reset();
        server.expect(requestTo(MATRIX_URL)).andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
        Optional<RouteProbe> result = client.probe(54.6, -3.1, TWO, Duration.ofSeconds(2));
        server.verify();
        return result;
    }


    @Test
    @DisplayName("a short row and a null row are no answer, each warning with its size")
    void shortAndNullRows() {
        assertThat(probe("{\"durations\":[[0.0,100.0]]}")).isEmpty();
        assertThat(probe("{\"durations\":[[]]}")).isEmpty();
        assertThat(probe("{\"durations\":[null,[0.0,1.0,2.0]]}")).isEmpty();

        logged.assertWarned("ORS probe row size 2 < expected 3", "ORS probe row size 0 < expected 3",
                "ORS probe row size 0 < expected 3");
    }

    @Test
    @DisplayName("no durations, an error body or no body at all are no answer, without a warning")
    void nothingUsable() {
        assertThat(probe("{\"durations\":null}")).isEmpty();
        assertThat(probe("{\"durations\":[]}")).isEmpty();
        assertThat(probe("{\"error\":{\"code\":2099,\"message\":\"Unknown\"}}")).isEmpty();
        assertThat(probe("")).isEmpty();

        assertThat(logged.lines()).isEmpty();
    }

    @Test
    @DisplayName("a longer row is passed on whole after the source, with one snap flag per destination asked")
    void longRow() {
        RouteProbe result = probe("{\"durations\":[[0.0,1.0,2.0,3.0],[9.0]]}").orElseThrow();

        assertThat(result.durations()).containsExactly(1.0, 2.0, 3.0);
        assertThat(result.snapped()).containsExactly(true, true);
    }

    @Test
    @DisplayName("a null destination entry is unsnapped; a missing one, a null source and a far snap are not")
    void snapFlags() {
        String row = "\"durations\":[[0.0,null,2.0]]";
        String far = "{\"location\":[-1.0,52.0],\"snapped_distance\":999999.0}";

        assertThat(probe("{" + row + ",\"destinations\":[" + far + ",null," + far + "]}").orElseThrow().snapped())
                .containsExactly(false, true);
        assertThat(probe("{" + row + ",\"destinations\":[null," + far + ",null]}").orElseThrow().snapped())
                .containsExactly(true, false);
        assertThat(probe("{" + row + ",\"destinations\":[null," + far + "]}").orElseThrow().snapped())
                .containsExactly(true, true);
        assertThat(probe("{" + row + ",\"destinations\":[]}").orElseThrow().snapped())
                .containsExactly(true, true);
        assertThat(probe("{" + row + "}").orElseThrow().durations()).containsExactly(null, 2.0);
    }

    @Test
    @DisplayName("the durations handed back are a copy of the answer's row, not a view of it")
    void durationsAreACopy() {
        List<Double> row = new ArrayList<>(List.of(0.0, 1.0, 2.0));
        RestClient mocked = mock(RestClient.class);
        RestClientMocks.stubPost(mocked, OpenRouteServiceClient.OrsMatrixResponse.class,
                new OpenRouteServiceClient.OrsMatrixResponse(List.of(row)));
        OpenRouteServiceClient overMock = new OpenRouteServiceClient(mocked, properties, new OrsRateLimiter());

        RouteProbe result = overMock.probe(54.6, -3.1, TWO, Duration.ofSeconds(2)).orElseThrow();
        row.set(1, 99.0);

        assertThat(result.durations()).containsExactly(1.0, 2.0);
    }

    @Test
    @DisplayName("an unconfigured service warns; an empty destination list is silent; neither calls out")
    void guards() {
        assertThat(client.probe(54.6, -3.1, List.of(), Duration.ofSeconds(2))).isEmpty();
        properties.setEnabled(false);
        assertThat(client.probe(54.6, -3.1, TWO, Duration.ofSeconds(2))).isEmpty();

        server.verify();
        logged.assertWarned("ORS not configured — skipping routability probe");
    }
}
