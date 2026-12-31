package com.gregochr.goldenhour.service.aurora;

import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.AuroraForecastScore;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.model.OvationReading;
import com.gregochr.goldenhour.model.SpaceWeatherData;
import com.gregochr.goldenhour.model.SpaceWeatherAlert;
import com.gregochr.goldenhour.model.SolarWindReading;
import com.gregochr.goldenhour.model.TonightWindow;
import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.TextBlock;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.evaluation.AnthropicApiClient;
import com.gregochr.solarutils.LunarCalculator;
import com.gregochr.solarutils.LunarPhase;
import com.gregochr.solarutils.LunarPosition;
import tools.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import com.anthropic.models.messages.MessageCreateParams;
import org.mockito.ArgumentCaptor;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyDouble;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Unit tests for {@link ClaudeAuroraInterpreter} — prompt building and response parsing.
 *
 * <p>Does not call the real Anthropic API; tests the package-visible parsing and
 * message-building methods directly.
 */
@ExtendWith(MockitoExtension.class)
class ClaudeAuroraInterpreterTest {

    @Mock
    private AnthropicApiClient anthropicApiClient;

    @Mock
    private ModelSelectionService modelSelectionService;

    @Mock
    private LunarCalculator lunarCalculator;

    private ClaudeAuroraInterpreter interpreter;

    @BeforeEach
    void setUp() {
        interpreter = new ClaudeAuroraInterpreter(
                anthropicApiClient, new ObjectMapper(), modelSelectionService,
                lunarCalculator);
    }

