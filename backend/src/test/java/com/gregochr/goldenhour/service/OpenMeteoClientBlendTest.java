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

    private static final String FIVE = MODELS + ",ukmo_uk_deterministic_2km";

    private static double[] west(int i) {
        return new double[]{55.0 + i * 0.01, -1.5};
    }

    private static double[] east(int i) {
        return new double[]{55.0 + i * 0.01, 2.0};
    }

    private static String latitudes(List<double[]> coords) {
        return coords.stream().map(c -> String.valueOf(c[0])).collect(java.util.stream.Collectors.joining(","));
    }

    /** A reply echoing the latitude, with the named model's series when not null. */
    private static String echo(double lat, String named) {
        String base = GOOD.replace("\"latitude\":55.0", "\"latitude\":" + lat);
        if (named == null) {
            return base;
        }
        return base.replace("\"cloud_cover_low_icon_eu\"",
                "\"cloud_cover_low_ukmo_uk_deterministic_2km\":" + named + ",\"cloud_cover_low_icon_eu\"");
    }

    private static String echoAll(List<double[]> coords, String named) {
        return "[" + coords.stream().map(c -> echo(c[0], named))
                .collect(java.util.stream.Collectors.joining(",")) + "]";
    }

    private void answer(String models, List<double[]> chunk, String named) {
        server.expect(once(), queryParam("models", models))
                .andExpect(queryParam("latitude", latitudes(chunk)))
                .andRespond(withSuccess(echoAll(chunk, named), MediaType.APPLICATION_JSON));
    }

    private void refuse(String models, List<double[]> chunk) {
        server.expect(once(), queryParam("models", models))
                .andExpect(queryParam("latitude", latitudes(chunk)))
                .andRespond(withStatus(HttpStatus.BAD_REQUEST));
    }

    @Test
    @DisplayName("an eastern chunk asks the five models; east blends the named value, west best_match")
    void easternRequest() {
        String url = "http://open-meteo.test/v1/forecast?latitude=55.0,55.0&longitude=-1.5,2.0"
                + "&hourly=cloud_cover_low,cloud_cover_mid,cloud_cover_high&wind_speed_unit=ms&timezone=UTC"
                + "&models=" + FIVE;
        server.expect(once(), requestTo(url)).andRespond(withSuccess(
                "[" + echo(55.0, "[0,4]") + "," + echo(55.0, "[0,4]") + "]", MediaType.APPLICATION_JSON));

        List<OpenMeteoForecastResponse> responses = client.fetchBlendedCloudBatch(List.of(west(0), east(0)));

        server.verify();
        assertThat(responses.get(0).getHourly().getBlendLowCloud()).containsExactly(43, 50);
        // (0+10+30+51+2)/4 = 23 and (4+20+40+50+2)/4 = 29; today's layers are still best_match's.
        assertThat(responses.get(1).getHourly().getBlendLowCloud()).containsExactly(23, 29);
        assertThat(responses.get(1).getHourly().getCloudCoverLow()).containsExactly(80, 90);
        assertThat(usage.used()).isEqualTo(3.0);
    }

    @ParameterizedTest
    @ValueSource(strings = {"[null,4]", "none"})
    @DisplayName("a null or absent named value leaves no blend, never best_match in its place")
    void namedMissing(String named) {
        answer(FIVE, List.of(east(0)), "none".equals(named) ? null : named);

        OpenMeteoForecastResponse response = client.fetchBlendedCloudBatch(List.of(east(0))).get(0);

        server.verify();
        assertThat(response.getHourly().getBlendLowCloud())
                .containsExactly(null, "none".equals(named) ? null : 29);
    }

    @Test
    @DisplayName("eastern points are asked last and answers keep the caller's order when a chunk fails")
    void orderRestored() {
        List<double[]> asked = new ArrayList<>();
        asked.add(east(0));
        for (int i = 1; i <= 20; i++) {
            asked.add(west(i));
        }
        asked.add(east(21));
        server.expect(once(), queryParam("models", MODELS))
                .andExpect(queryParam("latitude", latitudes(asked.subList(1, 21))))
                .andRespond(withStatus(HttpStatus.INTERNAL_SERVER_ERROR));
        answer(FIVE, List.of(east(0), east(21)), "[0,4]");

        List<OpenMeteoForecastResponse> responses = client.fetchBlendedCloudBatch(asked);

        server.verify();
        assertThat(responses).hasSize(22);
        assertThat(responses.subList(1, 21)).containsOnlyNulls();
        assertThat(responses.get(0).getLatitude()).isEqualTo(east(0)[0]);
        assertThat(responses.get(21).getLatitude()).isEqualTo(east(21)[0]);
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    @DisplayName("a refused or unreadable five-model chunk is asked as four, and so are later eastern chunks")
    void fiveModelFallback(boolean refused) {
        List<double[]> asked = new ArrayList<>();
        for (int i = 0; i < 19; i++) {
            asked.add(west(i));
        }
        for (int i = 19; i < 41; i++) {
            asked.add(east(i));
        }
        List<double[]> first = asked.subList(0, 20);
        if (refused) {
            refuse(FIVE, first);
        } else {
            server.expect(once(), queryParam("models", FIVE))
                    .andRespond(withSuccess("not json", MediaType.APPLICATION_JSON));
        }
        answer(MODELS, first, null);
        answer(MODELS, asked.subList(20, 40), null);
        answer(MODELS, asked.subList(40, 41), null);

        List<OpenMeteoForecastResponse> responses = client.fetchBlendedCloudBatch(asked);

        server.verify();
        assertThat(responses.subList(0, 19))
                .allSatisfy(r -> assertThat(r.getHourly().getBlendLowCloud()).containsExactly(43, 50));
        assertThat(responses.subList(19, 41))
                .allSatisfy(r -> assertThat(r.getHourly().getBlendLowCloud()).containsExactly(null, null));
        // The pause before the repeat, then the two inter-chunk pauses.
        assertThat(pauses).containsExactly(3000L, 3000L, 3000L);
    }

    @Test
    @DisplayName("today's form is used only when the four-model repeat also fails")
    void fiveThenFourThenPlain() {
        refuse(FIVE, List.of(east(0)));
        refuse(MODELS, List.of(east(0)));
        answerPlain(1);

        OpenMeteoForecastResponse response = client.fetchBlendedCloudBatch(List.of(east(0))).get(0);

        server.verify();
        assertThat(response.getHourly().getCloudCoverLow()).containsExactly(80, 90);
        assertThat(response.getHourly().getBlendLowCloud()).isNull();
        assertThat(pauses).containsExactly(3000L, 3000L);
    }

    @ParameterizedTest
    @ValueSource(ints = {429, 500})
    @DisplayName("a limit refusal or server error on a five-model chunk passes to the caller")
    void fiveModelStatusErrorsDoNotSwitch(int status) {
        server.expect(once(), queryParam("models", FIVE))
                .andRespond(withStatus(HttpStatus.valueOf(status)));

        assertThatThrownBy(() -> client.fetchBlendedCloudBatch(List.of(east(0))))
                .isInstanceOf(org.springframework.web.client.RestClientResponseException.class);

        server.verify();
    }

    @Test
    @DisplayName("a far point in the east reads the named model through the whole fetch")
    void farEastSlotReadsNamedModel() {
        double lat = 55.0;
        double lon = -1.5;
        List<double[]> points = DirectionalSamplingGeometry.computeDirectionalCloudPoints(lat, lon, 90);
        String times = java.util.stream.IntStream.range(12, 18)
                .mapToObj(h -> "\"2030-01-15T" + h + ":00\"")
                .collect(java.util.stream.Collectors.joining(","));
        String reply = points.stream().map(p -> "{\"hourly\":{\"time\":[" + times + "],"
                + series("low_best_match", 80) + series("mid_best_match", 40) + series("high_best_match", 30)
                + series("low_icon_eu", 40) + series("low_arpege_europe", 40) + series("low_ecmwf_ifs025", 40)
                + series("low_ukmo_uk_deterministic_2km", 0).replaceAll(",$", "") + "}}")
                .collect(java.util.stream.Collectors.joining(",", "[", "]"));
        server.expect(once(), queryParam("models", FIVE))
                .andRespond(withSuccess(reply, MediaType.APPLICATION_JSON));
        // Only the far point is in the east, so it goes last in the request and the reply order is moot.
        List<OpenMeteoForecastResponse> responses = client.fetchBlendedCloudBatch(points);
        java.util.Map<String, OpenMeteoForecastResponse> cells = new java.util.HashMap<>();
        for (int i = 0; i < points.size(); i++) {
            LowCloudBlendFixtures.put(cells, points.get(i), responses.get(i));
        }
        DirectionalCloudFetcher.ApproachQuery query = new DirectionalCloudFetcher.ApproachQuery(lat, lon, 90,
                LowCloudBlendFixtures.SUNSET, LowCloudBlendFixtures.NOW, LowCloudBlendFixtures.TARGET, 270, 8.0);

        com.gregochr.goldenhour.model.BlendedCloud blend = LowCloudBlendReader
                .read(new com.gregochr.goldenhour.model.CloudPointCache(cells), query, 0).orElseThrow();

        // East: (0+40+40+40+2)/4 = 30. West: (80+40+40+40+2)/4 = 50.
        assertThat(blend.far()).isEqualTo(LowCloudBlend.Tables.ONE_DAY.far(30));
        assertThat(blend.cone()).isEqualTo(LowCloudBlend.Tables.ONE_DAY.cone(50));
    }

    private static String series(String name, int value) {
        return "\"cloud_cover_" + name + "\":[" + String.join(",", Collections.nCopies(6, String.valueOf(value)))
                + "],";
    }

    /** A five-model reply of 72 hours from 2030-01-15T00:00, every model 40. */
    private static String threeDayPoint() {
        String times = java.util.stream.IntStream.range(0, 72)
                .mapToObj(h -> "\"" + java.time.LocalDateTime.of(2030, 1, 15, 0, 0).plusHours(h) + "\"")
                .collect(java.util.stream.Collectors.joining(","));
        return "{\"hourly\":{\"time\":[" + times + "]," + java.util.stream.Stream.of("low_best_match",
                        "mid_best_match", "high_best_match", "low_icon_eu", "low_arpege_europe",
                        "low_ecmwf_ifs025", "low_ukmo_uk_deterministic_2km")
                .map(name -> "\"cloud_cover_" + name + "\":["
                        + String.join(",", Collections.nCopies(72, "40")) + "]")
                .collect(java.util.stream.Collectors.joining(",")) + "}}";
    }

    @Test
    @DisplayName("an eastern point is blended for 48 hours only; a western one in the same chunk for all")
    void easternBlendStopsAfterTwoDays() {
        server.expect(once(), queryParam("models", FIVE)).andRespond(withSuccess(
                array(threeDayPoint(), 2), MediaType.APPLICATION_JSON));

        List<OpenMeteoForecastResponse> responses = client.fetchBlendedCloudBatch(List.of(west(0), east(0)));

        server.verify();
        List<Integer> eastern = responses.get(1).getHourly().getBlendLowCloud();
        assertThat(eastern).hasSize(72);
        assertThat(eastern.get(47)).isEqualTo(40);
        assertThat(eastern.subList(48, 72)).containsOnlyNulls();
        assertThat(responses.get(0).getHourly().getBlendLowCloud().get(48)).isEqualTo(40);
    }

    @ParameterizedTest
    @ValueSource(booleans = {true, false})
    @DisplayName("two days ahead, a western far point in a cell fetched at an eastern coordinate has no blend")
    void sharedCellGivesNoBlendTwoDaysAhead(boolean fetchedInTheEast) {
        double lat = 55.0;
        // Puts the far point (about 3.54 degrees east of the observer) at about 1.57, in the 1.6 cell.
        double lon = 1.57 - (DirectionalSamplingGeometry.computeDirectionalCloudPoints(lat, 0.0, 90).get(4)[1]);
        List<double[]> points = DirectionalSamplingGeometry.computeDirectionalCloudPoints(lat, lon, 90);
        double[] far = points.get(DirectionalSamplingGeometry.FAR_SOLAR_POINT_INDEX);
        assertThat(far[1]).isBetween(1.55, 1.5999);
        double[] fetchedAt = fetchedInTheEast ? new double[]{far[0], 1.62} : far;
        assertThat(com.gregochr.goldenhour.model.CloudPointCache.gridKey(fetchedAt[0], fetchedAt[1]))
                .isEqualTo(com.gregochr.goldenhour.model.CloudPointCache.gridKey(far[0], far[1]));
        List<double[]> asked = new ArrayList<>(points.subList(0, 3));
        asked.add(fetchedAt);
        server.expect(once(), request -> { }).andRespond(withSuccess(
                array(threeDayPoint(), asked.size()), MediaType.APPLICATION_JSON));
        List<OpenMeteoForecastResponse> responses = client.fetchBlendedCloudBatch(asked);
        java.util.Map<String, OpenMeteoForecastResponse> cells = new java.util.HashMap<>();
        for (int i = 0; i < asked.size(); i++) {
            LowCloudBlendFixtures.put(cells, asked.get(i), responses.get(i));
        }
        DirectionalCloudFetcher.ApproachQuery query = new DirectionalCloudFetcher.ApproachQuery(lat, lon, 90,
                java.time.LocalDateTime.of(2030, 1, 17, 8, 0), java.time.LocalDateTime.of(2030, 1, 15, 0, 10),
                com.gregochr.goldenhour.entity.TargetType.SUNRISE, 270, 8.0);

        assertThat(LowCloudBlendReader
                .read(new com.gregochr.goldenhour.model.CloudPointCache(cells), query, 2).isPresent())
                .isEqualTo(!fetchedInTheEast);
    }

    @Test
    @DisplayName("no coordinates make no request")
    void empty() {
        assertThat(client.fetchBlendedCloudBatch(List.of())).isEmpty();
        server.verify();
    }
}
