package com.gregochr.goldenhour.service.ask;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.anthropic.client.AnthropicClient;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.tomakehurst.wiremock.junit5.WireMockExtension;
import com.github.tomakehurst.wiremock.stubbing.Scenario;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.integration.WireMockAnthropicClientTestConfiguration;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.CoverageReason;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.service.evaluation.AnthropicApiClient;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.RegisterExtension;
import org.slf4j.LoggerFactory;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.post;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static com.github.tomakehurst.wiremock.core.WireMockConfiguration.wireMockConfig;
import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * {@link ClaudeAskEngine} held over the wire: the exact bytes of the requests it sends, the scope the
 * Ready lines are judged over, and what a tool call that cannot be run leaves in the reply, the trace
 * and the log. These were written against the engine before it was split into helper classes.
 */
class ClaudeAskEngineSplitTest {

    private static final String PATH = "/v1/messages";
    private static final String WINDOW = "2026-10-05_sunset";
    private static final String TOMORROW_WINDOW = "2026-10-06_sunset";
    private static final long READY_RUN_ID = 900L;
    private static final AskScope TEESDALE = AskScope.of(List.of(5L), Set.of("Teesdale"));
    private static final AskUserContext PRO = new AskUserContext(7L, UserRole.PRO_USER, true);
    private static final String SUBMIT_CANT = "[{\"type\":\"tool_use\",\"id\":\"toolu_s\",\"name\":\"submit_answer\","
            + "\"input\":{\"answerable\":false,\"summary\":\"Can't tell.\"}}]";
    private static final String STAY_HOME_LINE = "Every window this question covers is a stay-home one";
    private static final String COMPARISON_LINE = "This question compares a sunrise with a sunset.";

    @RegisterExtension
    static final WireMockExtension WIRE_MOCK = WireMockExtension.newInstance()
            .options(wireMockConfig().dynamicPort())
            .build();

    private final ObjectMapper json = new ObjectMapper();
    private final AskJobRunService jobRuns = mock(AskJobRunService.class);
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();
    private ClaudeAskEngine engine;

    @BeforeEach
    void setUp() {
        WIRE_MOCK.resetAll();
        AnthropicClient client = new WireMockAnthropicClientTestConfiguration()
                .wireMockAnthropicClient("http://localhost:" + WIRE_MOCK.getPort());
        engine = new ClaudeAskEngine(new AnthropicApiClient(client), new AskProperties(), AskModelFixtures.haiku(),
                jobRuns, mock(DriveTimeResolver.class), new AskAnswerValidator(), new AskPromptBuilder(),
                new ObjectMapper(), Clock.fixed(Instant.parse("2026-10-05T12:00:00Z"), ZoneOffset.UTC),
                AskLocationNames.NONE);
        when(jobRuns.dailyRunId()).thenReturn(5L);
        when(jobRuns.accountingAvailable()).thenReturn(true);
        logs.start();
        ((Logger) LoggerFactory.getLogger(ClaudeAskEngine.class)).addAppender(logs);
    }

    @AfterEach
    void tearDown() {
        ((Logger) LoggerFactory.getLogger(ClaudeAskEngine.class)).detachAppender(logs);
        engine.shutdown();
    }

    // -- the wire ---------------------------------------------------------------------------

    /** Answers the n-th request with the n-th content, each as a {@code tool_use} stop. */
    private static void script(String... contents) {
        String state = Scenario.STARTED;
        for (int i = 0; i < contents.length; i++) {
            String next = "turn" + (i + 2);
            WIRE_MOCK.stubFor(post(urlPathEqualTo(PATH)).inScenario("conversation").whenScenarioStateIs(state)
                    .willSetStateTo(next)
                    .willReturn(aResponse().withStatus(200).withHeader("Content-Type", "application/json")
                            .withBody("{\"id\":\"msg_" + i + "\",\"type\":\"message\",\"role\":\"assistant\","
                                    + "\"model\":\"claude-haiku-4-5-20251001\",\"content\":" + contents[i] + ","
                                    + "\"stop_reason\":\"tool_use\",\"stop_sequence\":null,"
                                    + "\"usage\":{\"input_tokens\":1200,\"output_tokens\":60}}")));
            state = next;
        }
    }

