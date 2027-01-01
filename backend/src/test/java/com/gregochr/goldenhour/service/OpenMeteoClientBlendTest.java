package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.client.OpenMeteoAirQualityApi;
import com.gregochr.goldenhour.client.OpenMeteoForecastApi;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.client.ResponseActions;
import org.springframework.web.client.RestClient;

import java.net.SocketTimeoutException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.queryParam;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withException;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

/**
 * Unit tests for {@link OpenMeteoClient#fetchBlendedCloudBatch}: the request, how a reply is read, and
 * when it falls back to today's form.
 */
class OpenMeteoClientBlendTest {

    private static final String MODELS = "best_match,icon_eu,arpege_europe,ecmwf_ifs025";
    private static final String BASE = "http://open-meteo.test/v1/forecast?latitude=55.0&longitude=-1.5"
            + "&hourly=cloud_cover_low,cloud_cover_mid,cloud_cover_high&wind_speed_unit=ms&timezone=UTC";

    private MockRestServiceServer server;
    private OpenMeteoUsage usage;
    private OpenMeteoClient client;
    private final List<Long> pauses = new ArrayList<>();

    @BeforeEach
    void setUp() {
        usage = OpenMeteoUsageTestSupport.usage();
        RestClient.Builder builder = RestClient.builder().baseUrl("http://open-meteo.test");
        server = MockRestServiceServer.bindTo(builder).build();
        client = new OpenMeteoClient(mock(OpenMeteoForecastApi.class), mock(OpenMeteoAirQualityApi.class),
                new ObjectMapper(), usage, builder.build(), RestClient.builder().build());
        client.interChunkDelayMs = 3000;
        client.sleeper = pauses::add;
    }

