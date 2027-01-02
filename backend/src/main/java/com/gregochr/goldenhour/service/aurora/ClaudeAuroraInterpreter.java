package com.gregochr.goldenhour.service.aurora;

import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.TextBlockParam;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.service.evaluation.ModelRequestSupport;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.KpForecast;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.MoonTransitionData;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.TonightWindow;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.evaluation.AnthropicApiClient;
import com.gregochr.solarutils.LunarCalculator;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Uses a single Claude API call to interpret real-time space weather data and produce
 * per-location aurora photography scores.
 *
 * <p>Constructs a rich prompt combining NOAA SWPC data (Kp trend, forecast, OVATION
 * probability, solar wind Bz, active alerts) with per-location cloud cover and dark-sky
 * data. Claude rates each viable location on a 1–5 star scale with a one-line summary.
 *
 * <p>The prompt includes a {@link TriggerType} context so Claude uses planning language
 * ("forecast tonight — plan your evening") for daytime forecast alerts vs urgent language
 * ("happening now — get out there") for real-time alerts.
 *
 * <p>Aurora is an inherently qualitative, multi-signal assessment — Claude is well-suited
 * to integrating Kp, Bz trend, OVATION probability, cloud, and lunar interference into a
 * coherent score, whereas a rule-based scorer would miss interactions between signals.
 */
@Service
public class ClaudeAuroraInterpreter {

    private static final Logger LOG = LoggerFactory.getLogger(ClaudeAuroraInterpreter.class);

    /**
     * Base token budget for the response envelope (array brackets, leading whitespace,
     * any short preamble Claude emits despite the JSON-only instruction).
     */
    private static final int BASE_RESPONSE_TOKENS = 256;

    /**
     * Per-location token budget. Each entry carries a name, a star integer, a summary
     * (up to 90 chars) — roughly 70–90 tokens even if the model overruns the cap; 110 leaves
     * headroom so the JSON array is never truncated mid-object (the thinking allowance is fixed, and
     * a {@code max_tokens} stop fails the whole run).
     */
    private static final int TOKENS_PER_LOCATION = 110;

    /**
     * Number of trailing {@code '}'} positions to probe when salvaging a truncated array.
     * Bounds the recovery scan so a pathological response cannot spin.
     */
    private static final int MAX_SALVAGE_ATTEMPTS = 8;

    /**
     * How the summary of a place Claude gave no score for ends, after its level word. Written by
     * {@code fallbackScore} and read by {@link #isNotAssessed}, which must recognise rows restored from the
     * database, so it can carry no marker but the text.
     */
    private static final String NOT_ASSESSED_SUMMARY_SUFFIX =
            " geomagnetic activity — conditions could not be assessed";

