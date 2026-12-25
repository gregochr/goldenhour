package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.model.ArchiveBatchResult;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.client.ResponseCreator;
import org.springframework.web.client.RestClient;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.hamcrest.Matchers.startsWith;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * One chunk and several in {@link OpenMeteoArchiveClient}: the requests made, the pauses between them, what a
 * failure part-way leaves and what is logged. The archive is a {@link MockRestServiceServer}; nothing is called.
 */
class OpenMeteoArchiveClientChunkTest {

    private static final LocalDate DATE = LocalDate.of(2026, 3, 7);
    private static final int LIMIT = OpenMeteoClient.BATCH_COORD_LIMIT;
    private static final String DAILY = "{\"error\":true,\"reason\":\"Daily API request limit exceeded.\"}";

    private final ListAppender<ILoggingEvent> logged = new ListAppender<>();
    private final Logger logger = (Logger) LoggerFactory.getLogger(OpenMeteoArchiveClient.class);
    private final List<Long> pauses = new ArrayList<>();
    private MockRestServiceServer server;
    private OpenMeteoArchiveClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().baseUrl("https://archive-api.open-meteo.com");
        server = MockRestServiceServer.bindTo(builder).build();
        client = new OpenMeteoArchiveClient(new ObjectMapper(), builder.build(), pauses::add);
        logged.start();
        logger.addAppender(logged);
    }

    @AfterEach
    void detach() {
        logger.detachAppender(logged);
    }

    private void answer(ResponseCreator... responses) {
        for (ResponseCreator response : responses) {
            server.expect(requestTo(startsWith("https://archive-api.open-meteo.com/v1/archive")))
                    .andRespond(response);
        }
    }

    private static ResponseCreator entries(int count) {
        return withSuccess(IntStream.range(0, count).mapToObj(i -> "{\"latitude\":" + i + "}")
                .collect(java.util.stream.Collectors.joining(",", "[", "]")), MediaType.APPLICATION_JSON);
    }

    private static ResponseCreator refusal(String body) {
        return withStatus(HttpStatus.TOO_MANY_REQUESTS).body(body);
    }

    private ArchiveBatchResult fetch(int count) {
        List<double[]> coords = IntStream.range(0, count).mapToObj(i -> new double[] {i, -i}).toList();
        ArchiveBatchResult result = client.fetchArchiveBatch(coords, DATE, "cloud_cover_low");
        server.verify();
        return result;
    }

    private void assertWarned(String... messages) {
        assertThat(logged.list).extracting(ILoggingEvent::getLevel, ILoggingEvent::getFormattedMessage)
                .containsExactly(java.util.Arrays.stream(messages).map(m -> tuple(Level.WARN, m))
                        .toArray(org.assertj.core.groups.Tuple[]::new));
    }

    private static String failed(int count, String text) {
        return "Open-Meteo archive chunk failed (" + count + " coords, 2026-03-07): " + text;
    }

    @Test
    @DisplayName("a full single chunk is one request and no pause; one more coordinate is two and one pause")
    void chunkBoundary() {
        answer(entries(LIMIT));
        assertThat(fetch(LIMIT).responses()).hasSize(LIMIT).doesNotContainNull();
        assertThat(pauses).isEmpty();

        server.reset();
        answer(entries(LIMIT), entries(1));
        assertThat(fetch(LIMIT + 1).responses()).hasSize(LIMIT + 1).doesNotContainNull();
        assertThat(pauses).containsExactly(200L);
        assertThat(logged.list).isEmpty();
    }

    @Test
    @DisplayName("a single chunk's answer is passed on at the length the archive gave")
    void singleChunkLengthIsTheAnswers() {
        answer(entries(1));
        assertThat(fetch(3).responses()).hasSize(1);

        server.reset();
        answer(entries(4));
        assertThat(fetch(3).responses()).hasSize(4);
    }

    @Test
    @DisplayName("over several chunks a short answer leaves nulls and a long one never grows the list")
    void manyChunksKeepTheRequestedLength() {
        answer(entries(1), entries(LIMIT + 5));
        ArchiveBatchResult result = fetch(LIMIT + 2);

        assertThat(result.responses()).hasSize(LIMIT + 2);
        assertThat(result.responses().subList(1, LIMIT)).containsOnlyNulls();
        assertThat(result.responses().get(LIMIT + 1).getLatitude()).isEqualTo(1.0);
    }

    @Test
    @DisplayName("a single refused chunk reports the spent allowance and the body it came with")
    void singleChunkDailyQuota() {
        answer(refusal(DAILY));

        ArchiveBatchResult result = fetch(2);

        assertThat(result.responses()).containsExactly(null, null);
        assertThat(result.quotaExhaustedReason()).isEqualTo("Daily API request limit exceeded");
        assertWarned(failed(2, "429 " + DAILY));
    }

    @Test
    @DisplayName("a 429 with no body is described by the exception, and is no spent allowance")
    void singleChunkMinutely() {
        answer(refusal(""));

        ArchiveBatchResult result = fetch(1);

        assertThat(result.quotaExhaustedReason()).isNull();
        assertThat(logged.list).singleElement().extracting(ILoggingEvent::getFormattedMessage).asString()
                .startsWith(failed(1, "429 Too Many Requests"));
    }

    @Test
    @DisplayName("a 429 in the middle backs off before the next chunk only, then paces as before")
    void rateLimitInTheMiddle() {
        answer(entries(LIMIT), refusal("slow down"), entries(LIMIT), entries(LIMIT));

        ArchiveBatchResult result = fetch(4 * LIMIT);

        assertThat(pauses).containsExactly(200L, 60_000L, 200L);
        assertThat(result.responses().subList(0, LIMIT)).doesNotContainNull();
        assertThat(result.responses().subList(LIMIT, 2 * LIMIT)).containsOnlyNulls();
        assertThat(result.responses().subList(2 * LIMIT, 4 * LIMIT)).doesNotContainNull();
        assertThat(result.quotaExhaustedReason()).isNull();
        assertWarned(failed(LIMIT, "429 slow down"));
    }

    @Test
    @DisplayName("any other failure in the middle paces as usual, and a spent allowance stops the run")
    void failureThenQuota() {
        answer(entries(LIMIT), withStatus(HttpStatus.BAD_GATEWAY).body("bad"), refusal(DAILY));

        ArchiveBatchResult result = fetch(4 * LIMIT + 1);

        assertThat(pauses).containsExactly(200L, 200L);
        assertThat(result.responses()).hasSize(4 * LIMIT + 1);
        assertThat(result.responses().subList(LIMIT, 4 * LIMIT + 1)).containsOnlyNulls();
        assertThat(result.quotaExhaustedReason()).isEqualTo("Daily API request limit exceeded");
        assertWarned(failed(LIMIT, "502 bad"), failed(LIMIT, "429 " + DAILY));
    }
}
