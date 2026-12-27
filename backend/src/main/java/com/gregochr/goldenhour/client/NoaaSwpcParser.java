package com.gregochr.goldenhour.client;

import com.gregochr.goldenhour.model.AuroraViewlineResponse;
import com.gregochr.goldenhour.model.AuroraViewlineResponse.ViewlinePoint;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.model.SpaceWeatherAlert;
import com.gregochr.goldenhour.service.aurora.AuroraViewlineRule;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.TreeMap;
import java.util.function.BiFunction;

/**
 * Reads the replies of the NOAA SWPC feeds into model records. {@link NoaaSwpcClient} fetches and
 * caches them; nothing here makes a request.
 */
final class NoaaSwpcParser {

    /** The client's logger, so a parse line is filed where its fetch failures are. */
    private static final Logger LOG = LoggerFactory.getLogger(NoaaSwpcClient.class);

    /** Length of {@code yyyy-MM-ddTHH:mm}, the key solar wind rows are merged on. */
    private static final int MINUTE_KEY_LENGTH = 16;

    /** NOAA sentinel value meaning "no data" in numeric fields. */
    private static final String NOAA_NULL_SENTINEL = "-9999.9";

    /** Half-window size for the moving-average smoother on the viewline. */
    private static final int VIEWLINE_SMOOTH_HALF_WINDOW = 2;

    private final ObjectMapper mapper;