    private static final DateTimeFormatter TIME_FMT =
            DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneId.of("Europe/London"));

    private static final String SYSTEM_PROMPT = """
            You are an expert aurora photography advisor. You will receive space weather data
            and a list of photography locations. For each location, produce a 1–5 star rating
            for aurora photography conditions, with a one-line summary.

            Output ONLY valid JSON — no prose, no code fences, no markdown.
            The JSON must be an array of objects, one per location, in the same order as
            the input list.

            Each object must have exactly these fields:
            - "name": the location name (string, unchanged from input)
            - "stars": integer 1–5
            - "summary": one-line summary (max 90 chars, no double-quote characters inside the string)

            Scoring guidance:
            - STRONG (Kp 7+): base 4★. MODERATE (Kp 5–6): base 3★.
            - Bz persistently negative (−10 nT or below): +0.5. Positive: −0.5.
            - OVATION probability > 50% at 55°N: +0.5.
            - Cloud cover < 30%: +1. 30–60%: 0. 60–80%: −1. > 80%: −1.5.
            - Moon penalty (UK latitudes — aurora is faint at these latitudes, so moonlight impact is severe):
              - Moon below horizon or illumination < 20%: no penalty (+0.5 for ideal dark skies)
              - Illumination 20–50%: −0.5 (moderate glow, tolerable)
              - Illumination 50–75%: −2.0 if MOONLIT_ALL_WINDOW; −1.0 if partial
                (DARK_THEN_MOONLIT or MOONLIT_THEN_DARK)
              - Illumination > 75%: −3.0 HARD PENALTY. Hard cap the FINAL score at 3★ regardless of Kp.
                Only Kp 7+ (STRONG) is worth chasing under a near-full moon at UK latitudes.
              - If illumination > 50%, MUST mention moon impact explicitly in the summary.
              - DARK_THEN_MOONLIT: mention moonrise time in summary.
              - MOONLIT_THEN_DARK: mention moonset time in summary.
            - Bortle 1–2: +0.5. Bortle 3–4: 0. Bortle 5+: −0.5.
            - Clamp final score to 1–5 inclusive.

            Tone guidance based on trigger_type in the payload:
            - "forecast_lookahead": conditions are forecast, not yet happening. The user has
              hours to prepare. Use planning language in summary: "forecast tonight", "expected
              from HH:MM", "plan your evening", "charge your batteries". Do NOT say "happening
              now" or imply urgency.
            - "realtime": aurora is happening RIGHT NOW. The user must act immediately. Use
              urgent language: "happening now", "get out there", "don't wait", "conditions
              peaking". Do NOT use hedging future language.

            Be concise and factual. Do not invent or hallucinate data not provided.
            """;

    /**
     * The system prompt every aurora scoring request must carry — the JSON-array contract and the
     * star guidance {@link #parseResponse} depends on.
     *
     * <p>⚠️ Three call sites send this prompt and all three must attach it: {@link #interpret} here,
     * and {@code EvaluationServiceImpl}'s synchronous and batch aurora requests. Until 2026-10-10
     * the latter two sent the user message alone; without the contract Claude answered in prose,
     * the parse failed, and every viable location fell to the 1★ "could not be assessed" fallback —
     * which is what the live poller showed through a G3 storm under clear skies.
     *
     * @return the aurora system prompt
     */
    public static String systemPrompt() {
        return SYSTEM_PROMPT;
    }

    /** Durham, UK — representative UK reference latitude for lunar calculations. */
    private static final double DURHAM_LAT = 54.776;

    /** Durham longitude. */
    private static final double DURHAM_LON = -1.575;

    private final AnthropicApiClient anthropicApiClient;
    private final ObjectMapper objectMapper;
    private final ModelSelectionService modelSelectionService;
    private final LunarCalculator lunarCalculator;

    /**
     * Constructs the interpreter.
     *
     * @param anthropicApiClient    resilient Anthropic API client
     * @param objectMapper          Jackson mapper for parsing Claude's JSON response
     * @param modelSelectionService service for resolving the active Claude model
     * @param lunarCalculator       lunar position calculator for moon data
     */
    public ClaudeAuroraInterpreter(AnthropicApiClient anthropicApiClient,
            ObjectMapper objectMapper,
            ModelSelectionService modelSelectionService,
            LunarCalculator lunarCalculator) {
        this.anthropicApiClient = anthropicApiClient;
        this.objectMapper = objectMapper;
        this.modelSelectionService = modelSelectionService;
        this.lunarCalculator = lunarCalculator;
    }

    /**
     * Scores all viable locations in a single Claude API call.
     *
     * @param level            the current alert level (MODERATE or STRONG)
     * @param viableLocations  locations that passed weather triage
     * @param cloudByLocation  average cloud cover (0–100) per location
     * @param spaceWeather     NOAA SWPC data for context
     * @param triggerType      whether this alert is forecast-based or real-time
     * @param tonightWindow    tonight's dark period (may be null for real-time alerts)
     * @return scored aurora forecast results, one per viable location
     */
    public List<AuroraForecastScore> interpret(AlertLevel level,
            List<LocationEntity> viableLocations,
            Map<LocationEntity, Integer> cloudByLocation,
            SpaceWeatherData spaceWeather,
            TriggerType triggerType,
            TonightWindow tonightWindow) {
        if (viableLocations.isEmpty()) {
            return List.of();
        }

        String userMessage = buildUserMessage(level, viableLocations, cloudByLocation,
                spaceWeather, triggerType, tonightWindow);

        EvaluationModel model = modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION);
        LOG.info("Aurora Claude call: {} locations, level={}, trigger={}, model={}",
                viableLocations.size(), level, triggerType, model);

        Message response = anthropicApiClient.createMessage(
                ModelRequestSupport.tune(MessageCreateParams.builder()
                        .model(model.getModelId())
                        .maxTokens(ModelRequestSupport.maxTokens(model,
                                maxTokensFor(viableLocations.size())))
                        .systemOfTextBlockParams(List.of(
                                TextBlockParam.builder().text(systemPrompt()).build()))
                        .addUserMessage(userMessage), model)
                        .build());
        ModelRequestSupport.checkStopReason(response);

        String raw = response.content().stream()
                .filter(ContentBlock::isText)
                .map(ContentBlock::asText)
                .map(TextBlock::text)
                .findFirst()
                .orElseThrow(() -> new IllegalStateException("Claude returned no text content"));

        return parseResponse(raw, level, viableLocations, cloudByLocation);
    }

    /**
     * Computes the output token budget for an aurora response covering {@code locationCount}
     * locations.
     *
     * <p>The aurora call scores every viable location in a single response, so a fixed cap
     * truncates the JSON array once enough dark-sky locations are viable — leaving an
     * unparseable response and an all-locations error fallback. Scaling the budget with the
     * location count keeps the array complete. Shared by the synchronous and batch paths so
     * they cannot drift.
     *
     * @param locationCount number of locations being scored (0 returns the base budget)
     * @return max output tokens for the response
     */
    public static int maxTokensFor(int locationCount) {
        return BASE_RESPONSE_TOKENS + Math.max(0, locationCount) * TOKENS_PER_LOCATION;
    }

    /**
     * Parses the reply to a request built from {@code locations}, in that order.
     *
     * <p>A place Claude's reply does not name may take the entry at its own position, under the
     * limits of {@link #entryAtPosition}. Only for a caller holding the list it sent.
     *
     * @param raw              raw JSON text from Claude
     * @param level            the alert level the request was made under
     * @param locations        the places sent, in the order sent
     * @param cloudByLocation  cloud cover per location
     * @return one result per place
     */
    public List<AuroraForecastScore> parseSentListResponse(String raw, AlertLevel level,
            List<LocationEntity> locations,
            Map<LocationEntity, Integer> cloudByLocation) {
        return parseResponse(raw, level, locations, cloudByLocation);
    }

    /**
     * Parses a batch aurora response text into scored results, matching places by name only.
     *
     * <p>The batch result path triages again when the result arrives, so {@code locations} can
     * differ from the list that was sent and an entry's position says nothing about its place.
     *
     * @param raw              raw JSON text from Claude
     * @param level            the alert level under which the batch was submitted
     * @param locations        the viable locations passed to the batch (re-triaged at result time)
     * @param cloudByLocation  cloud cover per location from re-triage
     * @return scored aurora forecast results
     */
    public List<AuroraForecastScore> parseBatchResponse(String raw, AlertLevel level,
            List<LocationEntity> locations,
            Map<LocationEntity, Integer> cloudByLocation) {
        return score(raw, level, locations, cloudByLocation, (root, index, asked) -> null);
    }

    /**
     * Builds the user message with all space weather data, trigger context, and location details.
     *
     * <p>Package-private for unit testing; also called by the batch evaluation service.
     *
     * @param level          the current aurora alert level
     * @param locations      list of viable locations to score
     * @param cloudByLocation average cloud cover (0-100) per location
     * @param spaceWeather   current NOAA SWPC space weather data
     * @param triggerType    whether this is a forecast lookahead or real-time alert
     * @param tonightWindow  tonight's dark period window (may be null for real-time alerts)
     * @return the formatted user message for Claude
     */
    public String buildUserMessage(AlertLevel level,
            List<LocationEntity> locations,
            Map<LocationEntity, Integer> cloudByLocation,
            SpaceWeatherData spaceWeather,
            TriggerType triggerType,
            TonightWindow tonightWindow) {
        StringBuilder sb = new StringBuilder();
        appendTriggerAndTime(sb, triggerType, tonightWindow);
        appendAlertLevel(sb, level);
        appendKpTrend(sb, spaceWeather);
        appendKpForecast(sb, spaceWeather);
        appendOvation(sb, spaceWeather);
        appendSolarWind(sb, spaceWeather);
        appendActiveAlerts(sb, spaceWeather);
        appendLunarConditions(sb, tonightWindow);
        appendLocationList(sb, locations, cloudByLocation);
        return sb.toString();
    }

    /** Appends the trigger type, current UTC time and (when present) tonight's dark window. */
    static void appendTriggerAndTime(StringBuilder sb, TriggerType triggerType,
            TonightWindow tonightWindow) {
        // Trigger type context — tells Claude whether to use planning or urgent language
        sb.append("TRIGGER TYPE: ").append(triggerType.name().toLowerCase()).append("\n");
        sb.append("CURRENT TIME (UTC): ").append(
                ZonedDateTime.now(ZoneOffset.UTC).toLocalDateTime().format(
                        DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm"))).append("\n");

        if (tonightWindow != null) {
            sb.append("TONIGHT'S DARK WINDOW (UK): ")
                    .append(TIME_FMT.format(tonightWindow.dusk()))
                    .append(" – ")
                    .append(TIME_FMT.format(tonightWindow.dawn()))
                    .append(" (nautical dusk to dawn)\n");
        }
        sb.append("\n");
    }

    /** Appends the current alert level line. */
    static void appendAlertLevel(StringBuilder sb, AlertLevel level) {
        sb.append("CURRENT ALERT LEVEL: ").append(level.name())
                .append(" — ").append(level.description()).append("\n\n");
    }

    /** Appends the last five Kp readings, oldest to newest. */
    static void appendKpTrend(StringBuilder sb, SpaceWeatherData spaceWeather) {
        sb.append("KP TREND (recent, oldest→newest):\n");
        List<KpReading> kpReadings = spaceWeather.recentKp();
        int startKp = Math.max(0, kpReadings.size() - 5);
        for (KpReading r : kpReadings.subList(startKp, kpReadings.size())) {
            sb.append(String.format("  %s  Kp=%.1f%n", r.timestamp().withZoneSameInstant(ZoneOffset.UTC)
                    .toLocalTime(), r.kp()));
        }
        sb.append("\n");
    }

    /** Appends the Kp forecast periods that overlap the next 24 hours. */
    static void appendKpForecast(StringBuilder sb, SpaceWeatherData spaceWeather) {
        sb.append("KP FORECAST (next 24 hours):\n");
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        ZonedDateTime cutoff = now.plusHours(24);
        for (KpForecast f : spaceWeather.kpForecast()) {
            if (f.from().isAfter(cutoff)) {
                break;
            }
            if (f.to().isBefore(now)) {
                continue;
            }
            sb.append(String.format("  %s–%s  Kp=%.1f%n",
                    f.from().withZoneSameInstant(ZoneOffset.UTC).toLocalTime(),
                    f.to().withZoneSameInstant(ZoneOffset.UTC).toLocalTime(),
                    f.kp()));
        }
        sb.append("\n");
    }

    /** Appends the OVATION probability line when a reading is present. */
    static void appendOvation(StringBuilder sb, SpaceWeatherData spaceWeather) {
        OvationReading ovation = spaceWeather.ovation();
        if (ovation != null) {
            sb.append(String.format("OVATION AURORA PROBABILITY at 55°N: %.1f%%%n%n",
                    ovation.probabilityAtLatitude()));
        }
    }

    /** Appends the last 15 solar wind Bz readings (15 minutes), when any exist. */
    static void appendSolarWind(StringBuilder sb, SpaceWeatherData spaceWeather) {
        List<SolarWindReading> solarWind = spaceWeather.recentSolarWind();
        if (!solarWind.isEmpty()) {
            sb.append("SOLAR WIND Bz (last 15 min, oldest→newest):\n");
            int startSw = Math.max(0, solarWind.size() - 15);
            for (SolarWindReading r : solarWind.subList(startSw, solarWind.size())) {
                sb.append(String.format("  Bz=%.1f nT", r.bzNanoTesla()));
                if (r.speedKmPerSec() > 0) {
                    sb.append(String.format(", speed=%.0f km/s", r.speedKmPerSec()));
                }
                sb.append("\n");
            }
            sb.append("\n");
        }
    }

    /** Appends the active NOAA alerts, each message cut to 200 characters, when any exist. */
    static void appendActiveAlerts(StringBuilder sb, SpaceWeatherData spaceWeather) {
        if (!spaceWeather.activeAlerts().isEmpty()) {
            sb.append("ACTIVE NOAA ALERTS:\n");
            spaceWeather.activeAlerts().forEach(a ->
                    sb.append("  [").append(a.messageType()).append("] ")
                            .append(a.message(), 0, Math.min(200, a.message().length()))
                            .append("\n"));
            sb.append("\n");
        }
    }

    /** Appends the lunar conditions block (hourly sampling across the dark window), when computable. */
    void appendLunarConditions(StringBuilder sb, TonightWindow tonightWindow) {
        MoonTransitionData moon = computeMoonTransition(tonightWindow);
        if (moon != null) {
            sb.append("LUNAR CONDITIONS:\n");
            sb.append(String.format("  Phase: %s%n", moon.phase().name()));
            sb.append(String.format("  Illumination: %.0f%%%n", moon.illuminationPct()));
            sb.append(String.format("  Window quality: %s%n", moon.windowQuality().name()));
            if (moon.moonRiseTime() != null) {
                sb.append(String.format("  Moon rises: %s (within tonight's window)%n",
                        moon.moonRiseTime()));
            }
            if (moon.moonSetTime() != null) {
                sb.append(String.format("  Moon sets: %s (within tonight's window)%n",
                        moon.moonSetTime()));
            }
            sb.append(String.format("  Moon up at window start: %s%n",
                    moon.moonUpAtStart() ? "YES" : "NO"));
            sb.append(String.format("  Moon up at window end: %s%n",
                    moon.moonUpAtEnd() ? "YES" : "NO"));
            sb.append("\n");
        }
    }

    /** Appends the numbered location list and the closing instruction. */
    static void appendLocationList(StringBuilder sb, List<LocationEntity> locations,
            Map<LocationEntity, Integer> cloudByLocation) {
        sb.append("LOCATIONS TO SCORE (").append(locations.size()).append(" locations):\n");
        for (int i = 0; i < locations.size(); i++) {
            LocationEntity loc = locations.get(i);
            int cloud = cloudByLocation.getOrDefault(loc, 50);
            sb.append(String.format("  %d. %s — lat=%.3f, Bortle=%s, cloud=%d%%%n",
                    i + 1, loc.getName(), loc.getLat(),
                    loc.getBortleClass() != null ? loc.getBortleClass() : "unknown",
                    cloud));
        }
        sb.append("\nReturn a JSON array with ").append(locations.size())
                .append(" objects in the same order.");
    }

    /**
     * Computes moon transition data across tonight's dark window via hourly sampling.
     *
     * @param tonightWindow tonight's dark period, or {@code null} for real-time
     * @return transition data, or {@code null} on error
     */
    private MoonTransitionData computeMoonTransition(TonightWindow tonightWindow) {
        try {
            return MoonTransitionCalculator.calculate(
                    lunarCalculator, tonightWindow, DURHAM_LAT, DURHAM_LON);
        } catch (Exception e) {
            LOG.debug("Moon transition calculation failed: {}", e.getMessage());
            return null;
        }
    }

    /** Which entry, if any, a place with no name match may take. */
    @FunctionalInterface
    private interface Unnamed {

        JsonNode entryFor(JsonNode root, int index, List<String> asked);
    }

    /**
     * Parses Claude's JSON array response into {@link AuroraForecastScore} objects, for a caller
     * holding the list it sent.
     *
     * <p>Matches response entries to locations by the {@code "name"} field first, then by position
     * ({@link #entryAtPosition}). Any location not matched gets a 1★ fallback score.
     */
    List<AuroraForecastScore> parseResponse(String raw, AlertLevel level,
            List<LocationEntity> locations,
            Map<LocationEntity, Integer> cloudByLocation) {
        return score(raw, level, locations, cloudByLocation, ClaudeAuroraInterpreter::entryAtPosition);
    }

    /**
     * The entry at a place's position, or {@code null} unless the reply is an array with one entry per
     * place asked and that entry is an object naming no place that was asked (so a blank or reworded
     * name). A shorter or longer reply has shifted, and another place's name is that place's score.
     */
    private static JsonNode entryAtPosition(JsonNode root, int index, List<String> asked) {
        if (!root.isArray() || root.size() != asked.size()) {
            return null;
        }
        JsonNode node = root.get(index);
        return node.isObject() && !asked.contains(nameKey(node.path("name").asString(""))) ? node : null;
    }

    private static String nameKey(String name) {
        return name.trim().toLowerCase(Locale.ROOT);
    }

    private List<AuroraForecastScore> score(String raw, AlertLevel level,
            List<LocationEntity> locations,
            Map<LocationEntity, Integer> cloudByLocation,
            Unnamed unnamed) {
        String cleaned = raw.trim()
                .replaceAll("(?s)^```(?:json)?\\s*", "")
                .replaceAll("(?s)\\s*```$", "")
                .trim();

        List<AuroraForecastScore> results = new ArrayList<>();
        try {
            JsonNode root = readArrayOrSalvage(cleaned);
            Map<String, JsonNode> byName = entriesByName(root);
            List<String> asked = locations.stream().map(loc -> nameKey(loc.getName())).toList();

            for (int i = 0; i < locations.size(); i++) {
                LocationEntity loc = locations.get(i);
                int cloud = cloudByLocation.getOrDefault(loc, 50);

                JsonNode node = byName.get(nameKey(loc.getName()));
                if (node == null) {
                    node = unnamed.entryFor(root, i, asked);
                }

                if (node != null) {
                    results.add(toScore(node, loc, level, cloud));
                } else {
                    LOG.warn("Aurora response missing entry for location '{}' (index {})",
                            loc.getName(), i);
                    results.add(fallbackScore(loc, level, cloud));
                }
            }
        } catch (Exception e) {
            LOG.warn("Failed to parse Claude aurora response: {}. Using fallback scores.", e.getMessage());
            for (LocationEntity loc : locations) {
                results.add(fallbackScore(loc, level, cloudByLocation.getOrDefault(loc, 50)));
            }
        }
        return results;
    }

    /** The reply's named entries, keyed by {@link #nameKey}. */
    private static Map<String, JsonNode> entriesByName(JsonNode root) {
        Map<String, JsonNode> byName = new LinkedHashMap<>();
        for (JsonNode node : root) {
            String name = nameKey(node.path("name").asString(""));
            if (!name.isEmpty()) {
                byName.put(name, node);
            }
        }
        return byName;
    }

    private static AuroraForecastScore toScore(JsonNode node, LocationEntity loc, AlertLevel level,
            int cloud) {
        int stars = clamp(node.path("stars").asInt(1), 1, 5);
        String summary = node.path("summary").asString("Aurora conditions assessed");
        String detail = node.path("detail").asString("");
        return new AuroraForecastScore(loc, stars, level, cloud, summary, detail);
    }

    /**
     * Parses {@code cleaned} as a JSON array, salvaging the leading complete objects when the
     * response was truncated mid-array (the typical symptom of an exhausted token budget).
     *
     * <p>Without salvage a single overrun makes {@link ObjectMapper#readTree} throw, which
     * sends <em>every</em> location to the error fallback. Recovering the complete prefix means
     * only the genuinely cut-off tail loses its score.
     *
     * @param cleaned fence-stripped response text
     * @return the parsed (possibly salvaged) array node
     * @throws RuntimeException if the text is neither valid JSON nor a salvageable array
     */
    private JsonNode readArrayOrSalvage(String cleaned) {
        try {
            return objectMapper.readTree(cleaned);
        } catch (RuntimeException parseError) {
            JsonNode salvaged = salvageTruncatedArray(cleaned);
            if (salvaged == null) {
                throw parseError;
            }
            LOG.warn("Aurora response was truncated; salvaged {} complete entries before the cut-off",
                    salvaged.size());
            return salvaged;
        }
    }

    /**
     * Attempts to recover a valid JSON array from a response truncated mid-object by trimming
     * back to the last closing brace that yields a parseable array.
     *
     * @param cleaned fence-stripped response text
     * @return the salvaged array node, or {@code null} if nothing could be recovered
     */
    private JsonNode salvageTruncatedArray(String cleaned) {
        if (!cleaned.startsWith("[")) {
            return null;
        }
        int searchEnd = cleaned.length();
        for (int attempt = 0; attempt < MAX_SALVAGE_ATTEMPTS; attempt++) {
            int lastBrace = cleaned.lastIndexOf('}', searchEnd - 1);
            if (lastBrace < 0) {
                return null;
            }
            String candidate = cleaned.substring(0, lastBrace + 1) + "]";
            try {
                JsonNode node = objectMapper.readTree(candidate);
                if (node.isArray() && !node.isEmpty()) {
                    return node;
                }
            } catch (RuntimeException ignored) {
                // Truncation fell inside an earlier object — step back to the previous brace.
            }
            searchEnd = lastBrace;
        }
        return null;
    }

    /**
     * Whether {@code score} is the stand-in a place gets when Claude's reply did not score it (unreadable
     * reply, or no entry for the place), as opposed to a real score. A 1-star stand-down for overcast is a
     * real score.
     *
     * @param score a fresh or restored score
     * @return {@code true} for the "could not be assessed" stand-in
     */
    public static boolean isNotAssessed(AuroraForecastScore score) {
        return score.stars() == 1 && score.summary() != null
                && score.summary().endsWith(NOT_ASSESSED_SUMMARY_SUFFIX);
    }

    private AuroraForecastScore fallbackScore(LocationEntity loc, AlertLevel level, int cloud) {
        String summary = level.name().charAt(0) + level.name().substring(1).toLowerCase()
                + NOT_ASSESSED_SUMMARY_SUFFIX;
        return new AuroraForecastScore(loc, 1, level, cloud, summary,
                "– Score unavailable — error parsing Claude response");
    }

    private static int clamp(int value, int min, int max) {
        return Math.max(min, Math.min(max, value));
    }
}
