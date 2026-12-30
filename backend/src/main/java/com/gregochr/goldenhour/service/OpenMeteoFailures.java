package com.gregochr.goldenhour.service;

import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClientResponseException;

import java.net.SocketTimeoutException;
import java.util.Locale;

/**
 * Classifiers for a failed Open-Meteo request: which HTTP status it carried, whether it timed out and
 * whether it is worth retrying. Pure static functions over the exception and its cause chain, so they
 * hold no state and read nothing from {@link OpenMeteoClient}.
 */
final class OpenMeteoFailures {

    /** HTTP status Open-Meteo answers a refused request with. */
    static final int HTTP_TOO_MANY_REQUESTS = 429;

    /** Maximum depth walked down a cause chain when classifying a failure. */
    static final int MAX_CAUSE_DEPTH = 10;

    private OpenMeteoFailures() {
    }

    /** True when a refusal's text (message or body) says the daily limit was hit. */
    static boolean isDailyLimitText(String text) {
        return text.toLowerCase(Locale.ROOT).contains("daily api request limit");
    }

    /**
     * True when a failed call is a 429 naming the daily limit: the one classifier behind both the client's
     * cool-off and the stored refusal record. A cool-off's own fail-fast exception is not a refusal.
     */
    static boolean isDailyLimitRefusal(Throwable failure) {
        String message = failure.getMessage() != null ? failure.getMessage() : "";
        if (failure instanceof OpenMeteoCoolOffException || !Integer.valueOf(HTTP_TOO_MANY_REQUESTS)
                .equals(chunkStatusCode(failure, message))) {
            return false;
        }
        String body = failure instanceof RestClientResponseException rex ? rex.getResponseBodyAsString() : "";
        return isDailyLimitText(message + " " + body);
    }

    /** HTTP status of a failed chunk: the response status in the cause chain, else 429 by message. */
    static Integer chunkStatusCode(Throwable failure, String message) {
        Throwable t = failure;
        for (int depth = 0; t != null && depth < MAX_CAUSE_DEPTH; depth++) {
            if (t instanceof RestClientResponseException rex) {
                return rex.getStatusCode().value();
            }
            t = t.getCause();
        }
        return message.contains("429") ? HTTP_TOO_MANY_REQUESTS : null;
    }

    /**
     * Classifies whether an exception represents a transient failure worth retrying.
     *
     * <p>Returns {@code true} for I/O errors (timeouts, connection resets) and HTTP 5xx
     * server errors. Returns {@code false} for rate limits (429), client errors, and
     * parse failures. It reads no instance state, so it is static here.
     */
    static boolean isTransientFailure(Exception e) {
        String message = e.getMessage() != null ? e.getMessage() : "";
        if (message.contains("429")) {
            return false;
        }
        if (e instanceof ResourceAccessException || isTimeout(e)) {
            return true;
        }
        return e instanceof HttpServerErrorException;
    }

    /** True when a {@link SocketTimeoutException} (read or connect) is anywhere in the cause chain. */
    static boolean isTimeout(Throwable failure) {
        Throwable t = failure;
        for (int depth = 0; t != null && depth < MAX_CAUSE_DEPTH; depth++) {
            if (t instanceof SocketTimeoutException) {
                return true;
            }
            t = t.getCause();
        }
        return false;
    }

    /** HTTP status of the response a failure carries directly (not through its causes), else {@code null}. */
    static Integer responseStatus(Exception e) {
        if (e instanceof RestClientResponseException rex) {
            return rex.getStatusCode().value();
        }
        return null;
    }

    /** The failure's message, or its class's simple name when it has none. */
    static String describe(Exception e) {
        return e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
    }

    /** HTTP status of a failed call: the response status the failure carries, else 429 when {@code message} says so. */
    static Integer callStatusCode(Exception e, String message) {
        Integer status = responseStatus(e);
        if (status == null && message.contains("429")) {
            return HTTP_TOO_MANY_REQUESTS;
        }
        return status;
    }
}
