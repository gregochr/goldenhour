package com.gregochr.goldenhour;

import com.anthropic.core.JsonValue;
import com.anthropic.core.http.Headers;
import com.anthropic.errors.BadRequestException;

import java.util.HashMap;
import java.util.Map;

/**
 * Real Anthropic SDK exceptions for tests, built with the SDK's own builders so the accessors
 * ({@code apiMessage()}, {@code errorCode()}, {@code requestId()}) read a genuine body and header.
 */
public final class AnthropicErrorFixtures {

    private AnthropicErrorFixtures() {
    }

    /**
     * A real SDK 400 whose body carries the message and, when given, {@code details.error_code}.
     *
     * @param message   the API's {@code error.message}
     * @param errorCode the {@code error.details.error_code}, or null for none
     * @return the exception
     */
    public static BadRequestException badRequest(String message, String errorCode) {
        Map<String, Object> error = new HashMap<>();
        error.put("type", "invalid_request_error");
        error.put("message", message);
        if (errorCode != null) {
            error.put("details", Map.of("error_code", errorCode));
        }
        return BadRequestException.builder()
                .headers(Headers.builder().put("request-id", "req_test").build())
                .body(JsonValue.from(Map.of("type", "error", "error", error)))
                .build();
    }
}
