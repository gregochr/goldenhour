package com.gregochr.goldenhour.service;

import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

/** A stand-in for the Open-Meteo archive: a {@link RestClient} whose requests go to a mock server. */
final class MockArchive {

    private final MockRestServiceServer server;
    private final RestClient restClient;

    MockArchive() {
        RestClient.Builder builder = RestClient.builder().baseUrl("https://archive-api.open-meteo.com");
        this.server = MockRestServiceServer.bindTo(builder).build();
        this.restClient = builder.build();
    }

    MockRestServiceServer server() {
        return server;
    }

    RestClient restClient() {
        return restClient;
    }
}
