package com.gregochr.goldenhour.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpRequest;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.client.ClientHttpRequestExecution;
import org.springframework.http.client.ClientHttpRequestInterceptor;
import org.springframework.http.client.ClientHttpResponse;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.function.Supplier;

/**
 * Records a daily-limit refusal made to a caller that uses the shared {@code RestClient} directly (the aurora
 * weather fetch, the elevation and grid-cell lookups), which never reach {@link OpenMeteoClient}'s cool-off.
 * Only a 429 from an Open-Meteo host is read; its body is handed on unchanged.
 */
public class OpenMeteoRefusalInterceptor implements ClientHttpRequestInterceptor {

    private static final Logger LOG = LoggerFactory.getLogger(OpenMeteoRefusalInterceptor.class);

    private final Supplier<OpenMeteoUsage> usage;

    /**
     * Creates the interceptor.
     *
     * @param usage the counter, looked up only when a refusal arrives; may supply null
     */
    public OpenMeteoRefusalInterceptor(Supplier<OpenMeteoUsage> usage) {
        this.usage = usage;
    }

    @Override
    public ClientHttpResponse intercept(HttpRequest request, byte[] body, ClientHttpRequestExecution execution)
            throws IOException {
        ClientHttpResponse response = execution.execute(request, body);
        String host = request.getURI().getHost();
        if (host == null || !host.endsWith("open-meteo.com")
                || response.getStatusCode().value() != OpenMeteoFailures.HTTP_TOO_MANY_REQUESTS) {
            return response;
        }
        byte[] bytes;
        try (InputStream in = response.getBody()) {
            bytes = in.readAllBytes();
        } catch (IOException e) {
            LOG.debug("Open-Meteo refusal body not read: {}", e.getMessage());
            bytes = new byte[0];
        }
        OpenMeteoUsage counter = usage.get();
        if (counter != null && OpenMeteoFailures.isDailyLimitText(new String(bytes, StandardCharsets.UTF_8))) {
            counter.recordDailyLimit();
        }
        return new BufferedResponse(response, bytes);
    }

    /** The original response with its already-read body served again. */
    private static final class BufferedResponse implements ClientHttpResponse {

        private final ClientHttpResponse delegate;
        private final byte[] bytes;

        private BufferedResponse(ClientHttpResponse delegate, byte[] bytes) {
            this.delegate = delegate;
            this.bytes = bytes;
        }

        @Override
        public HttpStatusCode getStatusCode() throws IOException {
            return delegate.getStatusCode();
        }

        @Override
        public String getStatusText() throws IOException {
            return delegate.getStatusText();
        }

        @Override
        public HttpHeaders getHeaders() {
            return delegate.getHeaders();
        }

        @Override
        public InputStream getBody() {
            return new ByteArrayInputStream(bytes);
        }

        @Override
        public void close() {
            delegate.close();
        }
    }
}
