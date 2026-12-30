package com.gregochr.goldenhour.config;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.service.OpenMeteoClient;
import com.gregochr.goldenhour.service.OpenMeteoUsage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.health.contributor.Health;
import org.springframework.boot.health.contributor.HealthIndicator;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;

import java.time.Duration;
import java.util.Optional;

/**
 * Health probe for the Open-Meteo weather API.
 *
 * <p>Sends a lightweight forecast request (single grid cell, 1-day horizon) and
 * reports UP with latency if the response is successful, DOWN otherwise. While the client-wide
 * cool-off is in force no probe is sent and the result is DOWN with a {@code coolOff} detail. Every
 * probe actually sent is recorded in {@link OpenMeteoUsage}, and a failed one is logged at WARN with
 * its latency, HTTP status and Open-Meteo's own {@code reason}.
 *
 * <p>Registered as a bean named {@code "openMeteo"} by {@link HealthProbeConfig}.
 */
public class OpenMeteoHealthIndicator implements HealthIndicator {

    private static final Logger LOG = LoggerFactory.getLogger(OpenMeteoHealthIndicator.class);

    /** Minimal probe URL — single coordinate, single variable, 1-day forecast. */
    private static final String PROBE_URL =
            "https://api.open-meteo.com/v1/forecast?latitude=0&longitude=0"
                    + "&hourly=temperature_2m&forecast_days=1";

    /** Cache duration — avoids burning API quota on 30-second health polls. */
    static final long CACHE_TTL_MS = 5 * 60 * 1000L;

    /** Longest Open-Meteo reason kept in the log and the health detail. */
    private static final int MAX_REASON_CHARS = 200;

    private static final ObjectMapper JSON = new ObjectMapper();

    private final RestClient restClient;
    private final OpenMeteoClient openMeteoClient;
    private final OpenMeteoUsage usage;
    private volatile Health cachedHealth;
    private volatile long cachedAt;

    /**
     * Constructs the indicator with a dedicated {@link RestClient} configured with a 5-second
     * read timeout.
     *
     * @param openMeteoClient the client whose cool-off the probe respects
     * @param usage           the daily usage counter each probe is recorded in
     */
    public OpenMeteoHealthIndicator(OpenMeteoClient openMeteoClient, OpenMeteoUsage usage) {
        this(buildRestClient(), openMeteoClient, usage);
    }

    /**
     * Package-private constructor for testing with a mock {@link RestClient}.
     *
     * @param restClient      the RestClient to use for probes
     * @param openMeteoClient the client whose cool-off the probe respects
     * @param usage           the daily usage counter each probe is recorded in
     */
    OpenMeteoHealthIndicator(RestClient restClient, OpenMeteoClient openMeteoClient, OpenMeteoUsage usage) {
        this.restClient = restClient;
        this.openMeteoClient = openMeteoClient;
        this.usage = usage;
    }

    private static RestClient buildRestClient() {
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory();
        factory.setReadTimeout(Duration.ofSeconds(5));
        return RestClient.builder()
                .requestFactory(factory)
                .build();
    }

    @Override
    public Health health() {
        if (cachedHealth != null && (System.currentTimeMillis() - cachedAt) < CACHE_TTL_MS) {
            return cachedHealth;
        }
        Optional<String> coolOff = openMeteoClient.coolOffSummary();
        if (coolOff.isPresent()) {
            cachedHealth = Health.down().withDetail("coolOff", coolOff.get()).build();
            cachedAt = System.currentTimeMillis();
            return cachedHealth;
        }
        usage.record(1, 1, 1);
        long start = System.currentTimeMillis();
        try {
            restClient.get().uri(PROBE_URL).retrieve().toBodilessEntity();
            long latency = System.currentTimeMillis() - start;
            cachedHealth = Health.up()
                    .withDetail("latencyMs", latency)
                    .build();
        } catch (Exception ex) {
            usage.noteRefusal(ex);
            long latency = System.currentTimeMillis() - start;
            // Never the message: Spring's I/O errors quote the full request URL.
            Health.Builder down = Health.down()
                    .withDetail("latencyMs", latency)
                    .withDetail("error", ex.getClass().getSimpleName());
            if (ex instanceof RestClientResponseException responseEx) {
                int status = responseEx.getStatusCode().value();
                String reason = parseReason(responseEx.getResponseBodyAsString());
                down.withDetail("status", status);
                if (reason != null) {
                    down.withDetail("reason", reason);
                }
                LOG.warn("Open-Meteo health probe failed in {}ms: HTTP {}, reason: {}", latency, status,
                        reason == null ? "none given" : reason);
            } else {
                LOG.warn("Open-Meteo health probe failed in {}ms: {}", latency, ex.getClass().getSimpleName());
            }
            cachedHealth = down.build();
        }
        cachedAt = System.currentTimeMillis();
        return cachedHealth;
    }

    /** Open-Meteo's {@code reason} from an error body, truncated; null when absent or not JSON. */
    private static String parseReason(String body) {
        if (body == null || body.isBlank()) {
            return null;
        }
        try {
            JsonNode reason = JSON.readTree(body).get("reason");
            if (reason == null || !reason.isTextual() || reason.asText().isBlank()) {
                return null;
            }
            String text = reason.asText();
            return text.length() > MAX_REASON_CHARS ? text.substring(0, MAX_REASON_CHARS) : text;
        } catch (Exception ex) {
            return null;
        }
    }
}
