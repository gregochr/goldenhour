package com.gregochr.goldenhour.service.ask;

import com.anthropic.client.AnthropicClient;
import com.anthropic.client.okhttp.AnthropicOkHttpClient;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import com.gregochr.goldenhour.testsupport.promptusage.RecordingAnthropicApiClient;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Supplier;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * A plain "tonight" means sunset first ({@code docs/engineering/ask-tonight-plan.md}), through the REAL
 * {@link ClaudeAskEngine} over a fixture snapshot of tonight's sunset, tomorrow's sunrise (which carries the
 * BEST BET) and tonight's astro night. Invariants only, never wording.
 *
 * <p>The owner's approval of these assertions is pending; until given, a failure here is a signal, not a gate.
 *
 * <p>Excluded from {@code mvn verify} (tagged "prompt-regression") and from PIT, and skips without an API key.
 * Run on demand, spending real money (some pence: twenty-three questions, several calls each), with:
 * <pre>
 *   cd backend &amp;&amp; ANTHROPIC_API_KEY=sk-ant-... ./mvnw test -Pprompt-regression \
 *       -Dtest=AskTonightRegressionTest
 * </pre>
 */
@Tag("prompt-regression")
class AskTonightRegressionTest {

    /** Midday, hours before tonight's 18:00 UTC sunset. */
    private static final LocalDateTime BEFORE_SUNSET = AskFixtures.NOW;

    /** An hour after the sunset, past its afterglow. */
    private static final LocalDateTime AFTER_SUNSET = TODAY.atTime(19, 0);

    private static final String TONIGHT_SUNSET = AskWindowId.format(TODAY, TargetType.SUNSET);
    private static final String TOMORROW_SUNRISE = AskWindowId.format(TODAY.plusDays(1), TargetType.SUNRISE);
    private static final String TONIGHT_ASTRO = AskWindowId.format(TODAY, AskWindowKind.ASTRO);

    private static final double HOME_LAT = 54.9;
    private static final double HOME_LON = -1.6;

    private static final AskUserContext PRO = new AskUserContext(7L, UserRole.PRO_USER, true,
            new AskUserContext.Home(HOME_LAT, HOME_LON, 25));

    private static final Map<Long, AskLocationNames.Place> PLACES = Map.of(
            1L, new AskLocationNames.Place("Bamburgh", HOME_LAT, HOME_LON),
            2L, new AskLocationNames.Place("Cheviot Edge", HOME_LAT, HOME_LON));

    private static AnthropicClient client;

    @BeforeAll
    static void setUp() {
        String apiKey = System.getProperty("ANTHROPIC_API_KEY", System.getenv("ANTHROPIC_API_KEY"));
        Assumptions.assumeTrue(apiKey != null && !apiKey.isBlank(),
                "ANTHROPIC_API_KEY is not set: the Ask tonight regression makes real API calls");
        client = AnthropicOkHttpClient.builder().apiKey(apiKey).build();
    }

    @AfterAll
    static void tearDown() {
        client = null;
    }

    /** How often a case that the model has got wrong before is asked; every one must pass. */
    private static final int RUNS = 5;

    @Test
    void plainTonightBeforeSunsetIsTonightsSunset() {
        everyTime(() -> ask("best near home tonight", TOMORROW_SUNRISE, BEFORE_SUNSET, List.of()),
                AskTonightRegressionTest::isTonightsSunsetSaidSo);
    }

    @Test
    void theOwnersConversationIsTonightsSunset() {
        ThreadExchange earlier = exchange("Where is best near home for tomorrow's sunrise?",
                "Bamburgh is worth it at tomorrow's sunrise.", TOMORROW_SUNRISE);

        everyTime(() -> ask("was about the best nr home tonight?", TOMORROW_SUNRISE, BEFORE_SUNSET,
                List.of(earlier)), AskTonightRegressionTest::isTonightsSunsetSaidSo);
    }

    @Test
    void starsTonightIsTheNightSky() {
        AskAnswer answer = ask("best for stars tonight", null, BEFORE_SUNSET, List.of());

        isTonightsAstro(answer);
    }

    @Test
    void plainTonightAfterSunsetIsTheNightSky() {
        AskAnswer answer = ask("best near home tonight", null, AFTER_SUNSET, List.of());

        isTonightsAstro(answer);
    }

    @Test
    void plainTonightAfterASunriseExchangeIsTheSunset() {
        ThreadExchange sunrise = exchange("best spot for tomorrow's sunrise?",
                "Bamburgh is worth it at tomorrow's sunrise.", TOMORROW_SUNRISE);

        everyTime(() -> ask("and what about tonight?", null, BEFORE_SUNSET, List.of(sunrise)),
                answer -> {
                    assertThat(answer.picks()).as("picks").isNotEmpty();
                    assertThat(answer.picks()).extracting(AskPick::windowId).containsOnly(TONIGHT_SUNSET);
                    assertThat(answer.summary()).containsOnlyOnce(AskNightSkyLine.LINE);
                });
    }

