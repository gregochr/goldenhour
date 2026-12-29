package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.client.OpenMeteoMarineApi;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;

/** Every route a daily-limit refusal can arrive by records it, and no other failure does. */
class OpenMeteoRefusalRecordTest {

    private static final Instant NOW = Instant.parse("2025-12-29T21:07:00Z");
    private static final String DAILY = "{\"error\":true,\"reason\":\"Daily API request limit exceeded.\"}";
    private static final String MINUTELY = "{\"error\":true,\"reason\":\"Minutely API request limit exceeded.\"}";

    private final OpenMeteoUsage usage = new OpenMeteoUsage(Clock.fixed(NOW, ZoneOffset.UTC));

    private static HttpClientErrorException refusal(String body) {
        return HttpClientErrorException.create(HttpStatus.TOO_MANY_REQUESTS, "Too Many Requests", null,
                body.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8);
    }

    @Test
    @DisplayName("the classifier records a daily refusal only")
    void classifier() {
        usage.noteRefusal(refusal(MINUTELY));
        usage.noteRefusal(new IllegalStateException("Daily API request limit"));
        usage.noteRefusal(new OpenMeteoCoolOffException("daily limit", NOW));
        assertThat(usage.unflushedRefusals()).isEmpty();

        usage.noteRefusal(refusal(DAILY));

        assertThat(usage.unflushedRefusals()).containsValue(NOW).hasSize(1);
    }

    @Test
    @DisplayName("the cool-off tells the counter about a daily refusal and no other")
    void coolOff() {
        int[] daily = new int[1];
        OpenMeteoCoolOff coolOff = new OpenMeteoCoolOff(() -> NOW.toEpochMilli(), () -> daily[0]++);

        coolOff.noteRefusal(refusal(MINUTELY));
        assertThat(daily[0]).isZero();
        coolOff.noteRefusal(refusal(DAILY));

        assertThat(daily[0]).isEqualTo(1);
    }

    @Test
    @DisplayName("a marine refusal is recorded and still thrown")
    void marine() {
        OpenMeteoMarineApi api = mock(OpenMeteoMarineApi.class);
        HttpClientErrorException daily = refusal(DAILY);
        when(api.getMarine(55.0, -1.0, "wave_height,swell_wave_height,wave_direction,wave_period,swell_wave_period",
                "UTC", 7)).thenThrow(daily);
        MarineClient client = new MarineClient(api, usage);

        assertThatThrownBy(() -> client.fetchMarineBatch(List.of(new MarineClient.Point(55.0, -1.0))))
                .isSameAs(daily);

        assertThat(usage.unflushedRefusals()).hasSize(1);
    }

    @Test
    @DisplayName("the shared client's interceptor records a daily refusal and leaves the body readable")
    void interceptor() {
        RestClient.Builder builder = RestClient.builder()
                .requestInterceptor(new OpenMeteoRefusalInterceptor(() -> usage));
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://api.open-meteo.com/v1/forecast"))
                .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS).contentType(MediaType.APPLICATION_JSON)
                        .body(DAILY));
        RestClient client = builder.build();

        assertThatThrownBy(() -> client.get().uri("https://api.open-meteo.com/v1/forecast").retrieve()
                .body(String.class))
                .isInstanceOfSatisfying(HttpClientErrorException.class,
                        e -> assertThat(e.getResponseBodyAsString()).isEqualTo(DAILY));

        assertThat(usage.unflushedRefusals()).hasSize(1);
    }

    @Test
    @DisplayName("another host, another status or a minutely refusal records nothing")
    void interceptorIgnores() {
        RestClient.Builder builder = RestClient.builder()
                .requestInterceptor(new OpenMeteoRefusalInterceptor(() -> usage));
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(requestTo("https://example.com/a"))
                .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS).body(DAILY));
        server.expect(requestTo("https://api.open-meteo.com/b"))
                .andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR).body(DAILY));
        server.expect(requestTo("https://api.open-meteo.com/c"))
                .andRespond(withStatus(HttpStatus.TOO_MANY_REQUESTS).body(MINUTELY));
        RestClient client = builder.build();

        for (String url : List.of("https://example.com/a", "https://api.open-meteo.com/b",
                "https://api.open-meteo.com/c")) {
            assertThatThrownBy(() -> client.get().uri(url).retrieve().body(String.class))
                    .isInstanceOf(RuntimeException.class);
        }

        assertThat(usage.unflushedRefusals()).isEmpty();
    }

    @Test
    @DisplayName("an unreadable body or a missing counter passes the refusal on")
    void interceptorEdges() throws IOException {
        ClientHttpResponse response = mock(ClientHttpResponse.class);
        when(response.getStatusCode()).thenReturn(HttpStatus.TOO_MANY_REQUESTS);
        when(response.getStatusText()).thenReturn("Too Many Requests");
        when(response.getHeaders()).thenReturn(HttpHeaders.EMPTY);
        when(response.getBody()).thenThrow(new IOException("reset"));
        MockClientHttpRequest request = new MockClientHttpRequest(HttpMethod.GET,
                URI.create("https://api.open-meteo.com/v1/forecast"));
        OpenMeteoRefusalInterceptor interceptor = new OpenMeteoRefusalInterceptor(() -> null);

        ClientHttpResponse passed = interceptor.intercept(request, new byte[0], (r, b) -> response);

        assertThat(passed.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(passed.getStatusText()).isEqualTo("Too Many Requests");
        assertThat(passed.getHeaders()).isSameAs(HttpHeaders.EMPTY);
        assertThat(passed.getBody().readAllBytes()).isEmpty();
        passed.close();
        verify(response).close();
    }

    @Test
    @DisplayName("a request with no host is left alone")
    void interceptorNoHost() throws IOException {
        ClientHttpResponse response = mock(ClientHttpResponse.class);
        MockClientHttpRequest request = new MockClientHttpRequest(HttpMethod.GET, URI.create("/relative"));

        ClientHttpResponse passed = new OpenMeteoRefusalInterceptor(() -> usage)
                .intercept(request, new byte[0], (r, b) -> response);

        assertThat(passed).isSameAs(response);
    }
}
