package com.gregochr.goldenhour.model;

/**
 * What happened on the wire for one logged API call: the request and what came back.
 *
 * @param requestMethod HTTP method (GET, POST, etc.), or null
 * @param requestUrl    full request URL, or a call label for calls with no single URL
 * @param requestBody   request body (JSON), or null
 * @param durationMs    duration in milliseconds
 * @param statusCode    HTTP status code, or null when the call carried none
 * @param responseBody  response body on error, or null on success
 */
public record HttpExchange(
        String requestMethod,
        String requestUrl,
        String requestBody,
        long durationMs,
        Integer statusCode,
        String responseBody) {

    /** HTTP method of a plain read. */
    private static final String GET = "GET";

    /** HTTP method of a call carrying a body. */
    private static final String POST = "POST";

    /**
     * A {@code GET} carrying no request or response body.
     *
     * @param url        full request URL, or a call label
     * @param durationMs duration in milliseconds
     * @param statusCode HTTP status code, or null
     * @return the exchange
     */
    public static HttpExchange get(String url, long durationMs, Integer statusCode) {
        return new HttpExchange(GET, url, null, durationMs, statusCode, null);
    }

    /**
     * A {@code POST} with a request body and, usually, a response body.
     *
     * @param url          full request URL, or a call label
     * @param requestBody  request body (JSON), or null
     * @param durationMs   duration in milliseconds
     * @param statusCode   HTTP status code, or null
     * @param responseBody response body on error, or null on success
     * @return the exchange
     */
    public static HttpExchange post(String url, String requestBody, long durationMs,
            Integer statusCode, String responseBody) {
        return new HttpExchange(POST, url, requestBody, durationMs, statusCode, responseBody);
    }
}
