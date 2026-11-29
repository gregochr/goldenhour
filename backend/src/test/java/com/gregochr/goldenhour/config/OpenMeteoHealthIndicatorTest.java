package com.gregochr.goldenhour.config;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.OpenMeteoUsage;
import com.gregochr.goldenhour.util.RestClientMocks;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.junit.jupiter.MockitoExtension;
import org.slf4j.LoggerFactory;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.Status;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.nio.charset.StandardCharsets;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link OpenMeteoHealthIndicator}.
 */
@ExtendWith(MockitoExtension.class)
class OpenMeteoHealthIndicatorTest {

    private final OpenMeteoClient client = mock(OpenMeteoClient.class);
    private final OpenMeteoUsage usage = mock(OpenMeteoUsage.class);

    @Test
    @DisplayName("Reports UP with latencyMs when probe succeeds")
    void upWhenProbeSucceeds() {
        RestClient restClient = mock(RestClient.class);
        RestClientMocks.stubGetBodilessEntity(restClient, ResponseEntity.ok().build());

        OpenMeteoHealthIndicator indicator = new OpenMeteoHealthIndicator(restClient, client, usage);
        Health health = indicator.health();

        assertThat(health.getStatus()).isEqualTo(Status.UP);
        assertThat(health.getDetails()).containsOnlyKeys("latencyMs");
        assertThat((Long) health.getDetails().get("latencyMs")).isGreaterThanOrEqualTo(0);
    }

    @Test
    @DisplayName("Reports DOWN with error detail when probe fails")
    void downWhenProbeFails() {
        RestClient restClient = mock(RestClient.class);
        RestClientMocks.stubGetBodilessEntityThrows(restClient, new ResourceAccessException("Connection refused"));

        OpenMeteoHealthIndicator indicator = new OpenMeteoHealthIndicator(restClient, client, usage);
        Health health = indicator.health();

        assertThat(health.getStatus()).isEqualTo(Status.DOWN);
        assertThat(health.getDetails()).containsKey("latencyMs");
        assertThat(health.getDetails()).containsKey("error");
        assertThat(health.getDetails().get("error")).isEqualTo("ResourceAccessException");
        assertThat(health.getDetails().toString()).doesNotContain("Connection refused");
    }

    @Test
    @DisplayName("Reports the HTTP status, never the message, when the probe gets an error response")
    void downWithStatusWhenErrorResponse() {
        RestClient restClient = mock(RestClient.class);
        RestClientMocks.stubGetBodilessEntityThrows(restClient,
                new RestClientResponseException("boom?key=SECRETKEY", 503, "Service Unavailable", null, null, null));

        Health health = new OpenMeteoHealthIndicator(restClient, client, usage).health();

        assertThat(health.getStatus()).isEqualTo(Status.DOWN);
        assertThat(health.getDetails().get("status")).isEqualTo(503);
        assertThat(health.getDetails().get("error")).isEqualTo("RestClientResponseException");
        assertThat(health.getDetails()).doesNotContainKey("reason");
        assertThat(health.getDetails().toString()).doesNotContain("SECRETKEY");
    }

    @Test
    @DisplayName("A second check inside the cache window reuses the first result without probing again")
    void secondCheckWithinTtl_reusesCachedHealth() {
        RestClient restClient = mock(RestClient.class);
        RestClientMocks.stubGetBodilessEntity(restClient, ResponseEntity.ok().build());
        OpenMeteoHealthIndicator indicator = new OpenMeteoHealthIndicator(restClient, client, usage);

        Health first = indicator.health();
        Health second = indicator.health();

        assertThat(second).isSameAs(first);
        verify(restClient, times(1)).get();
        verify(usage, times(1)).record(1, 1, 1);
    }

    @Test
    @DisplayName("The production constructor builds an indicator without probing anything")
    void productionConstructor_doesNotProbe() {
        OpenMeteoHealthIndicator indicator = new OpenMeteoHealthIndicator(client, usage);

        assertThat(indicator).isInstanceOf(org.springframework.boot.health.contributor.HealthIndicator.class);
        assertThat(OpenMeteoHealthIndicator.CACHE_TTL_MS).isEqualTo(300_000L);
        verifyNoInteractions(usage);
    }

