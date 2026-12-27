package com.gregochr.goldenhour.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;

import java.lang.reflect.Constructor;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Unit tests for {@link OpenMeteoFailures}, the static failure classifiers behind the client's retry
 * and cool-off decisions.
 */
class OpenMeteoFailuresTest {

    private static HttpClientErrorException clientError(HttpStatus status) {
        return HttpClientErrorException.create(status, status.getReasonPhrase(), HttpHeaders.EMPTY,
                new byte[0], StandardCharsets.UTF_8);
    }

    /** A cause chain of {@code links} plain wrappers ending in {@code root}. */
    private static Throwable chainOf(int links, Throwable root) {
        Throwable t = root;
        for (int i = 0; i < links; i++) {
            t = new RuntimeException("wrapper " + i, t);
        }
        return t;
    }

    @Test
    @DisplayName("Constants keep their documented values")
    void constants_haveDocumentedValues() {
        assertThat(OpenMeteoFailures.HTTP_TOO_MANY_REQUESTS).isEqualTo(429);
        assertThat(OpenMeteoFailures.MAX_CAUSE_DEPTH).isEqualTo(10);
    }

    @Test
    @DisplayName("The utility class cannot be instantiated by callers")
    void constructor_isPrivate() throws Exception {
        Constructor<OpenMeteoFailures> constructor = OpenMeteoFailures.class.getDeclaredConstructor();
        constructor.setAccessible(true);

        assertThat(constructor.newInstance()).isNotNull();
        assertThat(java.lang.reflect.Modifier.isPrivate(constructor.getModifiers())).isTrue();
    }

    @Test
    @DisplayName("chunkStatusCode reads the response status of the failure itself")
    void chunkStatusCode_responseException_returnsItsStatus() {
        assertThat(OpenMeteoFailures.chunkStatusCode(clientError(HttpStatus.BAD_REQUEST), "ignored"))
                .isEqualTo(400);
    }

    @Test
    @DisplayName("chunkStatusCode finds a response status nested in the cause chain")
    void chunkStatusCode_nestedResponseException_returnsItsStatus() {
        Throwable failure = chainOf(3, new HttpServerErrorException(HttpStatus.BAD_GATEWAY));

        assertThat(OpenMeteoFailures.chunkStatusCode(failure, "no digits here")).isEqualTo(502);
    }

    @Test
    @DisplayName("chunkStatusCode prefers the real status over a 429 in the message")
    void chunkStatusCode_statusBeatsMessage() {
        assertThat(OpenMeteoFailures.chunkStatusCode(clientError(HttpStatus.FORBIDDEN), "mentions 429"))
                .isEqualTo(403);
    }

    @Test
    @DisplayName("chunkStatusCode falls back to 429 when only the message names it")
    void chunkStatusCode_noResponseException_messageNaming429() {
        assertThat(OpenMeteoFailures.chunkStatusCode(new RuntimeException("HTTP 429 slow down"),
                "HTTP 429 slow down")).isEqualTo(429);
    }

    @Test
    @DisplayName("chunkStatusCode is null with no response status and no 429 in the message")
    void chunkStatusCode_nothingToGoOn_returnsNull() {
        assertThat(OpenMeteoFailures.chunkStatusCode(new RuntimeException("boom"), "boom")).isNull();
    }

    @Test
    @DisplayName("chunkStatusCode stops walking the cause chain after ten links")
    void chunkStatusCode_tooDeep_stopsAtTheLimit() {
        HttpServerErrorException root = new HttpServerErrorException(HttpStatus.BAD_GATEWAY);

        assertThat(OpenMeteoFailures.chunkStatusCode(chainOf(9, root), "m")).isEqualTo(502);
        assertThat(OpenMeteoFailures.chunkStatusCode(chainOf(10, root), "m")).isNull();
    }

    @Test
    @DisplayName("isTransientFailure is false for a message naming 429, even on an I/O error")
    void isTransientFailure_429Message_isFalse() {
        assertThat(OpenMeteoFailures.isTransientFailure(
                new ResourceAccessException("I/O error: 429 Too Many Requests"))).isFalse();
    }

    @Test
    @DisplayName("isTransientFailure is true for a ResourceAccessException")
    void isTransientFailure_resourceAccess_isTrue() {
        assertThat(OpenMeteoFailures.isTransientFailure(new ResourceAccessException("reset"))).isTrue();
    }

    @Test
    @DisplayName("isTransientFailure is true when a timeout sits in the cause chain")
    void isTransientFailure_nestedTimeout_isTrue() {
        Exception failure = new RuntimeException("wrapped", new SocketTimeoutException("Read timed out"));

        assertThat(OpenMeteoFailures.isTransientFailure(failure)).isTrue();
    }

    @Test
    @DisplayName("isTransientFailure is true for a 5xx server error")
    void isTransientFailure_serverError_isTrue() {
        assertThat(OpenMeteoFailures.isTransientFailure(
                new HttpServerErrorException(HttpStatus.SERVICE_UNAVAILABLE))).isTrue();
    }

    @Test
    @DisplayName("isTransientFailure is false for a 4xx client error")
    void isTransientFailure_clientError_isFalse() {
        assertThat(OpenMeteoFailures.isTransientFailure(clientError(HttpStatus.BAD_REQUEST))).isFalse();
    }

    @Test
    @DisplayName("isTransientFailure is false for an exception with no message and no I/O cause")
    void isTransientFailure_nullMessageParseFailure_isFalse() {
        assertThat(OpenMeteoFailures.isTransientFailure(new IllegalStateException())).isFalse();
    }

    @Test
    @DisplayName("isTimeout is true for a SocketTimeoutException itself")
    void isTimeout_direct_isTrue() {
        assertThat(OpenMeteoFailures.isTimeout(new SocketTimeoutException("connect timed out"))).isTrue();
    }

    @Test
    @DisplayName("isTimeout is true when the timeout is nested in the cause chain")
    void isTimeout_nested_isTrue() {
        assertThat(OpenMeteoFailures.isTimeout(chainOf(4, new SocketTimeoutException("slow")))).isTrue();
    }

    @Test
    @DisplayName("isTimeout is false when no timeout is in the chain")
    void isTimeout_absent_isFalse() {
        assertThat(OpenMeteoFailures.isTimeout(chainOf(2, new RuntimeException("other")))).isFalse();
    }

    @Test
    @DisplayName("isTimeout stops walking the cause chain after ten links")
    void isTimeout_tooDeep_stopsAtTheLimit() {
        SocketTimeoutException root = new SocketTimeoutException("slow");

        assertThat(OpenMeteoFailures.isTimeout(chainOf(9, root))).isTrue();
        assertThat(OpenMeteoFailures.isTimeout(chainOf(10, root))).isFalse();
    }
}
