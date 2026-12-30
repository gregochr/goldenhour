package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * Reads when the model runs behind Open-Meteo's air quality were last published, from Open-Meteo's metadata
 * files ({@code /data/<source>/static/meta.json}) for both sources it combines: CAMS Europe and CAMS global.
 *
 * <p>Fails towards fetching: any doubt gives an empty answer, so nothing held is reused. A failure never
 * throws, and takes no part in the client's retry, circuit breaker, rate limiter or cool-off; while the client is
 * cooling off nothing is read. Timeouts are short, and the second file is not asked for once the first fails.
 *
 * <p>These reads are not counted by {@link OpenMeteoUsage}: they are not coordinate requests. We have not
 * confirmed how Open-Meteo counts them against its daily allowance.
 */
@Component
public class AirQualityModelRuns {

    private static final Logger LOG = LoggerFactory.getLogger(AirQualityModelRuns.class);

    /** The sources of the air-quality answer; both must be read for anything to be reused. */
    private static final List<String> SOURCES = List.of("cams_europe", "cams_global");

    private static final String BASE_URL = "https://api.open-meteo.com";

    private static final Duration TIMEOUT = Duration.ofSeconds(3);

    private final OpenMeteoClient openMeteoClient;
    private final ObjectMapper objectMapper;
    private final Clock clock;
    private final RestClient restClient;

    /**
     * Creates a reader of the live metadata files.
     *
     * @param openMeteoClient asked whether it is cooling off
     * @param objectMapper    parses the metadata
     * @param clock           decides whether a published time lies in the future
     */
    @Autowired
    public AirQualityModelRuns(OpenMeteoClient openMeteoClient, ObjectMapper objectMapper, Clock clock) {
        this(openMeteoClient, objectMapper, clock,
                RestClient.builder().baseUrl(BASE_URL).requestFactory(shortTimeouts()).build());
    }

    /** As the public constructor, on the given client (tests). */
    AirQualityModelRuns(OpenMeteoClient openMeteoClient, ObjectMapper objectMapper, Clock clock,
            RestClient restClient) {
        this.openMeteoClient = openMeteoClient;
        this.objectMapper = objectMapper;
        this.clock = clock;
        this.restClient = restClient;
    }

    /**
     * The later of the two sources' last publication times.
     *
     * @return that instant, or empty when either source could not be read and trusted
     */
    public Optional<Instant> newestRunAvailableAt() {
        if (openMeteoClient.isCoolingOff()) {
            return Optional.empty();
        }
        Instant newest = Instant.MIN;
        for (String source : SOURCES) {
            try {
                Instant available = availableAt(source);
                newest = available.isAfter(newest) ? available : newest;
            } catch (Exception e) {
                LOG.warn("Air quality: could not read the {} model run ({}), so nothing is reused",
                        source, e.getMessage());
                return Optional.empty();
            }
        }
        return Optional.of(newest);
    }

    private Instant availableAt(String source) throws Exception {
        String body = restClient.get().uri("/data/{source}/static/meta.json", source).retrieve().body(String.class);
        JsonNode meta = objectMapper.readTree(body);
        published(meta, "last_run_initialisation_time");
        return published(meta, "last_run_availability_time");
    }

    private Instant published(JsonNode meta, String field) {
        JsonNode value = meta.path(field);
        Instant at = Instant.ofEpochSecond(value.asLong());
        if (!value.isIntegralNumber() || value.asLong() <= 0 || at.isAfter(clock.instant())) {
            throw new IllegalStateException("unusable " + field + ": " + value);
        }
        return at;
    }

    private static SimpleClientHttpRequestFactory shortTimeouts() {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(TIMEOUT);
        factory.setReadTimeout(TIMEOUT);
        return factory;
    }
}
