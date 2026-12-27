package com.gregochr.goldenhour.service.evaluation;

import java.util.Optional;
import com.anthropic.errors.BadRequestException;
import com.gregochr.goldenhour.AnthropicErrorFixtures;
import com.anthropic.models.messages.StopReason;
import com.anthropic.models.messages.ContentBlock;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.TextBlock;
import com.anthropic.models.messages.Usage;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.CacheDiagnostics;
import com.gregochr.goldenhour.model.CacheDiagnosticsFixtures;
import com.gregochr.goldenhour.model.CallOutcome;
import com.gregochr.goldenhour.model.Confidence;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.ModelUsage;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.service.BriefingRegionEvaluationRollup;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link BriefingGlossService}.
 */
@ExtendWith(MockitoExtension.class)
class BriefingGlossServiceTest {

    @Mock
    private AnthropicApiClient anthropicApiClient;
    @Mock
    private JobRunService jobRunService;
    @Mock
    private ModelSelectionService modelSelectionService;

    private BriefingGlossService glossService;

    @BeforeEach
    void setUp() {
        glossService = new BriefingGlossService(
                anthropicApiClient, new ObjectMapper(), jobRunService,
                modelSelectionService, 0.5);
    }

    // ── Core behaviour: gloss populated per verdict ──────────────────────────

