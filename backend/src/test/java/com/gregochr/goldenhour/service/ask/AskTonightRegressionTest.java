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
import java.util.List;
import java.util.Locale;
import java.util.Map;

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
 * Run on demand, spending real money (a few pence, about four calls), with:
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

    @Test
    void plainTonightBeforeSunsetIsTonightsSunset() {
        AskAnswer answer = ask("best near home tonight", TOMORROW_SUNRISE, BEFORE_SUNSET, List.of());

        assertThat(answer.picks()).as("picks").isNotEmpty();
        assertThat(answer.picks()).extracting(AskPick::windowId).containsOnly(TONIGHT_SUNSET);
        assertThat(answer.summary().toLowerCase(Locale.ROOT)).contains("sunset");
    }

    @Test
    void starsTonightIsTheNightSky() {
        AskAnswer answer = ask("best for stars tonight", null, BEFORE_SUNSET, List.of());

        assertThat(answer.picks()).as("picks").isNotEmpty();
        assertThat(answer.picks()).extracting(AskPick::windowId).containsOnly(TONIGHT_ASTRO);
    }

    @Test
    void plainTonightAfterSunsetIsTheNightSky() {
        AskAnswer answer = ask("best near home tonight", null, AFTER_SUNSET, List.of());

        assertThat(answer.picks()).as("picks").isNotEmpty();
        assertThat(answer.picks()).extracting(AskPick::windowId).containsOnly(TONIGHT_ASTRO);
    }

    @Test
    void plainTonightAfterASunriseExchangeIsTheSunset() {
        ThreadExchange sunrise = new ThreadExchange("best spot for tomorrow's sunrise?",
                "Bamburgh is worth it at tomorrow's sunrise.",
                List.of(new ThreadExchange.PickRef(1L, TOMORROW_SUNRISE)), List.of(), AskFixtures.GENERATED_AT, false);

        AskAnswer answer = ask("and what about tonight?", null, BEFORE_SUNSET, List.of(sunrise));

        assertThat(answer.picks()).as("picks").isNotEmpty();
        assertThat(answer.picks()).extracting(AskPick::windowId).containsOnly(TONIGHT_SUNSET);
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
