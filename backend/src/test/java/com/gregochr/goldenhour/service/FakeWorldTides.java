package com.gregochr.goldenhour.service;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.ExpectedCount;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.client.ResponseCreator;
import org.springframework.test.web.client.response.MockRestResponseCreators;
import org.springframework.web.client.RestClient;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.SocketTimeoutException;
import java.net.URI;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.stream.Collectors;
import java.util.stream.LongStream;

import static org.springframework.test.web.client.match.MockRestRequestMatchers.anything;

/**
 * An in-process stand-in for WorldTides. Nothing here opens a connection: the {@link RestClient} is
 * bound to a {@link MockRestServiceServer}. Each request is answered by the current {@link #answer}.
 */
final class FakeWorldTides {

    private static final long SIX_HOURS = 6 * 3600L;

    private final List<URI> requests = new ArrayList<>();
    private final RestClient client;

    /** Answers the next request; tests swap it between runs. */
    private Function<URI, ResponseCreator> answer = FakeWorldTides::tides;

    FakeWorldTides() {
        RestClient.Builder builder = RestClient.builder();
        MockRestServiceServer server = MockRestServiceServer.bindTo(builder).build();
        server.expect(ExpectedCount.manyTimes(), anything()).andRespond(request -> {
            requests.add(request.getURI());
            return answer.apply(request.getURI()).createResponse(request);
        });
        client = builder.build();
    }

    RestClient client() {
        return client;
    }

    void answer(Function<URI, ResponseCreator> next) {
        answer = next;
    }

    /** Answers the first {@code good} requests from now with tides, and every later one with {@code then}. */
    void answerGoodThen(int good, ResponseCreator then) {
        int from = requests.size();
        answer = uri -> requests.size() - from <= good ? tides(uri) : then;
    }

    /** Plays {@code script} in order, one entry per request; its last entry answers every later one. */
    void script(List<ResponseCreator> script) {
        int from = requests.size();
        answer = uri -> {
            ResponseCreator next = script.get(Math.min(requests.size() - from, script.size()) - 1);
            return next == null ? tides(uri) : next;
        };
    }

    int requestCount() {
        return requests.size();
    }

    static ResponseCreator http(int status) {
        return MockRestResponseCreators.withStatus(HttpStatus.valueOf(status)).body("{}")
                .contentType(MediaType.APPLICATION_JSON);
    }

    /** A 200 reply that carries its refusal in the body, as WorldTides writes it. */
    static ResponseCreator inside200(int status) {
        return json("{\"status\":" + status + ",\"error\":\"refused\"}");
    }

    static ResponseCreator timeout() {
        return MockRestResponseCreators.withException(new SocketTimeoutException("read timed out"));
    }

    static ResponseCreator json(String body) {
        return MockRestResponseCreators.withSuccess(body, MediaType.APPLICATION_JSON);
    }

    /** The first day a by-date request asks for. */
    static LocalDate dayAsked(URI uri) {
        return LocalDate.parse(UriComponentsBuilder.fromUri(uri).build().getQueryParams().getFirst("date"));
    }

    /** An extreme every six hours of the span asked for, High and Low in turn. */
    static ResponseCreator tides(URI uri) {
        var query = UriComponentsBuilder.fromUri(uri).build().getQueryParams();
        long from;
        long to;
        if (query.containsKey("date")) {
            from = LocalDate.parse(query.getFirst("date")).atStartOfDay(ZoneOffset.UTC).toEpochSecond();
            to = from + Long.parseLong(query.getFirst("days")) * 24 * 3600;
        } else {
            from = Long.parseLong(query.getFirst("start"));
            to = from + Long.parseLong(query.getFirst("length"));
        }
        long first = Math.floorDiv(from + SIX_HOURS - 1, SIX_HOURS);
        String extremes = LongStream.range(first, Math.floorDiv(to + SIX_HOURS - 1, SIX_HOURS))
                .mapToObj(i -> "{\"dt\":" + i * SIX_HOURS + ",\"height\":1.5,\"type\":\""
                        + (i % 2 == 0 ? "High" : "Low") + "\"}")
                .collect(Collectors.joining(","));
        return json("{\"status\":200,\"callCount\":1,\"extremes\":[" + extremes + "]}");
    }
}