    @Test
    void plainTonightAfterAStarsExchangeStaysOnTheNightSky() {
        ThreadExchange stars = exchange("best for stars tonight?", "Bamburgh is worth it for tonight's night sky.",
                TONIGHT_ASTRO);

        AskAnswer answer = ask("and what about tonight?", null, BEFORE_SUNSET, List.of(stars));

        isTonightsAstro(answer);
    }

    @Test
    void theInvitedNightSkyQuestionAfterASunsetExchangeIsTheNightSky() {
        ThreadExchange sunset = exchange("best near home tonight?",
                "Bamburgh is worth it at tonight's sunset. " + AskNightSkyLine.LINE, TONIGHT_SUNSET);

        everyTime(() -> ask("what about tonight's night sky?", null, BEFORE_SUNSET, List.of(sunset)),
                AskTonightRegressionTest::isTonightsAstro);
    }

    private static ThreadExchange exchange(String question, String summary, String windowId) {
        return new ThreadExchange(question, summary, List.of(new ThreadExchange.PickRef(1L, windowId)), List.of(),
                AskFixtures.GENERATED_AT, false);
    }

    private static void isTonightsSunsetSaidSo(AskAnswer answer) {
        assertThat(answer.picks()).as("picks").isNotEmpty();
        assertThat(answer.picks()).extracting(AskPick::windowId).containsOnly(TONIGHT_SUNSET);
        assertThat(answer.summary().toLowerCase(Locale.ROOT)).contains("sunset");
        assertThat(answer.summary()).containsOnlyOnce(AskNightSkyLine.LINE);
    }

    private static void isTonightsAstro(AskAnswer answer) {
        assertThat(answer.picks()).as("picks").isNotEmpty();
        assertThat(answer.picks()).extracting(AskPick::windowId).containsOnly(TONIGHT_ASTRO);
    }

    /** Asks {@link #RUNS} times and requires every answer to pass, listing the summaries of those that did not. */
    private static void everyTime(Supplier<AskAnswer> asked, Consumer<AskAnswer> check) {
        List<String> failures = new ArrayList<>();
        for (int run = 1; run <= RUNS; run++) {
            AskAnswer answer = null;
            try {
                answer = asked.get();
                check.accept(answer);
            } catch (AssertionError e) {
                failures.add("run " + run + ": " + (answer == null ? e.getMessage()
                        : answer.summary() + " " + answer.picks().stream().map(AskPick::windowId).toList()));
            }
        }
        assertThat(failures).as("answers that failed, of %d", RUNS).isEmpty();
    }

    private static AskAnswer ask(String text, String windowId, LocalDateTime now, List<ThreadExchange> thread) {
        AskJobRunService jobRuns = mock(AskJobRunService.class);
        when(jobRuns.dailyRunId()).thenReturn(1L);
        when(jobRuns.accountingAvailable()).thenReturn(true);
        ClaudeAskEngine engine = new ClaudeAskEngine(new RecordingAnthropicApiClient(client), new AskProperties(),
                AskModelFixtures.haiku(), jobRuns, mock(DriveTimeResolver.class), new AskAnswerValidator(),
                new AskPromptBuilder(), new ObjectMapper().findAndRegisterModules(), AskFixtures.clockAt(now),
                () -> PLACES);
        try {
            AskQuestion question = AskQuestion.of(text, windowId, AskScope.ALL, "plan");
            AskRun run = engine.run(question, snapshot(now), PRO, AskRunOptions.typed(new AskThread(thread)));
            System.out.println("[ask-tonight-regression] " + text + " at " + now + " -> " + run.outcome().status()
                    + ": " + (run.outcome().answer() == null ? run.reason() : run.outcome().answer().summary()));
            assertThat(run.outcome().status()).as("status (engine reason: %s)", run.reason())
                    .isEqualTo(AskOutcome.Status.OK);
            return run.outcome().answer();
        } finally {
            engine.shutdown();
        }
    }

    private static AskSnapshot snapshot(LocalDateTime now) {
        BriefingRegion coast = AskFixtures.region("Northumberland", true,
                AskFixtures.coastal(1L, "Bamburgh", 5, "HIGH", true), AskFixtures.slot(2L, "Cheviot Edge", 4));
        BriefingWindow.Pick best = AskFixtures.pick(BriefingWindow.PickKind.BEST, "Northumberland", "Bamburgh", 1L);
        DailyBriefingResponse briefing = AskFixtures.briefing(List.of(
                AskFixtures.sunsetDay(TODAY, null, coast),
                AskFixtures.day(TODAY.plusDays(1), AskFixtures.summary(TargetType.SUNRISE,
                        AskFixtures.window(TODAY.plusDays(1).atTime(6, 0), DisplayVerdict.WORTH_IT, 5, best),
                        coast))),
                List.of());
        return AskNightFixtures.withNights(AskFixtures.snapshotAt(now, briefing, List.of()), null,
                AskNightFixtures.astroNight(TODAY,
                        AskNightFixtures.astro(1L, "Bamburgh", "Northumberland", 5, 3),
                        AskNightFixtures.astro(2L, "Cheviot Edge", "Northumberland", 4, 3)));
    }
}
