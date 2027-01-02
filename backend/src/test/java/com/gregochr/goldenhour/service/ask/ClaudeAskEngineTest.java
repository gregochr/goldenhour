package com.gregochr.goldenhour.service.ask;

import com.anthropic.core.JsonValue;
import com.anthropic.core.RequestOptions;
import com.anthropic.errors.AnthropicServiceException;
import com.gregochr.goldenhour.AnthropicErrorFixtures;
import com.anthropic.models.messages.ContentBlockParam;
import com.anthropic.models.messages.Message;
import com.anthropic.models.messages.MessageCreateParams;
import com.anthropic.models.messages.TextBlockParam;
import com.anthropic.models.messages.StopReason;
import com.anthropic.models.messages.ToolResultBlockParam;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.CacheDiagnosticsFixtures;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.evaluation.AnthropicApiClient;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static com.gregochr.goldenhour.service.ask.AskMessages.submit;
import static com.gregochr.goldenhour.service.ask.AskMessages.tool;
import static com.gregochr.goldenhour.service.ask.AskMessages.toolTurn;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link ClaudeAskEngine} with the SDK mocked at {@link AnthropicApiClient}: the loop,
 * its failure modes, the deadline, the scope, the logging and the question's one route to Claude.
 */
class ClaudeAskEngineTest {

    private static final String WINDOW = "2026-10-05_sunset";
    private static final long RUN_ID = 77L;
    private static final long READY_RUN_ID = 900L;

    private static final AskUserContext USER = new AskUserContext(7L, UserRole.PRO_USER, true);
    private static final AskUserContext USER_NO_DRIVE = new AskUserContext(8L, UserRole.LITE_USER, false);

    private final AnthropicApiClient client = mock(AnthropicApiClient.class);
    private final AskJobRunService jobRuns = mock(AskJobRunService.class);
    private final DriveTimeResolver driveTimes = mock(DriveTimeResolver.class);
    /** Region 5, the one scope these tests narrow to. */
    private static final AskScope TEESDALE = AskScope.of(List.of(5L), Set.of("Teesdale"));
    private final AskProperties properties = new AskProperties();
    private final ModelSelectionService modelSelection = mock(ModelSelectionService.class);
    private final List<Logged> logged = new CopyOnWriteArrayList<>();
    private MutableClock clock;
    private ClaudeAskEngine engine;

    /** One turn the engine handed to {@link AskJobRunService#recordTurn}. */
    private record Logged(long runId, boolean ready, Integer status, boolean succeeded, String error,
            EvaluationModel model, TokenUsage usage, String errorType, String requestId) {
    }

    @BeforeEach
    void setUp() {
        clock = new MutableClock(Instant.parse("2026-10-05T12:00:00Z"));
        when(modelSelection.getActiveModel(any(RunType.class))).thenReturn(EvaluationModel.HAIKU);
        engineWith(clock);
        when(jobRuns.dailyRunId()).thenReturn(RUN_ID);
        when(jobRuns.accountingAvailable()).thenReturn(true);
        doAnswer(inv -> {
            AskJobRunService.Turn t = inv.getArgument(0);
            logged.add(new Logged(t.runId(), t.ready(), t.status(), t.succeeded(), t.error(), t.model(),
                    t.usage(), t.errorType(), t.requestId()));
            return null;
        }).when(jobRuns).recordTurn(any());
    }

    @AfterEach
    void tearDown() {
        engine.shutdown();
    }

    private void engineWith(Clock useClock) {
        engine = new ClaudeAskEngine(client, properties, modelSelection, jobRuns, driveTimes,
                new AskAnswerValidator(), new AskPromptBuilder(), new ObjectMapper(), useClock, AskLocationNames.NONE);
    }

    // -- fixtures ---------------------------------------------------------------------------

    static BriefingRegion northumberland() {
        return AskFixtures.region("Northumberland", true,
                AskFixtures.coastal(1L, "Bamburgh", 5, "HIGH", true),
                AskFixtures.slot(2L, "Cheviot Edge", 4),
                AskFixtures.wood(3L, "Kielder Wood", 5),
                AskFixtures.slot(4L, "Grey Moor", 2));
    }

    static BriefingRegion teesdale() {
        return AskFixtures.region("Teesdale", true, AskFixtures.slot(10L, "Hamsterley", 4));
    }