    @Test
    @DisplayName("While cooling off no probe is sent: DOWN with the coolOff detail and nothing recorded")
    void coolingOff_sendsNothing() {
        RestClient restClient = mock(RestClient.class);
        when(client.coolOffSummary()).thenReturn(Optional.of("until 00:00 UTC (daily limit)"));
        OpenMeteoHealthIndicator indicator = new OpenMeteoHealthIndicator(restClient, client, usage);

        Health first = indicator.health();
        Health second = indicator.health();

        assertThat(first.getStatus()).isEqualTo(Status.DOWN);
        assertThat(first.getDetails()).containsEntry("coolOff", "until 00:00 UTC (daily limit)");
        assertThat(first.getDetails()).doesNotContainKey("latencyMs");
        assertThat(second).isSameAs(first);
        verifyNoInteractions(restClient);
        verifyNoInteractions(usage);
        verify(client, times(1)).coolOffSummary();
    }

    @Test
    @DisplayName("A 429 with Open-Meteo's daily-limit body reports status and reason, logs a WARN, records once")
    void dailyLimit429_reportsReason() {
        RestClient restClient = mock(RestClient.class);
        String body = "{\"error\":true,\"reason\":\"Daily API request limit exceeded. Try again tomorrow.\"}";
        RestClientMocks.stubGetBodilessEntityThrows(restClient, new RestClientResponseException(
                "429 quoting https://api.open-meteo.com/?key=SECRETKEY", 429, "Too Many Requests", null,
                body.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8));
        OpenMeteoHealthIndicator indicator = new OpenMeteoHealthIndicator(restClient, client, usage);

        Logger logger = (Logger) LoggerFactory.getLogger(OpenMeteoHealthIndicator.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        Health health;
        try {
            health = indicator.health();
            indicator.health();
        } finally {
            logger.detachAppender(appender);
        }

        assertThat(health.getStatus()).isEqualTo(Status.DOWN);
        assertThat(health.getDetails().get("status")).isEqualTo(429);
        assertThat(health.getDetails().get("reason"))
                .isEqualTo("Daily API request limit exceeded. Try again tomorrow.");
        assertThat(appender.list).hasSize(1);
        assertThat(appender.list.get(0).getLevel()).isEqualTo(Level.WARN);
        assertThat(appender.list.get(0).getFormattedMessage())
                .contains("HTTP 429").contains("Daily API request limit exceeded")
                .doesNotContain("SECRETKEY");
        verify(usage, times(1)).record(1, 1, 1);
    }

    @Test
    @DisplayName("A reason longer than 200 characters is truncated")
    void longReason_isTruncated() {
        RestClient restClient = mock(RestClient.class);
        String body = "{\"reason\":\"" + "x".repeat(500) + "\"}";
        RestClientMocks.stubGetBodilessEntityThrows(restClient, new RestClientResponseException(
                "boom", 400, "Bad Request", null, body.getBytes(StandardCharsets.UTF_8), StandardCharsets.UTF_8));

        Health health = new OpenMeteoHealthIndicator(restClient, client, usage).health();

        assertThat((String) health.getDetails().get("reason")).hasSize(200);
    }

    @Test
    @DisplayName("An error body that is not JSON, has no reason or is empty gives no reason detail and no crash")
    void unusableBody_givesNoReason() {
        for (String body : new String[] {"<html>Bad gateway</html>", "{\"error\":true}", "{\"reason\":5}", ""}) {
            RestClient restClient = mock(RestClient.class);
            RestClientMocks.stubGetBodilessEntityThrows(restClient, new RestClientResponseException(
                    "boom", 502, "Bad Gateway", null, body.getBytes(StandardCharsets.UTF_8),
                    StandardCharsets.UTF_8));

            Health health = new OpenMeteoHealthIndicator(restClient, client, usage).health();

            assertThat(health.getStatus()).isEqualTo(Status.DOWN);
            assertThat(health.getDetails().get("status")).isEqualTo(502);
            assertThat(health.getDetails()).doesNotContainKey("reason");
        }
    }
}