    @Test
    @DisplayName("GO region gets Haiku-generated gloss from JSON response")
    void goRegion_glossPopulated() {
        stubModelSelection();
        Message response = mockResponse(
                "{\"headline\": \"High cirrus — good colour potential\","
                        + " \"detail\": \"40% high cloud provides canvas.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("High cirrus — good colour potential");
        assertThat(r.glossDetail()).isEqualTo("40% high cloud provides canvas.");
    }

    @Test
    @DisplayName("Gloss generation preserves the region's derived confidence")
    void glossGeneration_preservesConfidence() {
        // The gloss pass rebuilds each region to attach the headline/detail. It must NOT drop the
        // confidence attached moments earlier by enrichWithCachedScores on the build path.
        stubModelSelection();
        Message response = mockResponse(
                "{\"headline\": \"High cirrus\", \"detail\": \"Canvas.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        BriefingRegion withConf = region("Northumberland", Verdict.GO)
                .withConfidence(Confidence.HIGH);
        List<BriefingDay> days = List.of(dayWith(withConf));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("High cirrus"); // the gloss reconstruction ran…
        assertThat(r.confidence()).isEqualTo(Confidence.HIGH); // …and confidence survived it
    }

    @Test
    @DisplayName("MARGINAL region gets Haiku-generated gloss from JSON response")
    void marginalRegion_glossPopulated() {
        stubModelSelection();
        Message response = mockResponse(
                "{\"headline\": \"Clear all layers — flat light\","
                        + " \"detail\": \"No cloud canvas to catch colour.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.MARGINAL)));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("Clear all layers — flat light");
        assertThat(r.glossDetail()).isEqualTo("No cloud canvas to catch colour.");
    }

    @Test
    @DisplayName("⚠️ All-TIDE_MISMATCH STANDDOWN region IS now glossed — the tide gate lift")
    void allTideMismatchStanddownRegion_isGlossed() {
        // Before the tide gate lift (2026-09-18, docs/engineering/tide-window-plan.md §6 Q1),
        // TIDE_MISMATCH was the one hard-constraint STANDDOWN reason left after the Gate 2
        // redesign, and a region whose every slot carried it had no eligible slot for
        // the gloss service to find — no Haiku call, gloss stayed null. The gating policy is
        // gone, so any region with slots is eligible exactly like the weather-STANDDOWN case
        // below, and is glossed the same way.
        stubModelSelection();
        Message response = mockResponse(
                "{\"headline\": \"Wrong water for the light\","
                        + " \"detail\": \"Tide sits at odds with every location's preference.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        BriefingRegion tideMismatch = singleSlotRegion("Northumberland", Verdict.STANDDOWN);
        List<BriefingDay> days = List.of(dayWith(tideMismatch));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("Wrong water for the light");
        assertThat(r.glossDetail()).isEqualTo("Tide sits at odds with every location's preference.");
        verify(anthropicApiClient, times(1)).createMessage(any());
    }

    @Test
    @DisplayName("A region with no slots is not glossed — there is nothing for Claude to describe")
    void regionWithNoSlots_isNotGlossed() {
        stubModelSelection();

        List<BriefingDay> enriched = glossService.generateGlosses(
                List.of(dayWith(regionWithSlots("Empty Coast", Verdict.GO, 0))), 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isNull();
        verify(anthropicApiClient, never()).createMessage(any());
    }

    @Test
    @DisplayName("Weather-condition STANDDOWN region IS glossed (Gate 2 redesign)")
    void weatherStanddownRegion_isGlossed() {
        // Heavy cloud is a weather condition — Claude is now asked to gloss the
        // region so the user sees a Claude-authored explanation rather than a silent
        // skip.
        stubModelSelection();
        Message response = mockResponse(
                "{\"headline\": \"Blanket cloud — flat light\","
                        + " \"detail\": \"Low cloud at 95% blocks the horizon.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        BriefingRegion heavyCloud = singleSlotRegion("Northumberland", Verdict.STANDDOWN);
        List<BriefingDay> days = List.of(dayWith(heavyCloud));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("Blanket cloud — flat light");
        assertThat(r.glossDetail()).isEqualTo("Low cloud at 95% blocks the horizon.");
        verify(anthropicApiClient, times(1)).createMessage(any());
    }

    @Test
    @DisplayName("⚠️ Mixed verdicts: GO and TIDE_MISMATCH STANDDOWN are BOTH glossed now")
    void mixedVerdicts_bothRegionsGlossed() {
        // Before the tide gate lift (2026-09-18, docs/engineering/tide-window-plan.md §6 Q1) the
        // tide-mismatched region here had no eligible slot and was excluded from the Claude
        // call's own prompt payload entirely. The gating policy is gone, so both
        // regions are eligible and both are glossed, each with its own call.
        //
        // ⚠️ Regions gloss IN PARALLEL over virtual threads (ParallelGlossExecutor) — stubbed by
        // MATCHING each call's own region name, never by sequential `.thenReturn` order, which the
        // scheduler does not guarantee (found failing intermittently in review).
        stubModelSelection();
        Message goResponse = mockResponse(
                "{\"headline\": \"High cloud with clear horizon\","
                        + " \"detail\": \"Horizon clear for colour.\"}");
        Message tideResponse = mockResponse(
                "{\"headline\": \"Wrong water for the light\","
                        + " \"detail\": \"Tide sits at odds with every location's preference.\"}");
        when(anthropicApiClient.createMessage(argThat(
                params -> requestNamesRegion(params, "Northumberland"))))
                .thenReturn(goResponse);
        when(anthropicApiClient.createMessage(argThat(
                params -> requestNamesRegion(params, "Lake District"))))
                .thenReturn(tideResponse);

        BriefingRegion goRegion = region("Northumberland", Verdict.GO);
        BriefingRegion tideMismatchRegion = singleSlotRegion("Lake District", Verdict.STANDDOWN);
        List<BriefingDay> days = List.of(dayWith(goRegion, tideMismatchRegion));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        List<BriefingRegion> regions = enriched.getFirst().eventSummaries()
                .getFirst().regions();
        assertThat(regions.get(0).glossHeadline()).isEqualTo("High cloud with clear horizon");
        assertThat(regions.get(1).glossHeadline()).isEqualTo("Wrong water for the light");
        assertThat(regions.get(1).glossDetail())
                .isEqualTo("Tide sits at odds with every location's preference.");
        verify(anthropicApiClient, times(2)).createMessage(any(MessageCreateParams.class));
    }

    /** Whether a gloss call's user message names the given region — order-independent matching. */
    private static boolean requestNamesRegion(MessageCreateParams params, String regionName) {
        return params != null && params.messages().getFirst().content().asString()
                .contains("\"region\":\"" + regionName + "\"");
    }

    // ── Error handling ───────────────────────────────────────────────────────

    @Test
    @DisplayName("Haiku failure for one region leaves gloss null, others populated")
    void partialFailure_oneGlossNull() {
        stubModelSelection();
        Message successResponse = mockResponse("Clear skies with high cloud canvas");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(successResponse)
                .thenThrow(new RuntimeException("API error"));

        BriefingRegion go1 = region("Northumberland", Verdict.GO);
        BriefingRegion go2 = region("Lake District", Verdict.GO);
        List<BriefingDay> days = List.of(dayWith(go1, go2));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        List<BriefingRegion> regions = enriched.getFirst().eventSummaries()
                .getFirst().regions();
        // One succeeded, one failed — order may vary due to parallel execution
        long withGloss = regions.stream().filter(r -> r.glossHeadline() != null).count();
        long withoutGloss = regions.stream().filter(r -> r.glossHeadline() == null).count();
        assertThat(withGloss).isEqualTo(1);
        assertThat(withoutGloss).isEqualTo(1);
    }

    @Test
    @DisplayName("Empty days returns empty days, no Haiku calls")
    void emptyDays_noApiCalls() {
        List<BriefingDay> enriched = glossService.generateGlosses(List.of(), 1L);

        assertThat(enriched).isEmpty();
        verify(anthropicApiClient, never()).createMessage(any());
    }

    // ── API call logging ─────────────────────────────────────────────────────

    @Test
    @DisplayName("Successful API call logged with ANTHROPIC, status 200, response body, real token usage")
    void apiCallLogged_successDetails() {
        stubModelSelection();
        Message response = mockResponse("Good colour potential");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        glossService.generateGlosses(days, 42L);

        // Success calls now pass the response's token usage to the cost-aware overload, so the
        // call records its real micro-dollar cost instead of the old hardcoded £0.
        verify(jobRunService).logApiCall(
                eq(42L),
                eq(ServiceName.ANTHROPIC),
                argThat(e -> "POST".equals(e.requestMethod()) && "briefing-gloss".equals(e.requestUrl())
                        && e.requestBody() == null && Integer.valueOf(200).equals(e.statusCode())
                        && "Good colour potential".equals(e.responseBody())),
                eq(CallOutcome.ok()),
                eq(ModelUsage.live(EvaluationModel.HAIKU, STUB_USAGE, CacheDiagnostics.EMPTY)));
    }

    @Test
    @DisplayName("Successful API call logs the response's cache diagnostics beside its token usage")
    void apiCallLogged_cacheDiagnostics() {
        stubModelSelection();
        Message response = mockResponse("Good colour potential");
        when(response.diagnostics()).thenReturn(java.util.Optional.of(CacheDiagnosticsFixtures.MESSAGES_CHANGED));
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        glossService.generateGlosses(List.of(dayWith(region("Northumberland", Verdict.GO))), 42L);

        verify(jobRunService).logApiCall(
                eq(42L), eq(ServiceName.ANTHROPIC),
                argThat(e -> "POST".equals(e.requestMethod()) && "briefing-gloss".equals(e.requestUrl())
                        && e.requestBody() == null && Integer.valueOf(200).equals(e.statusCode())
                        && "Good colour potential".equals(e.responseBody())),
                eq(CallOutcome.ok()),
                eq(ModelUsage.live(EvaluationModel.HAIKU, STUB_USAGE,
                        CacheDiagnosticsFixtures.MESSAGES_CHANGED_READ)));
    }

    @Test
    @DisplayName("Failed API call logged with error message and request body containing region")
    void failedCallLogged_errorDetails() {
        stubModelSelection();
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenThrow(new RuntimeException("Connection timeout"));

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        glossService.generateGlosses(days, 42L);

        verify(jobRunService).logApiCall(
                eq(42L),
                eq(ServiceName.ANTHROPIC),
                argThat(e -> "POST".equals(e.requestMethod()) && "briefing-gloss".equals(e.requestUrl())
                        && e.requestBody() != null
                        && e.requestBody().contains("\"region\":\"Northumberland\"")
                        && e.statusCode() == null && e.responseBody() == null),
                eq(CallOutcome.failed("Connection timeout", "RuntimeException")),
                eq(ModelUsage.live(EvaluationModel.HAIKU, null)));
    }

    @Test
    @DisplayName("A failed gloss call that Anthropic rejected records the status and the error type with its code")
    void failedCallLogged_anthropicRejection_recordsStatusAndType() {
        stubModelSelection();
        BadRequestException rejection =
                AnthropicErrorFixtures.badRequest("Spend limit", "contract_spend_limit_reached");
        when(anthropicApiClient.createMessage(argThat(params -> requestNamesRegion(params, "Northumberland")
                && EvaluationModel.HAIKU.getModelId().equals(params.model().asString())
                && params.system().get().asTextBlockParams().get(0).text()
                        .equals(BriefingGlossService.systemPrompt())))).thenThrow(rejection);

        glossService.generateGlosses(List.of(dayWith(region("Northumberland", Verdict.GO))), 42L);

        verify(jobRunService).logApiCall(
                eq(42L),
                eq(ServiceName.ANTHROPIC),
                argThat(e -> "briefing-gloss".equals(e.requestUrl()) && e.statusCode() != null
                        && e.statusCode() == 400 && e.responseBody() == null && e.durationMs() >= 0L),
                eq(CallOutcome.failed(rejection.getMessage(), "anthropic_400_contract_spend_limit_reached",
                        "req_test")),
                eq(ModelUsage.live(EvaluationModel.HAIKU, null)));
    }

    // ── API call params (model, maxTokens, system prompt) ────────────────────

    @Test
    @DisplayName("Anthropic call uses model from ModelSelectionService and correct maxTokens")
    void anthropicCall_usesConfiguredModelAndMaxTokens() {
        when(modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS))
                .thenReturn(EvaluationModel.SONNET);
        Message response = mockResponse("Mid-level cloud canvas");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        glossService.generateGlosses(days, 1L);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        MessageCreateParams params = captor.getValue();
        assertThat(params.model().toString()).isEqualTo(EvaluationModel.SONNET.getModelId());
        assertThat(params.maxTokens()).isEqualTo(256);
    }

    @Test
    @DisplayName("Anthropic call includes system prompt about photography forecast")
    void anthropicCall_includesSystemPrompt() {
        stubModelSelection();
        Message response = mockResponse("Good colour potential");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        glossService.generateGlosses(days, 1L);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        String systemPrompt = captor.getValue().system().get()
                .asTextBlockParams().get(0).text();
        assertThat(systemPrompt).contains("photography forecast assistant");
        assertThat(systemPrompt).contains("7 words maximum");
        assertThat(systemPrompt).contains("clearAllLayers is true");
    }

    // ── Field-name leak guard ────────────────────────────────────────────────

    private BriefingRegion glossFor(String json) {
        stubModelSelection();
        Message response = mockResponse(json);
        when(anthropicApiClient.createMessage(argThat(
                params -> requestNamesRegion(params, "Northumberland"))))
                .thenReturn(response);
        List<BriefingDay> enriched = glossService.generateGlosses(
                List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);
        return enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
    }

    @Test
    @DisplayName("a leaked input key in the detail nulls the detail and keeps the headline")
    void leakedKeyInDetail_nullsDetailOnly() {
        BriefingRegion r = glossFor("{\"headline\": \"Clear skies limit colour\","
                + " \"detail\": \"With clearAllLayers conditions and 21% low cloud.\"}");
        assertThat(r.glossHeadline()).isEqualTo("Clear skies limit colour");
        assertThat(r.glossDetail()).isNull();
    }

    @Test
    @DisplayName("a leaked input key in the headline nulls only the headline")
    void leakedKeyInHeadline_nullsHeadlineOnly() {
        BriefingRegion r = glossFor("{\"headline\": \"buildingTrend limits colour\","
                + " \"detail\": \"Cloud is building through the evening.\"}");
        assertThat(r.glossHeadline()).isNull();
        assertThat(r.glossDetail()).isEqualTo("Cloud is building through the evening.");
    }

    @Test
    @DisplayName("clean text, including ordinary words like region and verdict, passes unchanged")
    void cleanText_passesUnchanged() {
        BriefingRegion r = glossFor("{\"headline\": \"High cirrus canvas\","
                + " \"detail\": \"The region verdict is good for this event.\"}");
        assertThat(r.glossHeadline()).isEqualTo("High cirrus canvas");
        assertThat(r.glossDetail()).isEqualTo("The region verdict is good for this event.");
    }

    @Test
    @DisplayName("a key embedded in a longer word does not trigger the guard")
    void keyInsideLongerWord_doesNotTrigger() {
        BriefingRegion r = glossFor("{\"headline\": \"High cirrus canvas\","
                + " \"detail\": \"Seen as xgoCount2 and lowCoverageish.\"}");
        assertThat(r.glossDetail()).isEqualTo("Seen as xgoCount2 and lowCoverageish.");
    }

    @Test
    @DisplayName("a leaked key in an unparseable response nulls the truncated headline")
    void leakedKeyInFallbackHeadline_isNulled() {
        BriefingRegion r = glossFor("clearAllLayers means no canvas");
        assertThat(r.glossHeadline()).isNull();
    }

    @Test
    @DisplayName("the system prompt forbids input field names in the prose")
    void systemPrompt_carriesFieldNameRule() {
        glossFor("{\"headline\": \"High cirrus\", \"detail\": \"Fine.\"}");
        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        String systemPrompt = captor.getValue().system().get()
                .asTextBlockParams().get(0).text();
        assertThat(systemPrompt).contains("FIELD NAMES:")
                .contains("Never write a key in the headline or detail");
    }

    @Test
    @DisplayName("the system prompt carries the TIDES rule and no tide-alignment example")
    void systemPrompt_carriesTidesRule() {
        glossFor("{\"headline\": \"High cirrus\", \"detail\": \"Fine.\"}");
        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        String systemPrompt = captor.getValue().system().get()
                .asTextBlockParams().get(0).text();
        assertThat(systemPrompt).contains("TIDES: you may mention a king or spring tide")
                .contains("Never say whether the tide suits, matches or aligns")
                .doesNotContain("No tide alignment");
    }

    // ── Hierarchy reassembly (immutable records) ─────────────────────────────

    @Test
    @DisplayName("Enriched region preserves all original fields alongside gloss")
    void reassembly_preservesOriginalFields() {
        stubModelSelection();
        Message response = mockResponse(
                "{\"headline\": \"High cloud canvas\", \"detail\": \"Detailed explanation.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        BriefingRegion original = region("Northumberland", Verdict.GO);
        List<BriefingDay> days = List.of(dayWith(original));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion enrichedRegion = enriched.getFirst().eventSummaries()
                .getFirst().regions().getFirst();
        assertThat(enrichedRegion.regionName()).isEqualTo("Northumberland");
        assertThat(enrichedRegion.verdict()).isEqualTo(Verdict.GO);
        assertThat(enrichedRegion.summary()).isEqualTo("Summary");
        assertThat(enrichedRegion.regionTemperatureCelsius()).isEqualTo(10.0);
        assertThat(enrichedRegion.regionApparentTemperatureCelsius()).isEqualTo(8.0);
        assertThat(enrichedRegion.regionWindSpeedMs()).isEqualTo(3.5);
        assertThat(enrichedRegion.regionWeatherCode()).isEqualTo(0);
        assertThat(enrichedRegion.slots()).hasSize(1);
        assertThat(enrichedRegion.glossHeadline()).isEqualTo("High cloud canvas");
        assertThat(enrichedRegion.glossDetail()).isEqualTo("Detailed explanation.");
    }

    @Test
    @DisplayName("Multiple days and events all enriched correctly")
    void multiDayMultiEvent_allEnriched() {
        stubModelSelection();
        Message response = mockResponse(
                "{\"headline\": \"Good colour potential\", \"detail\": \"Details.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        BriefingRegion goRegion1 = region("Northumberland", Verdict.GO);
        BriefingRegion goRegion2 = region("Lake District", Verdict.GO);
        BriefingEventSummary sunset = new BriefingEventSummary(
                TargetType.SUNSET, List.of(goRegion1), List.of());
        BriefingEventSummary sunrise = new BriefingEventSummary(
                TargetType.SUNRISE, List.of(goRegion2), List.of());
        BriefingDay day1 = new BriefingDay(LocalDate.of(2026, 4, 10), List.of(sunset));
        BriefingDay day2 = new BriefingDay(LocalDate.of(2026, 4, 11), List.of(sunrise));

        List<BriefingDay> enriched = glossService.generateGlosses(List.of(day1, day2), 1L);

        assertThat(enriched).hasSize(2);
        assertThat(enriched.get(0).eventSummaries().getFirst().regions().getFirst().glossHeadline())
                .isEqualTo("Good colour potential");
        assertThat(enriched.get(1).eventSummaries().getFirst().regions().getFirst().glossHeadline())
                .isEqualTo("Good colour potential");

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient, times(2)).createMessage(captor.capture());
        List<String> userMessages = captor.getAllValues().stream()
                .map(p -> p.messages().getFirst().content().asString())
                .toList();
        assertThat(userMessages).anySatisfy(msg ->
                assertThat(msg).contains("\"region\":\"Northumberland\""));
        assertThat(userMessages).anySatisfy(msg ->
                assertThat(msg).contains("\"region\":\"Lake District\""));
    }

    @Test
    @DisplayName("Day date and event target type preserved after enrichment")
    void reassembly_preservesDayAndEventMetadata() {
        stubModelSelection();
        Message response = mockResponse("High cirrus");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        assertThat(enriched.getFirst().date()).isEqualTo(LocalDate.of(2026, 4, 10));
        assertThat(enriched.getFirst().eventSummaries().getFirst().targetType())
                .isEqualTo(TargetType.SUNSET);
    }

    // ── User message construction ────────────────────────────────────────────

    @Test
    @DisplayName("buildUserMessage produces valid JSON with expected fields and values")
    void buildUserMessage_containsExpectedFieldsAndValues() {
        BriefingRegion goRegion = region("Northumberland", Verdict.GO);
        BriefingDay day = dayWith(goRegion);
        BriefingEventSummary es = day.eventSummaries().getFirst();
        BriefingGlossService.GlossWorkItem item =
                new BriefingGlossService.GlossWorkItem(0, 0, 0, day, es, goRegion);

        String json = glossService.buildUserMessage(item);

        assertThat(json).contains("\"region\":\"Northumberland\"");
        assertThat(json).contains("\"verdict\":\"UNRATED\"");
        assertThat(json).contains("\"event\":\"sunset\"");
        assertThat(json).contains("\"date\":\"2026-04-10\"");
        assertThat(json).contains("\"cloudLow\":15");
        assertThat(json).contains("\"cloudMid\":25");
        assertThat(json).contains("\"cloudHigh\":40");
        assertThat(json).contains("\"totalLocations\":1");
        assertThat(json).contains("\"goCount\":1");
        assertThat(json).contains("\"marginalCount\":0");
    }

    @Test
    @DisplayName("buildUserMessage for SUNRISE event type produces event:sunrise, not sunset")
    void buildUserMessage_sunriseEvent_producesEventSunrise() {
        BriefingRegion goRegion = region("Northumberland", Verdict.GO);
        BriefingEventSummary sunriseEs = new BriefingEventSummary(
                TargetType.SUNRISE, List.of(goRegion), List.of());
        BriefingDay day = new BriefingDay(LocalDate.of(2026, 4, 10), List.of(sunriseEs));
        BriefingGlossService.GlossWorkItem item =
                new BriefingGlossService.GlossWorkItem(0, 0, 0, day, sunriseEs, goRegion);

        String json = glossService.buildUserMessage(item);

        assertThat(json).contains("\"event\":\"sunrise\"");
        assertThat(json).doesNotContain("\"event\":\"sunset\"");
    }

    @Test
    @DisplayName("buildUserMessage for MARGINAL region includes correct verdict")
    void buildUserMessage_marginalVerdict() {
        BriefingRegion marginalRegion = region("Lake District", Verdict.MARGINAL);
        BriefingDay day = dayWith(marginalRegion);
        BriefingEventSummary es = day.eventSummaries().getFirst();
        BriefingGlossService.GlossWorkItem item =
                new BriefingGlossService.GlossWorkItem(0, 0, 0, day, es, marginalRegion);

        String json = glossService.buildUserMessage(item);

        assertThat(json).contains("\"region\":\"Lake District\"");
        assertThat(json).contains("\"verdict\":\"UNRATED\"");
        assertThat(json).contains("\"marginalCount\":1");
        assertThat(json).contains("\"goCount\":0");
    }

    @Test
    @DisplayName("buildUserMessage for MARGINAL-only region derives cloud median from MARGINAL slots, not 0")
    void buildUserMessage_marginalOnlyRegion_cloudValuesFromMarginalSlots() {
        // goSlots is empty → medianSource must fall back to nonStanddown (MARGINAL slots).
        // A mutation that inverts the isEmpty() check would use empty goSlots and produce 0s.
        BriefingSlot marginalSlot = new BriefingSlot(
                "Kielder", LocalDateTime.of(2026, 4, 10, 18, 30), Verdict.MARGINAL,
                new BriefingSlot.WeatherConditions(35, BigDecimal.ZERO, 12000, 75,
                        9.0, 7.0, 1, BigDecimal.valueOf(4.0), 50, 60),
                BriefingSlot.TideInfo.NONE, List.of());
        BriefingRegion region = new BriefingRegion(
                "Northumberland", Verdict.MARGINAL, "Summary", List.of(),
                List.of(marginalSlot), 9.0, 7.0, 4.0, 1, null, null);
        BriefingDay day = dayWith(region);
        BriefingEventSummary es = day.eventSummaries().getFirst();
        BriefingGlossService.GlossWorkItem item =
                new BriefingGlossService.GlossWorkItem(0, 0, 0, day, es, region);

        String json = glossService.buildUserMessage(item);

        assertThat(json).contains("\"cloudLow\":35");
        assertThat(json).contains("\"cloudMid\":50");
        assertThat(json).contains("\"cloudHigh\":60");
    }

    @Test
    @DisplayName("buildUserMessage with coastal GO slot produces non-zero tide counts")
    void buildUserMessage_coastalSlot_nonZeroTideCounts() {
        BriefingSlot coastalSlot = new BriefingSlot(
                "Bamburgh", LocalDateTime.of(2026, 4, 10, 18, 30), Verdict.GO,
                new BriefingSlot.WeatherConditions(15, BigDecimal.ZERO, 20000, 65,
                        10.0, 8.0, 0, BigDecimal.valueOf(3.5), 25, 40),
                new BriefingSlot.TideInfo("HIGH", true, null,
                        new BigDecimal("4.5"), true, false, null, null, null),
                List.of());
        BriefingRegion region = new BriefingRegion(
                "Northumberland", Verdict.GO, "Summary", List.of(),
                List.of(coastalSlot), 10.0, 8.0, 3.5, 0, null, null);
        BriefingDay day = dayWith(region);
        BriefingEventSummary es = day.eventSummaries().getFirst();
        BriefingGlossService.GlossWorkItem item =
                new BriefingGlossService.GlossWorkItem(0, 0, 0, day, es, region);

        String json = glossService.buildUserMessage(item);

        assertThat(json).doesNotContain("tideAlignedCount");
        assertThat(json).contains("\"coastalLocationCount\":1");
        assertThat(json).contains("\"hasKingTide\":true");
    }

    // ── clearAllLayers flag ─────────────────────────────────────────────────

    @Test
    @DisplayName("buildUserMessage sets clearAllLayers:true when the slot's layers are all clear")
    void buildUserMessage_clearAllLayers_trueWhenLayersClear() {
        BriefingRegion clearRegion = clearLayersRegion("Northumberland", Verdict.MARGINAL);
        BriefingDay day = dayWith(clearRegion);
        BriefingEventSummary es = day.eventSummaries().getFirst();
        BriefingGlossService.GlossWorkItem item =
                new BriefingGlossService.GlossWorkItem(0, 0, 0, day, es, clearRegion);

        String json = glossService.buildUserMessage(item);

        assertThat(json).contains("\"clearAllLayers\":true");
    }

    @Test
    @DisplayName("buildUserMessage sets clearAllLayers:false when the layers are not clear")
    void buildUserMessage_clearAllLayers_falseWhenLayersNotClear() {
        BriefingRegion goRegion = region("Northumberland", Verdict.GO);
        BriefingDay day = dayWith(goRegion);
        BriefingEventSummary es = day.eventSummaries().getFirst();
        BriefingGlossService.GlossWorkItem item =
                new BriefingGlossService.GlossWorkItem(0, 0, 0, day, es, goRegion);

        String json = glossService.buildUserMessage(item);

        assertThat(json).contains("\"clearAllLayers\":false");
    }

    @Test
    @DisplayName("Clear-all-layers region sends clearAllLayers:true in user message to Claude")
    void clearAllLayersRegion_userMessageSentToClaude() {
        stubModelSelection();
        Message response = mockResponse("Clear sky — no canvas");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        BriefingRegion clearRegion = clearLayersRegion("Northumberland", Verdict.MARGINAL);
        List<BriefingDay> days = List.of(dayWith(clearRegion));
        glossService.generateGlosses(days, 1L);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        String userMessage = captor.getValue().messages().getFirst()
                .content().asString();
        assertThat(userMessage).contains("\"clearAllLayers\":true");
        assertThat(userMessage).contains("\"verdict\":\"UNRATED\"");
    }

    @Test
    @DisplayName("System prompt uses sunrise/sunset wording — never says 'solar event'")
    void systemPrompt_usesSunriseSunsetNotSolarEvent() {
        stubModelSelection();
        Message response = mockResponse("Good colour");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        glossService.generateGlosses(List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        String systemPrompt = captor.getValue().system().get()
                .asTextBlockParams().get(0).text();
        assertThat(systemPrompt).contains("sunrise or sunset");
        assertThat(systemPrompt).contains("never use \"solar event\"");
        assertThat(systemPrompt).doesNotContain("at a solar event");
    }

    @Test
    @DisplayName("System prompt contains clearAllLayers cautionary rule")
    void systemPrompt_containsClearAllLayersCautionaryRule() {
        stubModelSelection();
        Message response = mockResponse("Canvas potential");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        glossService.generateGlosses(days, 1L);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        String systemPrompt = captor.getValue().system().get()
                .asTextBlockParams().get(0).text();
        assertThat(systemPrompt).contains("clearAllLayers is true");
        assertThat(systemPrompt).contains("MUST be cautionary");
        assertThat(systemPrompt).contains("no cloud canvas");
    }

    @Test
    @DisplayName("buildUserMessage sets buildingTrend:true when slot has 'Cloud building' flag")
    void buildUserMessage_buildingTrend_trueWhenFlagPresent() {
        BriefingRegion buildingRegion = regionWithFlags("Lake District", Verdict.GO,
                List.of("Cloud building"));
        BriefingDay day = dayWith(buildingRegion);
        BriefingEventSummary es = day.eventSummaries().getFirst();
        BriefingGlossService.GlossWorkItem item =
                new BriefingGlossService.GlossWorkItem(0, 0, 0, day, es, buildingRegion);

        String json = glossService.buildUserMessage(item);

        assertThat(json).contains("\"buildingTrend\":true");
    }

    @Test
    @DisplayName("System prompt instructs Claude to return JSON with headline and detail fields")
    void systemPrompt_requestsJsonFormat() {
        stubModelSelection();
        Message response = mockResponse(
                "{\"headline\": \"Test\", \"detail\": \"Test detail.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        glossService.generateGlosses(days, 1L);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        String systemPrompt = captor.getValue().system().get()
                .asTextBlockParams().get(0).text();
        assertThat(systemPrompt).contains("\"headline\"");
        assertThat(systemPrompt).contains("\"detail\"");
        assertThat(systemPrompt).containsIgnoringCase("JSON");
    }

    @Test
    @DisplayName("⚠️ Both regions' glossDetail survive reassembly at the right position — GO and "
            + "TIDE_MISMATCH alike, since the tide gate lift")
    void mixedVerdicts_glossDetailSurvivesReassembly() {
        // Before the tide gate lift (2026-09-18, docs/engineering/tide-window-plan.md §6 Q1) this
        // test's own title said the tide-mismatched region's glossDetail "stays null" — it had no
        // eligible slot to gloss. It is eligible now, so this instead proves reassembly keeps each
        // region's own gloss at its own position rather than the two being swapped or merged.
        //
        // ⚠️ Matched by region name, not `.thenReturn` order — regions gloss in PARALLEL over
        // virtual threads (`ParallelGlossExecutor`), so invocation order is not guaranteed
        // (found failing intermittently in review, the same lesson `mixedVerdicts_bothRegionsGlossed`
        // above records).
        stubModelSelection();
        Message goResponse = mockResponse(
                "{\"headline\": \"Clear horizon\","
                        + " \"detail\": \"Low cloud minimal, mid clear.\"}");
        Message tideResponse = mockResponse(
                "{\"headline\": \"Wrong water for the light\","
                        + " \"detail\": \"Tide sits at odds with every location's preference.\"}");
        when(anthropicApiClient.createMessage(argThat(
                params -> requestNamesRegion(params, "Northumberland"))))
                .thenReturn(goResponse);
        when(anthropicApiClient.createMessage(argThat(
                params -> requestNamesRegion(params, "Lake District"))))
                .thenReturn(tideResponse);

        BriefingRegion goRegion = region("Northumberland", Verdict.GO);
        BriefingRegion tideMismatchRegion = singleSlotRegion("Lake District", Verdict.STANDDOWN);
        List<BriefingDay> days = List.of(dayWith(goRegion, tideMismatchRegion));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        List<BriefingRegion> regions = enriched.getFirst().eventSummaries()
                .getFirst().regions();
        assertThat(regions.get(0).glossDetail()).isEqualTo("Low cloud minimal, mid clear.");
        assertThat(regions.get(1).glossDetail())
                .isEqualTo("Tide sits at odds with every location's preference.");
    }

    // ── JSON parsing and fallback ──────────────────────────────────────────

    @Test
    @DisplayName("Valid JSON response parses headline and detail")
    void validJson_parsesHeadlineAndDetail() {
        stubModelSelection();
        Message response = mockResponse(
                "{\"headline\": \"Cirrus canvas — good colour\","
                        + " \"detail\": \"High cloud at 40% provides canvas. "
                        + "Low cloud minimal. Tide aligned at 2 spots.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("Cirrus canvas — good colour");
        assertThat(r.glossDetail()).startsWith("High cloud at 40%");
    }

    @Test
    @DisplayName("Invalid JSON falls back to truncated headline, null detail")
    void invalidJson_fallsBackToTruncatedHeadline() {
        stubModelSelection();
        Message response = mockResponse(
                "High cirrus canvas providing excellent colour potential today");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("High cirrus canvas providing excellent colour potential");
        assertThat(r.glossDetail()).isNull();
    }

    @Test
    @DisplayName("Headline exceeding 7 words is truncated")
    void longHeadline_truncatedToSevenWords() {
        stubModelSelection();
        Message response = mockResponse(
                "{\"headline\": \"One two three four five six seven eight nine\","
                        + " \"detail\": \"Detail text.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("One two three four five six seven");
        assertThat(r.glossDetail()).isEqualTo("Detail text.");
    }

    @Test
    @DisplayName("```json ... ``` code fence wrapper is stripped before parsing")
    void jsonCodeFence_strippedAndParsedCorrectly() {
        stubModelSelection();
        Message response = mockResponse(
                "```json\n{\"headline\": \"Cirrus canvas — colour potential\","
                        + " \"detail\": \"High cloud at 35%.\"\n}```");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("Cirrus canvas — colour potential");
        assertThat(r.glossDetail()).isEqualTo("High cloud at 35%.");
    }

    @Test
    @DisplayName("Plain ``` fence wrapper (no language tag) is stripped before parsing")
    void plainCodeFence_strippedAndParsedCorrectly() {
        stubModelSelection();
        Message response = mockResponse(
                "```\n{\"headline\": \"Low cloud clearing by sunset\","
                        + " \"detail\": \"Breaks expected by 19:00.\"\n}```");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("Low cloud clearing by sunset");
        assertThat(r.glossDetail()).isEqualTo("Breaks expected by 19:00.");
    }

    @Test
    @DisplayName("JSON with only 'detail' field — headline is null, detail is populated")
    void json_missingHeadlineField_headlineNullDetailPresent() {
        stubModelSelection();
        Message response = mockResponse("{\"detail\": \"High cloud at 40% provides canvas.\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isNull();
        assertThat(r.glossDetail()).isEqualTo("High cloud at 40% provides canvas.");
    }

    @Test
    @DisplayName("JSON with only 'headline' field — headline populated, detail is null")
    void json_missingDetailField_detailNullHeadlinePresent() {
        stubModelSelection();
        Message response = mockResponse("{\"headline\": \"High cirrus canvas\"}");
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(response);

        List<BriefingDay> days = List.of(dayWith(region("Northumberland", Verdict.GO)));
        List<BriefingDay> enriched = glossService.generateGlosses(days, 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("High cirrus canvas");
        assertThat(r.glossDetail()).isNull();
    }

    // ── truncateToWords ─────────────────────────────────────────────────────

    @Nested
    @DisplayName("truncateToWords")
    class TruncateToWordsTests {

        @Test
        @DisplayName("Truncates to maxWords when input exceeds limit")
        void truncates_whenExceedsLimit() {
            assertThat(BriefingGlossService.truncateToWords("one two three", 2))
                    .isEqualTo("one two");
        }

        @Test
        @DisplayName("Returns original when within limit")
        void returnsOriginal_whenWithinLimit() {
            assertThat(BriefingGlossService.truncateToWords("short", 5))
                    .isEqualTo("short");
        }

        @Test
        @DisplayName("Returns null for null input")
        void returnsNull_forNull() {
            assertThat(BriefingGlossService.truncateToWords(null, 5)).isNull();
        }

        @Test
        @DisplayName("Returns original for blank input")
        void returnsBlank_forBlank() {
            assertThat(BriefingGlossService.truncateToWords("  ", 5)).isEqualTo("  ");
        }

        @Test
        @DisplayName("Returns original for empty string")
        void returnsEmpty_forEmpty() {
            assertThat(BriefingGlossService.truncateToWords("", 5)).isEqualTo("");
        }

        @Test
        @DisplayName("Exactly maxWords returns original stripped")
        void exactlyMaxWords_returnsOriginal() {
            assertThat(BriefingGlossService.truncateToWords("one two three", 3))
                    .isEqualTo("one two three");
        }

        @Test
        @DisplayName("Single word with limit 1 returns that word")
        void singleWord_limitOne() {
            assertThat(BriefingGlossService.truncateToWords("hello", 1))
                    .isEqualTo("hello");
        }

        @Test
        @DisplayName("Multiple spaces between words handled correctly")
        void multipleSpaces_handled() {
            assertThat(BriefingGlossService.truncateToWords("one  two  three  four", 2))
                    .isEqualTo("one two");
        }

        @Test
        @DisplayName("Leading/trailing whitespace stripped before counting")
        void leadingTrailingWhitespace_stripped() {
            assertThat(BriefingGlossService.truncateToWords("  one two three  ", 2))
                    .isEqualTo("one two");
        }
    }

    // ── Utility ──────────────────────────────────────────────────────────────

    @Test
    @DisplayName("median returns middle value of sorted array")
    void median_basicCases() {
        assertThat(BriefingGlossService.median(new int[]{1, 2, 3})).isEqualTo(2);
        assertThat(BriefingGlossService.median(new int[]{10, 20})).isEqualTo(20);
        assertThat(BriefingGlossService.median(new int[]{})).isEqualTo(0);
        assertThat(BriefingGlossService.median(new int[]{42})).isEqualTo(42);
    }

    // ── Claude score enrichment ────────────────────────────────────────────

    @Nested
    @DisplayName("Claude score enrichment in user message")
    class ClaudeScoreEnrichmentTests {

        /**
         * A region whose slots carry the given ratings, in order. A {@code null} entry is an
         * unrated slot — how a triaged, superseded or not-yet-evaluated location looks once
         * {@code BriefingService} has enriched the hierarchy, which it does before asking for a
         * gloss.
         *
         * <p>These used to be stubbed on the evaluation cache instead. The stats now come from the
         * slots the gloss is written about, so the fixture has to put them where the production
         * code reads them.
         */
        private BriefingRegion regionRated(String name, Integer... ratings) {
            List<BriefingSlot> slots = new java.util.ArrayList<>();
            for (int i = 0; i < ratings.length; i++) {
                BriefingSlot slot = new BriefingSlot(
                        "Loc" + i, LocalDateTime.of(2026, 4, 10, 18, 30), Verdict.GO,
                        new BriefingSlot.WeatherConditions(15, BigDecimal.ZERO, 20000, 65,
                                10.0, 8.0, 0, BigDecimal.valueOf(3.5), 25, 40),
                        BriefingSlot.TideInfo.NONE, List.of());
                slots.add(ratings[i] == null ? slot
                        : slot.withClaudeScores(ratings[i], 80, 70, "Good light"));
            }
            return new BriefingRegion(name, Verdict.GO, "Summary", List.of(), slots,
                    10.0, 8.0, 3.5, 0, null, null).withSampleSufficient(true);
        }

        /** The same region, with a rated CANOPY slot appended — a wood briefed at dawn. */
        private BriefingRegion withRatedWood(BriefingRegion region, int rating) {
            List<BriefingSlot> slots = new java.util.ArrayList<>(region.slots());
            slots.add(BriefingSlot.canopySlot("Bluebell Wood",
                            LocalDateTime.of(2026, 4, 10, 18, 30), Verdict.GO,
                            new BriefingSlot.WeatherConditions(15, BigDecimal.ZERO, 20000, 65,
                                    10.0, 8.0, 0, BigDecimal.valueOf(3.5), 25, 40),
                            List.of())
                    .withClaudeScores(rating, 80, 70, "Carpet in full colour"));
            return new BriefingRegion(region.regionName(), region.verdict(), region.summary(),
                    region.tideHighlights(), slots, region.regionTemperatureCelsius(),
                    region.regionApparentTemperatureCelsius(), region.regionWindSpeedMs(),
                    region.regionWeatherCode(), region.glossHeadline(), region.glossDetail())
                    .withSampleSufficient(true);
        }

        @Test
        @DisplayName("The average the prose reasons from is the sky's; the counts still count the wood")
        void aRatedWoodCountsForCoverageButNotForTheAverage() {
            // The prompt's own calibration cuts at 3.5 and 2.5 — the SAME two numbers
            // resolveRegionDisplayVerdict bands the cell on. So an average that counts a wood puts
            // Claude's prose a band away from the cell printed beneath it: here the sky averages
            // 2.0 (cautious) while sky-plus-wood averages 3.0 (neither).
            //
            // The counts are a different question and must not follow: the wood WAS evaluated, by
            // the woodland prompt, and claudeCoverageRatio is measured against the whole slot list.
            String json = userMessageFor(withRatedWood(regionRated("Northumberland", 2, 2), 5));

            assertThat(json).contains("\"claudeAverageRating\":2.0");
            assertThat(json).contains("\"claudeRatedCount\":3");
            assertThat(json).contains("\"claudeCoverageRatio\":1.0");
        }

        @Test
        @DisplayName("A region whose only rated slot is a wood publishes no average at all")
        void anAverageIsOmittedWhenNothingThatVotesIsRated() {
            // With no voting average the ratings cannot have set the verdict, so the screen's counts
            // are sent and no rating field is.
            String json = userMessageFor(withRatedWood(regionRated("Northumberland", (Integer) null), 5));

            assertThat(json).doesNotContain("claude").doesNotContain("lowCoverage");
            assertThat(json).contains("\"goCount\":2");
        }

        private String userMessageFor(BriefingRegion region) {
            BriefingDay day = dayWith(region);
            BriefingEventSummary es = day.eventSummaries().getFirst();
            return glossService.buildUserMessage(
                    new BriefingGlossService.GlossWorkItem(0, 0, 0, day, es, region));
        }

        @Test
        @DisplayName("Slot ratings add claudeRatedCount and distribution to user message")
        void slotRatingsAddedToUserMessage() {
            String json = userMessageFor(regionRated("Northumberland", 4));

            assertThat(json).contains("\"claudeRatedCount\":1");
            assertThat(json).contains("\"claudeHighRatedCount\":1");
            assertThat(json).contains("\"claudeMediumRatedCount\":0");
            assertThat(json).contains("\"claudeAverageRating\":4.0");
        }

        @Test
        @DisplayName("The numbers describe the slots the paragraph sits above, not a second source")
        void statsDescribeTheRegionsOwnSlots() {
            // The defect this fix exists for: the stats were read from the raw evaluation cache,
            // ungated and with no forecast_evaluation fallback, while the list rendered beneath the
            // paragraph resolves through the gated merge. Observed in production as "across all 55
            // locations averages 3.6 stars, with 40 rated highly" above a list averaging ~3.1.
            // Here the slots say 2, 2, 4 — mean 2.7, one rated highly — and a stale cache claiming
            // otherwise has nowhere to enter, because nothing but the slots is consulted.
            String json = userMessageFor(regionRated("Northumberland", 2, 2, 4));

            assertThat(json).contains("\"claudeRatedCount\":3");
            assertThat(json).contains("\"claudeHighRatedCount\":1");
            assertThat(json).contains("\"claudeAverageRating\":2.7");
            // Coverage can no longer exceed 1.0. It could before: the count came from a cache that
            // may hold locations absent from this region's roster, over a slot-count denominator.
            assertThat(json).contains("\"claudeCoverageRatio\":1.0");
        }

        @Test
        @DisplayName("Low coverage: few scored of many locations emits lowCoverage:true + ratio")
        void lowCoverage_emittedWhenFewScoredOfManyLocations() {
            // 10-location roster, only 1 scored → coverage 0.1, below the 0.5 threshold
            String json = userMessageFor(regionRated("Northumberland",
                    4, null, null, null, null, null, null, null, null, null));

            assertThat(json).contains("\"totalLocations\":10");
            assertThat(json).contains("\"claudeRatedCount\":1");
            assertThat(json).contains("\"claudeCoverageRatio\":0.1");
            assertThat(json).contains("\"lowCoverage\":true");
        }

        @Test
        @DisplayName("High coverage: most locations scored emits lowCoverage:false")
        void highCoverage_emittedWhenMostScored() {
            // 3-location roster, all 3 scored → coverage 1.0, above the 0.5 threshold
            String json = userMessageFor(regionRated("Northumberland", 4, 5, 4));

            assertThat(json).contains("\"claudeRatedCount\":3");
            assertThat(json).contains("\"claudeCoverageRatio\":1.0");
            assertThat(json).contains("\"lowCoverage\":false");
        }

        @Test
        @DisplayName("No rated slots — claude fields omitted from user message")
        void noRatedSlots_fieldsOmitted() {
            String json = userMessageFor(regionRated("Northumberland", (Integer) null));

            assertThat(json).doesNotContain("claudeRatedCount");
            assertThat(json).doesNotContain("claudeHighRatedCount");
        }

        @Test
        @DisplayName("Unrated slots (triaged or superseded) excluded from distribution")
        void unratedSlots_excludedFromDistribution() {
            String json = userMessageFor(regionRated("Northumberland", 5, null));

            assertThat(json).contains("\"claudeRatedCount\":1");
            assertThat(json).contains("\"claudeAverageRating\":5.0");
        }

        @Test
        @DisplayName("Low-rated entries count in rated but not high or medium")
        void lowRatedEntries_countInRatedNotHighOrMedium() {
            String json = userMessageFor(regionRated("Northumberland", 2, 1));

            assertThat(json).contains("\"claudeRatedCount\":2");
            assertThat(json).contains("\"claudeHighRatedCount\":0");
            assertThat(json).contains("\"claudeMediumRatedCount\":0");
            assertThat(json).contains("\"claudeAverageRating\":1.5");
        }

        @Test
        @DisplayName("Medium boundary: exactly 3 stars counted, 2 and 4 are not")
        void mediumBoundary_exactlyThreeStars() {
            String json = userMessageFor(regionRated("Northumberland", 2, 3, 4));

            assertThat(json).contains("\"claudeRatedCount\":3");
            assertThat(json).contains("\"claudeHighRatedCount\":1");
            assertThat(json).contains("\"claudeMediumRatedCount\":1");
            assertThat(json).contains("\"claudeAverageRating\":3.0");
        }

        @Test
        @DisplayName("Average rating rounds to one decimal place")
        void averageRatingRoundsToOneDecimal() {
            // Ratings: 2, 3, 5 → avg 3.333... → rounds to 3.3
            String json = userMessageFor(regionRated("Northumberland", 2, 3, 5));

            assertThat(json).contains("\"claudeAverageRating\":3.3");
        }

        @Test
        @DisplayName("An entirely unrated region returns no claude fields in user message")
        void allUnratedRegion_noClaudeFields() {
            String json = userMessageFor(regionRated("Northumberland", null, null));

            assertThat(json).doesNotContain("claudeRatedCount");
        }

        @Test
        @DisplayName("System prompt mentions PHOTOCAST SCORES guidance")
        void systemPromptContainsClaudeScoreGuidance() {
            stubModelSelection();
            Message response = mockResponse(
                    "{\"headline\": \"Good colour\", \"detail\": \"Nice.\"}");
            when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                    .thenReturn(response);

            List<BriefingDay> days = List.of(
                    dayWith(region("Northumberland", Verdict.GO)));
            glossService.generateGlosses(days, 1L);

            ArgumentCaptor<MessageCreateParams> captor =
                    ArgumentCaptor.forClass(MessageCreateParams.class);
            verify(anthropicApiClient).createMessage(captor.capture());
            String systemPrompt = captor.getValue().system().get()
                    .asTextBlockParams().get(0).text();

            assertThat(systemPrompt).contains("PHOTOCAST SCORES");
            assertThat(systemPrompt).contains("claudeRatedCount");
            assertThat(systemPrompt).contains("claudeAverageRating");
        }
    }

    // ── The verdict readers see ────────────────────────────────────────────

    @Nested
    @DisplayName("The gloss input and prompt follow the shown verdict")
    class ShownVerdictTests {

        private static final LocalDate DATE = LocalDate.of(2026, 4, 10);
        private static final LocalDateTime AT = LocalDateTime.of(2026, 4, 10, 18, 30);

        private BriefingSlot slot(String name, Verdict verdict, Integer rating, int high) {
            BriefingSlot s = new BriefingSlot(name, AT, verdict,
                    new BriefingSlot.WeatherConditions(2, BigDecimal.ZERO, 20000, 65,
                            10.0, 8.0, 0, BigDecimal.valueOf(3.5), 0, high),
                    BriefingSlot.TideInfo.NONE, List.of());
            return rating == null ? s : s.withClaudeScores(rating, 80, 70, "Light");
        }

        private List<BriefingSlot> slots(Verdict verdict, int high, Integer... ratings) {
            List<BriefingSlot> result = new java.util.ArrayList<>();
            for (int i = 0; i < ratings.length; i++) {
                result.add(slot("Loc" + i, verdict, ratings[i], high));
            }
            return result;
        }

        private BriefingRegion region(Verdict screen, DisplayVerdict shown, List<BriefingSlot> slots) {
            return new BriefingRegion("Lake District", screen, "Summary", List.of(), slots,
                    10.0, 8.0, 3.5, 0, null, null, shown, slots.size(), null);
        }

        private JsonNode message(BriefingRegion region) throws Exception {
            BriefingDay day = dayWith(region);
            BriefingEventSummary es = day.eventSummaries().getFirst();
            return new ObjectMapper().readTree(glossService.buildUserMessage(
                    new BriefingGlossService.GlossWorkItem(0, 0, 0, day, es, region)));
        }

        private void assertRatingsSent(JsonNode n, String verdict, double average) {
            assertThat(n.get("verdict").asText()).isEqualTo(verdict);
            assertThat(n.has("goCount")).isFalse();
            assertThat(n.has("marginalCount")).isFalse();
            assertThat(n.get("totalLocations").asInt()).isEqualTo(4);
            assertThat(n.get("claudeRatedCount").asInt()).isEqualTo(4);
            assertThat(n.get("claudeAverageRating").asDouble()).isEqualTo(average);
            assertThat(n.get("claudeCoverageRatio").asDouble()).isEqualTo(1.0);
            assertThat(n.get("lowCoverage").asBoolean()).isFalse();
        }

        private void assertCountsSent(JsonNode n, int go, int marginal) {
            assertThat(n.get("goCount").asInt()).isEqualTo(go);
            assertThat(n.get("marginalCount").asInt()).isEqualTo(marginal);
            assertThat(n.fieldNames()).toIterable()
                    .noneMatch(name -> name.startsWith("claude") || name.equals("lowCoverage"));
        }

        @Test
        @DisplayName("STANDDOWN screen, sufficient sample rated well: sends WORTH_IT and the ratings")
        void standdownScreenRatedWell() throws Exception {
            JsonNode n = message(region(Verdict.STANDDOWN, DisplayVerdict.WORTH_IT,
                    slots(Verdict.STANDDOWN, 60, 4, 4, 4, 3)).withSampleSufficient(true));

            assertRatingsSent(n, "WORTH_IT", 3.8);
        }

        @Test
        @DisplayName("GO screen with poor ratings: sends STAND_DOWN")
        void goScreenRatedPoorly() throws Exception {
            JsonNode n = message(region(Verdict.GO, DisplayVerdict.STAND_DOWN,
                    slots(Verdict.GO, 60, 2, 2, 2, 2)).withSampleSufficient(true));

            assertRatingsSent(n, "STAND_DOWN", 2.0);
        }

        @Test
        @DisplayName("A middling average sends MAYBE")
        void middlingRatings() throws Exception {
            JsonNode n = message(region(Verdict.GO, DisplayVerdict.MAYBE,
                    slots(Verdict.GO, 60, 3, 3, 3, 3)).withSampleSufficient(true));

            assertRatingsSent(n, "MAYBE", 3.0);
        }

        @Test
        @DisplayName("A forced sample sets the verdict without a sufficient one")
        void forcedSample() throws Exception {
            JsonNode n = message(region(Verdict.STANDDOWN, DisplayVerdict.WORTH_IT,
                    slots(Verdict.STANDDOWN, 60, 4, 4, 4, 4))
                    .withSampleSufficient(false).withForcedSample(true));

            assertRatingsSent(n, "WORTH_IT", 4.0);
        }

        @Test
        @DisplayName("Insufficient sample on a STANDDOWN screen: counts stay, ratings are left out")
        void insufficientSampleStanddown() throws Exception {
            JsonNode n = message(region(Verdict.STANDDOWN, DisplayVerdict.STAND_DOWN,
                    slots(Verdict.STANDDOWN, 60, 5, null, null, null))
                    .withSampleSufficient(false).withForcedSample(false));

            assertThat(n.get("verdict").asText()).isEqualTo("STAND_DOWN");
            assertThat(n.get("totalLocations").asInt()).isEqualTo(4);
            assertCountsSent(n, 0, 0);
        }

        @Test
        @DisplayName("Insufficient sample on a GO screen: counts stay, ratings are left out")
        void insufficientSampleGo() throws Exception {
            List<BriefingSlot> slots = List.of(slot("A", Verdict.GO, 5, 60), slot("B", Verdict.GO, null, 60),
                    slot("C", Verdict.MARGINAL, null, 60));

            JsonNode n = message(region(Verdict.GO, DisplayVerdict.UNRATED, slots)
                    .withSampleSufficient(false));

            assertThat(n.get("verdict").asText()).isEqualTo("UNRATED");
            assertCountsSent(n, 2, 1);
        }

        @Test
        @DisplayName("Nothing rated: counts stay, even on a region flagged sufficient")
        void nothingRated() throws Exception {
            JsonNode n = message(region(Verdict.GO, DisplayVerdict.UNRATED,
                    slots(Verdict.GO, 60, null, null)).withSampleSufficient(true));

            assertThat(n.get("verdict").asText()).isEqualTo("UNRATED");
            assertCountsSent(n, 2, 0);
        }

        @Test
        @DisplayName("A woodland-only rating is no voting average")
        void woodlandOnlyRating() throws Exception {
            BriefingSlot wood = BriefingSlot.canopySlot("Wood", AT, Verdict.GO,
                    new BriefingSlot.WeatherConditions(90, BigDecimal.ZERO, 20000, 65,
                            10.0, 8.0, 0, BigDecimal.valueOf(3.5), 0, 0), List.of())
                    .withClaudeScores(5, 80, 70, "Carpet");

            JsonNode n = message(region(Verdict.GO, DisplayVerdict.UNRATED,
                    List.of(slot("A", Verdict.GO, null, 60), wood)).withSampleSufficient(true));

            assertCountsSent(n, 2, 0);
        }

        @Test
        @DisplayName("A null display verdict falls back to the weather screen's resolution")
        void nullDisplayVerdict() throws Exception {
            assertThat(message(region(Verdict.STANDDOWN, null, slots(Verdict.STANDDOWN, 60, (Integer) null)))
                    .get("verdict").asText()).isEqualTo("STAND_DOWN");
            assertThat(message(region(Verdict.GO, null, slots(Verdict.GO, 60, (Integer) null)))
                    .get("verdict").asText()).isEqualTo("UNRATED");
        }

        @ParameterizedTest
        @CsvSource({"WORTH_IT,false", "MAYBE,true", "STAND_DOWN,true"})
        @DisplayName("Clear skies with low coverage: clearAllLayers is withdrawn only for WORTH_IT")
        void clearSkiesByShownVerdict(DisplayVerdict shown, boolean expected) throws Exception {
            JsonNode n = message(region(Verdict.GO, shown, slots(Verdict.GO, 0, 4, null, null, null))
                    .withForcedSample(true));

            assertThat(n.get("lowCoverage").asBoolean()).isTrue();
            assertThat(n.get("clearAllLayers").asBoolean()).isEqualTo(expected);
        }

        @Test
        @DisplayName("Through the real rollup: a stood-down screen rated well is described as WORTH_IT")
        void throughTheRealRollup() throws Exception {
            BriefingRegion screened = region(Verdict.STANDDOWN, DisplayVerdict.STAND_DOWN,
                    slots(Verdict.STANDDOWN, 60, null, null, null, null, null));
            Map<String, BriefingEvaluationResult> scores = new java.util.HashMap<>();
            for (int i = 0; i < 5; i++) {
                scores.put("Loc" + i, new BriefingEvaluationResult("Loc" + i, 4, 70, 70, "Good"));
            }
            BriefingRegionEvaluationRollup rollup = new BriefingRegionEvaluationRollup(
                    Clock.fixed(Instant.parse("2026-04-09T12:00:00Z"), ZoneOffset.UTC));

            BriefingRegion enriched = rollup.enrich(List.of(dayWith(screened)),
                            (name, date, target) -> DATE.equals(date) ? scores : Map.of(),
                            (name, date, target) -> Set.of())
                    .getFirst().eventSummaries().getFirst().regions().getFirst();

            JsonNode n = message(enriched);
            assertThat(n.get("verdict").asText()).isEqualTo("WORTH_IT");
            assertThat(n.has("goCount")).isFalse();
            assertThat(n.has("marginalCount")).isFalse();
            assertThat(n.get("claudeRatedCount").asInt()).isEqualTo(5);
            assertThat(n.get("claudeAverageRating").asDouble()).isEqualTo(4.0);
        }

        @ParameterizedTest
        @ValueSource(strings = {"WORTH_IT", "STAND_DOWN", "UNRATED", "AWAITING", "MAYBE"})
        @DisplayName("A verdict code in the detail drops only the detail")
        void verdictCodeInDetail(String code) {
            BriefingRegion r = glossFor("{\"headline\": \"High cirrus canvas\","
                    + " \"detail\": \"Rated " + code + " at sunset.\"}");

            assertThat(r.glossHeadline()).isEqualTo("High cirrus canvas");
            assertThat(r.glossDetail()).isNull();
        }

        @ParameterizedTest
        @ValueSource(strings = {"WORTH_IT", "STAND_DOWN", "UNRATED", "AWAITING", "MAYBE"})
        @DisplayName("A verdict code in the headline drops only the headline")
        void verdictCodeInHeadline(String code) {
            BriefingRegion r = glossFor("{\"headline\": \"" + code + " at sunset\","
                    + " \"detail\": \"High cloud canvas.\"}");

            assertThat(r.glossHeadline()).isNull();
            assertThat(r.glossDetail()).isEqualTo("High cloud canvas.");
        }

        @Test
        @DisplayName("Lower-case and sentence-case verdict words survive")
        void ordinaryWordsSurvive() {
            BriefingRegion r = glossFor("{\"headline\": \"Maybe worth it at sunset\","
                    + " \"detail\": \"Awaiting unrated spots, maybe no need to stand down.\"}");

            assertThat(r.glossHeadline()).isEqualTo("Maybe worth it at sunset");
            assertThat(r.glossDetail()).isEqualTo("Awaiting unrated spots, maybe no need to stand down.");
        }

        @Test
        @DisplayName("The prompt carries the verdict and day-word rules, not the old STANDDOWN rule")
        void promptCarriesVerdictRules() {
            assertThat(BriefingGlossService.systemPrompt())
                    .contains("VERDICT: the input's \"verdict\" is the one readers see beside your text")
                    .contains("This overrides every other rule here. Never write the verdict code itself.")
                    .contains("- WORTH_IT: the full analysis rates this event well.")
                    .contains("Never call it poor, blocked, hidden or unlikely.")
                    .contains("Mid or high cloud with little low cloud toward the sun is a canvas, not a barrier.")
                    .contains("never claim a clear horizon or light path the figures do not show")
                    .contains("the headline and detail speak of the rated spots, not the region.")
                    .contains("- MAYBE: a mixed prospect.")
                    .contains("- STAND_DOWN: poor prospects.")
                    .contains("\"Thick low cloud blocks the light\"")
                    .contains("- UNRATED or AWAITING: not judged yet. Describe the cloud plainly")
                    .contains("say only that there is little cloud to catch colour.")
                    .contains("When absent, describe the cloud and tide data and follow the VERDICT rule.")
                    .contains("DAY WORDS: never write \"tonight\", \"this evening\", \"this morning\", "
                            + "\"today\" or \"tomorrow\".")
                    .doesNotContain("Blanket overcast")
                    .doesNotContain("STANDDOWN")
                    .doesNotContain("triage verdict")
                    .doesNotContain("rated Go");
        }
    }

    @Nested
    @DisplayName("Horizon cloud and the ratings gate in the gloss input")
    class HorizonGlossInputTests {

        private static final LocalDateTime AT = LocalDateTime.of(2026, 11, 16, 16, 0);

        /** Observer-only weather: low, mid, high. */
        private BriefingSlot.WeatherConditions observer(int low, int mid, int high) {
            return new BriefingSlot.WeatherConditions(low, BigDecimal.ZERO, 20000, 65,
                    10.0, 8.0, 0, BigDecimal.valueOf(3.5), mid, high);
        }

        /** Directional weather: observer figures plus sun-side and anti-sun-side horizon layers. */
        private BriefingSlot.WeatherConditions directional(int obsLow, int obsMid, int obsHigh,
                Integer sunLow, Integer sunMid, Integer sunHigh, Integer antiMid, Integer antiHigh) {
            return new BriefingSlot.WeatherConditions(obsLow, BigDecimal.ZERO, 20000, 65,
                    10.0, 8.0, 0, BigDecimal.valueOf(3.5), obsMid, obsHigh,
                    sunLow, sunMid, sunHigh, antiMid, antiHigh);
        }

        private BriefingSlot slot(String name, Verdict verdict, BriefingSlot.WeatherConditions w,
                List<String> flags) {
            return new BriefingSlot(name, AT, verdict, w, BriefingSlot.TideInfo.NONE, flags);
        }

        private BriefingSlot rated(BriefingSlot slot, int rating) {
            return slot.withClaudeScores(rating, 80, 70, "Good light");
        }

        private BriefingRegion regionOf(BriefingSlot... slots) {
            return new BriefingRegion("Northumberland", Verdict.GO, "Summary", List.of(),
                    List.of(slots), 10.0, 8.0, 3.5, 0, null, null);
        }

        private BriefingRegion shown(DisplayVerdict verdict, BriefingSlot... slots) {
            return new BriefingRegion("Northumberland", Verdict.GO, "Summary", List.of(),
                    List.of(slots), 10.0, 8.0, 3.5, 0, null, null, verdict, slots.length, null)
                    .withSampleSufficient(true);
        }

        private JsonNode message(BriefingRegion region) throws Exception {
            BriefingDay day = dayWith(region);
            BriefingEventSummary es = day.eventSummaries().getFirst();
            return new ObjectMapper().readTree(glossService.buildUserMessage(
                    new BriefingGlossService.GlossWorkItem(0, 0, 0, day, es, region)));
        }

        @Test
        @DisplayName("All median-source slots directional: effective medians, flag true, canvas not clear")
        void allDirectional_effectiveMedians() throws Exception {
            // Illustrative numbers: observer 18/0/0, sun side 15/0/10, anti-sun high 90.
            JsonNode n = message(regionOf(
                    slot("A", Verdict.GO, directional(18, 0, 0, 15, 0, 10, 0, 90), List.of())));

            assertThat(n.get("cloudSampledOnHorizons").asBoolean()).isTrue();
            assertThat(n.get("cloudLow").asInt()).isEqualTo(15);
            assertThat(n.get("cloudMid").asInt()).isZero();
            assertThat(n.get("cloudHigh").asInt()).isEqualTo(90);
            assertThat(n.get("clearAllLayers").asBoolean()).isFalse();
        }

        @Test
        @DisplayName("No horizon data: observer medians and flag false")
        void noHorizon_observerMedians() throws Exception {
            JsonNode n = message(regionOf(slot("A", Verdict.GO, observer(18, 22, 30), List.of())));

            assertThat(n.get("cloudSampledOnHorizons").asBoolean()).isFalse();
            assertThat(n.get("cloudLow").asInt()).isEqualTo(18);
            assertThat(n.get("cloudMid").asInt()).isEqualTo(22);
            assertThat(n.get("cloudHigh").asInt()).isEqualTo(30);
        }

        @Test
        @DisplayName("One non-directional median-source slot: observer medians for all")
        void oneNonDirectional_observerForAll() throws Exception {
            JsonNode n = message(regionOf(
                    slot("A", Verdict.GO, directional(18, 20, 30, 15, 0, 10, 0, 90), List.of()),
                    slot("B", Verdict.GO, observer(40, 50, 60), List.of())));

            assertThat(n.get("cloudSampledOnHorizons").asBoolean()).isFalse();
            // Median of a two-element array is its upper element, so these are slot B's observer figures.
            assertThat(n.get("cloudLow").asInt()).isEqualTo(40);
            assertThat(n.get("cloudMid").asInt()).isEqualTo(50);
            assertThat(n.get("cloudHigh").asInt()).isEqualTo(60);
        }

        @Test
        @DisplayName("A slot with one null sun-side layer is treated as non-directional")
        void oneNullSunSideLayer_nonDirectional() throws Exception {
            JsonNode n = message(regionOf(
                    slot("A", Verdict.GO, directional(18, 20, 30, 15, null, 10, 0, 90), List.of())));

            assertThat(n.get("cloudSampledOnHorizons").asBoolean()).isFalse();
            assertThat(n.get("cloudLow").asInt()).isEqualTo(18);
            assertThat(n.get("cloudHigh").asInt()).isEqualTo(30);
        }

        @Test
        @DisplayName("A missing anti-sun side counts as zero canvas on that side")
        void missingAntiSun_sunSideOnly() throws Exception {
            JsonNode n = message(regionOf(
                    slot("A", Verdict.GO, directional(18, 20, 30, 5, 3, 8, null, null), List.of())));

            assertThat(n.get("cloudSampledOnHorizons").asBoolean()).isTrue();
            assertThat(n.get("cloudMid").asInt()).isEqualTo(3);
            assertThat(n.get("cloudHigh").asInt()).isEqualTo(8);
            assertThat(n.get("clearAllLayers").asBoolean()).isTrue();
        }

        @Test
        @DisplayName("Anti-sun-only canvas (sun side 5/0/0, anti-sun high 70) is not clear")
        void antiSunOnlyCanvas_notClear() throws Exception {
            JsonNode n = message(regionOf(
                    slot("A", Verdict.GO, directional(0, 0, 0, 5, 0, 0, 0, 70), List.of())));

            assertThat(n.get("cloudHigh").asInt()).isEqualTo(70);
            assertThat(n.get("clearAllLayers").asBoolean()).isFalse();
        }

        @Test
        @DisplayName("Strict majority decides clearAllLayers: 1 of 5 false, 3 of 5 true, 2 of 4 false")
        void strictMajority() throws Exception {
            assertThat(message(clearOf(1, 4)).get("clearAllLayers").asBoolean()).isFalse();
            assertThat(message(clearOf(3, 2)).get("clearAllLayers").asBoolean()).isTrue();
            assertThat(message(clearOf(2, 2)).get("clearAllLayers").asBoolean()).isFalse();
        }

        private BriefingRegion clearOf(int clear, int cloudy) {
            List<BriefingSlot> slots = new java.util.ArrayList<>();
            for (int i = 0; i < clear; i++) {
                slots.add(slot("C" + i, Verdict.GO, observer(2, 0, 0), List.of()));
            }
            for (int i = 0; i < cloudy; i++) {
                slots.add(slot("X" + i, Verdict.GO, observer(2, 0, 60), List.of()));
            }
            return regionOf(slots.toArray(new BriefingSlot[0]));
        }

        @Test
        @DisplayName("The 'Clear all layers' flag is no longer read: a flagged slot with canvas is not clear")
        void flagNoLongerRead() throws Exception {
            JsonNode n = message(regionOf(
                    slot("A", Verdict.GO, observer(2, 0, 60), List.of("Clear all layers"))));

            assertThat(n.get("clearAllLayers").asBoolean()).isFalse();
        }

        @Test
        @DisplayName("A canopy slot is excluded from the medians and the clear count")
        void canopyExcluded() throws Exception {
            BriefingSlot wood = BriefingSlot.canopySlot("Wood", AT, Verdict.GO, observer(90, 90, 90), List.of());
            JsonNode n = message(regionOf(
                    slot("A", Verdict.GO, observer(2, 0, 0), List.of()), wood));

            assertThat(n.get("cloudLow").asInt()).isEqualTo(2);
            assertThat(n.get("clearAllLayers").asBoolean()).isTrue();
            assertThat(n.get("totalLocations").asInt()).isEqualTo(2);
        }

        @Test
        @DisplayName("A region of only canopy slots falls back to all slots")
        void onlyCanopy_fallsBack() throws Exception {
            BriefingSlot wood = BriefingSlot.canopySlot("Wood", AT, Verdict.GO, observer(90, 80, 70), List.of());
            JsonNode n = message(regionOf(wood));

            assertThat(n.get("cloudLow").asInt()).isEqualTo(90);
            assertThat(n.get("clearAllLayers").asBoolean()).isFalse();
        }

        @Test
        @DisplayName("Non-GO sky slots are the median source when no sky slot is GO")
        void noGoSlots_usesAllSky() throws Exception {
            JsonNode n = message(regionOf(
                    slot("A", Verdict.MARGINAL, observer(40, 0, 0), List.of())));

            assertThat(n.get("cloudLow").asInt()).isEqualTo(40);
        }

        @Test
        @DisplayName("A WORTH_IT region with a clear majority and normal coverage sends clearAllLayers false")
        void ratingsGate_forcesFalse() throws Exception {
            JsonNode n = message(shown(DisplayVerdict.WORTH_IT,
                    rated(slot("A", Verdict.GO, observer(2, 0, 0), List.of()), 4),
                    rated(slot("B", Verdict.GO, observer(2, 0, 0), List.of()), 4),
                    rated(slot("C", Verdict.GO, observer(2, 0, 0), List.of()), 4),
                    rated(slot("D", Verdict.GO, observer(2, 0, 0), List.of()), 3),
                    rated(slot("E", Verdict.GO, observer(2, 0, 0), List.of()), 3)));

            assertThat(n.get("claudeAverageRating").asDouble()).isEqualTo(3.6);
            assertThat(n.get("lowCoverage").asBoolean()).isFalse();
            assertThat(n.get("clearAllLayers").asBoolean()).isFalse();
        }

        @Test
        @DisplayName("A WORTH_IT region sends clearAllLayers false at low coverage too")
        void ratingsGate_lowCoverage_alsoFalse() throws Exception {
            JsonNode n = message(shown(DisplayVerdict.WORTH_IT,
                    rated(slot("A", Verdict.GO, observer(2, 0, 0), List.of()), 4),
                    slot("B", Verdict.GO, observer(2, 0, 0), List.of()),
                    slot("C", Verdict.GO, observer(2, 0, 0), List.of()),
                    slot("D", Verdict.GO, observer(2, 0, 0), List.of())));

            assertThat(n.get("lowCoverage").asBoolean()).isTrue();
            assertThat(n.get("clearAllLayers").asBoolean()).isFalse();
        }

        @Test
        @DisplayName("A MAYBE region averaging 3.4 keeps clearAllLayers true")
        void ratingsGate_belowThreshold_staysTrue() throws Exception {
            JsonNode n = message(shown(DisplayVerdict.MAYBE,
                    rated(slot("A", Verdict.GO, observer(2, 0, 0), List.of()), 4),
                    rated(slot("B", Verdict.GO, observer(2, 0, 0), List.of()), 4),
                    rated(slot("C", Verdict.GO, observer(2, 0, 0), List.of()), 3),
                    rated(slot("D", Verdict.GO, observer(2, 0, 0), List.of()), 3),
                    rated(slot("E", Verdict.GO, observer(2, 0, 0), List.of()), 3)));

            assertThat(n.get("claudeAverageRating").asDouble()).isEqualTo(3.4);
            assertThat(n.get("clearAllLayers").asBoolean()).isTrue();
        }

        @Test
        @DisplayName("Ratings gate does not fire when there are no ratings")
        void ratingsGate_noRatings_staysTrue() throws Exception {
            JsonNode n = message(regionOf(slot("A", Verdict.GO, observer(2, 0, 0), List.of())));

            assertThat(n.has("claudeAverageRating")).isFalse();
            assertThat(n.get("clearAllLayers").asBoolean()).isTrue();
        }

        @Test
        @DisplayName("A gloss that echoes cloudSampledOnHorizons has that half dropped")
        void leakedFieldName_dropped() {
            stubModelSelection();
            Message response = mockResponse("{\"headline\": \"Clear skies\","
                    + " \"detail\": \"With cloudSampledOnHorizons true the sky is open.\"}");
            when(anthropicApiClient.createMessage(argThat(
                    params -> params != null
                            && params.model().asString().equals(EvaluationModel.HAIKU.getModelId())
                            && requestNamesRegion(params, "Northumberland")
                            && params.system().get().asTextBlockParams().get(0).text()
                                    .equals(BriefingGlossService.systemPrompt()))))
                    .thenReturn(response);

            List<BriefingDay> enriched = glossService.generateGlosses(
                    List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);

            BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
            assertThat(r.glossHeadline()).isEqualTo("Clear skies");
            assertThat(r.glossDetail()).isNull();
        }

        @Test
        @DisplayName("The prompt carries the horizon and never-explain-away sentences (wiring only,"
                + " not a test of model behaviour)")
        void promptContainsNewSentences() {
            String prompt = BriefingGlossService.systemPrompt();

            assertThat(prompt).contains(
                    "When cloudSampledOnHorizons is true, cloudLow is low cloud about 110 km toward the sun");
            assertThat(prompt).contains("Never say the ratings are mistaken or explain them away");
            assertThat(prompt).contains("a claudeAverageRating above 3.5 justifies");
        }
    }

    // ── Helpers ──────────────────────────────────────────────────────────────

    private void stubModelSelection() {
        when(modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS))
                .thenReturn(EvaluationModel.HAIKU);
    }

    private static BriefingDay dayWith(BriefingRegion... regions) {
        BriefingEventSummary es = new BriefingEventSummary(
                TargetType.SUNSET, List.of(regions), List.of());
        return new BriefingDay(LocalDate.of(2026, 4, 10), List.of(es));
    }

    private static BriefingRegion region(String name, Verdict verdict) {
        return regionWithFlags(name, verdict, List.of());
    }

    /** A one-slot region whose observer layers are all clear (below the clear-sky threshold). */
    private static BriefingRegion clearLayersRegion(String name, Verdict verdict) {
        BriefingSlot slot = new BriefingSlot(
                "Location1", LocalDateTime.of(2026, 4, 10, 18, 30), verdict,
                new BriefingSlot.WeatherConditions(5, BigDecimal.ZERO, 20000, 65,
                        10.0, 8.0, 0, BigDecimal.valueOf(3.5), 0, 0),
                BriefingSlot.TideInfo.NONE, List.of("Clear all layers"));
        return new BriefingRegion(name, verdict, "Summary", List.of(), List.of(slot),
                10.0, 8.0, 3.5, 0, null, null);
    }

    private static BriefingRegion regionWithFlags(String name, Verdict verdict,
            List<String> flags) {
        BriefingSlot slot = new BriefingSlot(
                "Location1", LocalDateTime.of(2026, 4, 10, 18, 30), verdict,
                new BriefingSlot.WeatherConditions(15, BigDecimal.ZERO, 20000, 65,
                        10.0, 8.0, 0, BigDecimal.valueOf(3.5), 25, 40),
                BriefingSlot.TideInfo.NONE, flags);
        return new BriefingRegion(name, verdict, "Summary", List.of(), List.of(slot),
                10.0, 8.0, 3.5, 0, null, null);
    }

    /**
     * Builds a region with {@code count} identical GO-weather slots, used to set
     * the roster size (denominator) for coverage-ratio assertions.
     */
    private static BriefingRegion regionWithSlots(String name, Verdict verdict, int count) {
        List<BriefingSlot> slots = java.util.stream.IntStream.range(0, count)
                .mapToObj(i -> new BriefingSlot(
                        "Loc" + i, LocalDateTime.of(2026, 4, 10, 18, 30), verdict,
                        new BriefingSlot.WeatherConditions(15, BigDecimal.ZERO, 20000, 65,
                                10.0, 8.0, 0, BigDecimal.valueOf(3.5), 25, 40),
                        BriefingSlot.TideInfo.NONE, List.of()))
                .toList();
        return new BriefingRegion(name, verdict, "Summary", List.of(), slots,
                10.0, 8.0, 3.5, 0, null, null);
    }

    private static BriefingRegion singleSlotRegion(String name, Verdict verdict) {
        BriefingSlot slot = new BriefingSlot(
                "Location1", LocalDateTime.of(2026, 4, 10, 18, 30), verdict,
                new BriefingSlot.WeatherConditions(15, BigDecimal.ZERO, 20000, 65,
                        10.0, 8.0, 0, BigDecimal.valueOf(3.5), 25, 40),
                BriefingSlot.TideInfo.NONE, List.of());
        return new BriefingRegion(name, verdict, "Summary", List.of(), List.of(slot),
                10.0, 8.0, 3.5, 0, null, null);
    }

    /** Token usage returned by {@link #mockResponse}; asserted where the gloss call is logged. */
    private static final TokenUsage STUB_USAGE = new TokenUsage(1000L, 200L, 50L, 10L);

    private static Message mockResponse(String text) {
        TextBlock textBlock = TextBlock.builder().text(text).citations(List.of()).build();
        ContentBlock contentBlock = ContentBlock.ofText(textBlock);
        Message message = mock(Message.class);
        when(message.content()).thenReturn(List.of(contentBlock));
        Usage usage = mock(Usage.class);
        when(usage.inputTokens()).thenReturn(STUB_USAGE.inputTokens());
        when(usage.outputTokens()).thenReturn(STUB_USAGE.outputTokens());
        when(usage.cacheCreationInputTokens())
                .thenReturn(java.util.Optional.of(STUB_USAGE.cacheCreationInputTokens()));
        when(usage.cacheReadInputTokens())
                .thenReturn(java.util.Optional.of(STUB_USAGE.cacheReadInputTokens()));
        when(message.usage()).thenReturn(usage);
        return message;
    }

    private static final String OK_JSON = "{\"headline\": \"High cirrus\", \"detail\": \"Canvas.\"}";

    @Test
    @DisplayName("request shape for HAIKU: literal model id, effort, no thinking, 256 max tokens")
    void requestShape_haiku() {
        when(modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS)).thenReturn(EvaluationModel.HAIKU);
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(ModelRequestAssertions.message(
                        List.of(ModelRequestAssertions.text(OK_JSON)), StopReason.END_TURN));

        List<BriefingDay> enriched = glossService.generateGlosses(
                List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);
        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        ModelRequestAssertions.assertMessage(captor.getValue(), EvaluationModel.HAIKU, 256,
                Optional.empty());
    }

    @Test
    @DisplayName("request shape for SONNET: literal model id, effort, no thinking, 256 max tokens")
    void requestShape_sonnet() {
        when(modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS)).thenReturn(EvaluationModel.SONNET);
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(ModelRequestAssertions.message(
                        List.of(ModelRequestAssertions.text(OK_JSON)), StopReason.END_TURN));

        List<BriefingDay> enriched = glossService.generateGlosses(
                List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);
        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        ModelRequestAssertions.assertMessage(captor.getValue(), EvaluationModel.SONNET, 256,
                Optional.empty());
    }

    @Test
    @DisplayName("request shape for SONNET_55: literal model id, effort, no thinking, 4352 max tokens")
    void requestShape_sonnet_55() {
        when(modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS)).thenReturn(EvaluationModel.SONNET_55);
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(ModelRequestAssertions.message(
                        List.of(ModelRequestAssertions.text(OK_JSON)), StopReason.END_TURN));

        List<BriefingDay> enriched = glossService.generateGlosses(
                List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);
        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        ModelRequestAssertions.assertMessage(captor.getValue(), EvaluationModel.SONNET_55, 4352,
                Optional.empty());
    }

    @Test
    @DisplayName("request shape for HAIKU_55: literal model id, effort, thinking disabled, 256 max tokens")
    void requestShape_haiku_55() {
        when(modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS)).thenReturn(EvaluationModel.HAIKU_55);
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(ModelRequestAssertions.message(
                        List.of(ModelRequestAssertions.text(OK_JSON)), StopReason.END_TURN));

        List<BriefingDay> enriched = glossService.generateGlosses(
                List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);
        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        ModelRequestAssertions.assertMessage(captor.getValue(), EvaluationModel.HAIKU_55, 256,
                Optional.empty());
    }

    @Test
    @DisplayName("request shape for HAIKU_55_T: literal model id, medium effort, thinking left on, 4352 max tokens")
    void requestShape_haiku_55_thinking() {
        when(modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS)).thenReturn(EvaluationModel.HAIKU_55_T);
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(ModelRequestAssertions.message(
                        List.of(ModelRequestAssertions.text(OK_JSON)), StopReason.END_TURN));

        glossService.generateGlosses(List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);

        ArgumentCaptor<MessageCreateParams> captor =
                ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(anthropicApiClient).createMessage(captor.capture());
        MessageCreateParams params = captor.getValue();
        assertThat(params.model().asString()).isEqualTo("claude-haiku-5-5");
        assertThat(params.outputConfig().orElseThrow().effort().orElseThrow().asString()).isEqualTo("medium");
        assertThat(params.thinking()).isEmpty();
        assertThat(params.maxTokens()).isEqualTo(4352L);
    }

    @Test
    @DisplayName("HAIKU_55_T: the text after a thinking block gives the headline and detail, logged as HAIKU_55_T")
    void haiku55Thinking_parsesTextBlockAndLogsTheSetting() {
        when(modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS)).thenReturn(EvaluationModel.HAIKU_55_T);
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(ModelRequestAssertions.message(
                        List.of(ModelRequestAssertions.thinking("{\"headline\": \"Draft\"}"),
                                ModelRequestAssertions.text(
                                        "{\"headline\": \"High cirrus canvas\", "
                                                + "\"detail\": \"High cloud at 40%.\"}")),
                        StopReason.END_TURN));

        List<BriefingDay> enriched = glossService.generateGlosses(
                List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);

        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("High cirrus canvas");
        assertThat(r.glossDetail()).isEqualTo("High cloud at 40%.");
        ArgumentCaptor<ModelUsage> usage = ArgumentCaptor.forClass(ModelUsage.class);
        verify(jobRunService).logApiCall(eq(1L), eq(ServiceName.ANTHROPIC), any(), eq(CallOutcome.ok()),
                usage.capture());
        assertThat(usage.getValue().model()).isEqualTo(EvaluationModel.HAIKU_55_T);
    }

    @Test
    @DisplayName("a thinking block ahead of the text block does not break the gloss")
    void thinkingBlockFirst_glossStillParsed() {
        when(modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS)).thenReturn(EvaluationModel.SONNET_55);
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(ModelRequestAssertions.message(
                        List.of(ModelRequestAssertions.thinking("weighing it up"),
                                ModelRequestAssertions.text(OK_JSON)), StopReason.END_TURN));

        List<BriefingDay> enriched = glossService.generateGlosses(
                List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);
        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isEqualTo("High cirrus");
    }

    @Test
    @DisplayName("a refusal fails the gloss cleanly: no gloss text, no exception")
    void refusal_leavesGlossEmpty() {
        when(modelSelectionService.getActiveModel(RunType.BRIEFING_GLOSS)).thenReturn(EvaluationModel.SONNET_55);
        when(anthropicApiClient.createMessage(any(MessageCreateParams.class)))
                .thenReturn(ModelRequestAssertions.message(List.of(), StopReason.REFUSAL));

        List<BriefingDay> enriched = glossService.generateGlosses(
                List.of(dayWith(region("Northumberland", Verdict.GO))), 1L);
        BriefingRegion r = enriched.getFirst().eventSummaries().getFirst().regions().getFirst();
        assertThat(r.glossHeadline()).isNull();
    }
}
