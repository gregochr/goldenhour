package com.gregochr.goldenhour.model;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link HttpExchange}.
 */
class HttpExchangeTest {

    @Test
    @DisplayName("get() is a GET with no request or response body")
    void get_hasNoBodies() {
        HttpExchange exchange = HttpExchange.get("https://api.open-meteo.com/v1/forecast", 120L, 200);

        assertThat(exchange.requestMethod()).isEqualTo("GET");
        assertThat(exchange.requestUrl()).isEqualTo("https://api.open-meteo.com/v1/forecast");
        assertThat(exchange.requestBody()).isNull();
        assertThat(exchange.durationMs()).isEqualTo(120L);
        assertThat(exchange.statusCode()).isEqualTo(200);
        assertThat(exchange.responseBody()).isNull();
    }

    @Test
    @DisplayName("get() keeps a null status when the call carried none")
    void get_nullStatus() {
        assertThat(HttpExchange.get("label", 0L, null).statusCode()).isNull();
    }

    @Test
    @DisplayName("post() is a POST carrying its request and response bodies")
    void post_carriesBodies() {
        HttpExchange exchange = HttpExchange.post("briefing-gloss", "{\"a\":1}", 40L, 429, "slow down");

        assertThat(exchange.requestMethod()).isEqualTo("POST");
        assertThat(exchange.requestUrl()).isEqualTo("briefing-gloss");
        assertThat(exchange.requestBody()).isEqualTo("{\"a\":1}");
        assertThat(exchange.durationMs()).isEqualTo(40L);
        assertThat(exchange.statusCode()).isEqualTo(429);
        assertThat(exchange.responseBody()).isEqualTo("slow down");
    }

    @Test
    @DisplayName("post() accepts null bodies and a null status")
    void post_nullBodiesAndStatus() {
        HttpExchange exchange = HttpExchange.post("url", null, 1L, null, null);

        assertThat(exchange.requestBody()).isNull();
        assertThat(exchange.statusCode()).isNull();
        assertThat(exchange.responseBody()).isNull();
    }

    @Test
    @DisplayName("the canonical constructor takes any method")
    void canonicalConstructor() {
        HttpExchange exchange = new HttpExchange("PUT", "u", "b", 5L, 204, "r");

        assertThat(exchange.requestMethod()).isEqualTo("PUT");
        assertThat(exchange).isEqualTo(new HttpExchange("PUT", "u", "b", 5L, 204, "r"));
    }
}