    private static AskSnapshot snapshot(BriefingWindow.Pick pick) {
        DailyBriefingResponse briefing = AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, pick, northumberland(), teesdale())),
                List.of(AskFixtures.topic("AURORA", "Aurora tonight", "Kp 6 forecast", TODAY,
                        List.of("Northumberland"))));
        return AskFixtures.snapshotOf(briefing);
    }

    private static AskQuestion question(String text) {
        return new AskQuestion(text, text.toLowerCase(), null, AskScope.ALL, "plan");
    }

    private static AskQuestion question() {
        return question("Best spot tonight?");
    }

    private AskRun run(AskUserContext user, Message... replies) {
        when(client.createAskMessage(any(), any(), any())).thenReturn(replies[0],
                Arrays.copyOfRange(replies, 1, replies.length));
        return engine.run(question(), snapshot(null), user, AskRunOptions.none());
    }

    private static Map<String, Object> pick(long locationId, String windowId) {
        return Map.of("locationId", locationId, "windowId", windowId, "why", "Clear sky and the right tide.");
    }

    private static Map<String, Object> answer(Object... picks) {
        return Map.of("answerable", true, "summary", "Bamburgh looks best tonight.", "picks", List.of(picks));
    }

    private List<MessageCreateParams> sentParams() {
        ArgumentCaptor<MessageCreateParams> captor = ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(client, atLeastOnce()).createAskMessage(captor.capture(), any(), any());
        return captor.getAllValues();
    }

    private List<ToolResultBlockParam> toolResultsIn(MessageCreateParams params) {
        List<ToolResultBlockParam> out = new ArrayList<>();
        params.messages().forEach(m -> {
            if (m.content().isContentBlockParams()) {
                m.content().asContentBlockParams().stream().filter(ContentBlockParam::isToolResult)
                        .map(ContentBlockParam::asToolResult).forEach(out::add);
            }
        });
        return out;
    }

    // -- the loop ---------------------------------------------------------------------------

    @Test
    @DisplayName("one turn: a submit_answer that says the forecast cannot answer is a CANT outcome, with one "
            + "logged call and the question counted")
    void oneTurnCant() {
        AskRun run = run(USER, submit(Map.of("answerable", false, "summary", "I can't tell from the forecast.",
                "missing", "parking information")));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.CANT);
        assertThat(run.outcome().turns()).isEqualTo(1);
        assertThat(run.outcome().answer().answerable()).isFalse();
        assertThat(run.outcome().answer().missing()).isEqualTo("parking information");
        assertThat(run.outcome().personal()).isFalse();
        assertThat(run.reason()).isNull();
        verify(client, times(1)).createAskMessage(any(), any(), any());
        verify(jobRuns).recordQuestion(RUN_ID, true);
    }

    @Test
    @DisplayName("rank_night_spots is dispatched: its night pick is served as ASTRO with no verdict, and the "
            + "outcome is uncacheable and records the night it consulted")
    void nightToolIsDispatched() {
        AskSnapshot withNights = AskNightFixtures.withNights(snapshot(null), null, AskNightFixtures.astroNight(
                AskNightFixtures.TONIGHT, AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3)));
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("n", "rank_night_spots", Map.of("night", "tonight", "kind", "astro"))),
                submit(answer(pick(1, "2026-10-05_astro"))));

        AskRun run = engine.run(question("Clear skies tonight?"), withNights, USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().uncacheable()).isTrue();
        assertThat(run.outcome().nights()).containsExactly(AskNightFixtures.TONIGHT);
        assertThat(run.outcome().answer().picks()).singleElement().satisfies(p -> {
            assertThat(p.targetType()).isEqualTo(AskWindowKind.ASTRO);
            assertThat(p.verdictAtAnswer()).isNull();
            assertThat(p.ratingAtAnswer()).isEqualTo(5);
        });
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("rank_night_spots",
                "submit_answer");
    }

    @Test
    @DisplayName("a solar conversation is cacheable and consulted no night")
    void solarConversationIsCacheable() {
        AskRun run = run(USER, toolTurn(tool("t1", "rank_spots", Map.of())), submit(answer(pick(1, WINDOW))));

        assertThat(run.outcome().uncacheable()).isFalse();
        assertThat(run.outcome().nights()).isEmpty();
    }

    @Test
    @DisplayName("a turn's cache diagnostics ride the recorded turn beside its token usage")
    void turnCarriesCacheDiagnostics() {
        Message reply = submit(Map.of("answerable", false, "summary", "I can't tell from the forecast.",
                "missing", "parking information"))
                .toBuilder()
                .diagnostics(Optional.of(CacheDiagnosticsFixtures.MESSAGES_CHANGED))
                .build();

        run(USER, reply);

        ArgumentCaptor<AskJobRunService.Turn> turn = ArgumentCaptor.forClass(AskJobRunService.Turn.class);
        verify(jobRuns).recordTurn(turn.capture());
        assertThat(turn.getValue().cacheDiagnostics()).isEqualTo(CacheDiagnosticsFixtures.MESSAGES_CHANGED_READ);
    }

    @Test
    @DisplayName("two turns: a rank_spots call, then submit_answer; the validator joins the served card facts "
            + "and drops the wood the model named")
    void twoTurnsWithPicks() {
        AskRun run = run(USER,
                toolTurn(tool("t1", "rank_spots", Map.of())),
                submit(answer(pick(1, WINDOW), pick(3, WINDOW))));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().turns()).isEqualTo(2);
        assertThat(run.outcome().answer().picks()).singleElement().satisfies(p -> {
            assertThat(p.locationName()).isEqualTo("Bamburgh");
            assertThat(p.regionName()).isEqualTo("Northumberland");
            assertThat(p.ratingAtAnswer()).isEqualTo(5);
            assertThat(p.windowId()).isEqualTo(WINDOW);
            assertThat(p.rank()).isEqualTo(1);
        });
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("rank_spots", "submit_answer");
    }

    @Test
    @DisplayName("three turns: list_windows, then rank_spots, then submit_answer; each request carries the whole "
            + "conversation so far (the assistant's tool call, then our tool result)")
    void threeTurnsCarryTheConversation() {
        AskRun run = run(USER,
                toolTurn(tool("t1", "list_windows", Map.of())),
                toolTurn(tool("t2", "rank_spots", Map.of("limit", 3))),
                submit(answer(pick(2, WINDOW))));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().turns()).isEqualTo(3);
        List<MessageCreateParams> sent = sentParams();
        assertThat(sent).hasSize(3);
        assertThat(sent.get(0).messages()).hasSize(1);
        assertThat(sent.get(1).messages()).hasSize(3);
        assertThat(sent.get(2).messages()).hasSize(5);
        assertThat(sent).as("every turn must be a tool call, so none may leave the choice to the model")
                .allSatisfy(params -> assertThat(params.toolChoice().orElseThrow().isAny()).isTrue());
        assertThat(toolResultsIn(sent.get(2))).extracting(ToolResultBlockParam::toolUseId)
                .containsExactly("t1", "t2");
        assertThat(toolResultsIn(sent.get(1)).getFirst().content().orElseThrow().string().orElseThrow())
                .contains(WINDOW);
    }

    @Test
    @DisplayName("several tool calls in one turn each get a result, in order, in the one reply")
    void parallelToolCalls() {
        AskRun run = run(USER,
                toolTurn(tool("a", "list_windows", Map.of()), tool("b", "rank_spots", Map.of()),
                        tool("c", "get_hot_topics", Map.of())),
                submit(answer(pick(1, WINDOW))));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(toolResultsIn(sentParams().get(1))).extracting(ToolResultBlockParam::toolUseId)
                .containsExactly("a", "b", "c");
    }

    @Test
    @DisplayName("an event named after get_hot_topics is kept, with the served label and no safety note invented")
    void eventsJoinServedFacts() {
        AskRun run = run(USER,
                toolTurn(tool("t1", "get_hot_topics", Map.of())),
                submit(Map.of("answerable", true, "summary", "Aurora is forecast tonight.",
                        "events", List.of(Map.of("type", "aurora", "why", "Kp 6.")))));

        assertThat(run.outcome().answer().events()).singleElement().satisfies(e -> {
            assertThat(e.type()).isEqualTo("AURORA");
            assertThat(e.label()).isEqualTo("Aurora tonight");
            assertThat(e.safetyNote()).isNull();
        });
    }

    @Test
    @DisplayName("an events question whose model consulted only get_coming_up still sees the live topic "
            + "there, and an answer naming it is OK (the 2026-10-07 defect: the almanac alone said 'none')")
    void eventsQuestion_comingUpAloneSeesTheLiveTopic() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t1", "get_coming_up", Map.of("days", 90, "limit", 10))),
                submit(Map.of("answerable", true, "summary", "An aurora is forecast tonight.",
                        "events", List.of(Map.of("type", "AURORA", "why", "Kp 6.")))));

        AskRun run = engine.run(question("Any rare events coming up?"), snapshot(null), USER,
                AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().answer().events()).extracting(AskEvent::type).containsExactly("AURORA");
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool)
                .containsExactly("get_coming_up", "submit_answer");
    }

    @Test
    @DisplayName("an events question answered 'none' while a live topic is on offer is FAILED with the reason, "
            + "whichever tools the model called; the typed question is counted failed (a refund)")
    void eventsQuestion_noneWhileTopicsAreOffered_isFailed() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t1", "get_coming_up", Map.of())),
                submit(Map.of("answerable", true, "summary", "No rare events are forecast.")));

        AskRun run = engine.run(question("Any rare events coming up?"), snapshot(null), USER,
                AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).isEqualTo(
                "the answer was discarded: events question answered \"none\" while 1 events were offered");
        verify(jobRuns).recordQuestion(RUN_ID, false);
    }

    @Test
    @DisplayName("a snow question answered with only an aurora card while a snow topic is on offer is FAILED")
    void eventsQuestion_snowQuestionAuroraOnly_isFailed() {
        AskSnapshot snow = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, northumberland())),
                List.of(AskFixtures.topic("AURORA", "Aurora tonight", "Kp 6 forecast", TODAY, List.of()),
                        AskFixtures.topic("SNOW_TOPS", "Snow on the tops", "Fresh snow", TODAY, List.of()))));
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t1", "get_hot_topics", Map.of())),
                submit(Map.of("answerable", true, "summary", "No snow, but an aurora is forecast.",
                        "events", List.of(Map.of("type", "AURORA", "why", "Kp 6.")))));

        AskRun run = engine.run(question("Is there snow on the tops?"), snow, USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("events question answered \"none\"");
    }

    @Test
    @DisplayName("an events question with nothing on offer may honestly say none: OK, no events")
    void eventsQuestion_noneWithNothingOffered_isOk() {
        AskSnapshot nothingOffered = AskFixtures.snapshotOf(AskFixtures.briefing(
                List.of(AskFixtures.sunsetDay(TODAY, null, northumberland())), List.of()));
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t1", "get_hot_topics", Map.of()), tool("t2", "get_coming_up", Map.of())),
                submit(Map.of("answerable", true, "summary", "No rare events are forecast.")));

        AskRun run = engine.run(question("Any rare events coming up?"), nothingOffered, USER,
                AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().answer().events()).isEmpty();
    }

    @Test
    @DisplayName("submit_answer on the last allowed turn succeeds; one tool-only turn more is a FAILED outcome "
            + "(max-turns 4: at the limit, and over it)")
    void turnLimitBoundary() {
        // Three tool turns, then submit on turn 4 = the limit.
        AskRun atLimit = run(USER,
                toolTurn(tool("1", "list_windows", Map.of())),
                toolTurn(tool("2", "list_windows", Map.of())),
                toolTurn(tool("3", "rank_spots", Map.of())),
                submit(answer(pick(1, WINDOW))));
        assertThat(atLimit.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(atLimit.outcome().turns()).isEqualTo(4);
        List<MessageCreateParams> four = sentParams();
        assertThat(four.subList(0, 3)).allSatisfy(params -> assertThat(params.toolChoice().orElseThrow().isAny())
                .isTrue());
        assertThat(four.get(3).toolChoice().orElseThrow().asTool().name()).isEqualTo("submit_answer");
        assertThat(four.get(3).messages().getLast().content().asContentBlockParams())
                .as("the last turn's tool results are followed by the last-turn line")
                .last().satisfies(block -> assertThat(block.asText().text()).isEqualTo(ClaudeAskEngine.LAST_TURN_LINE));
        assertThat(four.get(2).messages().getLast().content().asContentBlockParams())
                .noneSatisfy(block -> assertThat(block.isText()).isTrue());

        // Four tool-only turns: turn 4 ends without submit_answer.
        reset(client);
        AskRun over = run(USER,
                toolTurn(tool("1", "list_windows", Map.of())),
                toolTurn(tool("2", "list_windows", Map.of())),
                toolTurn(tool("3", "list_windows", Map.of())),
                toolTurn(tool("4", "list_windows", Map.of())),
                submit(answer(pick(1, WINDOW))));
        assertThat(over.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(over.outcome().turns()).isEqualTo(4);
        assertThat(over.outcome().answer()).isNull();
        assertThat(over.reason()).contains("no submit_answer within 4 turns");
        verify(client, times(4)).createAskMessage(any(), any(), any());
    }

    @Test
    @DisplayName("the turn limit is the property: max-turns 1 makes the first turn the last, so submit_answer "
            + "is forced and no tool is consulted")
    void turnLimitFollowsTheProperty() {
        properties.setMaxTurns(1);

        // No rank_spots ran, so no pick could be returned: the honest answer is a decline.
        AskRun run = run(USER, submit(Map.of("answerable", false, "summary", "Can't look further.")));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.CANT);
        assertThat(run.outcome().turns()).isEqualTo(1);
        List<MessageCreateParams> sent = sentParams();
        assertThat(sent).hasSize(1);
        assertThat(sent.getFirst().toolChoice().orElseThrow().isTool()).isTrue();
        assertThat(sent.getFirst().toolChoice().orElseThrow().asTool().name()).isEqualTo("submit_answer");
        assertThat(sent.getFirst().messages()).hasSize(1);
    }

    @Test
    @DisplayName("max-turns 1 and a tool-only reply anyway (a malformed forced call) is still the FAILED path")
    void singleTurnWithoutSubmitFails() {
        properties.setMaxTurns(1);

        AskRun run = run(USER, toolTurn(tool("1", "list_windows", Map.of())));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("no submit_answer within 1 turns");
        verify(client, times(1)).createAskMessage(any(), any(), any());
    }

    @Test
    @DisplayName("a submit_answer sitting beside other calls ends the loop there: tools after it never run, "
            + "tools before it have already been counted as evidence")
    void submitEndsTheLoopInBlockOrder() {
        AskRun run = run(USER, toolTurn(
                tool("a", "rank_spots", Map.of()),
                tool("s", "submit_answer", answer(pick(1, WINDOW))),
                tool("b", "get_hot_topics", Map.of())));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("rank_spots", "submit_answer");
    }

    // -- failure modes ----------------------------------------------------------------------

    @Test
    @DisplayName("answer() is run() with no options, reduced to the outcome")
    void answerIsRunWithNoOptions() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                submit(Map.of("answerable", false, "summary", "Can't tell.")));

        AskOutcome outcome = engine.answer(question(), snapshot(null), USER);

        assertThat(outcome.status()).isEqualTo(AskOutcome.Status.CANT);
        assertThat(outcome.turns()).isEqualTo(1);
    }

    @Test
    @DisplayName("null options read as none: a typed question with no anchor")
    void nullOptionsAreNone() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                submit(Map.of("answerable", false, "summary", "Can't tell.")));

        AskRun run = engine.run(question(), snapshot(null), USER, null);

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.CANT);
    }

    @Test
    @DisplayName("a refusal is FAILED, logged as a failed turn with its tokens")
    void refusalFails() {
        AskRun run = run(USER, AskMessages.message(StopReason.REFUSAL));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("refused");
        assertThat(logged).singleElement().satisfies(l -> {
            assertThat(l.succeeded()).isFalse();
            assertThat(l.usage()).isEqualTo(new TokenUsage(1_000, 100, 0, 0));
            assertThat(l.error()).contains("refused");
        });
        verify(jobRuns).recordQuestion(RUN_ID, false);
    }

    @Test
    @DisplayName("max_tokens is FAILED even when the cut-off turn carries a tool call that would parse")
    void maxTokensFails() {
        AskRun run = run(USER, AskMessages.message(StopReason.MAX_TOKENS,
                tool("s", "submit_answer", Map.of("answerable", false, "summary", "Cut"))));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("max_tokens");
        assertThat(run.trace()).isEmpty();
    }

    @Test
    @DisplayName("a context-window stop is FAILED")
    void contextWindowFails() {
        AskRun run = run(USER, AskMessages.message(StopReason.MODEL_CONTEXT_WINDOW_EXCEEDED));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("context window");
    }

    @Test
    @DisplayName("a turn of plain text that ends normally is FAILED: the reply is the tool call, never prose")
    void plainTextFails() {
        AskRun run = run(USER, AskMessages.text("Bamburgh, definitely."));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("without a tool call");
        assertThat(logged).singleElement().satisfies(l -> assertThat(l.succeeded()).isFalse());
    }

    @Test
    @DisplayName("a tool_use stop with no tool call in it is FAILED")
    void toolUseStopWithNoToolCallFails() {
        AskRun run = run(USER, AskMessages.message(StopReason.TOOL_USE));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("no tool call");
    }

    @Test
    @DisplayName("a call that throws is FAILED, never an exception; its status code is logged")
    void modelCallFailure() {
        AnthropicServiceException serverError = mock(AnthropicServiceException.class);
        when(serverError.statusCode()).thenReturn(529);
        when(serverError.getMessage()).thenReturn("overloaded");
        when(client.createAskMessage(any(), any(), any())).thenThrow(serverError);

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.outcome().turns()).isEqualTo(1);
        assertThat(logged).singleElement().satisfies(l -> {
            assertThat(l.status()).isEqualTo(529);
            assertThat(l.succeeded()).isFalse();
            assertThat(l.usage()).isNull();
            assertThat(l.errorType()).isEqualTo("anthropic_529");
            assertThat(l.requestId()).isNull();
        });
        verify(jobRuns).recordQuestion(RUN_ID, false);
    }

    @Test
    @DisplayName("a real 400 carrying an error code is logged with the code in its error type and its request ID")
    void modelCallFailureWithErrorCode() {
        when(client.createAskMessage(argThat(p -> isAskTo(p, "Best spot tonight?", EvaluationModel.HAIKU)),
                argThat(o -> o != null && o.timeout().isPresent()
                        && Duration.ofSeconds(properties.getCallTimeoutSeconds()).equals(o.timeout().get().request())),
                argThat(g -> g != null && g.mayCall())))
                .thenThrow(AnthropicErrorFixtures.badRequest("Spend limit", "contract_spend_limit_reached"));

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(logged).singleElement().satisfies(l -> {
            assertThat(l.status()).isEqualTo(400);
            assertThat(l.errorType()).isEqualTo("anthropic_400_contract_spend_limit_reached");
            assertThat(l.requestId()).isEqualTo("req_test");
        });
    }

    @Test
    @DisplayName("an unexpected runtime error inside the loop (here the validator throwing) is FAILED too, with "
            + "the question counted failed: nothing escapes the engine")
    void unexpectedErrorIsFailed() {
        AskAnswerValidator broken = mock(AskAnswerValidator.class);
        when(broken.validate(any(), any(), any(), any(), anyBoolean(), any()))
                .thenThrow(new IllegalStateException("boom"));
        engine = new ClaudeAskEngine(client, properties, modelSelection, jobRuns, driveTimes, broken,
                new AskPromptBuilder(), new ObjectMapper(), clock, AskLocationNames.NONE);
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                submit(Map.of("answerable", false, "summary", "Can't tell.")));

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("unexpected error").contains("boom");
        verify(jobRuns).recordQuestion(RUN_ID, false);
    }

    @Test
    @DisplayName("fail closed on accounting: while a paid call's cost is unrecorded, a new conversation makes no "
            + "model call, opens no job run and fails with the distinct accounting reason")
    void unrecordedCostStopsANewConversation() {
        when(jobRuns.accountingAvailable()).thenReturn(false);

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.outcome().turns()).isZero();
        assertThat(run.accountingUnavailable()).isTrue();
        assertThat(run.reason()).isEqualTo(AskRun.ACCOUNTING_UNAVAILABLE);
        verifyNoInteractions(client);
        verify(jobRuns, never()).dailyRunId();
    }

    @Test
    @DisplayName("the same latch stops a Ready conversation")
    void unrecordedCostStopsAReadyConversation() {
        when(jobRuns.accountingAvailable()).thenReturn(false);

        AskRun run = engine.run(question(), snapshot(null), AskUserContext.userLess(),
                AskRunOptions.ready(READY_RUN_ID, null));

        assertThat(run.accountingUnavailable()).isTrue();
        verifyNoInteractions(client);
    }

    @Test
    @DisplayName("the conversation in which a write failed stops before its next turn: turn 1 is paid for, "
            + "turn 2 is never started, and the question is counted failed")
    void aFailureMidConversationStopsTheConversation() {
        // Open for the pre-check and turn 1; latched by the time turn 2 would start.
        when(jobRuns.accountingAvailable()).thenReturn(true, false);
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t", "rank_spots", Map.of())), submit(answer(pick(1, WINDOW))));

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.accountingUnavailable()).isTrue();
        assertThat(run.outcome().turns()).isEqualTo(1);
        verify(client, times(1)).createAskMessage(any(), any(), any());
        verify(jobRuns).recordQuestion(RUN_ID, false);
    }

    @Test
    @DisplayName("a turn that carried submit_answer is still returned even though its own write was the one "
            + "that failed: it is paid for, and nothing further is started")
    void theAnswerTurnIsStillReturned() {
        // Open for the pre-check; the write of the only turn fails (so the latch is set afterwards), but
        // the loop never asks again because the answer ends it.
        when(jobRuns.accountingAvailable()).thenReturn(true, false);

        AskRun run = run(USER, submit(Map.of("answerable", false, "summary", "Can't tell.")));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.CANT);
        verify(jobRuns, times(1)).accountingAvailable();
    }

    @Test
    @DisplayName("a flush that succeeds mid-conversation lets it carry on")
    void aSuccessfulFlushLetsTheConversationContinue() {
        when(jobRuns.accountingAvailable()).thenReturn(true, true);
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t", "rank_spots", Map.of())), submit(answer(pick(1, WINDOW))));

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().turns()).isEqualTo(2);
    }

    @Test
    @DisplayName("fail closed: if the day's job run cannot be opened, no model call is made at all")
    void noJobRunNoSpend() {
        when(jobRuns.dailyRunId()).thenThrow(new IllegalStateException("db down"));

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.outcome().turns()).isZero();
        assertThat(run.reason()).contains("job run could not be opened");
        verifyNoInteractions(client);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", " ", "   \t"})
    @DisplayName("a blank question is FAILED before any spend")
    void blankQuestion(String text) {
        AskRun run = engine.run(new AskQuestion(text, text, null, AskScope.ALL, "plan"), snapshot(null), USER,
                AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        verifyNoInteractions(client);
        verify(jobRuns, never()).dailyRunId();
    }

    // -- the model's output is untrusted ----------------------------------------------------

    @Test
    @DisplayName("a tool error is fed back to the model as an isError result, not thrown: unknown window id, "
            + "unknown tool, a wrongly typed argument and a non-object argument")
    void toolErrorsAreFedBack() {
        AskRun run = run(USER,
                toolTurn(tool("bad-window", "rank_spots", Map.of("windowIds", List.of("2026-10-05_midnight"))),
                        tool("bad-tool", "delete_everything", Map.of()),
                        tool("bad-type", "rank_spots", Map.of("limit", "five")),
                        AskMessages.toolWithRawInput("bad-shape", "get_hot_topics", JsonValue.from("oops")),
                        tool("good", "rank_spots", Map.of())),
                submit(answer(pick(1, WINDOW))));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        List<ToolResultBlockParam> results = toolResultsIn(sentParams().get(1));
        assertThat(results).extracting(ToolResultBlockParam::toolUseId)
                .containsExactly("bad-window", "bad-tool", "bad-type", "bad-shape", "good");
        assertThat(results).extracting(r -> r.isError().orElse(false))
                .containsExactly(true, true, true, true, false);
        assertThat(results.get(0).content().orElseThrow().string().orElseThrow()).contains("Unknown window id");
        assertThat(results.get(1).content().orElseThrow().string().orElseThrow()).contains("Unknown tool");
        assertThat(results.get(2).content().orElseThrow().string().orElseThrow()).contains("'limit'");
        assertThat(run.trace()).extracting(AskTools.ToolCall::error)
                .containsExactly(true, true, true, true, false, false);
    }

    @Test
    @DisplayName("look_up_place is dispatched: it explains a place with its status, adds no pick evidence, and an "
            + "answerable no-pick answer built on it is OK, not a discarded or failed run")
    void lookUpPlaceIsDispatched() {
        AskRun run = run(USER,
                toolTurn(tool("lookup", "look_up_place", Map.of("name", "bamburgh"))),
                submit(Map.of("answerable", true, "summary", "Bamburgh is rated 5 for tonight's sunset.")));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().answer().answerable()).isTrue();
        assertThat(run.outcome().answer().picks()).isEmpty();
        assertThat(run.outcome().answer().events()).isEmpty();
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("look_up_place", "submit_answer");
        ToolResultBlockParam result = toolResultsIn(sentParams().get(1)).getFirst();
        assertThat(result.isError().orElse(false)).isFalse();
        String content = result.content().orElseThrow().string().orElseThrow();
        assertThat(content).contains("\"name\":\"Bamburgh\"").contains("\"status\":\"PICK\"")
                .contains("\"rating\":5");
    }

    @Test
    @DisplayName("a spelling tie costs a turn: list_windows, look_up_place (suggestions), look_up_place again and "
            + "submit_answer finish inside the four-turn budget, with no pick evidence")
    void spellingTieThenRecallFitsTheTurnBudget() {
        AskSnapshot tied = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(AskFixtures.sunsetDay(TODAY, null,
                AskFixtures.region("Durham", true, AskFixtures.slot(13L, "Seaham", 3),
                        AskFixtures.slot(14L, "Seaton", 4)))), List.of()));
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("w", "list_windows", Map.of())),
                toolTurn(tool("first", "look_up_place", Map.of("name", "Seaxom"))),
                toolTurn(tool("second", "look_up_place", Map.of("name", "Seaham"))),
                submit(Map.of("answerable", true, "summary", "Assuming you mean Seaham, it is rated 3.")));

        AskRun run = engine.run(question("Is Seaxom any good tonight?"), tied, USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().turns()).isEqualTo(4);
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool)
                .containsExactly("list_windows", "look_up_place", "look_up_place", "submit_answer");
        assertThat(run.outcome().answer().picks()).isEmpty();
        List<MessageCreateParams> sent = sentParams();
        assertThat(sent).hasSize(4);
        // Turn 3 carries the tie: the first lookup's result, with suggestions and no guess.
        assertThat(toolResultsIn(sent.get(2))).extracting(ToolResultBlockParam::toolUseId)
                .containsExactly("w", "first");
        assertThat(resultFor(sent.get(2), "first")).contains("\"suggestions\":[\"Seaham\",\"Seaton\"]")
                .doesNotContain("closestTo").contains("\"places\":[]");
        // Turn 4 carries the re-call's own result: the corrected place's row, not suggestions.
        assertThat(toolResultsIn(sent.get(3))).extracting(ToolResultBlockParam::toolUseId)
                .containsExactly("w", "first", "second");
        assertThat(resultFor(sent.get(3), "second")).contains("\"name\":\"Seaham\"")
                .doesNotContain("suggestions").doesNotContain("Seaton");
    }

    private static final String TIDE_QUESTION = "Is the tide right at Seaham tonight?";
    private static final String TIDE_QUESTION_MISSPELT = "Is the tide aligned at Seaxom tonight?";

    /** True when the request's first user message is exactly this question. */
    private static boolean asks(MessageCreateParams params, String question) {
        return params.messages().getFirst().content().isString()
                && question.equals(params.messages().getFirst().content().asString());
    }

    /**
     * Stubs the client for requests whose first user message is this question. The RequestOptions (a fresh
     * timeout per call) and the CallGate (a method reference to the job-run service) are built inside the engine
     * on every call, so only their types can be constrained.
     */
    private void stubTideConversation(String question, Message first, Message... rest) {
        when(client.createAskMessage(argThat(p -> asks(p, question)), any(RequestOptions.class),
                any(AnthropicApiClient.CallGate.class))).thenReturn(first, rest);
    }

    private void assertEveryRequestAsks(List<MessageCreateParams> sent, String question) {
        assertThat(sent).allSatisfy(p -> assertThat(p.messages().getFirst().content().asString())
                .isEqualTo(question));
    }

    /** A one-place snapshot: Seaham is a tide miss serving its nearest water; Seaton is a second, plain place. */
    private static AskSnapshot tideMissSnapshot() {
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(AskFixtures.sunsetDay(TODAY, null,
                AskFixtures.region("Durham", true,
                        AskFixtures.coastalNearest(13L, "Seaham", 3, "MID", false,
                                "wants low water \u00b7 mid tide, rising at 18:02 \u00b7 2.6 m of 4.3 m",
                                "HW 17:42 \u00b7 20m before sunset"),
                        AskFixtures.slot(14L, "Seaton", 4)))),
                List.of(AskFixtures.topic("KING_TIDE", "King tide", "A big tide.", TODAY, List.of("Durham")))));
    }

    @Test
    @DisplayName("a tide question: list_windows, then look_up_place and get_hot_topics in one turn, then "
            + "submit_answer, in three turns; the lookup row carries nearestTide and the topic is served")
    void tideQuestionFitsTheTurnBudget() {
        stubTideConversation(TIDE_QUESTION,
                toolTurn(tool("w", "list_windows", Map.of())),
                toolTurn(tool("place", "look_up_place", Map.of("name", "Seaham")),
                        tool("topics", "get_hot_topics",
                                Map.of("types", List.of("KING_TIDE", "SPRING_TIDE"), "limit", 2))),
                submit(Map.of("answerable", true, "summary", "No: the tide does not suit Seaham.")));

        AskRun run = engine.run(question(TIDE_QUESTION), tideMissSnapshot(), USER,
                AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().turns()).isEqualTo(3);
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool)
                .containsExactly("list_windows", "look_up_place", "get_hot_topics", "submit_answer");
        List<MessageCreateParams> sent = sentParams();
        assertThat(sent).hasSize(3);
        assertEveryRequestAsks(sent, TIDE_QUESTION);
        assertThat(toolResultsIn(sent.get(2))).extracting(ToolResultBlockParam::toolUseId)
                .containsExactly("w", "place", "topics");
        assertThat(resultFor(sent.get(2), "place")).contains("\"name\":\"Seaham\"")
                .contains("\"nearestTide\":\"HW 17:42 \u00b7 20m before sunset\"");
        assertThat(resultFor(sent.get(2), "topics")).contains("KING_TIDE");
        assertThat(systemText(sent.get(0))).contains("then in the same turn get_hot_topics with types KING_TIDE");
    }

    @Test
    @DisplayName("a tide question with a spelling tie: list_windows, look_up_place (suggestions), then the "
            + "re-call and get_hot_topics in one turn, then submit_answer, in four turns")
    void tideQuestionWithASpellingTieFitsTheTurnBudget() {
        stubTideConversation(TIDE_QUESTION_MISSPELT,
                toolTurn(tool("w", "list_windows", Map.of())),
                toolTurn(tool("first", "look_up_place", Map.of("name", "Seaxom"))),
                toolTurn(tool("second", "look_up_place", Map.of("name", "Seaham")),
                        tool("topics", "get_hot_topics",
                                Map.of("types", List.of("KING_TIDE", "SPRING_TIDE"), "limit", 2))),
                submit(Map.of("answerable", true, "summary", "Assuming you mean Seaham, the tide does not suit.")));

        AskRun run = engine.run(question(TIDE_QUESTION_MISSPELT), tideMissSnapshot(), USER,
                AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().turns()).isEqualTo(4);
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("list_windows",
                "look_up_place", "look_up_place", "get_hot_topics", "submit_answer");
        List<MessageCreateParams> sent = sentParams();
        assertThat(sent).hasSize(4);
        assertEveryRequestAsks(sent, TIDE_QUESTION_MISSPELT);
        assertThat(resultFor(sent.get(2), "first")).contains("\"suggestions\":[\"Seaham\",\"Seaton\"]");
        assertThat(toolResultsIn(sent.get(3))).extracting(ToolResultBlockParam::toolUseId)
                .containsExactly("w", "first", "second", "topics");
        assertThat(resultFor(sent.get(3), "second")).contains("\"nearestTide\":").doesNotContain("suggestions");
        assertThat(resultFor(sent.get(3), "topics")).contains("KING_TIDE");
    }

    private static final String LATER_TIDE_QUESTION = "Is the tide right at Seaham on Sunday morning?";
    private static final String MIXED_TIDE_QUESTION = "Is the tide right at Seaham on Monday?";
    private static final String LATER_SUNRISE_ID = "2026-10-11_sunrise";

    /** {@link #tideMissSnapshot()} plus a later sunrise on which Seaham is also a tide miss. */
    private static AskSnapshot tideMissWithLaterSnapshot() {
        return AskFixtures.withLater(tideMissSnapshot(), AskFixtures.laterWindow(TODAY.plusDays(6),
                com.gregochr.goldenhour.entity.TargetType.SUNRISE, AskFixtures.laterTide(13L, "Seaham", "Durham",
                        "MID", false, "wants low water · mid tide, rising at 06:12 · 2.6 m of 4.3 m",
                        "HW 05:42 · 30m before sunrise")));
    }

    @Test
    @DisplayName("a later-day tide question: list_windows names the later window, then look_up_place with the "
            + "later id and get_hot_topics in one turn, then submit_answer; the answer is not cached")
    void laterDayTideQuestionFitsTheTurnBudget() {
        stubTideConversation(LATER_TIDE_QUESTION,
                toolTurn(tool("w", "list_windows", Map.of())),
                toolTurn(tool("place", "look_up_place",
                                Map.of("name", "Seaham", "windowIds", List.of(LATER_SUNRISE_ID))),
                        tool("topics", "get_hot_topics",
                                Map.of("types", List.of("KING_TIDE", "SPRING_TIDE"), "limit", 2))),
                submit(Map.of("answerable", true, "summary", "No: PhotoCast is not giving a sky rating then, "
                        + "and the tide does not suit Seaham.")));

        AskRun run = engine.run(question(LATER_TIDE_QUESTION), tideMissWithLaterSnapshot(), USER,
                AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().turns()).isEqualTo(3);
        assertThat(run.outcome().uncacheable()).isTrue();
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool)
                .containsExactly("list_windows", "look_up_place", "get_hot_topics", "submit_answer");
        List<MessageCreateParams> sent = sentParams();
        assertThat(sent).hasSize(3);
        assertEveryRequestAsks(sent, LATER_TIDE_QUESTION);
        assertThat(resultFor(sent.get(1), "w")).contains("\"laterWindows\":[{\"id\":\"" + LATER_SUNRISE_ID + "\"");
        assertThat(toolResultsIn(sent.get(2))).extracting(ToolResultBlockParam::toolUseId)
                .containsExactly("w", "place", "topics");
        assertThat(resultFor(sent.get(2), "place")).contains("\"places\":[]")
                .contains("\"laterTides\":[{\"windowId\":\"" + LATER_SUNRISE_ID + "\"")
                .contains("\"nearestTide\":\"HW 05:42 · 30m before sunrise\"")
                .doesNotContain("\"rating\"");
        assertThat(resultFor(sent.get(2), "topics")).contains("KING_TIDE");
        assertThat(systemText(sent.get(0))).contains("pass its id to look_up_place");
    }

    @Test
    @DisplayName("a mixed day: look_up_place with a rated id and a later id returns both, in one call with "
            + "get_hot_topics, and the answer is not cached")
    void mixedDayTideQuestionFitsTheTurnBudget() {
        stubTideConversation(MIXED_TIDE_QUESTION,
                toolTurn(tool("w", "list_windows", Map.of())),
                toolTurn(tool("place", "look_up_place",
                                Map.of("name", "Seaham", "windowIds", List.of(WINDOW, LATER_SUNRISE_ID))),
                        tool("topics", "get_hot_topics",
                                Map.of("types", List.of("KING_TIDE", "SPRING_TIDE"), "limit", 2))),
                submit(Map.of("answerable", true, "summary", "The tide does not suit Seaham at either.")));

        AskRun run = engine.run(question(MIXED_TIDE_QUESTION), tideMissWithLaterSnapshot(), USER,
                AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().turns()).isEqualTo(3);
        assertThat(run.outcome().uncacheable()).isTrue();
        List<MessageCreateParams> sent = sentParams();
        assertThat(sent).hasSize(3);
        assertEveryRequestAsks(sent, MIXED_TIDE_QUESTION);
        assertThat(toolResultsIn(sent.get(2))).extracting(ToolResultBlockParam::toolUseId)
                .containsExactly("w", "place", "topics");
        assertThat(resultFor(sent.get(2), "place")).contains("\"windowId\":\"" + WINDOW + "\"")
                .contains("\"laterTides\":[{\"windowId\":\"" + LATER_SUNRISE_ID + "\"");
    }

    private String resultFor(MessageCreateParams params, String toolUseId) {
        return toolResultsIn(params).stream().filter(r -> r.toolUseId().equals(toolUseId)).findFirst()
                .orElseThrow().content().orElseThrow().string().orElseThrow();
    }

    @Test
    @DisplayName("a pick built from a looked-up place is dropped: look_up_place is not rank_spots")
    void pickFromALookupIsDropped() {
        AskRun run = run(USER,
                toolTurn(tool("lookup", "look_up_place", Map.of("name", "bamburgh"))),
                submit(answer(pick(1, WINDOW))));

        assertThat(run.outcome().answer().picks()).isEmpty();
    }

    @Test
    @DisplayName("look_up_place with a missing name, a wrongly typed name or window list is a tool error, not an "
            + "exception")
    void lookUpPlaceBadArgumentsAreToolErrors() {
        AskRun run = run(USER,
                toolTurn(tool("none", "look_up_place", Map.of()),
                        tool("number", "look_up_place", Map.of("name", 5)),
                        tool("windows", "look_up_place", Map.of("name", "bamburgh", "windowIds", "x")),
                        tool("unknown", "look_up_place",
                                Map.of("name", "bamburgh", "windowIds", List.of("2026-10-05_midnight")))),
                submit(Map.of("answerable", false, "summary", "Can't tell.")));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.CANT);
        List<ToolResultBlockParam> results = toolResultsIn(sentParams().get(1));
        assertThat(results).extracting(r -> r.isError().orElse(false)).containsExactly(true, true, true, true);
        assertThat(results.get(0).content().orElseThrow().string().orElseThrow()).isEqualTo("name is required.");
        assertThat(results.get(1).content().orElseThrow().string().orElseThrow()).contains("'name'");
        assertThat(results.get(2).content().orElseThrow().string().orElseThrow()).contains("'windowIds'");
        assertThat(results.get(3).content().orElseThrow().string().orElseThrow()).contains("Unknown window id");
    }

    @Test
    @DisplayName("a typed prompt tells the model about look_up_place; the unknown-tool error lists it")
    void typedPromptAndUnknownToolMessageNameIt() {
        AskRun run = run(USER, toolTurn(tool("bad", "delete_everything", Map.of())),
                submit(Map.of("answerable", false, "summary", "Can't tell.")));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.CANT);
        assertThat(systemText(sentParams().getFirst()))
                .contains("call look_up_place with its name");
        assertThat(toolResultsIn(sentParams().get(1)).getFirst().content().orElseThrow().string().orElseThrow())
                .contains("rank_spots, look_up_place, rank_night_spots");
    }

    @Test
    @DisplayName("an unknown tool name is bounded in the error and the trace, so a model cannot flood either")
    void unknownToolNameIsClipped() {
        String longName = "x".repeat(500);

        AskRun run = run(USER, toolTurn(tool("t", longName, Map.of())),
                submit(Map.of("answerable", false, "summary", "Can't tell.")));

        assertThat(run.trace().getFirst().tool()).hasSizeLessThan(60);
        String message = toolResultsIn(sentParams().get(1)).getFirst().content().orElseThrow().string()
                .orElseThrow();
        assertThat(message).hasSizeLessThan(300);
    }

    @Test
    @DisplayName("an unknown tool alone is not a tool call: an answerable reply with no evidence is discarded")
    void unknownToolIsNotEvidence() {
        AskRun run = run(USER, toolTurn(tool("t", "made_up", Map.of())), submit(answer(pick(1, WINDOW))));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("discarded");
    }

    @Test
    @DisplayName("a pick the tools never returned is dropped, and an answerable reply left with nothing is FAILED")
    void unreturnedPickIsDiscarded() {
        AskRun run = run(USER, submit(answer(pick(1, WINDOW))));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("no pick, no event and no tool call");
    }

    @ParameterizedTest
    @ValueSource(strings = {"[]", "\"submit\"", "42", "null", "{}", "{\"summary\": \"x\"}",
            "{\"answerable\": \"yes\", \"summary\": \"x\"}",
            "{\"answerable\": true, \"summary\": \"x\", \"picks\": [{\"locationId\": \"1\", \"windowId\": \"w\"}]}"})
    @DisplayName("a malformed submit_answer is FAILED with its reason, never an exception")
    void malformedSubmitIsFailed(String json) throws Exception {
        JsonValue input = JsonValue.fromJsonNode(new ObjectMapper().readTree(json));
        when(client.createAskMessage(any(), any(), any())).thenReturn(toolTurn(
                AskMessages.toolWithRawInput("s", "submit_answer", input)));

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("submit_answer was malformed");
        assertThat(run.trace()).singleElement().satisfies(t -> assertThat(t.error()).isTrue());
    }

    @Test
    @DisplayName("extra fields on submit_answer, including a 'try' list, are ignored: there is no field for them")
    void extraFieldsIgnored() {
        Map<String, Object> reply = new LinkedHashMap<>(answer(pick(1, WINDOW)));
        reply.put("try", List.of("Best tomorrow?"));
        reply.put("safetyNote", "Wear nothing");

        AskRun run = run(USER, toolTurn(tool("t", "rank_spots", Map.of())), submit(reply));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().answer().events()).isEmpty();
    }

    @Test
    @DisplayName("a Ready BEST question whose answer does not lead with the BEST BET window is discarded "
            + "(the anchor is the caller's, passed straight to the validator)")
    void bestAnchorIsEnforced() {
        BriefingWindow.Pick best = AskFixtures.pick(BriefingWindow.PickKind.BEST, "Northumberland", "Bamburgh", 1L);
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                submit(Map.of("answerable", false, "summary", "Nothing is worth it.")));

        AskRun run = engine.run(question(), snapshot(best), AskUserContext.userLess(),
                AskRunOptions.ready(READY_RUN_ID, new AskAnswerValidator.BestAnchor(Set.of(WINDOW))));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("BEST BET");
    }

    // -- the question's route to Claude -----------------------------------------------------

    @Test
    @DisplayName("the question reaches Claude only as the user message: once per request, never in the system "
            + "prompt, a tool result or the logged request body")
    void questionOnlyInTheUserMessage() {
        String secret = "zebra-crossing-9921 where do i stand";
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t1", "rank_spots", Map.of()), tool("t2", "list_windows", Map.of())),
                submit(answer(pick(1, WINDOW))));

        engine.run(question(secret), snapshot(null), USER, AskRunOptions.none());

        for (MessageCreateParams params : sentParams()) {
            assertThat(params.messages().getFirst().content().asString()).isEqualTo(secret);
            assertThat(systemText(params)).doesNotContain(secret);
            assertThat(countOccurrences(params.toString(), secret)).as("occurrences in the request").isEqualTo(1);
        }
    }

    // -- the thread -------------------------------------------------------------------------

    private static final String THREAD_USER_MESSAGE = """
            Earlier in this conversation:
            You asked: "anything for sunset?"
            I answered: "Bamburgh looks best."
              Picks:
                1. Bamburgh (Northumberland) · locationId 1 · windowId 2026-10-05_sunset · Today sunset at 19:00 · \
            rated 5 · WORTH_IT · 55 min from home · tide suits
            Now the reader asks: "Best spot tonight?\"""";

    private static AskRunOptions threadOf(ThreadExchange.PickRef... picks) {
        return AskRunOptions.typed(new AskThread(List.of(new ThreadExchange("anything for sunset?",
                "Bamburgh looks best.", List.of(picks), List.of(), AskFixtures.GENERATED_AT, false))));
    }

    /** Stubs the model call, every argument pinned to a real value (a present request, options and gate). */
    private org.mockito.stubbing.OngoingStubbing<Message> whenAsked() {
        return when(client.createAskMessage(argThat(params -> params != null && params.system().isPresent()),
                argThat(options -> options != null), argThat(gate -> gate != null)));
    }

    private static String systemText(MessageCreateParams params) {
        // The system prompt is two blocks (static, then the per-question tail); the text is their join.
        return params.system().orElseThrow().asTextBlockParams().stream()
                .map(TextBlockParam::text)
                .collect(Collectors.joining());
    }

    @Test
    @DisplayName("a follow-up's earlier exchanges ride the first user message, re-joined live with the "
            + "asker's drive minutes, and the system prompt gains the thread rules; a fresh question gets "
            + "neither")
    void threadRendersIntoThePrompt() {
        when(driveTimes.getAllMinutes(7L)).thenReturn(Map.of(1L, 55));
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                submit(answer(pick(1, WINDOW))));

        AskRun run = engine.run(question(), snapshot(null), USER, threadOf(new ThreadExchange.PickRef(1L, WINDOW)));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        MessageCreateParams params = sentParams().getFirst();
        assertThat(params.messages().getFirst().content().asString()).isEqualTo(THREAD_USER_MESSAGE);
        assertThat(systemText(params)).endsWith(AskPromptBuilder.THREAD_RULES);

        // The fresh question beside it: no thread block and no thread rules.
        org.mockito.Mockito.clearInvocations(client);
        when(client.createAskMessage(any(), any(), any())).thenReturn(submit(answer(pick(1, WINDOW))));
        engine.run(question(), snapshot(null), USER, AskRunOptions.none());
        MessageCreateParams fresh = sentParams().getFirst();
        assertThat(fresh.messages().getFirst().content().asString()).isEqualTo("Best spot tonight?");
        assertThat(systemText(fresh)).doesNotContain("Earlier picks").doesNotContain("emoji");
    }

    @Test
    @DisplayName("a typed conversation's system prompt carries the warning rules in its tail only while a Met Office "
            + "warning is in force, and the first tool result then carries the warning facts (W6)")
    void warningRulesAndFactsReachTheModelOnlyWhileAWarningIsInForce() {
        AskSnapshot withWarning = snapshot(null).withWarnings(
                AskWarningFixtures.served(AskWarningFixtures.warning("W1", "AMBER", List.of("SNOW"), 1L)));
        whenAsked().thenReturn(
                toolTurn(tool("t1", "list_windows", Map.of())), submit(answer(pick(1, WINDOW))));

        engine.run(question(), withWarning, USER, AskRunOptions.none());

        List<MessageCreateParams> sent = sentParams();
        assertThat(systemText(sent.getFirst())).endsWith(AskPromptBuilder.WARNING_RULES);
        assertThat(toolResultsIn(sent.get(1)).getFirst().toString()).contains("Amber warning of snow");

        org.mockito.Mockito.clearInvocations(client);
        whenAsked().thenReturn(
                toolTurn(tool("t1", "list_windows", Map.of())), submit(answer(pick(1, WINDOW))));
        engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        List<MessageCreateParams> plain = sentParams();
        assertThat(systemText(plain.getFirst())).doesNotContain("Met Office");
        assertThat(toolResultsIn(plain.get(1)).getFirst().toString()).doesNotContain("warnings");

        // A warning over a place the question is not about costs the prompt nothing.
        org.mockito.Mockito.clearInvocations(client);
        whenAsked().thenReturn(
                toolTurn(tool("t1", "list_windows", Map.of())), submit(answer(pick(1, WINDOW))));
        AskSnapshot elsewhere = snapshot(null).withWarnings(
                AskWarningFixtures.served(AskWarningFixtures.warning("W9", "RED", List.of("WIND"), 1L)));
        engine.run(new AskQuestion("Best in Teesdale?", "best in teesdale", null, TEESDALE, "plan"), elsewhere, USER,
                AskRunOptions.none());

        List<MessageCreateParams> other = sentParams();
        assertThat(systemText(other.getFirst())).doesNotContain("Met Office");
        assertThat(toolResultsIn(other.get(1)).getFirst().toString()).doesNotContain("warnings");
    }

    @Test
    @DisplayName("the thread rides the first message of the conversation only: a tool turn's follow-on "
            + "request repeats it unchanged and adds no second copy")
    void threadIsInTheFirstMessageOnce() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t1", "rank_spots", Map.of())), submit(answer(pick(1, WINDOW))));

        engine.run(question(), snapshot(null), USER, threadOf(new ThreadExchange.PickRef(1L, WINDOW)));

        for (MessageCreateParams params : sentParams()) {
            assertThat(countOccurrences(params.toString(), "Earlier in this conversation:"))
                    .as("occurrences in the request").isEqualTo(1);
            assertThat(params.messages().getFirst().content().asString()).startsWith("Earlier in this conversation:");
        }
    }

    @Test
    @DisplayName("a pick the thread offered is accepted with no tool call at all: ranking the earlier picks "
            + "needs no rank_spots")
    void threadPickAcceptedWithoutATool() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(submit(answer(pick(1, WINDOW))));

        AskRun run = engine.run(question("Rank those"), snapshot(null), USER,
                threadOf(new ThreadExchange.PickRef(1L, WINDOW)));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(run.outcome().answer().picks()).extracting(AskPick::locationName)
                .containsExactly("Bamburgh");
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).containsExactly("submit_answer");
        verify(client, times(1)).createAskMessage(any(), any(), any());
    }

    @Test
    @DisplayName("a pick neither the thread offered nor a tool returned is dropped: with no tool call either, "
            + "that is the ordinary FAILED run, not the stale-thread can't-answer")
    void unofferedPickStillDropped() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(submit(answer(pick(2, WINDOW))));

        AskRun run = engine.run(question("Rank those"), snapshot(null), USER,
                threadOf(new ThreadExchange.PickRef(1L, WINDOW)));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("no pick, no event and no tool call");
    }

    @Test
    @DisplayName("a follow-up about places that have since left the forecast is a CANT with the stale-thread "
            + "phrase, and the place is named from the repository in the prompt")
    void staleThreadIsACant() {
        engine.shutdown();
        engine = new ClaudeAskEngine(client, properties, modelSelection, jobRuns, driveTimes, new AskAnswerValidator(),
                new AskPromptBuilder(), new ObjectMapper(), clock,
                () -> Map.of(99L, new AskLocationNames.Place("Dunstanburgh", 55.5, -1.6)));
        when(client.createAskMessage(any(), any(), any())).thenReturn(submit(answer(pick(99, WINDOW))));

        AskRun run = engine.run(question("Rank those"), snapshot(null), USER,
                threadOf(new ThreadExchange.PickRef(99L, WINDOW)));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.CANT);
        assertThat(run.outcome().answer().missing()).isEqualTo("those places are no longer in the forecast");
        assertThat(run.reason()).isNull();
        assertThat(sentParams().getFirst().messages().getFirst().content().asString())
                .contains("    1. Dunstanburgh · no longer in the forecast");
        verify(jobRuns).recordQuestion(RUN_ID, true);
    }

    @Test
    @DisplayName("a fresh question with an answer naming a place and no tool call is still a FAILED run")
    void freshQuestionKeepsTheFailure() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(submit(answer(pick(1, WINDOW))));

        AskRun run = engine.run(question("Rank those"), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("no pick, no event and no tool call");
    }

    @Test
    @DisplayName("each typed request carries the model, the 600-token ceiling, every tool (look_up_place after "
            + "rank_spots, submit_answer last), and tool_choice any")
    void requestShape() {
        run(USER, submit(Map.of("answerable", false, "summary", "Can't tell.")));

        MessageCreateParams params = sentParams().getFirst();
        assertThat(params.model().asString()).isEqualTo(EvaluationModel.HAIKU.getModelId());
        assertThat(params.maxTokens()).isEqualTo(600);
        assertThat(params.tools().orElseThrow()).extracting(t -> t.asTool().name()).containsExactly(
                "list_windows", "rank_spots", "look_up_place", "rank_night_spots", "get_hot_topics",
                "get_coming_up", "submit_answer");
        assertThat(params.toolChoice().orElseThrow().isAny()).isTrue();
        assertThat(params.outputConfig()).as("Haiku and Sonnet 4.6 take no effort setting").isEmpty();
    }

    @Test
    @DisplayName("a typed question runs on the ASK row's model, Sonnet 4.6 when that is selected")
    void typedQuestionUsesTheAskRow() {
        when(modelSelection.getActiveModel(RunType.ASK)).thenReturn(EvaluationModel.SONNET);

        run(USER, submit(Map.of("answerable", false, "summary", "Can't tell.")));

        assertThat(sentParams().getFirst().model().asString()).isEqualTo(EvaluationModel.SONNET.getModelId());
        assertThat(logged.getFirst().model()).isEqualTo(EvaluationModel.SONNET);
        verify(modelSelection, never()).getActiveModel(RunType.ASK_READY);
    }

    @Test
    @DisplayName("a Ready conversation runs on the ASK_READY row's model (Haiku 5.5), not the ASK row's")
    void readyConversationUsesTheAskReadyRow() {
        when(modelSelection.getActiveModel(RunType.ASK)).thenReturn(EvaluationModel.SONNET);
        when(modelSelection.getActiveModel(RunType.ASK_READY)).thenReturn(EvaluationModel.HAIKU_55);
        when(client.createAskMessage(any(), any(), any()))
                .thenReturn(submit(Map.of("answerable", false, "summary", "Can't tell.")));

        engine.run(question(), snapshot(null), AskUserContext.userLess(), AskRunOptions.ready(READY_RUN_ID, null));

        assertThat(sentParams().getFirst().model().asString()).isEqualTo(EvaluationModel.HAIKU_55.getModelId());
        assertThat(logged.getFirst().model()).isEqualTo(EvaluationModel.HAIKU_55);
        verify(modelSelection, never()).getActiveModel(RunType.ASK);
    }

    @Test
    @DisplayName("a Ready conversation pinned by its precompute uses that model without reading the row, "
            + "even if the row has since been switched")
    void readyConversationPinnedByThePrecompute() {
        when(modelSelection.getActiveModel(RunType.ASK_READY)).thenReturn(EvaluationModel.SONNET);
        when(client.createAskMessage(any(), any(), any()))
                .thenReturn(submit(Map.of("answerable", false, "summary", "Can't tell.")));

        engine.run(question(), snapshot(null), AskUserContext.userLess(),
                new AskRunOptions(null, READY_RUN_ID, null, null, EvaluationModel.HAIKU_55));

        assertThat(sentParams().getFirst().model().asString()).isEqualTo(EvaluationModel.HAIKU_55.getModelId());
        verifyNoInteractions(modelSelection);
    }

    @Test
    @DisplayName("the model is read once per conversation, not per turn, so every turn of a multi-turn "
            + "conversation uses the same model even if the row is switched in between")
    void modelIsReadOncePerConversation() {
        when(modelSelection.getActiveModel(RunType.ASK)).thenReturn(EvaluationModel.HAIKU, EvaluationModel.SONNET);

        run(USER, toolTurn(tool("t1", "list_windows", Map.of())),
                submit(Map.of("answerable", false, "summary", "Can't tell.")));

        List<MessageCreateParams> sent = sentParams();
        assertThat(sent).hasSize(2);
        assertThat(sent).extracting(p -> p.model().asString())
                .containsOnly(EvaluationModel.HAIKU.getModelId());
        verify(modelSelection, times(1)).getActiveModel(RunType.ASK);
    }

    @Test
    @DisplayName("a switch between two typed questions takes effect on the second")
    void aSwitchTakesEffectOnTheNextQuestion() {
        when(modelSelection.getActiveModel(RunType.ASK)).thenReturn(EvaluationModel.HAIKU, EvaluationModel.HAIKU_55);
        when(client.createAskMessage(any(), any(), any()))
                .thenReturn(submit(Map.of("answerable", false, "summary", "Can't tell.")));

        engine.run(question(), snapshot(null), USER, AskRunOptions.none());
        engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(sentParams()).extracting(p -> p.model().asString())
                .containsExactly(EvaluationModel.HAIKU.getModelId(), EvaluationModel.HAIKU_55.getModelId());
    }

    @Test
    @DisplayName("max-tokens follows the property")
    void maxTokensFollowsTheProperty() {
        properties.setMaxTokens(900);

        run(USER, submit(Map.of("answerable", false, "summary", "Can't tell.")));

        assertThat(sentParams().getFirst().maxTokens()).isEqualTo(900);
    }

    // -- personal, drive, user-less ---------------------------------------------------------

    @Test
    @DisplayName("personal is set only by maxDriveMinutes, and the drive times are the asker's own")
    void personalOnlyByDriveLimit() {
        when(driveTimes.getAllMinutes(7L)).thenReturn(Map.of(1L, 30, 2L, 120));

        AskRun plain = run(USER, toolTurn(tool("t", "rank_spots", Map.of())),
                submit(answer(pick(1, WINDOW))));
        reset(client);
        AskRun limited = run(USER, toolTurn(tool("t", "rank_spots", Map.of("maxDriveMinutes", 60))),
                submit(answer(pick(1, WINDOW))));

        assertThat(plain.outcome().personal()).isFalse();
        assertThat(limited.outcome().personal()).isTrue();
        assertThat(limited.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        verify(driveTimes, times(1)).getAllMinutes(7L);
    }

    @Test
    @DisplayName("a user with no drive times who uses maxDriveMinutes still marks the answer personal "
            + "(it depends on who asked), and gets the explanatory empty result")
    void driveLimitWithoutDriveTimes() {
        AskRun run = run(USER_NO_DRIVE, toolTurn(tool("t", "rank_spots", Map.of("maxDriveMinutes", 30))),
                submit(Map.of("answerable", false, "summary", "Can't say within that drive.")));

        assertThat(run.outcome().personal()).isTrue();
        assertThat(toolResultsIn(sentParams().get(1)).getFirst().content().orElseThrow().string().orElseThrow())
                .contains("No drive times are stored");
        verifyNoInteractions(driveTimes);
    }

    @Test
    @DisplayName("a typed conversation is told about maxDriveMinutes; a Ready one is not, and is refused it "
            + "if the model tries anyway")
    void readyConversationHasNoHome() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t", "rank_spots", Map.of("maxDriveMinutes", 30))),
                submit(Map.of("answerable", false, "summary", "Can't say.")));

        AskRun ready = engine.run(question(), snapshot(null), AskUserContext.userLess(),
                AskRunOptions.ready(READY_RUN_ID, null));

        List<MessageCreateParams> sent = sentParams();
        assertThat(sent.getFirst().toString()).doesNotContain("maxDriveMinutes");
        assertThat(systemText(sent.getFirst()))
                .contains("never mention home");
        ToolResultBlockParam refusal = toolResultsIn(sent.get(1)).getFirst();
        assertThat(refusal.isError()).contains(true);
        assertThat(refusal.content().orElseThrow().string().orElseThrow()).contains("not available");
        assertThat(ready.outcome().personal()).isFalse();
        verifyNoInteractions(driveTimes);
    }

    // -- cost and logging -------------------------------------------------------------------

    @Test
    @DisplayName("every model turn is logged with its tokens, the day's run total is incremented by each call's "
            + "cost, and the question is counted once")
    void everyTurnIsLoggedAndCosted() {
        run(USER, toolTurn(tool("t1", "list_windows", Map.of())),
                toolTurn(tool("t2", "rank_spots", Map.of())),
                submit(answer(pick(1, WINDOW))));

        assertThat(logged).hasSize(3).allSatisfy(l -> {
            assertThat(l.runId()).isEqualTo(RUN_ID);
            assertThat(l.ready()).isFalse();
            assertThat(l.status()).isEqualTo(200);
            assertThat(l.succeeded()).isTrue();
            assertThat(l.model()).isEqualTo(EvaluationModel.HAIKU);
            assertThat(l.usage()).isEqualTo(new TokenUsage(1_000, 100, 0, 0));
        });
        verify(jobRuns, times(3)).recordTurn(any());
        verify(jobRuns, times(1)).recordQuestion(anyLong(), anyBoolean());
        // Once to open the conversation, then once per turn: the run is resolved for each turn.
        verify(jobRuns, times(4)).dailyRunId();
    }

    @Test
    @DisplayName("a Ready conversation is billed to the ASK_READY run it was given, tagged ask-ready, and never "
            + "touches the daily ASK run, its cost increments or its question count")
    void readyIsBilledToItsOwnRun() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t", "rank_spots", Map.of())), submit(answer(pick(1, WINDOW))));

        AskRun run = engine.run(question(), snapshot(null), AskUserContext.userLess(),
                AskRunOptions.ready(READY_RUN_ID, null));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(logged).hasSize(2).allSatisfy(l -> {
            assertThat(l.runId()).isEqualTo(READY_RUN_ID);
            assertThat(l.ready()).isTrue();
        });
        verify(jobRuns, never()).dailyRunId();
        verify(jobRuns, never()).recordQuestion(anyLong(), anyBoolean());
    }

    @Test
    @DisplayName("the options must match the conversation: a Ready conversation needs its run, a typed one must "
            + "not carry one")
    void optionsMustMatchTheConversation() {
        AskSnapshot snapshot = snapshot(null);

        assertThatThrownBy(() -> engine.run(question(), snapshot, AskUserContext.userLess(), AskRunOptions.none()))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("ASK_READY");
        assertThatThrownBy(() -> engine.run(question(), snapshot, USER, AskRunOptions.ready(1L, null)))
                .isInstanceOf(IllegalArgumentException.class).hasMessageContaining("daily ASK run");
        verifyNoInteractions(client);
    }

    // -- scope ------------------------------------------------------------------------------

    @Test
    @DisplayName("the question's region ids become the scope: the tools return only that region, and the system "
            + "prompt names it")
    void scopeIsResolvedAndApplied() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t", "rank_spots", Map.of())),
                submit(answer(pick(10, WINDOW), pick(1, WINDOW))));

        AskRun run = engine.run(new AskQuestion("Best spot?", "best spot", null, TEESDALE, "plan"),
                snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().answer().picks()).extracting(AskPick::locationName).containsExactly("Hamsterley");
        String result = toolResultsIn(sentParams().get(1)).getFirst().content().orElseThrow().string().orElseThrow();
        assertThat(result).contains("Hamsterley").doesNotContain("Bamburgh");
        assertThat(systemText(sentParams().getFirst()))
                .contains("these regions only: Teesdale.");
    }

    @Test
    @DisplayName("a tool asked for a region outside the scope is told so, as an error result")
    void outOfScopeRegionIsAToolError() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t", "rank_spots", Map.of("regionNames", List.of("Northumberland")))),
                submit(Map.of("answerable", false, "summary", "Can't say.")));

        engine.run(new AskQuestion("Best spot?", "best spot", null, TEESDALE, "plan"), snapshot(null), USER,
                AskRunOptions.none());

        ToolResultBlockParam result = toolResultsIn(sentParams().get(1)).getFirst();
        assertThat(result.isError()).contains(true);
        assertThat(result.content().orElseThrow().string().orElseThrow()).contains("outside the scope");
    }

    @Test
    @DisplayName("an empty region list is every region")
    void emptyScopeIsEverything() {
        AskRun run = run(USER, toolTurn(tool("t", "rank_spots", Map.of())),
                submit(answer(pick(10, WINDOW), pick(1, WINDOW))));

        assertThat(run.outcome().answer().picks()).extracting(AskPick::locationName)
                .containsExactly("Hamsterley", "Bamburgh");
    }

    @Test
    @DisplayName("the context window is stated to the model only when it is in the snapshot")
    void contextWindowOnlyWhenKnown() {
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                submit(Map.of("answerable", false, "summary", "Can't say.")));

        engine.run(new AskQuestion("And then?", "and then", WINDOW, AskScope.ALL, "map"), snapshot(null), USER,
                AskRunOptions.none());
        engine.run(new AskQuestion("And then?", "and then", "2026-12-25_sunrise", AskScope.ALL, "map"),
                snapshot(null), USER, AskRunOptions.none());

        List<MessageCreateParams> sent = sentParams();
        assertThat(systemText(sent.get(0)))
                .contains("windowId " + WINDOW);
        assertThat(systemText(sent.get(1)))
                .doesNotContain("The reader is looking at").doesNotContain("2026-12-25");
    }

    // -- time -------------------------------------------------------------------------------

    @Test
    @DisplayName("each call's timeout is the shorter of the per-call timeout and the time left to the deadline: "
            + "20s at the start, 15s once 15 of the 30 seconds are gone, and the loop stops when none are left")
    void callTimeoutIsClampedToTheTimeLeft() {
        AtomicInteger calls = new AtomicInteger();
        List<Duration> timeouts = new CopyOnWriteArrayList<>();
        when(client.createAskMessage(any(), any(), any())).thenAnswer(inv -> {
            RequestOptions options = inv.getArgument(1);
            timeouts.add(options.timeout().orElseThrow().request());
            clock.advance(Duration.ofSeconds(15));
            return toolTurn(tool("t" + calls.incrementAndGet(), "list_windows", Map.of()));
        });

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(timeouts).containsExactly(Duration.ofSeconds(20), Duration.ofSeconds(15));
        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.outcome().turns()).isEqualTo(2);
        assertThat(run.reason()).contains("deadline passed before turn 3");
        verify(client, times(2)).createAskMessage(any(), any(), any());
    }

    @Test
    @DisplayName("deadline boundary: half a second left still makes a call (with a 500ms timeout); none left does not")
    void deadlineBoundary() {
        when(client.createAskMessage(any(), any(), any())).thenAnswer(inv -> {
            clock.advance(Duration.ofMillis(29_500));
            return toolTurn(tool("t", "list_windows", Map.of()));
        }).thenReturn(submit(Map.of("answerable", false, "summary", "Can't say.")));

        AskRun oneLeft = engine.run(question(), snapshot(null), USER, AskRunOptions.none());
        assertThat(oneLeft.outcome().turns()).isEqualTo(2);

        ArgumentCaptor<RequestOptions> options = ArgumentCaptor.forClass(RequestOptions.class);
        verify(client, times(2)).createAskMessage(any(), options.capture(), any());
        assertThat(options.getAllValues().get(1).timeout().orElseThrow().request()).isEqualTo(Duration.ofMillis(500));

        reset(client);
        when(client.createAskMessage(any(), any(), any())).thenAnswer(inv -> {
            clock.advance(Duration.ofSeconds(30));
            return toolTurn(tool("t", "list_windows", Map.of()));
        });
        AskRun noneLeft = engine.run(question(), snapshot(null), USER, AskRunOptions.none());
        assertThat(noneLeft.outcome().turns()).isEqualTo(1);
        assertThat(noneLeft.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
    }

    @Test
    @DisplayName("a slow call cannot outlast the deadline: the engine stops waiting at it even though the call "
            + "itself would take five seconds, and logs the turn as failed")
    void slowCallCannotExceedTheDeadline() {
        properties.setCallTimeoutSeconds(1);
        properties.setDeadlineSeconds(1);
        engineWith(Clock.systemUTC());
        when(client.createAskMessage(any(), any(), any())).thenAnswer(inv -> {
            Thread.sleep(5_000);
            return submit(Map.of("answerable", false, "summary", "Too late."));
        });

        long started = System.nanoTime();
        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());
        long elapsedMs = Duration.ofNanos(System.nanoTime() - started).toMillis();

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("deadline");
        assertThat(elapsedMs).as("elapsed").isLessThan(3_000);
        assertThat(logged).singleElement().satisfies(l -> assertThat(l.succeeded()).isFalse());
        verify(jobRuns).recordQuestion(RUN_ID, false);
    }

    @Test
    @DisplayName("UK midnight mid-conversation: each typed turn is booked to the daily run as of that turn, so "
            + "turn 2 goes to the new day's run (the day the spend figure counts it in), while the question "
            + "is counted on the day it started")
    void eachTurnIsBookedToTheDailyRunAsOfThatTurn() {
        // 1st call opens the conversation, 2nd is turn 1, 3rd is turn 2 (after midnight).
        when(jobRuns.dailyRunId()).thenReturn(77L, 77L, 78L);

        AskRun run = run(USER, toolTurn(tool("t", "rank_spots", Map.of())), submit(answer(pick(1, WINDOW))));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.OK);
        assertThat(logged).extracting(Logged::runId).containsExactly(77L, 78L);
        verify(jobRuns).recordQuestion(77L, true);
    }

    @Test
    @DisplayName("if the daily run cannot be resolved for a later turn, that turn is not made: nothing is spent "
            + "that cannot be booked")
    void aRunLookupFailureMidConversationStopsTheConversation() {
        when(jobRuns.dailyRunId()).thenReturn(RUN_ID, RUN_ID).thenThrow(new IllegalStateException("db down"));
        when(client.createAskMessage(any(), any(), any())).thenReturn(
                toolTurn(tool("t", "rank_spots", Map.of())), submit(answer(pick(1, WINDOW))));

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
        assertThat(run.reason()).contains("job run could not be opened");
        assertThat(run.outcome().turns()).isEqualTo(1);
        verify(client, times(1)).createAskMessage(any(), any(), any());
    }

    @Test
    @DisplayName("the gate the engine hands the client is the accounting latch, asked per attempt: a refusal "
            + "from it ends the run with the accounting reason and no turn is logged for the refused call")
    void aGateRefusalEndsTheRunWithoutLoggingATurn() {
        AtomicBoolean open = new AtomicBoolean(true);
        when(jobRuns.accountingAvailable()).thenAnswer(inv -> open.get());
        when(client.createAskMessage(any(), any(), any())).thenAnswer(inv -> {
            AnthropicApiClient.CallGate gate = inv.getArgument(2);
            open.set(false);
            if (!gate.mayCall()) {
                throw new AnthropicApiClient.CallRefusedException();
            }
            return submit(Map.of("answerable", false, "summary", "Can't tell."));
        });

        AskRun run = engine.run(question(), snapshot(null), USER, AskRunOptions.none());

        assertThat(run.accountingUnavailable()).isTrue();
        assertThat(run.outcome().turns()).isZero();
        assertThat(logged).isEmpty();
        verify(jobRuns).recordQuestion(RUN_ID, false);
    }

    @ParameterizedTest
    @ValueSource(strings = {"end_turn", "stop_sequence", "pause_turn"})
    @DisplayName("any non-tool stop reason is FAILED")
    void otherStopReasonsFail(String stopReason) {
        AskRun run = run(USER, AskMessages.message(StopReason.of(stopReason)));

        assertThat(run.outcome().status()).isEqualTo(AskOutcome.Status.FAILED);
    }

    private static int countOccurrences(String text, String needle) {
        int count = 0;
        for (int i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length())) {
            count++;
        }
        return count;
    }

    @Test
    @DisplayName("a Ready conversation's system prompt names the windows its question covers; a typed one, and a "
            + "night-bound Ready one, do not")
    void readyPromptNamesTheCoveredWindows() {
        ReadyQuestion.Offer offer = new ReadyQuestion.Offer("Best spot this weekend?", List.of(WINDOW), null,
                List.of(WINDOW, "2026-10-06_sunrise"));
        when(client.createAskMessage(any(), any(), any())).thenReturn(submit(answer(pick(1, WINDOW))));

        engine.run(question(), snapshot(null), AskUserContext.userLess(), AskRunOptions.ready(READY_RUN_ID,
                ReadyQuestion.BEST_WEEKEND, offer));

        assertThat(systemText(sentParams().getFirst()))
                .contains("The question is about these windows: " + WINDOW + ", 2026-10-06_sunrise.");
    }

    @Test
    @DisplayName("the night-bound Ready question names no covered windows: a night has no spread to read")
    void nightReadyPromptNamesNoWindows() {
        ReadyQuestion.Offer offer = new ReadyQuestion.Offer("Anything for the night sky tonight?",
                List.of("2026-10-05_astro"), null);
        when(client.createAskMessage(any(), any(), any())).thenReturn(submit(Map.of("answerable", false,
                "summary", "Can't say.")));

        engine.run(question(), snapshot(null), AskUserContext.userLess(), AskRunOptions.ready(READY_RUN_ID,
                ReadyQuestion.NIGHT_SKY, offer));

        assertThat(systemText(sentParams().getFirst())).doesNotContain("The question is about these windows");
    }

    /** True when the request goes to this model and its first user message is exactly this question. */
    private static boolean isAskTo(MessageCreateParams p, String questionText, EvaluationModel model) {
        return p != null && model.getModelId().equals(p.model().asString()) && asks(p, questionText);
    }

    /**
     * Stubs the client for a request to the expected model whose first user message is exactly this question, so
     * a wrong model or question yields no canned answer. RequestOptions and the CallGate are built inside the
     * engine on every call, so only their types can be constrained.
     */
    private org.mockito.stubbing.OngoingStubbing<Message> stubAskFor(String questionText, EvaluationModel model) {
        return when(client.createAskMessage(argThat(p -> isAskTo(p, questionText, model)),
                any(RequestOptions.class), any(AnthropicApiClient.CallGate.class)));
    }

    /** Fails unless the engine sent at least one request to this model asking exactly this question. */
    private void verifyAskedFor(String questionText, EvaluationModel model) {
        verify(client, atLeastOnce()).createAskMessage(argThat(p -> isAskTo(p, questionText, model)),
                any(RequestOptions.class), any(AnthropicApiClient.CallGate.class));
    }

    static AskSnapshot twoDaySnapshot(BriefingWindow.Pick todayPick) {
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, todayPick, northumberland(), teesdale()),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null, northumberland(), teesdale())), List.of()));
    }

    /** Today has game-on places; tomorrow holds the given regions. */
    static AskSnapshot todayThenDay2(BriefingWindow.Pick todayPick, BriefingRegion... tomorrow) {
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, todayPick, northumberland(), teesdale()),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null, tomorrow)), List.of()));
    }

    static BriefingRegion weatherRuledOut(String name) {
        return AskFixtures.blankedRegion(name, CoverageReason.STOOD_DOWN);
    }

    @Test
    @DisplayName("a Ready conversation's prompt names a covered day the weather ruled out, by its weekday")
    void readyPromptNamesACoveredDayWithNothing() {
        ReadyQuestion.Offer offer = new ReadyQuestion.Offer("Best spot this weekend?", List.of(WINDOW), null,
                List.of(WINDOW, "2026-10-06_sunset"));
        stubAskFor("Best spot tonight?", EvaluationModel.HAIKU).thenReturn(submit(answer(pick(1, WINDOW))));

        engine.run(question(), todayThenDay2(null, weatherRuledOut("Northumberland"), weatherRuledOut("Teesdale")),
                AskUserContext.userLess(), AskRunOptions.ready(READY_RUN_ID, ReadyQuestion.BEST_WEEKEND, offer));

        verifyAskedFor("Best spot tonight?", EvaluationModel.HAIKU);
        assertThat(systemText(sentParams().getFirst())).contains(
                "Tuesday 6 October has no place worth going to: say so in the summary, naming the day.");
    }

    @Test
    @DisplayName("a typed question names no covered day with nothing, and neither does a night-bound Ready one")
    void typedQuestionNamesNoEmptyDay() {
        stubAskFor("Best spot tonight?", EvaluationModel.HAIKU).thenReturn(submit(answer(pick(1, WINDOW))));

        engine.run(question(), twoDaySnapshot(null), USER, AskRunOptions.none());

        verifyAskedFor("Best spot tonight?", EvaluationModel.HAIKU);
        assertThat(systemText(sentParams().getFirst())).doesNotContain("has no place worth going to");
    }

    @Test
    @DisplayName("a covered day is not empty when a game-on place sits in a window the offer's candidates omit "
            + "(the coastal-high case): the spread, not the candidate ids, decides")
    void gameOnPlaceNotInOfferCandidatesIsNotEmpty() {
        AskSnapshot snapshot = todayThenDay2(null,
                AskFixtures.region("Teesdale", true, AskFixtures.slot(10L, "Hamsterley", 4)));
        ReadyQuestion.Offer offer = new ReadyQuestion.Offer("Best spot at high tide?", List.of(WINDOW), null,
                List.of(WINDOW, "2026-10-06_sunset"));
        stubAskFor("Best spot tonight?", EvaluationModel.HAIKU).thenReturn(submit(answer(pick(1, WINDOW))));

        engine.run(question(), snapshot, AskUserContext.userLess(), AskRunOptions.ready(READY_RUN_ID,
                ReadyQuestion.COASTAL_HIGH, offer));

        verifyAskedFor("Best spot tonight?", EvaluationModel.HAIKU);
        assertThat(systemText(sentParams().getFirst())).doesNotContain("has no place worth going to");
    }

    // -- B9: the stay-home line -----------------------------------------------------------------

    private static final String STAY_HOME_LINE = "Every window this question covers is a stay-home one";

    /** A region with 40 rated places and the given number of 4-star ones (the rest 2-star). */
    private static BriefingRegion stayHomeRegion(String name, long firstId, int fourStars) {
        return AskFixtures.bandedRegion(name, firstId, 0, 40 - fourStars, 0, fourStars);
    }

    private static AskSnapshot twoDays(BriefingWindow.Pick todayPick, BriefingRegion today,
            BriefingRegion tomorrow, BriefingRegion... tomorrowMore) {
        BriefingRegion[] tomorrowAll = new BriefingRegion[tomorrowMore.length + 1];
        tomorrowAll[0] = tomorrow;
        System.arraycopy(tomorrowMore, 0, tomorrowAll, 1, tomorrowMore.length);
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, todayPick, today),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null, tomorrowAll)), List.of()));
    }

    private static final String NO_PICK_LINE = "Every window this question covers is a stay-home one and the "
            + "forecast has no pick among them: open the summary by saying so, then give the places worth going to "
            + "as the picks, as exceptions. An answer with no pick is not shown.";

    private static BriefingWindow.Pick bestPick() {
        return AskFixtures.pick(BriefingWindow.PickKind.BEST, "Northumberland", "A", 1L);
    }

    /** Runs a Ready conversation over both windows and returns the system prompt it sent. */
    private String readyPrompt(ReadyQuestion readyQuestion, AskSnapshot snapshot) {
        ReadyQuestion.Offer offer = new ReadyQuestion.Offer("Best spot this weekend?", List.of(WINDOW), null,
                List.of(WINDOW, "2026-10-06_sunset"));
        stubAskFor("Best spot tonight?", EvaluationModel.HAIKU).thenReturn(submit(answer(pick(1, WINDOW))));

        engine.run(question(), snapshot, AskUserContext.userLess(),
                AskRunOptions.ready(READY_RUN_ID, readyQuestion, offer));

        verifyAskedFor("Best spot tonight?", EvaluationModel.HAIKU);
        return systemText(sentParams().getLast());
    }

    // -- "Sunrise or sunset?" must carry picks ------------------------------------------------------

    private static final String COMPARISON_LINE = "This question compares a sunrise with a sunset.";

    private static final String SUNRISE_WINDOW = AskWindowId.format(TODAY.plusDays(1), TargetType.SUNRISE);

    private static final String SUNSET_WINDOW = AskWindowId.format(TODAY.plusDays(1), TargetType.SUNSET);

    /** Tomorrow's sunrise and sunset, each holding one region. */
    private static AskSnapshot sunriseAndSunset(BriefingRegion sunrise, BriefingRegion sunset) {
        LocalDate date = TODAY.plusDays(1);
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(AskFixtures.day(date,
                AskFixtures.summary(TargetType.SUNRISE,
                        AskFixtures.window(date.atTime(5, 40), DisplayVerdict.WORTH_IT, 4, null), sunrise),
                AskFixtures.summary(TargetType.SUNSET,
                        AskFixtures.window(date.atTime(18, 0), DisplayVerdict.WORTH_IT, 4, null), sunset))),
                List.of()));
    }

    /** A real "Sunrise or sunset?" offer: both windows of one date, which is what the question itself covers. */
    private static ReadyQuestion.Offer amOrPmOffer() {
        return new ReadyQuestion.Offer("Sunrise or sunset tomorrow?", List.of(SUNRISE_WINDOW, SUNSET_WINDOW), null);
    }

    private String readyPrompt(ReadyQuestion readyQuestion, ReadyQuestion.Offer offer, AskSnapshot snapshot) {
        stubAskFor("Best spot tonight?", EvaluationModel.HAIKU).thenReturn(submit(answer(pick(1, SUNSET_WINDOW))));

        engine.run(question(), snapshot, AskUserContext.userLess(),
                AskRunOptions.ready(READY_RUN_ID, readyQuestion, offer));

        verifyAskedFor("Best spot tonight?", EvaluationModel.HAIKU);
        return systemText(sentParams().getLast());
    }

    @Test
    @DisplayName("AM_OR_PM with a 4-star place on a covered window: the comparison-picks line is added, and "
            + "never the stay-home one")
    void amOrPmWithAFourStarPlaceAddsTheComparisonLine() {
        AskSnapshot snapshot = sunriseAndSunset(AskFixtures.bandedRegion("Northumberland", 100, 0, 3, 0, 1),
                AskFixtures.bandedRegion("Teesdale", 300, 0, 3));

        String prompt = readyPrompt(ReadyQuestion.AM_OR_PM, amOrPmOffer(), snapshot);

        assertThat(prompt).contains(COMPARISON_LINE + " Call rank_spots on both windows, say in the summary which "
                + "is the better bet").doesNotContain(STAY_HOME_LINE);
    }

    @Test
    @DisplayName("AM_OR_PM with no 4-star place on either window adds no line: a no-pick answer stands")
    void amOrPmWithNoFourStarPlaceAddsNoLine() {
        AskSnapshot snapshot = sunriseAndSunset(AskFixtures.bandedRegion("Northumberland", 100, 0, 3),
                AskFixtures.bandedRegion("Teesdale", 300, 0, 3));

        assertThat(readyPrompt(ReadyQuestion.AM_OR_PM, amOrPmOffer(), snapshot)).doesNotContain(COMPARISON_LINE);
    }

    @Test
    @DisplayName("AM_OR_PM whose only 4-star place is held back by the sample gate adds no line")
    void amOrPmWithTheOnlyFourStarPlaceHeldBackAddsNoLine() {
        AskSnapshot snapshot = sunriseAndSunset(
                AskFixtures.bandedRegion("Northumberland", false, 100, 0, 3, 0, 1),
                AskFixtures.bandedRegion("Teesdale", 300, 0, 3));

        assertThat(readyPrompt(ReadyQuestion.AM_OR_PM, amOrPmOffer(), snapshot)).doesNotContain(COMPARISON_LINE);
    }

    @Test
    @DisplayName("a 4-star place on the windows adds the line to AM_OR_PM only, never to another Ready question")
    void otherReadyQuestionsNeverCarryTheComparisonLine() {
        AskSnapshot snapshot = sunriseAndSunset(AskFixtures.bandedRegion("Northumberland", 100, 0, 3, 0, 1),
                AskFixtures.bandedRegion("Teesdale", 300, 0, 3, 0, 1));
        ReadyQuestion.Offer offer = new ReadyQuestion.Offer("Best spot?", List.of(SUNRISE_WINDOW, SUNSET_WINDOW),
                null);

        for (ReadyQuestion other : List.of(ReadyQuestion.BEST_WEEKEND, ReadyQuestion.COASTAL_HIGH)) {
            assertThat(readyPrompt(other, offer, snapshot)).doesNotContain(COMPARISON_LINE);
        }
    }

    @Test
    @DisplayName("a typed question never carries the comparison line")
    void typedQuestionNeverCarriesTheComparisonLine() {
        AskSnapshot snapshot = sunriseAndSunset(AskFixtures.bandedRegion("Northumberland", 100, 0, 3, 0, 1),
                AskFixtures.bandedRegion("Teesdale", 300, 0, 3, 0, 1));
        stubAskFor("Best spot tonight?", EvaluationModel.HAIKU).thenReturn(submit(answer(pick(1, SUNSET_WINDOW))));

        engine.run(question(), snapshot, USER_NO_DRIVE, AskRunOptions.none());

        verifyAskedFor("Best spot tonight?", EvaluationModel.HAIKU);
        assertThat(systemText(sentParams().getLast())).doesNotContain(COMPARISON_LINE);
    }

    @Test
    @DisplayName("B9: every covered window stay-home, a BEST pick and some game-on place: the line is added")
    void allStayHomeAddsTheLine() {
        AskSnapshot snapshot = twoDays(bestPick(), stayHomeRegion("Northumberland", 100, 1),
                stayHomeRegion("Teesdale", 300, 1));

        assertThat(readyPrompt(ReadyQuestion.BEST_WEEKEND, snapshot)).contains(STAY_HOME_LINE
                + ": open the summary by saying so, then name the forecast's pick, and any places worth going to "
                + "as exceptions.");
    }

    @Test
    @DisplayName("B9: one window over 5 percent, or exactly 5 percent, adds no line")
    void aWindowAtOrOverFivePercentAddsNoLine() {
        // 3 of 40 is 7.5 percent.
        assertThat(readyPrompt(ReadyQuestion.BEST_WEEKEND, twoDays(bestPick(),
                stayHomeRegion("Northumberland", 100, 1), stayHomeRegion("Teesdale", 300, 3))))
                .doesNotContain(STAY_HOME_LINE);
        // 2 of 40 is exactly 5 percent: a strict less-than.
        assertThat(readyPrompt(ReadyQuestion.BEST_WEEKEND, twoDays(bestPick(),
                stayHomeRegion("Northumberland", 100, 1), stayHomeRegion("Teesdale", 300, 2))))
                .doesNotContain(STAY_HOME_LINE);
    }

    @Test
    @DisplayName("B9: a covered window with no spread, or mostly unlooked-at, adds no line")
    void noSpreadOrMostlyUnlookedAddsNoLine() {
        // No region in scope tomorrow: no spread.
        assertThat(readyPrompt(ReadyQuestion.BEST_WEEKEND, AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, bestPick(), stayHomeRegion("Northumberland", 100, 1)),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null)), List.of())))).doesNotContain(STAY_HOME_LINE);
        // Two of three regions tomorrow are not scored.
        assertThat(readyPrompt(ReadyQuestion.BEST_WEEKEND, twoDays(bestPick(),
                stayHomeRegion("Northumberland", 100, 1), stayHomeRegion("Teesdale", 300, 1),
                AskFixtures.blankedRegion("Cumbria", CoverageReason.UNKNOWN),
                AskFixtures.blankedRegion("Durham", CoverageReason.UNKNOWN)))).doesNotContain(STAY_HOME_LINE);
    }

    @Test
    @DisplayName("B9: COASTAL_HIGH and AM_OR_PM never get the line, though the data would qualify")
    void comparisonAndCoastalQuestionsAddNoLine() {
        AskSnapshot snapshot = twoDays(bestPick(), stayHomeRegion("Northumberland", 100, 1),
                stayHomeRegion("Teesdale", 300, 1));

        assertThat(readyPrompt(ReadyQuestion.COASTAL_HIGH, snapshot)).doesNotContain(STAY_HOME_LINE);
        assertThat(readyPrompt(ReadyQuestion.AM_OR_PM, snapshot)).doesNotContain(STAY_HOME_LINE);
    }

    @Test
    @DisplayName("B9: no BEST pick in the covered set but a game-on place: the no-pick line, never the one that "
            + "names the forecast's pick")
    void noBestPickAddsTheNoPickLine() {
        assertThat(readyPrompt(ReadyQuestion.BEST_WEEKEND, twoDays(null,
                stayHomeRegion("Northumberland", 100, 1), stayHomeRegion("Teesdale", 300, 1))))
                .contains(NO_PICK_LINE)
                .doesNotContain("name the forecast's pick");
    }

    @Test
    @DisplayName("B9: a BEST pick on a window the question does not cover still gives the no-pick line")
    void bestOutsideTheCoveredWindowsAddsTheNoPickLine() {
        AskSnapshot snapshot = AskFixtures.snapshotOf(AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, null, stayHomeRegion("Northumberland", 100, 1)),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null, stayHomeRegion("Teesdale", 300, 1)),
                AskFixtures.sunsetDay(TODAY.plusDays(2), bestPick(), stayHomeRegion("Cumbria", 500, 1))),
                List.of()));

        assertThat(readyPrompt(ReadyQuestion.BEST_WEEKEND, snapshot)).contains(NO_PICK_LINE);
    }

    @Test
    @DisplayName("B9: no BEST pick and the only game-on place held back by the sample gate: a no-pick answer may "
            + "stand, so no line")
    void noBestPickAndNothingPickableAddsNoLine() {
        AskSnapshot snapshot = twoDays(null,
                AskFixtures.bandedRegion("Northumberland", false, 100, 0, 39, 0, 1),
                stayHomeRegion("Teesdale", 300, 0));

        assertThat(readyPrompt(ReadyQuestion.BEST_WEEKEND, snapshot)).doesNotContain(STAY_HOME_LINE);
    }

    @Test
    @DisplayName("B9: every covered window with no game-on place adds no stay-home line, only B2's empty-day one")
    void noGameOnAnywhereLeavesB2Only() {
        String prompt = readyPrompt(ReadyQuestion.BEST_WEEKEND, twoDays(bestPick(),
                stayHomeRegion("Northumberland", 100, 0), stayHomeRegion("Teesdale", 300, 0)));

        assertThat(prompt).doesNotContain(STAY_HOME_LINE)
                .contains("Tuesday 6 October has no place worth going to");
    }

    @Test
    @DisplayName("B9: a typed question and a night-bound Ready one never get the line")
    void typedAndNightBoundAddNoLine() {
        AskSnapshot snapshot = twoDays(bestPick(), stayHomeRegion("Northumberland", 100, 1),
                stayHomeRegion("Teesdale", 300, 1));
        stubAskFor("Best spot tonight?", EvaluationModel.HAIKU).thenReturn(submit(answer(pick(1, WINDOW))));

        engine.run(question(), snapshot, USER, AskRunOptions.none());

        verifyAskedFor("Best spot tonight?", EvaluationModel.HAIKU);
        assertThat(systemText(sentParams().getFirst())).doesNotContain(STAY_HOME_LINE);
        assertThat(readyPrompt(ReadyQuestion.NIGHT_SKY, snapshot)).doesNotContain(STAY_HOME_LINE);
    }

    // -- "tonight" (ask-tonight plan) --------------------------------------------------------

    private boolean isTheCallTimeout(RequestOptions options) {
        return options != null && options.timeout().isPresent()
                && Duration.ofSeconds(properties.getCallTimeoutSeconds())
                        .equals(options.timeout().get().request());
    }

    private String promptSentAt(String instant) {
        clock.set(Instant.parse(instant));
        AskSnapshot base = snapshot(null);
        AskSnapshot withNight = AskNightFixtures.withNights(base, null,
                AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3)));
        String text = "Best spot tonight?";
        when(client.createAskMessage(argThat(p -> isAskTo(p, text, EvaluationModel.HAIKU)),
                argThat(o -> isTheCallTimeout(o)), argThat(g -> g != null && g.mayCall())))
                .thenReturn(submit(answer(pick(1, WINDOW))));
        engine.run(new AskQuestion(text, "best spot tonight", null, AskScope.ALL, "plan"), withNight, USER,
                AskRunOptions.none());
        ArgumentCaptor<MessageCreateParams> sent = ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(client).createAskMessage(sent.capture(), argThat(o -> isTheCallTimeout(o)),
                argThat(g -> g != null));
        return systemText(sent.getValue());
    }

    @Test
    @DisplayName("before today's sunset the prompt reads \"tonight\" as that sunset window")
    void promptBeforeSunsetReadsTheSunset() {
        assertThat(promptSentAt("2026-10-05T12:00:00Z"))
                .contains("means tonight's sunset (windowId " + WINDOW + ")")
                .contains("Leave the night sky out: a line about it is added for you.")
                .doesNotContain("means tonight's night sky");
    }

    @Test
    @DisplayName("after it the prompt reads \"tonight\" as the night sky")
    void promptAfterSunsetReadsTheNightSky() {
        assertThat(promptSentAt("2026-10-05T18:10:00Z"))
                .contains("means tonight's night sky")
                .doesNotContain("means tonight's sunset");
    }

    @Test
    @DisplayName("a follow-up after a night exchange is told the night sky, though the sunset is still ahead")
    void promptAfterANightExchangeReadsTheNightSky() {
        AskSnapshot withNight = AskNightFixtures.withNights(snapshot(null), null,
                AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3)));
        ThreadExchange night = new ThreadExchange("best for stars?", "Bamburgh.",
                List.of(new ThreadExchange.PickRef(1L, "2026-10-05_astro")), List.of(), AskFixtures.GENERATED_AT,
                false);
        String text = "And tonight?";
        when(client.createAskMessage(argThat(p -> p != null
                        && p.messages().getFirst().content().asString().contains("Now the reader asks: \"" + text)),
                argThat(o -> isTheCallTimeout(o)), argThat(g -> g != null && g.mayCall())))
                .thenReturn(submit(Map.of("answerable", false, "summary", "Can't tell.")));

        engine.run(new AskQuestion(text, "and tonight", null, AskScope.ALL, "plan"), withNight, USER,
                AskRunOptions.typed(new AskThread(List.of(night))));

        ArgumentCaptor<MessageCreateParams> sent = ArgumentCaptor.forClass(MessageCreateParams.class);
        verify(client).createAskMessage(sent.capture(), argThat(o -> isTheCallTimeout(o)),
                argThat(g -> g != null));
        assertThat(systemText(sent.getValue())).contains("means tonight's night sky")
                .doesNotContain("means tonight's sunset");
    }

    private AskRun answeredAt(String instant, String text, String normalised, Map<String, Object> submitted) {
        clock.set(Instant.parse(instant));
        AskSnapshot withNight = AskNightFixtures.withNights(snapshot(null), null,
                AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3)));
        when(client.createAskMessage(argThat(p -> isAskTo(p, text, EvaluationModel.HAIKU)),
                argThat(o -> isTheCallTimeout(o)), argThat(g -> g != null && g.mayCall())))
                .thenReturn(toolTurn(tool("r", "rank_spots", Map.of("windowId", WINDOW))), submit(submitted));
        return engine.run(new AskQuestion(text, normalised, null, AskScope.ALL, "plan"), withNight, USER,
                AskRunOptions.none());
    }

    @Test
    @DisplayName("a sunset answer to a plain \"tonight\" gains the night-sky line")
    void sunsetAnswerGainsTheNightSkyLine() {
        AskRun run = answeredAt("2026-10-05T12:00:00Z", "Best spot tonight?", "best spot tonight",
                answer(pick(1, WINDOW)));

        assertThat(run.outcome().answer().summary())
                .isEqualTo("Bamburgh looks best tonight. Meant the stars? Ask about tonight's night sky.");
    }

    @Test
    @DisplayName("after sunset no line is added")
    void noLineAfterSunset() {
        AskRun run = answeredAt("2026-10-05T18:10:00Z", "Best spot tonight?", "best spot tonight",
                answer(pick(1, WINDOW)));

        assertThat(run.outcome().answer().summary()).isEqualTo("Bamburgh looks best tonight.");
    }

    @Test
    @DisplayName("an aurora question gets no line")
    void noLineOnAnAuroraQuestion() {
        AskRun run = answeredAt("2026-10-05T12:00:00Z", "Any aurora tonight?", "any aurora tonight",
                answer(pick(1, WINDOW)));

        assertThat(run.outcome().answer().summary()).isEqualTo("Bamburgh looks best tonight.");
    }

    @Test
    @DisplayName("a pickless tide answer gets no line")
    void noLineOnATideQuestion() {
        String summary = "High water suits Bamburgh at tonight's sunset.";
        AskRun run = answeredAt("2026-10-05T12:00:00Z", TIDE_QUESTION, "is tide right at seaham tonight",
                Map.of("answerable", true, "summary", summary));

        assertThat(run.outcome().answer().summary()).isEqualTo(summary);
    }

    @Test
    @DisplayName("the line follows the prompt even when the sunset passes during the conversation")
    void readingIsTakenOnceForTheConversation() {
        clock.set(Instant.parse("2026-10-05T17:59:00Z"));
        AskSnapshot withNight = AskNightFixtures.withNights(snapshot(null), null,
                AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3)));
        String text = "Best spot tonight?";
        when(client.createAskMessage(argThat(p -> isAskTo(p, text, EvaluationModel.HAIKU)),
                argThat(o -> isTheCallTimeout(o)), argThat(g -> g != null && g.mayCall())))
                .thenAnswer(invocation -> toolTurn(tool("r", "rank_spots", Map.of("windowId", WINDOW))))
                .thenAnswer(invocation -> {
                    clock.set(Instant.parse("2026-10-05T18:01:00Z"));
                    return submit(answer(pick(1, WINDOW)));
                });

        AskRun run = engine.run(new AskQuestion(text, "best spot tonight", null, AskScope.ALL, "plan"), withNight,
                USER, AskRunOptions.none());

        assertThat(run.outcome().answer().summary()).endsWith("Ask about tonight's night sky.");
    }
}