    private static List<double[]> coords(int count) {
        List<double[]> coords = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            coords.add(new double[]{55.0, -1.5});
        }
        return coords;
    }

    /** One point's four-model reply over two hours. */
    private static String blendPoint(String low, String icon, String arpege, String ecmwf) {
        return "{\"latitude\":55.0,\"longitude\":-1.5,\"elevation\":12.0,\"hourly\":{"
                + "\"time\":[\"2030-01-15T15:00\",\"2030-01-15T16:00\"],"
                + "\"cloud_cover_low_best_match\":" + low + ","
                + "\"cloud_cover_mid_best_match\":[11,12],\"cloud_cover_high_best_match\":[21,22],"
                + "\"cloud_cover_low_icon_eu\":" + icon + ","
                + "\"cloud_cover_low_arpege_europe\":" + arpege + ","
                + "\"cloud_cover_low_ecmwf_ifs025\":" + ecmwf + ","
                + "\"cloud_cover_mid_icon_eu\":[99,99]}}";
    }

    private static final String GOOD = blendPoint("[80,90]", "[10,20]", "[30,40]", "[51,50]");

    private static String plainPoint() {
        return "{\"latitude\":55.0,\"longitude\":-1.5,\"elevation\":12.0,\"hourly\":{"
                + "\"time\":[\"2030-01-15T15:00\",\"2030-01-15T16:00\"],"
                + "\"cloud_cover_low\":[80,90],\"cloud_cover_mid\":[11,12],\"cloud_cover_high\":[21,22]}}";
    }

    private static String array(String point, int count) {
        return "[" + String.join(",", Collections.nCopies(count, point)) + "]";
    }

    private ResponseActions expectBlend() {
        return server.expect(once(), queryParam("models", MODELS));
    }

    private ResponseActions expectPlain() {
        return server.expect(once(), request -> assertThat(request.getURI().getQuery()).doesNotContain("models"));
    }

    private void answerBlend(String body) {
        expectBlend().andRespond(withSuccess(body, MediaType.APPLICATION_JSON));
    }

    private void answerPlain(int count) {
        expectPlain().andRespond(withSuccess(array(plainPoint(), count), MediaType.APPLICATION_JSON));
    }

    @Test
    @DisplayName("the blend request is today's plus the four models, and the off request is exactly today's")
    void requestUrls() {
        server.expect(once(), requestTo(BASE + "&models=" + MODELS))
                .andRespond(withSuccess(GOOD, MediaType.APPLICATION_JSON));
        server.expect(once(), requestTo(BASE))
                .andRespond(withSuccess(plainPoint(), MediaType.APPLICATION_JSON));

        client.fetchBlendedCloudBatch(coords(1));
        client.fetchCloudOnlyBatch(coords(1));

        server.verify();
    }

    @Test
    @DisplayName("today's values read from the four-model reply equal those of a plain reply; the blend is added")
    void readsBestMatchAsToday() {
        answerBlend(GOOD);
        answerPlain(1);

        OpenMeteoForecastResponse blended = client.fetchBlendedCloudBatch(coords(1)).get(0);
        OpenMeteoForecastResponse plain = client.fetchCloudOnlyBatch(coords(1)).get(0);

        assertThat(blended.getLatitude()).isEqualTo(plain.getLatitude());
        assertThat(blended.getLongitude()).isEqualTo(plain.getLongitude());
        assertThat(blended.getElevation()).isEqualTo(plain.getElevation());
        assertThat(blended.getHourly()).usingRecursiveComparison().ignoringFields("blendLowCloud")
                .isEqualTo(plain.getHourly());
        // (80+10+30+51+2)/4 = 43 and (90+20+40+50+2)/4 = 50.
        assertThat(blended.getHourly().getBlendLowCloud()).containsExactly(43, 50);
        assertThat(plain.getHourly().getBlendLowCloud()).isNull();
    }

    @Test
    @DisplayName("a missing model, whether null or absent, leaves only that hour or point without a blend")
    void missingOtherModel() {
        String gap = blendPoint("[80,90]", "[null,20]", "[30,40]", "[51,50]");
        String short1 = blendPoint("[80,90]", "[10,20]", "[30,40]", "[51]");
        answerBlend("[" + gap + "," + short1 + "]");

        List<OpenMeteoForecastResponse> responses = client.fetchBlendedCloudBatch(coords(2));

        server.verify();
        assertThat(responses.get(0).getHourly().getBlendLowCloud()).containsExactly(null, 50);
        assertThat(responses.get(1).getHourly().getBlendLowCloud()).containsExactly(43, null);
        assertThat(responses.get(0).getHourly().getCloudCoverLow()).containsExactly(80, 90);
    }

    @Test
    @DisplayName("a masked coordinate gets an all-null blend but keeps today's values")
    void maskedCoordinate() {
        answerBlend(array(GOOD, 2));

        List<OpenMeteoForecastResponse> responses = client.fetchBlendedCloudBatch(
                List.of(new double[]{49.9, -5.0}, new double[]{55.0, -1.5}));

        assertThat(responses.get(0).getHourly().getBlendLowCloud()).containsExactly(null, null);
        assertThat(responses.get(0).getHourly().getCloudCoverLow()).containsExactly(80, 90);
        assertThat(responses.get(1).getHourly().getBlendLowCloud()).containsExactly(43, 50);
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "not json",
        "",
        "{\"error\":true,\"reason\":\"no\"}",
        "[]",
        "[{\"hourly\":{\"time\":[]}}]",
        "{\"hourly\":{\"time\":[\"2030-01-15T15:00\"],\"cloud_cover_low_icon_eu\":[1]}}",
        "{\"hourly\":{\"time\":[\"2030-01-15T15:00\"],\"cloud_cover_low_best_match\":[null],"
                + "\"cloud_cover_mid_best_match\":[1],\"cloud_cover_high_best_match\":[1]}}",
        "{\"hourly\":{\"time\":[\"2030-01-15T15:00\"],\"cloud_cover_low_best_match\":[\"x\"],"
                + "\"cloud_cover_mid_best_match\":[1],\"cloud_cover_high_best_match\":[1]}}"
    })
    @DisplayName("an unreadable reply, or one without best_match values, is asked again in today's form after a pause")
    void fallsBackOnUnusableReply(String body) {
        answerBlend(body);
        answerPlain(1);

        List<OpenMeteoForecastResponse> responses = client.fetchBlendedCloudBatch(coords(1));

        server.verify();
        assertThat(pauses).containsExactly(3000L);
        assertThat(responses.get(0).getHourly().getCloudCoverLow()).containsExactly(80, 90);
        assertThat(responses.get(0).getHourly().getBlendLowCloud()).isNull();
        // The four-model request counted 1.2 and the repeat 1.
        assertThat(usage.used()).isEqualTo(2.2);
    }

    @Test
    @DisplayName("after a refusal every later chunk of the call is asked in today's form, and only that call")
    void refusalSwitchesEveryLaterChunk() {
        expectBlend().andRespond(withStatus(HttpStatus.BAD_REQUEST));
        answerPlain(20);
        answerPlain(20);
        answerPlain(1);
        answerBlend(GOOD);

        List<OpenMeteoForecastResponse> first = client.fetchBlendedCloudBatch(coords(41));
        List<OpenMeteoForecastResponse> second = client.fetchBlendedCloudBatch(coords(1));

        server.verify();
        assertThat(first).hasSize(41).allSatisfy(r -> assertThat(r.getHourly().getBlendLowCloud()).isNull());
        assertThat(second.get(0).getHourly().getBlendLowCloud()).containsExactly(43, 50);
        // Pause before the repeat, then the two inter-chunk pauses.
        assertThat(pauses).containsExactly(3000L, 3000L, 3000L);
    }

    @Test
    @DisplayName("four-model points weigh 1.2 each")
    void usageWeight() {
        answerBlend(array(GOOD, 20));
        answerBlend(array(GOOD, 5));

        client.fetchBlendedCloudBatch(coords(25));

        server.verify();
        assertThat(usage.used()).isEqualTo(30.0);
    }

    @ParameterizedTest
    @ValueSource(ints = {429, 500, 502})
    @DisplayName("a limit refusal or server error does not switch form")
    void statusErrorsDoNotSwitch(int status) {
        client.rateLimitBackoffMs = 61_000;
        expectBlend().andRespond(withStatus(HttpStatus.valueOf(status)));
        answerBlend(array(GOOD, 5));

        List<OpenMeteoForecastResponse> responses = client.fetchBlendedCloudBatch(coords(25));

        server.verify();
        assertThat(responses.subList(0, 20)).containsOnlyNulls();
        assertThat(responses.get(20).getHourly().getBlendLowCloud()).containsExactly(43, 50);
    }

    @Test
    @DisplayName("a timeout does not switch form, and a single chunk's propagates")
    void timeoutDoesNotSwitch() {
        expectBlend().andRespond(withException(new SocketTimeoutException("Read timed out")));

        assertThatThrownBy(() -> client.fetchBlendedCloudBatch(coords(1)))
                .isInstanceOf(org.springframework.web.client.ResourceAccessException.class);

        server.verify();
        assertThat(pauses).isEmpty();
    }

    @Test
    @DisplayName("no coordinates make no request")
    void empty() {
        assertThat(client.fetchBlendedCloudBatch(List.of())).isEmpty();
        server.verify();
    }
}