    private static String call(String id, String name, String input) {
        return "{\"type\":\"tool_use\",\"id\":\"" + id + "\",\"name\":\"" + name + "\",\"input\":" + input + "}";
    }

    private static String turn(String... calls) {
        return "[" + String.join(",", calls) + "]";
    }

    /** The request bodies in the order sent, one per line. */
    private static List<String> bodies() {
        return WIRE_MOCK.findAll(postRequestedFor(urlPathEqualTo(PATH))).stream()
                .map(r -> r.getBodyAsString()).collect(Collectors.toList());
    }

    private String systemTail(String body) throws IOException {
        return json.readTree(body).get("system").get(1).get("text").asText();
    }

    private static String golden(String name) throws IOException {
        try (InputStream in = ClaudeAskEngineSplitTest.class
                .getResourceAsStream("/ask/engine-requests/" + name + ".jsonl")) {
            assertThat(in).as(name).isNotNull();
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    private static void assertRequests(String name) throws IOException {
        assertThat(String.join("\n", bodies()) + "\n").isEqualTo(golden(name));
    }

    // -- fixtures ---------------------------------------------------------------------------

    private static BriefingRegion northumberland() {
        return AskFixtures.region("Northumberland", true,
                AskFixtures.coastal(1L, "Bamburgh", 5, "HIGH", true), AskFixtures.slot(2L, "Cheviot Edge", 4));
    }

    private static BriefingRegion teesdale() {
        return AskFixtures.region("Teesdale", true, AskFixtures.slot(10L, "Hamsterley", 4));
    }

    private static BriefingRegion banded(String name, long firstId, int fourStars) {
        return AskFixtures.bandedRegion(name, firstId, 0, 40 - fourStars, 0, fourStars);
    }

    private static BriefingWindow.Pick best() {
        return AskFixtures.pick(BriefingWindow.PickKind.BEST, "Teesdale", "A", 300L);
    }

    private static AskSnapshot twoDays(BriefingWindow.Pick todayPick, List<BriefingRegion> today,
            List<BriefingRegion> tomorrow) {
        DailyBriefingResponse briefing = AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, todayPick, today.toArray(BriefingRegion[]::new)),
                AskFixtures.sunsetDay(TODAY.plusDays(1), null, tomorrow.toArray(BriefingRegion[]::new))),
                List.of(AskFixtures.topic("AURORA", "Aurora tonight", "Kp 6 forecast", TODAY,
                        List.of("Northumberland"))));
        return AskFixtures.snapshotOf(briefing);
    }

    private static AskQuestion question(String windowId, AskScope scope) {
        return new AskQuestion("Best spot tonight?", "best spot tonight", windowId, scope, "plan");
    }

    private static ReadyQuestion.Offer weekendOffer() {
        return new ReadyQuestion.Offer("Best spot this weekend?", List.of(WINDOW), null,
                List.of(WINDOW, TOMORROW_WINDOW));
    }

    private AskRun ready(ReadyQuestion readyQuestion, ReadyQuestion.Offer offer, AskScope scope,
            AskSnapshot snapshot) {
        script(SUBMIT_CANT);
        return engine.run(question(null, scope), snapshot, AskUserContext.userLess(),
                AskRunOptions.ready(READY_RUN_ID, readyQuestion, offer));
    }

    // -- the exact bytes ----------------------------------------------------------------------

    @Test
    @DisplayName("a typed four-turn conversation sends exactly these four requests")
    void typedConversationBytes() throws IOException {
        AskSnapshot snapshot = AskNightFixtures.withNights(
                twoDays(null, List.of(northumberland(), teesdale()), List.of(northumberland(), teesdale())), null,
                AskNightFixtures.astroNight(AskNightFixtures.TONIGHT,
                        AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3)));
        script(turn(call("a", "list_windows", "{}"), call("b", "rank_spots", "{\"limit\":\"x\"}"),
                        call("c", "delete_everything", "{}")),
                turn(call("d", "get_hot_topics", "{}"), call("e", "get_coming_up", "{}")),
                turn(call("f", "look_up_place", "{\"name\":\"Bamburgh\"}"),
                        call("g", "rank_night_spots", "{}"), call("h", "rank_spots", "{\"limit\":2}")),
                SUBMIT_CANT);

        AskRun run = engine.run(question("2026-10-05_astro", AskScope.ALL), snapshot, PRO, AskRunOptions.none());

        assertThat(run.outcome().turns()).isEqualTo(4);
        assertRequests("typed-four-turns");
    }

    @Test
    @DisplayName("a Ready conversation over stay-home windows with a BEST pick sends exactly this request")
    void readyStayHomeBytes() throws IOException {
        ready(ReadyQuestion.BEST_WEEKEND, weekendOffer(), AskScope.ALL,
                twoDays(best(), List.of(banded("Teesdale", 300, 1)), List.of(banded("Northumberland", 100, 1))));

        assertRequests("ready-stay-home");
    }

    // -- the scope the Ready lines are judged over ------------------------------------------

    @Test
    @DisplayName("the empty covered day is judged over the question's own regions")
    void emptyDayUsesTheScope() throws IOException {
        ready(ReadyQuestion.BEST_WEEKEND, weekendOffer(), TEESDALE, twoDays(null,
                List.of(northumberland(), teesdale()),
                List.of(northumberland(), AskFixtures.blankedRegion("Teesdale", CoverageReason.STOOD_DOWN))));

        assertThat(systemTail(bodies().getFirst()))
                .contains("Tuesday 6 October has no place worth going to: say so in the summary, naming the day.");
    }

    @Test
    @DisplayName("the stay-home line is judged over the question's own regions")
    void stayHomeUsesTheScope() throws IOException {
        ready(ReadyQuestion.BEST_WEEKEND, weekendOffer(), TEESDALE, twoDays(best(),
                List.of(banded("Teesdale", 300, 1), northumberland()),
                List.of(banded("Teesdale", 400, 1), northumberland())));

        assertThat(systemTail(bodies().getFirst())).contains(STAY_HOME_LINE);
    }

    @Test
    @DisplayName("the comparison-picks line is judged over the question's own regions")
    void comparisonUsesTheScope() throws IOException {
        ready(ReadyQuestion.AM_OR_PM, new ReadyQuestion.Offer("Sunrise or sunset?",
                        List.of(WINDOW, TOMORROW_WINDOW), null), TEESDALE,
                twoDays(null, List.of(northumberland(), AskFixtures.bandedRegion("Teesdale", 300, 0, 3)),
                        List.of(northumberland(), AskFixtures.bandedRegion("Teesdale", 400, 0, 3))));

        assertThat(systemTail(bodies().getFirst())).doesNotContain(COMPARISON_LINE);
    }

    @Test
    @DisplayName("a stay-home question with no pick to give in its own regions adds no line, whatever another "
            + "region holds")
    void noPickCheckUsesTheScope() throws IOException {
        ready(ReadyQuestion.BEST_WEEKEND, weekendOffer(), TEESDALE, twoDays(null,
                List.of(northumberland(), banded("Teesdale", 300, 0)),
                List.of(northumberland(), banded("Teesdale", 400, 0))));

        assertThat(systemTail(bodies().getFirst())).doesNotContain(STAY_HOME_LINE);
    }

    @Test
    @DisplayName("one game-on place in 22, 4.5 percent, is still a stay-home window")
    void fourAndAHalfPercentIsStayHome() throws IOException {
        ready(ReadyQuestion.BEST_WEEKEND, weekendOffer(), AskScope.ALL, twoDays(best(),
                List.of(AskFixtures.bandedRegion("Teesdale", 300, 0, 21, 0, 1)),
                List.of(AskFixtures.bandedRegion("Northumberland", 100, 0, 21, 0, 1))));

        assertThat(systemTail(bodies().getFirst())).contains("name the forecast's pick");
    }

    @Test
    @DisplayName("an ALSO pick on a covered window is not the BEST BET: the no-pick line, not the pick's")
    void alsoPickIsNotTheBestBet() throws IOException {
        BriefingWindow.Pick also = AskFixtures.pick(BriefingWindow.PickKind.ALSO, "Teesdale", "A", 300L);

        ready(ReadyQuestion.BEST_WEEKEND, weekendOffer(), AskScope.ALL, twoDays(also,
                List.of(banded("Teesdale", 300, 1)), List.of(banded("Northumberland", 100, 1))));

        assertThat(systemTail(bodies().getFirst())).contains("the forecast has no pick among them")
                .doesNotContain("name the forecast's pick");
    }

    @Test
    @DisplayName("an unreadable submit_answer fails the run with the parser's own words")
    void malformedSubmitReason() {
        AskRun run = runTyped(turn(call("a", "submit_answer", "{\"summary\":\"Fine.\"}")));

        assertThat(run.reason())
                .isEqualTo("submit_answer was malformed: 'answerable' is missing or not true/false");
    }

    // -- a tool call that cannot be run -------------------------------------------------------

    /** The text of the i-th tool result the second request replays. */
    private String resultText(int index) throws IOException {
        JsonNode messages = json.readTree(bodies().get(1)).get("messages");
        return messages.get(2).get("content").get(index).get("content").asText();
    }

    private AskRun runTyped(String... contents) {
        script(contents);
        return engine.run(question(null, AskScope.ALL),
                twoDays(null, List.of(northumberland()), List.of(northumberland())), PRO, AskRunOptions.none());
    }

    @Test
    @DisplayName("an unknown tool and unreadable arguments each leave their exact message and one error entry")
    void unknownToolAndBadArguments() throws IOException {
        AskRun run = runTyped(turn(call("a", "delete_everything", "{}"), call("b", "rank_spots", "{\"limit\":\"x\"}")),
                SUBMIT_CANT);

        assertThat(resultText(0)).isEqualTo("Unknown tool 'delete_everything'. The tools are list_windows, "
                + "rank_spots, look_up_place, rank_night_spots, get_hot_topics, get_coming_up and submit_answer.");
        assertThat(resultText(1)).isEqualTo("'limit' must be a whole number.");
        assertThat(run.trace().subList(0, 2)).containsExactly(
                new AskTools.ToolCall("delete_everything", true, 0),
                new AskTools.ToolCall("rank_spots", true, 0));
    }

    @Test
    @DisplayName("a tool that runs is traced once, as the tools recorded it, with the size of its result")
    void successfulToolTrace() throws IOException {
        AskRun run = runTyped(turn(call("a", "list_windows", "{}")), SUBMIT_CANT);

        assertThat(run.trace()).hasSize(2);
        assertThat(run.trace().getFirst())
                .isEqualTo(new AskTools.ToolCall("list_windows", false, resultText(0).length()));
    }

    @Test
    @DisplayName("a tool name of exactly 40 characters is kept whole; 41 are cut to 40 and an ellipsis")
    void clipBoundary() throws IOException {
        String forty = "a".repeat(40);
        String fortyOne = "b".repeat(41);

        AskRun run = runTyped(turn(call("a", forty, "{}"), call("b", fortyOne, "{}")), SUBMIT_CANT);

        assertThat(run.trace().subList(0, 2)).extracting(AskTools.ToolCall::tool)
                .containsExactly(forty, "b".repeat(40) + "…");
        assertThat(resultText(0)).startsWith("Unknown tool '" + forty + "'. ");
        assertThat(resultText(1)).startsWith("Unknown tool '" + "b".repeat(40) + "…'. ");
    }

    @Test
    @DisplayName("a tool that throws is one WARN on the engine's own logger, naming the tool and the cause")
    void thrownToolIsLoggedByTheEngine() throws IOException {
        DriveTimeResolver driveTimes = mock(DriveTimeResolver.class);
        when(driveTimes.getAllMinutes(7L)).thenThrow(new IllegalStateException("drive times down"));
        engine.shutdown();
        engine = new ClaudeAskEngine(new AnthropicApiClient(new WireMockAnthropicClientTestConfiguration()
                .wireMockAnthropicClient("http://localhost:" + WIRE_MOCK.getPort())), new AskProperties(),
                AskModelFixtures.haiku(), jobRuns, driveTimes, new AskAnswerValidator(), new AskPromptBuilder(),
                new ObjectMapper(), Clock.fixed(Instant.parse("2026-10-05T12:00:00Z"), ZoneOffset.UTC),
                AskLocationNames.NONE);

        runTyped(turn(call("a", "rank_spots", "{\"maxDriveMinutes\":60}")), SUBMIT_CANT);

        assertThat(resultText(0)).isEqualTo("The tool could not be run.");
        assertThat(logs.list).filteredOn(e -> e.getLevel() == Level.WARN)
                .extracting(ILoggingEvent::getFormattedMessage)
                .containsExactly("[ASK] Tool rank_spots threw: java.lang.IllegalStateException: drive times down");
    }
}