    private void stubModelSelection() {
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU);
    }

    private void stubDefaultMoon() {
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        35.0, 180.0, 0.45, LunarPhase.FIRST_QUARTER, 384400));
    }

    private void mockClaudeResponse(String jsonText) {
        Message mockMessage = mock(Message.class);
        ContentBlock mockBlock = mock(ContentBlock.class);
        TextBlock mockTextBlock = mock(TextBlock.class);
        when(anthropicApiClient.createMessage(any())).thenReturn(mockMessage);
        when(mockMessage.content()).thenReturn(List.of(mockBlock));
        when(mockBlock.isText()).thenReturn(true);
        when(mockBlock.asText()).thenReturn(mockTextBlock);
        when(mockTextBlock.text()).thenReturn(jsonText);
    }

    // -------------------------------------------------------------------------
    // interpret() — full pipeline with mocked Anthropic SDK
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("interpret invokes Claude API and returns parsed scores")
    void interpret_invokesClaudeAndReturnsParsedScores() {
        stubModelSelection();
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(6.0);

        String jsonResponse = "[{\"name\":\"Galloway\",\"stars\":4,"
                + "\"summary\":\"Strong aurora\",\"detail\":\"✓ Kp 6\"}]";

        // Mock the Anthropic SDK chain
        Message mockMessage = mock(Message.class);
        ContentBlock mockBlock = mock(ContentBlock.class);
        TextBlock mockTextBlock = mock(TextBlock.class);

        when(anthropicApiClient.createMessage(any())).thenReturn(mockMessage);
        when(mockMessage.content()).thenReturn(List.of(mockBlock));
        when(mockBlock.isText()).thenReturn(true);
        when(mockBlock.asText()).thenReturn(mockTextBlock);
        when(mockTextBlock.text()).thenReturn(jsonResponse);

        List<AuroraForecastScore> scores = interpreter.interpret(
                AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30), data,
                TriggerType.REALTIME, null);

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(4);
        assertThat(scores.get(0).summary()).isEqualTo("Strong aurora");
    }

    @Test
    @DisplayName("interpret passes the model from ModelSelectionService to the API call")
    void interpret_usesConfiguredModel() {
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.SONNET);
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(6.0);

        String jsonResponse = "[{\"name\":\"Galloway\",\"stars\":4,"
                + "\"summary\":\"Strong aurora\",\"detail\":\"ok\"}]";

        Message mockMessage = mock(Message.class);
        ContentBlock mockBlock = mock(ContentBlock.class);
        TextBlock mockTextBlock = mock(TextBlock.class);
        when(anthropicApiClient.createMessage(any())).thenReturn(mockMessage);
        when(mockMessage.content()).thenReturn(List.of(mockBlock));
        when(mockBlock.isText()).thenReturn(true);
        when(mockBlock.asText()).thenReturn(mockTextBlock);
        when(mockTextBlock.text()).thenReturn(jsonResponse);

        interpreter.interpret(AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30),
                data, TriggerType.REALTIME, null);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        assertThat(captor.getValue().model().toString())
                .isEqualTo(EvaluationModel.SONNET.getModelId());
    }

    @Test
    @DisplayName("interpret with Sonnet 5.5 sends effort low, no thinking and the answer budget plus 4096")
    void interpret_sonnet55_sendsLowEffortAndLargerCeiling() {
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.SONNET_55);
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        mockClaudeResponse("[{\"name\":\"Galloway\",\"stars\":4,"
                + "\"summary\":\"Strong aurora\",\"detail\":\"ok\"}]");

        interpreter.interpret(AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30),
                minimalSpaceWeather(6.0), TriggerType.REALTIME, null);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        MessageCreateParams params = captor.getValue();
        assertThat(params.model().toString()).isEqualTo("claude-sonnet-5-5");
        // one location: 256 + 110 = 366 answer tokens, plus the 4096 thinking allowance
        assertThat(params.maxTokens()).isEqualTo(4462L);
        assertThat(params.outputConfig()).isPresent();
        assertThat(params.outputConfig().get().effort())
                .contains(com.anthropic.models.messages.OutputConfig.Effort.LOW);
        assertThat(params.thinking()).isEmpty();
    }

    @Test
    @DisplayName("interpret with Haiku 5.5 sends effort low and thinking disabled, with the unchanged ceiling")
    void interpret_haiku55_sendsLowEffortAndThinkingDisabled() {
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.HAIKU_55);
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        mockClaudeResponse("[{\"name\":\"Galloway\",\"stars\":4,"
                + "\"summary\":\"Strong aurora\",\"detail\":\"ok\"}]");

        interpreter.interpret(AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30),
                minimalSpaceWeather(6.0), TriggerType.REALTIME, null);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        MessageCreateParams params = captor.getValue();
        assertThat(params.model().toString()).isEqualTo("claude-haiku-5-5");
        assertThat(params.maxTokens()).isEqualTo(366L);
        assertThat(params.outputConfig().orElseThrow().effort())
                .contains(com.anthropic.models.messages.OutputConfig.Effort.LOW);
        assertThat(params.thinking().orElseThrow().isDisabled()).isTrue();
    }

    @Test
    @DisplayName("interpret with Haiku sends no output config, effort or thinking (unchanged)")
    void interpret_haiku_requestUnchanged() {
        stubModelSelection();
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        mockClaudeResponse("[{\"name\":\"Galloway\",\"stars\":4,"
                + "\"summary\":\"Strong aurora\",\"detail\":\"ok\"}]");

        interpreter.interpret(AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30),
                minimalSpaceWeather(6.0), TriggerType.REALTIME, null);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        assertThat(captor.getValue().outputConfig()).isEmpty();
        assertThat(captor.getValue().thinking()).isEmpty();
        assertThat(captor.getValue().maxTokens())
                .isEqualTo((long) ClaudeAuroraInterpreter.maxTokensFor(1));
    }

    @Test
    @DisplayName("interpret fails when the response stops at max_tokens, rather than salvaging a truncated array")
    void interpret_maxTokens_throwsReplyUnreadable() {
        stubModelSelection();
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        Message mockMessage = mock(Message.class);
        when(anthropicApiClient.createMessage(any())).thenReturn(mockMessage);
        when(mockMessage.stopReason()).thenReturn(
                Optional.of(com.anthropic.models.messages.StopReason.MAX_TOKENS));

        assertThatThrownBy(() -> interpreter.interpret(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 30), minimalSpaceWeather(6.0), TriggerType.REALTIME, null))
                .isInstanceOf(com.gregochr.goldenhour.exception.ClaudeReplyUnreadableException.class);
    }

    @Test
    @DisplayName("interpret reads the text block when a thinking block comes first")
    void interpret_thinkingBlockFirst_parsesTextBlock() {
        when(modelSelectionService.getActiveModel(RunType.AURORA_EVALUATION))
                .thenReturn(EvaluationModel.SONNET_55);
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        Message mockMessage = mock(Message.class);
        ContentBlock thinking = mock(ContentBlock.class);
        ContentBlock textBlockWrapper = mock(ContentBlock.class);
        TextBlock text = mock(TextBlock.class);
        when(anthropicApiClient.createMessage(any())).thenReturn(mockMessage);
        when(mockMessage.content()).thenReturn(List.of(thinking, textBlockWrapper));
        when(thinking.isText()).thenReturn(false);
        when(textBlockWrapper.isText()).thenReturn(true);
        when(textBlockWrapper.asText()).thenReturn(text);
        when(text.text()).thenReturn("[{\"name\":\"Galloway\",\"stars\":4,"
                + "\"summary\":\"Strong aurora\",\"detail\":\"ok\"}]");

        List<AuroraForecastScore> scores = interpreter.interpret(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 30), minimalSpaceWeather(6.0), TriggerType.REALTIME, null);

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(4);
    }

    @Test
    @DisplayName("interpret fails with a refusal exception when Claude refuses")
    void interpret_refusal_throwsClaudeRefusalException() {
        stubModelSelection();
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        Message mockMessage = mock(Message.class);
        when(anthropicApiClient.createMessage(any())).thenReturn(mockMessage);
        when(mockMessage.stopReason()).thenReturn(
                Optional.of(com.anthropic.models.messages.StopReason.REFUSAL));

        assertThatThrownBy(() -> interpreter.interpret(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 30), minimalSpaceWeather(6.0), TriggerType.REALTIME, null))
                .isInstanceOf(com.gregochr.goldenhour.exception.ClaudeRefusalException.class);
    }

    @Test
    @DisplayName("interpret returns empty list when no viable locations")
    void interpret_emptyLocations_returnsEmpty() {
        SpaceWeatherData data = minimalSpaceWeather(6.0);

        List<AuroraForecastScore> scores = interpreter.interpret(
                AlertLevel.MODERATE, List.of(), Map.of(), data,
                TriggerType.REALTIME, null);

        assertThat(scores).isEmpty();
    }

    // -------------------------------------------------------------------------
    // buildUserMessage — trigger type context
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("buildUserMessage includes TRIGGER TYPE: realtime for real-time alerts")
    void buildUserMessage_realtimeTrigger_includesRealtimeContext() {
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(6.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 40), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("TRIGGER TYPE: realtime");
        assertThat(msg).doesNotContain("TONIGHT'S DARK WINDOW");
    }

    @Test
    @DisplayName("buildUserMessage includes TRIGGER TYPE: forecast_lookahead for forecast alerts")
    void buildUserMessage_forecastTrigger_includesForecastContext() {
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(5.0);
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        TonightWindow window = new TonightWindow(now.plusHours(6), now.plusHours(14));

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 40), data, TriggerType.FORECAST_LOOKAHEAD, window);

        assertThat(msg).contains("TRIGGER TYPE: forecast_lookahead");
        assertThat(msg).contains("TONIGHT'S DARK WINDOW");
    }

    @Test
    @DisplayName("buildUserMessage omits tonight window section when window is null (real-time)")
    void buildUserMessage_nullWindow_omitsTonightWindowSection() {
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(6.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 40), data, TriggerType.REALTIME, null);

        assertThat(msg).doesNotContain("TONIGHT'S DARK WINDOW");
    }

    // -------------------------------------------------------------------------
    // buildUserMessage — lunar conditions
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("buildUserMessage includes transition-aware LUNAR CONDITIONS block")
    void buildUserMessage_includesLunarConditions() {
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(6.0);

        // Default mock: all samples above horizon (MOONLIT_ALL_WINDOW)
        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 30), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("LUNAR CONDITIONS:");
        assertThat(msg).contains("Phase: FIRST_QUARTER");
        assertThat(msg).contains("Illumination: 45%");
        assertThat(msg).contains("Window quality: MOONLIT_ALL_WINDOW");
        assertThat(msg).contains("Moon up at window start: YES");
        assertThat(msg).contains("Moon up at window end: YES");
    }

    @Test
    @DisplayName("buildUserMessage with bright moon (>75%) provides illumination Claude needs for hard cap")
    void buildUserMessage_brightMoon_includesHighIllumination() {
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        30.0, 180.0, 0.92, LunarPhase.FULL_MOON, 384400));
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(6.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 30), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("Phase: FULL_MOON");
        assertThat(msg).contains("Illumination: 92%");
        assertThat(msg).contains("Window quality: MOONLIT_ALL_WINDOW");
    }

    @Test
    @DisplayName("buildUserMessage shows DARK_ALL_WINDOW when moon is below horizon")
    void buildUserMessage_moonBelowHorizon() {
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        -12.0, 270.0, 0.80, LunarPhase.WAXING_GIBBOUS, 384400));
        LocationEntity loc = buildLocation(1L, "Kielder", 55.2, -2.6, 2);
        SpaceWeatherData data = minimalSpaceWeather(5.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 30), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("LUNAR CONDITIONS:");
        assertThat(msg).contains("Phase: WAXING_GIBBOUS");
        assertThat(msg).contains("Illumination: 80%");
        assertThat(msg).contains("Window quality: DARK_ALL_WINDOW");
        assertThat(msg).contains("Moon up at window start: NO");
    }

    @Test
    @DisplayName("buildUserMessage DARK_THEN_MOONLIT includes Moon rises time")
    void buildUserMessage_darkThenMoonlit_includesMoonRise() {
        ZonedDateTime dusk = ZonedDateTime.of(2026, 4, 10, 20, 0, 0, 0, ZoneOffset.UTC);
        ZonedDateTime dawn = ZonedDateTime.of(2026, 4, 11, 4, 0, 0, 0, ZoneOffset.UTC);
        TonightWindow window = new TonightWindow(dusk, dawn);

        // Moon below at dusk, rises at 23:00
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenAnswer(inv -> {
                    ZonedDateTime time = inv.getArgument(0);
                    int hour = time.getHour();
                    boolean above = hour >= 23 || hour < 6;
                    double alt = above ? 25.0 : -10.0;
                    return new LunarPosition(alt, 180.0, 0.82,
                            LunarPhase.WAXING_GIBBOUS, 384400);
                });

        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(5.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 40), data, TriggerType.FORECAST_LOOKAHEAD, window);

        assertThat(msg).contains("Window quality: DARK_THEN_MOONLIT");
        assertThat(msg).contains("Moon rises:");
        assertThat(msg).doesNotContain("Moon sets:");
    }

    @Test
    @DisplayName("buildUserMessage MOONLIT_THEN_DARK includes Moon sets time")
    void buildUserMessage_moonlitThenDark_includesMoonSet() {
        ZonedDateTime dusk = ZonedDateTime.of(2026, 4, 10, 20, 0, 0, 0, ZoneOffset.UTC);
        ZonedDateTime dawn = ZonedDateTime.of(2026, 4, 11, 4, 0, 0, 0, ZoneOffset.UTC);
        TonightWindow window = new TonightWindow(dusk, dawn);

        // Moon above at dusk, sets at 02:00
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenAnswer(inv -> {
                    ZonedDateTime time = inv.getArgument(0);
                    int hour = time.getHour();
                    boolean above = hour >= 20 || hour <= 1;
                    double alt = above ? 30.0 : -8.0;
                    return new LunarPosition(alt, 180.0, 0.65,
                            LunarPhase.WAXING_GIBBOUS, 384400);
                });

        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(5.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 40), data, TriggerType.FORECAST_LOOKAHEAD, window);

        assertThat(msg).contains("Window quality: MOONLIT_THEN_DARK");
        assertThat(msg).contains("Moon sets:");
        assertThat(msg).doesNotContain("Moon rises:");
    }

    @Test
    @DisplayName("buildUserMessage omits LUNAR CONDITIONS when calculator fails")
    void buildUserMessage_lunarCalcFails_omitsBlock() {
        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenThrow(new RuntimeException("Ephemeris error"));
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(6.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 40), data, TriggerType.REALTIME, null);

        assertThat(msg).doesNotContain("LUNAR CONDITIONS");
        // The rest of the message should still be built correctly
        assertThat(msg).contains("MODERATE");
        assertThat(msg).contains("Test");
    }

    @Test
    @DisplayName("buildUserMessage samples hourly across tonight window when provided")
    void buildUserMessage_samplesTonightWindow() {
        ZonedDateTime dusk = ZonedDateTime.of(2026, 4, 10, 20, 0, 0, 0, ZoneOffset.UTC);
        ZonedDateTime dawn = ZonedDateTime.of(2026, 4, 11, 4, 0, 0, 0, ZoneOffset.UTC);
        TonightWindow window = new TonightWindow(dusk, dawn);

        when(lunarCalculator.calculate(any(ZonedDateTime.class), anyDouble(), anyDouble()))
                .thenReturn(new LunarPosition(
                        20.0, 180.0, 0.50, LunarPhase.FIRST_QUARTER, 384400));

        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(5.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 40), data, TriggerType.FORECAST_LOOKAHEAD, window);

        // Should have sampled and produced a LUNAR CONDITIONS block
        assertThat(msg).contains("LUNAR CONDITIONS:");
        assertThat(msg).contains("Window quality:");
    }

    // -------------------------------------------------------------------------
    // buildUserMessage — existing content checks (updated signatures)
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("buildUserMessage includes alert level and location count")
    void buildUserMessage_containsAlertLevelAndLocationCount() {
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Cairngorms", 57.1, -3.8, 2);
        SpaceWeatherData data = minimalSpaceWeather(6.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 40), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("MODERATE");
        assertThat(msg).contains("LOCATIONS TO SCORE (1 locations)");
        assertThat(msg).contains("Cairngorms");
    }

    @Test
    @DisplayName("buildUserMessage includes Kp trend section")
    void buildUserMessage_containsKpTrend() {
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        SpaceWeatherData data = minimalSpaceWeather(5.5);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 50), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("KP TREND");
        assertThat(msg).contains("Kp=5.5");
    }

    @Test
    @DisplayName("buildUserMessage includes OVATION probability when present")
    void buildUserMessage_includesOvation() {
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        OvationReading ovation = new OvationReading(now, 35.0, 55.0);
        SpaceWeatherData data = new SpaceWeatherData(
                List.of(new KpReading(now, 5.5)), List.of(), ovation, List.of(), List.of());

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 30), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("OVATION");
        assertThat(msg).contains("35.0%");
    }

    @Test
    @DisplayName("buildUserMessage includes solar wind Bz when readings present")
    void buildUserMessage_includesSolarWindBz() {
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        SolarWindReading wind = new SolarWindReading(now, -8.5, 480.0, 5.2);
        SpaceWeatherData data = new SpaceWeatherData(
                List.of(new KpReading(now, 5.5)), List.of(), null, List.of(wind), List.of());

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 50), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("SOLAR WIND");
        assertThat(msg).contains("Bz=-8.5 nT");
    }

    @Test
    @DisplayName("buildUserMessage includes active alerts section")
    void buildUserMessage_includesActiveAlerts() {
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        SpaceWeatherAlert alert = new SpaceWeatherAlert("W", "20250801-WA-001", now,
                "G2 Watch issued for 2025-08-01");
        SpaceWeatherData data = new SpaceWeatherData(
                List.of(new KpReading(now, 5.5)), List.of(), null, List.of(), List.of(alert));

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 50), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("NOAA ALERTS");
        assertThat(msg).contains("G2 Watch");
    }

    @Test
    @DisplayName("buildUserMessage limits Kp trend to last 5 readings")
    void buildUserMessage_limitsKpTrendToFive() {
        stubDefaultMoon();
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        ZonedDateTime base = ZonedDateTime.of(2025, 8, 1, 0, 0, 0, 0, ZoneOffset.UTC);
        // Supply 8 readings; only last 5 should appear
        List<KpReading> kpReadings = List.of(
                new KpReading(base, 1.0),
                new KpReading(base.plusHours(1), 2.0),
                new KpReading(base.plusHours(2), 3.0),
                new KpReading(base.plusHours(3), 4.0),
                new KpReading(base.plusHours(4), 5.0),
                new KpReading(base.plusHours(5), 6.0),
                new KpReading(base.plusHours(6), 7.0),
                new KpReading(base.plusHours(7), 8.0)
        );
        SpaceWeatherData data = new SpaceWeatherData(kpReadings, List.of(), null, List.of(), List.of());

        String msg = interpreter.buildUserMessage(AlertLevel.STRONG, List.of(loc),
                Map.of(loc, 20), data, TriggerType.REALTIME, null);

        // Reading at index 0 (Kp=1.0) and 1 (Kp=2.0) should not appear; last 5 are 4.0–8.0
        assertThat(msg).doesNotContain("Kp=1.0");
        assertThat(msg).doesNotContain("Kp=2.0");
        assertThat(msg).doesNotContain("Kp=3.0");
        assertThat(msg).contains("Kp=8.0");
    }

    // -------------------------------------------------------------------------
    // parseResponse — valid JSON
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("parseResponse parses valid JSON array correctly")
    void parseResponse_validJson_parsesCorrectly() {
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        String json = """
                [
                  {
                    "name": "Galloway",
                    "stars": 4,
                    "summary": "Strong aurora possible tonight",
                    "detail": "✓ Kp 6+ active\\n✓ Low cloud cover"
                  }
                ]
                """;

        List<AuroraForecastScore> scores = interpreter.parseResponse(json, AlertLevel.MODERATE,
                List.of(loc), Map.of(loc, 30));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(4);
        assertThat(scores.get(0).summary()).isEqualTo("Strong aurora possible tonight");
        assertThat(scores.get(0).location()).isEqualTo(loc);
        assertThat(scores.get(0).cloudPercent()).isEqualTo(30);
    }

    @Test
    @DisplayName("parseResponse strips code fences before parsing")
    void parseResponse_codeFencedJson_stripsFences() {
        LocationEntity loc = buildLocation(1L, "Kielder", 55.2, -2.6, 2);
        String json = """
                ```json
                [{"name":"Kielder","stars":3,"summary":"Moderate","detail":"–"}]
                ```""";

        List<AuroraForecastScore> scores = interpreter.parseResponse(json, AlertLevel.MODERATE,
                List.of(loc), Map.of(loc, 50));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(3);
    }

    @Test
    @DisplayName("parseResponse clamps stars to 1–5 inclusive")
    void parseResponse_clampsStars() {
        LocationEntity locA = buildLocation(1L, "A", 55.0, -2.0, 2);
        LocationEntity locB = buildLocation(2L, "B", 55.0, -3.0, 2);
        String json = """
                [
                  {"name":"A","stars":0,"summary":"Too low","detail":"–"},
                  {"name":"B","stars":6,"summary":"Too high","detail":"–"}
                ]
                """;

        List<AuroraForecastScore> scores = interpreter.parseResponse(json, AlertLevel.MODERATE,
                List.of(locA, locB), Map.of(locA, 20, locB, 20));

        assertThat(scores.get(0).stars()).isEqualTo(1);
        assertThat(scores.get(1).stars()).isEqualTo(5);
    }

    @Test
    @DisplayName("parseResponse uses fallback 1-star score when JSON is malformed")
    void parseResponse_malformedJson_fallbackScore() {
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);

        List<AuroraForecastScore> scores = interpreter.parseResponse("not-valid-json",
                AlertLevel.MODERATE, List.of(loc), Map.of(loc, 50));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(1);
        assertThat(scores.get(0).summary()).contains("could not be assessed");
    }

    @Test
    @DisplayName("parseResponse uses fallback for locations missing from Claude response")
    void parseResponse_missingLocationsInResponse_fallback() {
        LocationEntity locA = buildLocation(1L, "A", 55.0, -2.0, 2);
        LocationEntity locB = buildLocation(2L, "B", 55.0, -3.0, 2);
        // Claude only returned one entry for two locations
        String json = "[{\"name\":\"A\",\"stars\":4,\"summary\":\"Good\",\"detail\":\"–\"}]";

        List<AuroraForecastScore> scores = interpreter.parseResponse(json, AlertLevel.MODERATE,
                List.of(locA, locB), Map.of(locA, 20, locB, 50));

        assertThat(scores).hasSize(2);
        assertThat(scores.get(0).stars()).isEqualTo(4);
        assertThat(scores.get(1).stars()).isEqualTo(1); // fallback for locB
    }

    @Test
    @DisplayName("parseResponse handles empty JSON array without throwing")
    void parseResponse_emptyJsonArray_returnsFallbacks() {
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);

        List<AuroraForecastScore> scores = interpreter.parseResponse("[]", AlertLevel.MODERATE,
                List.of(loc), Map.of(loc, 50));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(1);
    }

    @Test
    @DisplayName("parseResponse salvages complete entries from a response truncated mid-array")
    void parseResponse_truncatedArray_salvagesCompletePrefix() {
        LocationEntity locA = buildLocation(1L, "A", 55.0, -2.0, 2);
        LocationEntity locB = buildLocation(2L, "B", 55.0, -3.0, 2);
        LocationEntity locC = buildLocation(3L, "C", 55.0, -4.0, 2);
        // Token budget exhausted: array cut off partway through C's object (no closing brace).
        String truncated = "[{\"name\":\"A\",\"stars\":4,\"summary\":\"Good\",\"detail\":\"–\"},"
                + "{\"name\":\"B\",\"stars\":3,\"summary\":\"Fair\",\"detail\":\"–\"},"
                + "{\"name\":\"C\",\"stars\":2,\"summary\":\"Partial cut o";

        List<AuroraForecastScore> scores = interpreter.parseResponse(truncated, AlertLevel.MODERATE,
                List.of(locA, locB, locC), Map.of(locA, 20, locB, 30, locC, 40));

        assertThat(scores).hasSize(3);
        // A and B were complete in the truncated text and keep their real scores.
        assertThat(scores.get(0).stars()).isEqualTo(4);
        assertThat(scores.get(1).stars()).isEqualTo(3);
        // Only the genuinely cut-off C falls back, instead of all three.
        assertThat(scores.get(2).stars()).isEqualTo(1);
        assertThat(scores.get(2).summary()).contains("could not be assessed");
    }

    @Test
    @DisplayName("maxTokensFor scales the response budget with the location count")
    void maxTokensFor_scalesWithLocationCount() {
        int oneLocation = ClaudeAuroraInterpreter.maxTokensFor(1);
        int tenLocations = ClaudeAuroraInterpreter.maxTokensFor(10);

        // Ten locations must get a meaningfully larger budget than one, and well above the
        // old fixed 1024 cap that truncated multi-location responses.
        assertThat(tenLocations).isGreaterThan(oneLocation);
        assertThat(tenLocations).isGreaterThan(1024);
        // Non-negative guard: a zero/negative count never produces a smaller-than-base budget.
        assertThat(ClaudeAuroraInterpreter.maxTokensFor(0))
                .isEqualTo(ClaudeAuroraInterpreter.maxTokensFor(-5));
        // Exact budget: 256 base + 110 per location.
        assertThat(oneLocation).isEqualTo(366);
        assertThat(tenLocations).isEqualTo(256 + 110 * 10);
    }

    @Test
    @DisplayName("system prompt no longer asks for detail, keeps scoring rules, moon rule names the summary")
    void systemPrompt_dropsDetailKeepsScoringRules() {
        String prompt = ClaudeAuroraInterpreter.systemPrompt();

        assertThat(prompt).doesNotContain("\"detail\"");
        assertThat(prompt).doesNotContain("push notification");
        assertThat(prompt).contains("max 90 chars");
        assertThat(prompt).contains(
                "If illumination > 50%, MUST mention moon impact explicitly in the summary.");
        assertThat(prompt).contains("Illumination > 75%: −3.0 HARD PENALTY. Hard cap the FINAL score at 3★");
        assertThat(prompt).contains("Bortle 1–2: +0.5. Bortle 3–4: 0. Bortle 5+: −0.5.");
        assertThat(prompt).contains("STRONG (Kp 7+): base 4★. MODERATE (Kp 5–6): base 3★.");
        assertThat(prompt).contains("Clamp final score to 1–5 inclusive.");
    }

    @Test
    @DisplayName("parseResponse of a reply with no detail field gives empty detail and the right stars/summary")
    void parseResponse_noDetailField_emptyDetail() {
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        String json = "[{\"name\":\"Galloway\",\"stars\":4,\"summary\":\"Forecast tonight\"}]";

        List<AuroraForecastScore> scores = interpreter.parseResponse(json, AlertLevel.MODERATE,
                List.of(loc), Map.of(loc, 30));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(4);
        assertThat(scores.get(0).summary()).isEqualTo("Forecast tonight");
        assertThat(scores.get(0).detail()).isEmpty();
    }

    // -------------------------------------------------------------------------
    // parseResponse — name-based matching
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("parseResponse matches entries by name when Claude returns them out of order")
    void parseResponse_outOfOrder_matchesByName() {
        LocationEntity locA = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        LocationEntity locB = buildLocation(2L, "Kielder", 55.2, -2.6, 2);
        // Claude returned B before A (reversed order)
        String json = """
                [
                  {"name":"Kielder","stars":3,"summary":"Kielder summary","detail":"–"},
                  {"name":"Galloway","stars":5,"summary":"Galloway summary","detail":"–"}
                ]
                """;

        List<AuroraForecastScore> scores = interpreter.parseResponse(json, AlertLevel.MODERATE,
                List.of(locA, locB), Map.of(locA, 20, locB, 40));

        assertThat(scores).hasSize(2);
        assertThat(scores.get(0).location().getName()).isEqualTo("Galloway");
        assertThat(scores.get(0).stars()).isEqualTo(5);
        assertThat(scores.get(1).location().getName()).isEqualTo("Kielder");
        assertThat(scores.get(1).stars()).isEqualTo(3);
    }

    @Test
    @DisplayName("parseResponse matches names case-insensitively")
    void parseResponse_caseInsensitiveNameMatch() {
        LocationEntity loc = buildLocation(1L, "Lindisfarne Priory", 55.7, -1.8, 3);
        String json = """
                [{"name":"lindisfarne priory","stars":4,"summary":"Good conditions","detail":"–"}]
                """;

        List<AuroraForecastScore> scores = interpreter.parseResponse(json, AlertLevel.MODERATE,
                List.of(loc), Map.of(loc, 30));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(4);
        assertThat(scores.get(0).summary()).isEqualTo("Good conditions");
    }

    @Test
    @DisplayName("parseResponse falls back to index when Claude omits name field")
    void parseResponse_noNameField_fallsBackToIndex() {
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        String json = "[{\"stars\":3,\"summary\":\"Moderate\",\"detail\":\"–\"}]";

        List<AuroraForecastScore> scores = interpreter.parseResponse(json, AlertLevel.MODERATE,
                List.of(loc), Map.of(loc, 30));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(3);
    }

    @Test
    @DisplayName("parseResponse gives fallback only for the missing location, not all")
    void parseResponse_oneLocationMissing_onlyThatGetsFallback() {
        LocationEntity locA = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        LocationEntity locB = buildLocation(2L, "Kielder", 55.2, -2.6, 2);
        LocationEntity locC = buildLocation(3L, "Lindisfarne Priory", 55.7, -1.8, 3);
        // Claude returned 2 of 3 locations — Lindisfarne is missing
        String json = """
                [
                  {"name":"Galloway","stars":4,"summary":"Great","detail":"–"},
                  {"name":"Kielder","stars":3,"summary":"OK","detail":"–"}
                ]
                """;

        List<AuroraForecastScore> scores = interpreter.parseResponse(json, AlertLevel.MODERATE,
                List.of(locA, locB, locC), Map.of(locA, 20, locB, 30, locC, 50));

        assertThat(scores).hasSize(3);
        assertThat(scores.get(0).stars()).isEqualTo(4);
        assertThat(scores.get(0).location().getName()).isEqualTo("Galloway");
        assertThat(scores.get(1).stars()).isEqualTo(3);
        assertThat(scores.get(1).location().getName()).isEqualTo("Kielder");
        assertThat(scores.get(2).stars()).isEqualTo(1); // fallback
        assertThat(scores.get(2).summary()).contains("could not be assessed");
    }

    @Test
    @DisplayName("parseResponse with Claude returning extra entries ignores surplus")
    void parseResponse_extraEntries_ignoresSurplus() {
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        String json = """
                [
                  {"name":"Galloway","stars":5,"summary":"Excellent","detail":"–"},
                  {"name":"Unknown","stars":3,"summary":"Extra","detail":"–"}
                ]
                """;

        List<AuroraForecastScore> scores = interpreter.parseResponse(json, AlertLevel.MODERATE,
                List.of(loc), Map.of(loc, 10));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(5);
    }

    // -------------------------------------------------------------------------
    // buildUserMessage — multiple locations and null Bortle
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("buildUserMessage with multiple locations includes numbered list and count")
    void buildUserMessage_multipleLocations_numberedListAndCount() {
        stubDefaultMoon();
        LocationEntity locA = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        LocationEntity locB = buildLocation(2L, "Kielder", 55.2, -2.6, 3);
        SpaceWeatherData data = minimalSpaceWeather(6.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE,
                List.of(locA, locB), Map.of(locA, 20, locB, 40),
                data, TriggerType.REALTIME, null);

        assertThat(msg).contains("LOCATIONS TO SCORE (2 locations)");
        assertThat(msg).contains("1. Galloway");
        assertThat(msg).contains("2. Kielder");
        assertThat(msg).contains("Return a JSON array with 2 objects");
    }

    @Test
    @DisplayName("buildUserMessage with null Bortle class shows 'unknown'")
    void buildUserMessage_nullBortle_showsUnknown() {
        stubDefaultMoon();
        LocationEntity loc = LocationEntity.builder()
                .id(1L).name("NoBortle").lat(55.0).lon(-2.0)
                .bortleClass(null).build();
        SpaceWeatherData data = minimalSpaceWeather(5.0);

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 50), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("Bortle=unknown");
    }

    // -------------------------------------------------------------------------
    // parseBatchResponse
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("parseBatchResponse reads an entry matched by name")
    void parseBatchResponse_readsNamedEntry() {
        LocationEntity loc = buildLocation(1L, "Galloway", 55.0, -4.0, 2);
        String json = "[{\"name\":\"Galloway\",\"stars\":4,\"summary\":\"Strong\",\"detail\":\"–\"}]";

        List<AuroraForecastScore> scores = interpreter.parseBatchResponse(
                json, AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(4);
        assertThat(scores.get(0).summary()).isEqualTo("Strong");
    }

    // -------------------------------------------------------------------------
    // Which entry a place may take
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("Which entry a place may take")
    class EntryMatching {

        private final LocationEntity alpha = buildLocation(1L, "Alpha", 55.0, -2.0, 2);
        private final LocationEntity bravo = buildLocation(2L, "Bravo", 55.1, -2.1, 2);
        private final LocationEntity charlie = buildLocation(3L, "Charlie", 55.2, -2.2, 2);
        private final List<LocationEntity> sent = List.of(alpha, bravo, charlie);

        private static String entry(String name, int stars) {
            return "{\"name\":\"" + name + "\",\"stars\":" + stars
                    + ",\"summary\":\"sky " + stars + "\"}";
        }

        private static String array(String... entries) {
            return "[" + String.join(",", entries) + "]";
        }

        private List<AuroraForecastScore> parse(String raw, List<LocationEntity> places) {
            return interpreter.parseSentListResponse(raw, AlertLevel.MODERATE, places, Map.of());
        }

        /** Each place's stars, with 0 for the stand-in. */
        private List<Integer> stars(List<AuroraForecastScore> scores) {
            return scores.stream()
                    .map(s -> ClaudeAuroraInterpreter.isNotAssessed(s) ? 0 : s.stars())
                    .toList();
        }

        @Test
        @DisplayName("an omitted middle place gets the stand-in and every other keeps its own")
        void middleOmission() {
            assertThat(stars(parse(array(entry("Alpha", 5), entry("Charlie", 3)), sent)))
                    .containsExactly(5, 0, 3);
        }

        @Test
        @DisplayName("an omitted first place gets the stand-in")
        void firstOmission() {
            assertThat(stars(parse(array(entry("Bravo", 4), entry("Charlie", 3)), sent)))
                    .containsExactly(0, 4, 3);
        }

        @Test
        @DisplayName("a duplicate entry plus an omission at equal size does not lend a score")
        void duplicatePlusOmission() {
            String raw = array(entry("Alpha", 5), entry("Alpha", 5), entry("Charlie", 3));

            assertThat(stars(parse(raw, sent))).containsExactly(5, 0, 3);
        }

        @Test
        @DisplayName("a reworded name in a full reply keeps its score")
        void rewordedNameFullReply() {
            String raw = array(entry("Alpha", 5), entry("Bravo beach", 4), entry("Charlie", 3));

            assertThat(stars(parse(raw, sent))).containsExactly(5, 4, 3);
        }

        @Test
        @DisplayName("unnamed and blank-named entries in a full reply keep their scores")
        void unnamedEntries() {
            String raw = array("{\"stars\":5}", entry("   ", 4), "{\"stars\":3}");

            assertThat(stars(parse(raw, sent))).containsExactly(5, 4, 3);
        }

        @Test
        @DisplayName("a reworded name in a short reply gets the stand-in")
        void rewordedNameShortReply() {
            assertThat(stars(parse(array(entry("Alpha beach", 5), entry("Bravo", 4)), sent)))
                    .containsExactly(0, 4, 0);
        }

        @Test
        @DisplayName("a reworded name in a long reply gets the stand-in")
        void rewordedNameLongReply() {
            String raw = array(entry("Alpha beach", 5), entry("Bravo", 4), entry("Charlie", 3),
                    entry("Delta", 2));

            assertThat(stars(parse(raw, sent))).containsExactly(0, 4, 3);
        }

        @ParameterizedTest
        @ValueSource(strings = {"null", "7", "\"text\"", "[]"})
        @DisplayName("an entry that is not an object gets the stand-in")
        void notAnObject(String middle) {
            String raw = array(entry("Alpha", 5), middle, entry("Charlie", 3));

            assertThat(stars(parse(raw, sent))).containsExactly(5, 0, 3);
        }

        @Test
        @DisplayName("a reply that is not an array lends nothing by position")
        void notAnArray() {
            assertThat(stars(parse("{\"a\":{\"stars\":4}}", List.of(alpha)))).containsExactly(0);
        }

        @Test
        @DisplayName("stray spaces and case on either side still match by name")
        void straySpaces() {
            LocationEntity spaced = buildLocation(4L, "  Delta ", 55.3, -2.3, 2);
            String raw = array(entry("delta", 2), entry("  CHARLIE ", 3), entry(" Alpha  ", 5));

            assertThat(stars(parse(raw, List.of(alpha, spaced, charlie)))).containsExactly(5, 2, 3);
        }

        @Test
        @DisplayName("the batch parser takes nothing by position, so a swapped-in place gets the stand-in")
        void batchSwap() {
            LocationEntity delta = buildLocation(4L, "Delta", 55.3, -2.3, 2);
            String raw = array(entry("Alpha", 5), entry("Bravo", 4), entry("Charlie", 3));

            List<AuroraForecastScore> scores = interpreter.parseBatchResponse(
                    raw, AlertLevel.MODERATE, List.of(alpha, bravo, delta), Map.of());

            assertThat(stars(scores)).containsExactly(5, 4, 0);
        }
    }

    // -------------------------------------------------------------------------
    // System prompt scoring rules
    // -------------------------------------------------------------------------

    @Nested
    @DisplayName("System prompt scoring rules")
    class SystemPromptTests {

        @Test
        @DisplayName("System prompt contains Kp base scoring guidance")
        void systemPrompt_containsKpBaseScoring() {
            stubModelSelection();
            stubDefaultMoon();
            LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
            SpaceWeatherData data = minimalSpaceWeather(6.0);

            mockClaudeResponse("[{\"name\":\"Test\",\"stars\":3,\"summary\":\"OK\",\"detail\":\"–\"}]");

            interpreter.interpret(AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30),
                    data, TriggerType.REALTIME, null);

            ArgumentCaptor<MessageCreateParams> captor =
                    ArgumentCaptor.forClass(MessageCreateParams.class);
            verify(anthropicApiClient).createMessage(captor.capture());
            String systemPrompt = captor.getValue().system().get()
                    .asTextBlockParams().getFirst().text();

            assertThat(systemPrompt).contains("STRONG (Kp 7+): base 4");
            assertThat(systemPrompt).contains("MODERATE (Kp 5–6): base 3");
        }

        @Test
        @DisplayName("System prompt contains moon scoring by window quality")
        void systemPrompt_containsMoonWindowQualityScoring() {
            stubModelSelection();
            stubDefaultMoon();
            LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
            SpaceWeatherData data = minimalSpaceWeather(6.0);

            mockClaudeResponse("[{\"name\":\"Test\",\"stars\":3,\"summary\":\"OK\",\"detail\":\"–\"}]");

            interpreter.interpret(AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30),
                    data, TriggerType.REALTIME, null);

            ArgumentCaptor<MessageCreateParams> captor =
                    ArgumentCaptor.forClass(MessageCreateParams.class);
            verify(anthropicApiClient).createMessage(captor.capture());
            String systemPrompt = captor.getValue().system().get()
                    .asTextBlockParams().getFirst().text();

            assertThat(systemPrompt).contains("UK latitudes");
            assertThat(systemPrompt).contains("Hard cap the FINAL score at 3");
            assertThat(systemPrompt).contains("Illumination > 75%");
            assertThat(systemPrompt).contains("DARK_THEN_MOONLIT");
            assertThat(systemPrompt).contains("MOONLIT_THEN_DARK");
        }

        @Test
        @DisplayName("System prompt requires moon mention in detail for >50% illumination")
        void systemPrompt_containsMoonDetailMentionRule() {
            stubModelSelection();
            stubDefaultMoon();
            LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
            SpaceWeatherData data = minimalSpaceWeather(6.0);

            mockClaudeResponse("[{\"name\":\"Test\",\"stars\":3,\"summary\":\"OK\",\"detail\":\"–\"}]");

            interpreter.interpret(AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30),
                    data, TriggerType.REALTIME, null);

            ArgumentCaptor<MessageCreateParams> captor =
                    ArgumentCaptor.forClass(MessageCreateParams.class);
            verify(anthropicApiClient).createMessage(captor.capture());
            String systemPrompt = captor.getValue().system().get()
                    .asTextBlockParams().getFirst().text();

            assertThat(systemPrompt).contains("illumination > 50%");
            assertThat(systemPrompt).contains("MUST mention moon impact");
        }

        @Test
        @DisplayName("System prompt specifies graduated moon penalties at each illumination tier")
        void systemPrompt_containsGraduatedMoonPenalties() {
            stubModelSelection();
            stubDefaultMoon();
            LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
            SpaceWeatherData data = minimalSpaceWeather(6.0);

            mockClaudeResponse("[{\"name\":\"Test\",\"stars\":3,\"summary\":\"OK\",\"detail\":\"–\"}]");

            interpreter.interpret(AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30),
                    data, TriggerType.REALTIME, null);

            ArgumentCaptor<MessageCreateParams> captor =
                    ArgumentCaptor.forClass(MessageCreateParams.class);
            verify(anthropicApiClient).createMessage(captor.capture());
            String systemPrompt = captor.getValue().system().get()
                    .asTextBlockParams().getFirst().text();

            // Each penalty tier must be present — deleting any one would change scoring
            assertThat(systemPrompt).contains("Illumination 20");
            assertThat(systemPrompt).contains("Illumination 50");
            assertThat(systemPrompt).contains("Illumination > 75%");
            assertThat(systemPrompt).contains("Kp 7+");
        }

        @Test
        @DisplayName("System prompt contains Bortle scoring modifiers")
        void systemPrompt_containsBortleModifiers() {
            stubModelSelection();
            stubDefaultMoon();
            LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
            SpaceWeatherData data = minimalSpaceWeather(6.0);

            mockClaudeResponse("[{\"name\":\"Test\",\"stars\":3,\"summary\":\"OK\",\"detail\":\"–\"}]");

            interpreter.interpret(AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30),
                    data, TriggerType.REALTIME, null);

            ArgumentCaptor<MessageCreateParams> captor =
                    ArgumentCaptor.forClass(MessageCreateParams.class);
            verify(anthropicApiClient).createMessage(captor.capture());
            String systemPrompt = captor.getValue().system().get()
                    .asTextBlockParams().getFirst().text();

            assertThat(systemPrompt).contains("Bortle 1–2: +0.5");
            assertThat(systemPrompt).contains("Bortle 5+: −0.5");
        }

        @Test
        @DisplayName("System prompt contains trigger type tone guidance")
        void systemPrompt_containsTriggerTypeToneGuidance() {
            stubModelSelection();
            stubDefaultMoon();
            LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
            SpaceWeatherData data = minimalSpaceWeather(6.0);

            mockClaudeResponse("[{\"name\":\"Test\",\"stars\":3,\"summary\":\"OK\",\"detail\":\"–\"}]");

            interpreter.interpret(AlertLevel.MODERATE, List.of(loc), Map.of(loc, 30),
                    data, TriggerType.REALTIME, null);

            ArgumentCaptor<MessageCreateParams> captor =
                    ArgumentCaptor.forClass(MessageCreateParams.class);
            verify(anthropicApiClient).createMessage(captor.capture());
            String systemPrompt = captor.getValue().system().get()
                    .asTextBlockParams().getFirst().text();

            assertThat(systemPrompt).contains("forecast_lookahead");
            assertThat(systemPrompt).contains("realtime");
            assertThat(systemPrompt).contains("happening now");
        }
    }

    // -------------------------------------------------------------------------
    // Kp forecast window, solar-wind speed and truncated-response salvage
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("buildUserMessage lists only forecast periods that overlap the next 24 hours, "
            + "skipping finished ones and stopping at the first one beyond the cutoff")
    void buildUserMessage_kpForecast_windowedTo24Hours() {
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC).withNano(0);
        List<com.gregochr.goldenhour.model.KpForecast> forecast = List.of(
                new com.gregochr.goldenhour.model.KpForecast(now.minusHours(6), now.minusHours(3), 1.3),
                new com.gregochr.goldenhour.model.KpForecast(now.minusHours(1), now.plusHours(2), 4.7),
                new com.gregochr.goldenhour.model.KpForecast(now.plusHours(2), now.plusHours(5), 6.3),
                new com.gregochr.goldenhour.model.KpForecast(now.plusHours(30), now.plusHours(33), 8.0),
                // Listed after the beyond-cutoff period: the loop must have stopped, not skipped.
                new com.gregochr.goldenhour.model.KpForecast(now.plusHours(3), now.plusHours(6), 5.9));
        SpaceWeatherData data = new SpaceWeatherData(
                List.of(new KpReading(now, 5.0)), forecast, null, List.of(), List.of());

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 50), data, TriggerType.REALTIME, null);

        String section = msg.substring(msg.indexOf("KP FORECAST (next 24 hours):"),
                msg.indexOf("LOCATIONS TO SCORE"));
        assertThat(section).contains("Kp=4.7").contains("Kp=6.3");
        assertThat(section).doesNotContain("Kp=1.3");
        assertThat(section).doesNotContain("Kp=8.0");
        assertThat(section).doesNotContain("Kp=5.9");
    }

    @Test
    @DisplayName("buildUserMessage prints the solar wind speed only when it is positive")
    void buildUserMessage_solarWindSpeed_onlyWhenPositive() {
        LocationEntity loc = buildLocation(1L, "Test", 55.0, -2.0, 2);
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        SolarWindReading fast = new SolarWindReading(now, -8.5, 480.0, 5.2);
        SolarWindReading noSpeed = new SolarWindReading(now, -2.0, 0.0, 5.2);
        SpaceWeatherData data = new SpaceWeatherData(
                List.of(new KpReading(now, 5.5)), List.of(), null, List.of(fast, noSpeed), List.of());

        String msg = interpreter.buildUserMessage(AlertLevel.MODERATE, List.of(loc),
                Map.of(loc, 50), data, TriggerType.REALTIME, null);

        assertThat(msg).contains("  Bz=-8.5 nT, speed=480 km/s\n");
        assertThat(msg).contains("  Bz=-2.0 nT\n");
        assertThat(msg).doesNotContain("Bz=-2.0 nT, speed");
    }

    @Test
    @DisplayName("parseResponse steps back past a broken earlier object to salvage the last "
            + "complete entry")
    void parseResponse_truncationInsideNestedObject_stepsBackToLastParseablePrefix() {
        LocationEntity locA = buildLocation(1L, "A", 55.0, -2.0, 2);
        LocationEntity locB = buildLocation(2L, "B", 55.0, -3.0, 2);
        // Cut inside B, after a nested object's closing brace: the first trimmed candidate still
        // contains B's unclosed object, so the salvage must step back to A's closing brace.
        String truncated = "[{\"name\":\"A\",\"stars\":4,\"summary\":\"Good\"},"
                + "{\"name\":\"B\",\"meta\":{\"k\":1},\"stars\":3,\"summ";

        List<AuroraForecastScore> scores = interpreter.parseResponse(truncated, AlertLevel.MODERATE,
                List.of(locA, locB), Map.of(locA, 20, locB, 30));

        assertThat(scores).hasSize(2);
        assertThat(scores.get(0).stars()).isEqualTo(4);
        assertThat(scores.get(0).summary()).isEqualTo("Good");
        assertThat(scores.get(1).stars()).isEqualTo(1);
        assertThat(scores.get(1).summary()).contains("could not be assessed");
    }

    @Test
    @DisplayName("parseResponse falls back for every location when a truncated array has no "
            + "closing brace to salvage")
    void parseResponse_truncatedWithoutAnyBrace_fallsBackForAll() {
        LocationEntity loc = buildLocation(1L, "A", 55.0, -2.0, 2);

        List<AuroraForecastScore> scores = interpreter.parseResponse("[{\"name\":\"A\",\"sta",
                AlertLevel.STRONG, List.of(loc), Map.of(loc, 20));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(1);
        assertThat(scores.get(0).summary()).isEqualTo(
                "Strong geomagnetic activity — conditions could not be assessed");
        assertThat(scores.get(0).detail()).isEqualTo("– Score unavailable — error parsing Claude response");
    }

    @Test
    @DisplayName("parseResponse gives up salvaging after a bounded number of attempts rather "
            + "than scanning an unbounded run of braces")
    void parseResponse_manyUnparseableBraces_givesUpAndFallsBack() {
        LocationEntity loc = buildLocation(1L, "A", 55.0, -2.0, 2);

        List<AuroraForecastScore> scores = interpreter.parseResponse("[" + "}".repeat(20),
                AlertLevel.MODERATE, List.of(loc), Map.of(loc, 20));

        assertThat(scores).hasSize(1);
        assertThat(scores.get(0).stars()).isEqualTo(1);
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private LocationEntity buildLocation(long id, String name, double lat, double lon, int bortle) {
        return LocationEntity.builder()
                .id(id).name(name).lat(lat).lon(lon).bortleClass(bortle).build();
    }

    private SpaceWeatherData minimalSpaceWeather(double kp) {
        ZonedDateTime now = ZonedDateTime.now(ZoneOffset.UTC);
        return new SpaceWeatherData(
                List.of(new KpReading(now, kp)), List.of(), null, List.of(), List.of());
    }

    @Test
    @DisplayName("isNotAssessed knows the stand-in the parser writes, and not a real or overcast score")
    void isNotAssessed_knowsTheStandIn() {
        LocationEntity loc = buildLocation(1L, "A", 55.0, -2.0, 2);
        AuroraForecastScore unread = interpreter.parseResponse("not json",
                AlertLevel.STRONG, List.of(loc), Map.of(loc, 20)).get(0);
        AuroraForecastScore omitted = interpreter.parseResponse("[]",
                AlertLevel.MODERATE, List.of(loc), Map.of(loc, 20)).get(0);

        assertThat(ClaudeAuroraInterpreter.isNotAssessed(unread)).isTrue();
        assertThat(ClaudeAuroraInterpreter.isNotAssessed(omitted)).isTrue();
        assertThat(unread.summary()).isEqualTo("Strong geomagnetic activity — conditions could not be assessed");
        assertThat(ClaudeAuroraInterpreter.isNotAssessed(new AuroraForecastScore(loc, 2, AlertLevel.MODERATE, 20,
                unread.summary(), ""))).as("a rated place").isFalse();
        assertThat(ClaudeAuroraInterpreter.isNotAssessed(new AuroraForecastScore(loc, 1, AlertLevel.MODERATE, 90,
                AuroraForecastScore.OVERCAST_SUMMARY, ""))).isFalse();
        assertThat(ClaudeAuroraInterpreter.isNotAssessed(new AuroraForecastScore(loc, 1, AlertLevel.MODERATE, 90,
                null, ""))).isFalse();
    }
}