    /**
     * Creates a parser.
     *
     * @param mapper Jackson object mapper
     */
    NoaaSwpcParser(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    /**
     * Parses the NOAA Kp index JSON (array-of-arrays, first row is headers).
     *
     * <p>Supports two formats:
     * <ul>
     *   <li>Object format (current): {@code [{"time_tag": "...", "Kp": 2.67, ...}, ...]}</li>
     *   <li>Array format (legacy): {@code [["time_tag", "Kp", ...], ...]} (first row is headers)</li>
     * </ul>
     *
     * @param json raw JSON from NOAA
     * @return list of Kp readings (oldest first)
     * @throws Exception if JSON parsing fails
     */
    List<KpReading> parseKpReadings(String json) throws Exception {
        return parseKpRows(json, "Kp", KpReading::new);
    }

    /**
     * Parses the NOAA Kp 3-day forecast JSON (array-of-arrays, first row is headers).
     *
     * <p>Supports two formats:
     * <ul>
     *   <li>Object format (current): {@code [{"time_tag": "...", "kp": 2.67, ...}, ...]}</li>
     *   <li>Array format (legacy): {@code [["time_tag", "Kp", ...], ...]} (first row is headers)</li>
     * </ul>
     * Each entry is a 3-hour window starting at {@code time_tag}.
     *
     * @param json raw JSON from NOAA
     * @return list of Kp forecast windows (oldest first)
     * @throws Exception if JSON parsing fails
     */
    List<KpForecast> parseKpForecasts(String json) throws Exception {
        return parseKpRows(json, "kp", (from, kp) -> new KpForecast(from, from.plusHours(3), kp));
    }

    /**
     * Reads either Kp feed: rows are objects, or arrays whose first is the header.
     */
    private <T> List<T> parseKpRows(String json, String kpField,
            BiFunction<ZonedDateTime, Double, T> toValue) throws Exception {
        JsonNode root = mapper.readTree(json);
        List<T> result = new ArrayList<>();
        boolean isFirstRow = true;
        for (JsonNode row : root) {
            if (row.isObject()) {
                addKpRow(result, row.path("time_tag").asString(""), row.get(kpField), toValue);
            } else if (isFirstRow) {
                isFirstRow = false;
            } else if (row.size() >= 2) {
                addKpRow(result, row.get(0).asString(), row.get(1), toValue);
            }
        }
        return result;
    }

    private <T> void addKpRow(List<T> into, String timeTag, JsonNode kpNode,
            BiFunction<ZonedDateTime, Double, T> toValue) {
        double kp = parseDouble(kpNode);
        if (!Double.isNaN(kp)) {
            parseUtcDateTime(timeTag).ifPresent(time -> into.add(toValue.apply(time, kp)));
        }
    }

    /**
     * Parses the OVATION aurora probability JSON and returns the average probability at
     * {@code targetLat} across all longitudes.
     *
     * <p>Coordinate format: {@code [longitude, latitude, aurora_probability_0_to_100]}
     *
     * @param json      raw JSON from NOAA
     * @param targetLat target latitude (degrees N) to look up
     * @return aurora probability reading
     * @throws Exception if JSON parsing fails
     */
    OvationReading parseOvation(String json, double targetLat) throws Exception {
        JsonNode root = mapper.readTree(json);

        ZonedDateTime forecastTime = forecastTime(root);

        int targetLatInt = (int) Math.round(targetLat);
        double total = 0;
        int count = 0;
        JsonNode coords = root.path("coordinates");
        for (JsonNode coord : coords) {
            if (coord.size() < 3) {
                continue;
            }
            if (coord.get(1).asInt() == targetLatInt) {
                total += coord.get(2).asDouble();
                count++;
            }
        }
        double probability = count > 0 ? total / count : 0.0;
        return new OvationReading(forecastTime, probability, targetLat);
    }

    /**
     * Whether an OVATION reply holds at least one point at {@code targetLat} whose latitude and
     * probability read as numbers, sent as such or as text. Without one,
     * {@link #parseOvation} would read a probability of zero, which is what a quiet sky reads as.
     *
     * @param json      raw OVATION JSON from NOAA
     * @param targetLat latitude (degrees N) a point must be at
     * @return {@code true} if such a point is present
     */
    boolean hasPointAt(String json, double targetLat) {
        int latitude = (int) Math.round(targetLat);
        for (JsonNode coord : mapper.readTree(json).path("coordinates")) {
            if (coord.size() >= 3 && !Double.isNaN(parseDouble(coord.get(1)))
                    && !Double.isNaN(parseDouble(coord.get(2))) && coord.get(1).asInt() == latitude) {
                return true;
            }
        }
        return false;
    }

    /**
     * When an OVATION grid says it was made: its {@code Observation Time}, else its
     * {@code Forecast Time}.
     *
     * @param json raw OVATION JSON from NOAA
     * @return the time, or empty when neither field reads as one
     */
    Optional<ZonedDateTime> gridTime(String json) {
        JsonNode root = mapper.readTree(json);
        return parseUtcDateTime(root.path("Observation Time").asString(""))
                .or(() -> parseUtcDateTime(root.path("Forecast Time").asString("")));
    }

    /** The grid's {@code Forecast Time}, or now when it is absent or unreadable. */
    private ZonedDateTime forecastTime(JsonNode root) {
        return parseUtcDateTime(root.path("Forecast Time").asString(""))
                .orElseGet(() -> ZonedDateTime.now(ZoneOffset.UTC));
    }

    /**
     * Parses and merges magnetic field and plasma solar wind data from NOAA's real-time solar wind
     * ({@code rtsw}) feeds.
     *
     * <p>Both feeds are JSON arrays of objects, newest first, with one row per minute per
     * spacecraft. Mag rows carry {@code bz_gsm}; wind rows carry {@code proton_speed} and
     * {@code proton_density}. Each row has an {@code active} flag marking the spacecraft NOAA is
     * currently using; inactive rows (a second spacecraft reporting the same minute) are ignored
     * unless a feed has no active row at all.
     *
     * <p>Rows are merged by minute (the seconds differ between spacecraft). Returns the most recent
     * 60 readings.
     *
     * @param magJson    raw JSON from the NOAA {@code rtsw_mag_1m} endpoint
     * @param plasmaJson raw JSON from the NOAA {@code rtsw_wind_1m} endpoint
     * @return list of solar wind readings (oldest first, at most 60 entries)
     * @throws Exception if JSON parsing fails
     */
    List<SolarWindReading> parseSolarWind(String magJson, String plasmaJson) throws Exception {
        // Parse mag: minute -> bz
        Map<String, Double> bzByMinute = new HashMap<>();
        for (JsonNode row : preferActive(mapper.readTree(magJson))) {
            double bz = parseDouble(row.get("bz_gsm"));
            String minute = minuteKey(row);
            if (minute != null && !Double.isNaN(bz)) {
                bzByMinute.putIfAbsent(minute, bz);
            }
        }

        // Parse wind: minute -> [speed, density]
        Map<String, double[]> plasmaByMinute = new HashMap<>();
        for (JsonNode row : preferActive(mapper.readTree(plasmaJson))) {
            double speed = parseDouble(row.get("proton_speed"));
            double density = parseDouble(row.get("proton_density"));
            String minute = minuteKey(row);
            if (minute != null && (!Double.isNaN(density) || !Double.isNaN(speed))) {
                plasmaByMinute.putIfAbsent(minute, new double[]{
                        Double.isNaN(speed) ? 0.0 : speed,
                        Double.isNaN(density) ? 0.0 : density
                });
            }
        }

        // Merge by minute — emit a reading only when we have at least bz
        List<SolarWindReading> result = new ArrayList<>();
        for (Map.Entry<String, Double> entry : bzByMinute.entrySet()) {
            double bz = entry.getValue();
            double[] plasma = plasmaByMinute.getOrDefault(entry.getKey(), new double[]{0.0, 0.0});
            parseUtcDateTime(entry.getKey() + ":00").ifPresent(ts ->
                    result.add(new SolarWindReading(ts, bz, plasma[0], plasma[1])));
        }

        // Sort oldest first, keep most recent 60 (1 hour at 1-minute cadence)
        result.sort((a, b) -> a.timestamp().compareTo(b.timestamp()));
        int from = Math.max(0, result.size() - 60);
        return result.subList(from, result.size());
    }

    /**
     * Selects the rows of an {@code rtsw} feed to read: those flagged {@code active}, or every row
     * when none is (so a feed that drops or renames the flag still yields readings).
     */
    private List<JsonNode> preferActive(JsonNode root) {
        List<JsonNode> all = new ArrayList<>();
        List<JsonNode> active = new ArrayList<>();
        for (JsonNode row : root) {
            if (!row.isObject()) {
                continue;
            }
            all.add(row);
            if (row.path("active").asBoolean(false)) {
                active.add(row);
            }
        }
        return active.isEmpty() ? all : active;
    }

    /** Truncates a row's {@code time_tag} to the minute ({@code yyyy-MM-ddTHH:mm}), or null. */
    private String minuteKey(JsonNode row) {
        String timeTag = row.path("time_tag").asString("");
        String normalised = timeTag.trim().replace(' ', 'T');
        return normalised.length() >= MINUTE_KEY_LENGTH ? normalised.substring(0, MINUTE_KEY_LENGTH) : null;
    }

    /**
     * Parses the NOAA active alerts JSON (array of alert objects).
     *
     * @param json raw JSON from NOAA
     * @return list of active space weather alerts
     * @throws Exception if JSON parsing fails
     */
    List<SpaceWeatherAlert> parseAlerts(String json) throws Exception {
        JsonNode root = mapper.readTree(json);
        List<SpaceWeatherAlert> result = new ArrayList<>();
        for (JsonNode alert : root) {
            String type = alert.path("message_type").asString("");
            String id = alert.path("message_id").asString("");
            String issuedStr = alert.path("issue_datetime").asString("");
            String message = alert.path("message").asString("");
            ZonedDateTime issued = parseUtcDateTime(issuedStr)
                    .orElseGet(() -> ZonedDateTime.now(ZoneOffset.UTC));
            result.add(new SpaceWeatherAlert(type, id, issued, message));
        }
        return result;
    }

    /**
     * Parses the OVATION JSON and extracts the southernmost aurora viewline for UK longitudes.
     *
     * <p>Algorithm:
     * <ol>
     *   <li>Filter coordinates to the UK longitude range ({@value AuroraViewlineRule#LON_WEST_DEG} to
     *       {@value AuroraViewlineRule#LON_EAST_DEG} degrees)</li>
     *   <li>Per longitude: scan south→north and find the southernmost latitude with aurora
     *       probability ≥ {@code threshold}</li>
     *   <li>Smooth with a moving average (half-window = {@value #VIEWLINE_SMOOTH_HALF_WINDOW})</li>
     *   <li>Generate a UK-centric summary from the southernmost latitude</li>
     * </ol>
     *
     * @param json      raw OVATION JSON from NOAA
     * @param threshold minimum aurora probability (0–100) to consider as "visible"
     * @return viewline response
     * @throws Exception if JSON parsing fails
     */
    AuroraViewlineResponse parseViewline(String json, int threshold) throws Exception {
        JsonNode root = mapper.readTree(json);

        ZonedDateTime forecastTime = forecastTime(root);

        JsonNode coords = root.path("coordinates");
        if (coords.isMissingNode() || coords.isEmpty()) {
            return inactive("No OVATION data available", forecastTime);
        }

        TreeMap<Integer, Double> southernmostByLon = southernmostByLongitude(coords, threshold);
        if (southernmostByLon.isEmpty()) {
            return inactive("No significant aurora in UK range", forecastTime);
        }

        List<ViewlinePoint> smoothed = smooth(southernmostByLon);
        double southernmost = smoothed.stream()
                .mapToDouble(ViewlinePoint::latitude)
                .min()
                .orElse(90.0);

        String summary = viewlineSummary(southernmost);

        return new AuroraViewlineResponse(
                smoothed, summary, southernmost, forecastTime, true, false, null, forecastTime);
    }

    private AuroraViewlineResponse inactive(String summary, ZonedDateTime forecastTime) {
        return new AuroraViewlineResponse(List.of(), summary, 90.0, forecastTime, false, false);
    }

    /**
     * For each whole longitude in the UK range, the southernmost latitude whose probability reaches
     * the threshold.
     */
    private TreeMap<Integer, Double> southernmostByLongitude(JsonNode coords, int threshold) {
        TreeMap<Integer, Double> southernmostByLon = new TreeMap<>();
        for (JsonNode coord : coords) {
            if (coord.size() < 3) {
                continue;
            }
            double lon = coord.get(0).asDouble();
            double lat = coord.get(1).asDouble();
            double prob = coord.get(2).asDouble();

            // Normalise longitude to -180..180 range (OVATION uses 0..360)
            if (lon > 180) {
                lon -= 360;
            }

            if (lon < AuroraViewlineRule.LON_WEST_DEG || lon > AuroraViewlineRule.LON_EAST_DEG) {
                continue;
            }

            int lonKey = (int) Math.round(lon);

            if (prob >= threshold) {
                southernmostByLon.merge(lonKey, lat, Math::min);
            }
        }
        return southernmostByLon;
    }

    /** A moving average over each point's neighbours, in longitude order. */
    private List<ViewlinePoint> smooth(TreeMap<Integer, Double> southernmostByLon) {
        List<Map.Entry<Integer, Double>> entries = new ArrayList<>(southernmostByLon.entrySet());
        List<ViewlinePoint> smoothed = new ArrayList<>();

        for (int i = 0; i < entries.size(); i++) {
            int fromIdx = Math.max(0, i - VIEWLINE_SMOOTH_HALF_WINDOW);
            int toIdx = Math.min(entries.size() - 1, i + VIEWLINE_SMOOTH_HALF_WINDOW);
            double sum = 0;
            int count = 0;
            for (int j = fromIdx; j <= toIdx; j++) {
                sum += entries.get(j).getValue();
                count++;
            }
            smoothed.add(new ViewlinePoint(entries.get(i).getKey(), sum / count));
        }
        return smoothed;
    }

    /**
     * Generates a UK-centric summary string from the southernmost viewline latitude.
     *
     * @param latitude degrees north
     * @return human-readable summary
     */
    String viewlineSummary(double latitude) {
        if (latitude <= 51) {
            return "Visible across the whole of the UK";
        } else if (latitude <= 53) {
            return "Visible as far south as the Midlands";
        } else if (latitude <= 55) {
            return "Visible as far south as northern England";
        } else if (latitude <= 57) {
            return "Visible as far south as central Scotland";
        } else if (latitude <= 59) {
            return "Visible as far south as northern Scotland";
        } else {
            return "Faint aurora possible in far north Scotland";
        }
    }

    /**
     * Parses a double from a JSON node, returning {@link Double#NaN} for null/missing/sentinel values.
     *
     * @param node the JSON node
     * @return parsed double or NaN
     */
    double parseDouble(JsonNode node) {
        if (node == null || node.isNull()) {
            return Double.NaN;
        }
        String text = node.asString();
        if (text.isBlank() || NOAA_NULL_SENTINEL.equals(text) || "null".equalsIgnoreCase(text)
                || "nan".equalsIgnoreCase(text)) {
            return Double.NaN;
        }
        try {
            return Double.parseDouble(text);
        } catch (NumberFormatException e) {
            return Double.NaN;
        }
    }

    /**
     * Parses a NOAA datetime string to a UTC {@link ZonedDateTime}.
     *
     * <p>Handles the formats NOAA uses:
     * <ul>
     *   <li>{@code "2025-08-01 12:00:00.000"} — space-separated with milliseconds</li>
     *   <li>{@code "2025-08-01 12:00:00"} — space-separated</li>
     *   <li>{@code "2025-08-01T12:00:00Z"} — ISO-8601</li>
     *   <li>{@code "2025-08-01T12:00:00.000Z"} — ISO-8601 with milliseconds</li>
     * </ul>
     *
     * @param text raw datetime string
     * @return parsed {@link ZonedDateTime}, or empty if unparseable
     */
    Optional<ZonedDateTime> parseUtcDateTime(String text) {
        if (text == null || text.isBlank()) {
            return Optional.empty();
        }
        // Normalise: space → T, strip fractional seconds, append Z if no zone offset
        String normalised = text.trim()
                .replace(" ", "T")
                .replaceAll("\\.\\d+$", "");
        // NOAA times are always UTC; append Z unless an explicit offset is already present.
        // Date separators are at positions 4 and 7; a timezone "-HH:MM" offset only appears
        // at position 19+ (after "yyyy-MM-ddTHH:mm:ss"), so lastIndexOf('-') < 18 means no offset.
        if (!normalised.endsWith("Z") && !normalised.contains("+")
                && normalised.lastIndexOf('-') < 18) {
            normalised += "Z";
        }
        try {
            return Optional.of(ZonedDateTime.parse(normalised));
        } catch (DateTimeParseException e) {
            LOG.debug("Could not parse NOAA datetime '{}': {}", text, e.getMessage());
            return Optional.empty();
        }
    }
}
