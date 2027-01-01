package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.gregochr.goldenhour.model.OpenMeteoForecastResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.client.HttpClientErrorException;

import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;

/**
 * One batch call's four-model cloud chunks (low-cloud-blend-rescue-plan.md §4). Each reply becomes an
 * ordinary forecast response from its {@code best_match} columns, plus the per-hour blend; the other
 * models' columns are dropped. One instance per call, because it remembers falling back.
 *
 * <p>A chunk refused as invalid (HTTP 400), unreadable, or without {@code best_match} values is asked
 * again in today's form after the usual pause, and so is every later chunk of the call, with one
 * warning. Timeouts, server errors and limit refusals pass to the caller and do not switch form.
 */
final class BlendedCloudFetch {

    private static final Logger LOG = LoggerFactory.getLogger(BlendedCloudFetch.class);

    /** The four models, {@code best_match} first: it stands in for the Met Office model. */
    static final String MODELS = "best_match,icon_eu,arpege_europe,ecmwf_ifs025";

    private static final String[] MEMBERS = MODELS.split(",");

    private static final String[] LAYERS = {"cloud_cover_low", "cloud_cover_mid", "cloud_cover_high"};

    private final ObjectMapper objectMapper;
    private final Function<List<double[]>, String> blendRequest;
    private final Function<List<double[]>, List<OpenMeteoForecastResponse>> plainRequest;
    private final Runnable pause;
    private boolean plainOnly;

    /**
     * Creates the chunk fetcher for one batch call.
     *
     * @param objectMapper reads the reply
     * @param blendRequest sends one four-model chunk and returns the raw reply
     * @param plainRequest sends one chunk in today's form
     * @param pause        the usual pause between chunk requests
     */
    BlendedCloudFetch(ObjectMapper objectMapper, Function<List<double[]>, String> blendRequest,
            Function<List<double[]>, List<OpenMeteoForecastResponse>> plainRequest, Runnable pause) {
        this.objectMapper = objectMapper;
        this.blendRequest = blendRequest;
        this.plainRequest = plainRequest;
        this.pause = pause;
    }

    /**
     * Fetches one chunk.
     *
     * @param coords the chunk's [lat, lon] pairs
     * @return one response per pair, in order
     */
    List<OpenMeteoForecastResponse> chunk(List<double[]> coords) {
        if (plainOnly) {
            return plainRequest.apply(coords);
        }
        try {
            return read(blendRequest.apply(coords), coords);
        } catch (HttpClientErrorException.BadRequest | UnusableReply e) {
            plainOnly = true;
            LOG.warn("Four-model cloud request not usable, asking in today's form for the rest of this "
                    + "fetch: {}", e.getMessage());
            pause.run();
            return plainRequest.apply(coords);
        }
    }

    private List<OpenMeteoForecastResponse> read(String json, List<double[]> coords) {
        try {
            JsonNode root = objectMapper.readTree(json);
            List<JsonNode> points = new ArrayList<>();
            if (root.isArray()) {
                root.forEach(points::add);
            } else {
                points.add(root);
            }
            if (points.size() != coords.size()) {
                throw new UnusableReply("reply holds " + points.size() + " points, asked " + coords.size());
            }
            List<OpenMeteoForecastResponse> responses = new ArrayList<>(coords.size());
            for (int i = 0; i < points.size(); i++) {
                responses.add(response(points.get(i), coords.get(i)));
            }
            return responses;
        } catch (IOException | IllegalArgumentException e) {
            throw new UnusableReply("reply could not be read: " + e.getMessage());
        }
    }

    private OpenMeteoForecastResponse response(JsonNode point, double[] coord) throws IOException {
        JsonNode hourly = point.path("hourly");
        JsonNode time = hourly.path("time");
        if (!point.isObject() || !time.isArray() || time.isEmpty()) {
            throw new UnusableReply("a point has no hourly times");
        }
        ObjectNode copy = ((ObjectNode) point).deepCopy();
        ObjectNode plain = copy.putObject("hourly");
        plain.set("time", time);
        for (String layer : LAYERS) {
            JsonNode series = hourly.path(layer + "_" + MEMBERS[0]);
            if (series.size() != time.size()) {
                throw new UnusableReply("a point has no " + MEMBERS[0] + " " + layer);
            }
            plain.set(layer, series);
        }
        if (allNull(plain.get(LAYERS[0]))) {
            throw new UnusableReply("a point has no " + MEMBERS[0] + " low cloud values");
        }
        OpenMeteoForecastResponse response = objectMapper.treeToValue(copy, OpenMeteoForecastResponse.class);
        response.getHourly().setBlendLowCloud(blend(hourly, time.size(), coord));
        return response;
    }

    private static boolean allNull(JsonNode series) {
        for (JsonNode value : series) {
            if (!value.isNull()) {
                return false;
            }
        }
        return true;
    }

    /** The per-hour blend; every entry null for a masked point or where any model is missing. */
    private static List<Integer> blend(JsonNode hourly, int hours, double[] coord) {
        boolean blendable = LowCloudBlend.hasBlend(coord[0], coord[1]);
        List<Integer> blend = new ArrayList<>(hours);
        for (int hour = 0; hour < hours; hour++) {
            Integer[] values = new Integer[MEMBERS.length];
            for (int member = 0; member < MEMBERS.length && blendable; member++) {
                values[member] = percent(hourly.path(LAYERS[0] + "_" + MEMBERS[member]).path(hour));
            }
            blend.add(LowCloudBlend.blendPoint(values[0], values[1], values[2], values[3]));
        }
        return blend;
    }

    /** A value as a whole percent, or null when it is absent or not a number. */
    private static Integer percent(JsonNode value) {
        return value.isNumber() ? (int) Math.floor(value.asDouble() + 0.5) : null;
    }

    /** The four-model reply cannot be used; the caller asks in today's form. */
    private static final class UnusableReply extends RuntimeException {

        private static final long serialVersionUID = 1L;

        UnusableReply(String message) {
            super(message);
        }
    }
}
