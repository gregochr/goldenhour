package com.gregochr.goldenhour.service.ask;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingWindow;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.service.DriveTimeResolver;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;
import java.util.List;

import static com.gregochr.goldenhour.service.ask.AskFixtures.TODAY;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/** Edge cases of {@link StubAskEngine}'s thread answer (the follow-up that ranks earlier picks). */
class StubAskEngineThreadTest {

    private static final String TODAY_SUNSET = "2026-10-05_sunset";
    private static final String TOMORROW_SUNRISE = "2026-10-06_sunrise";
    private static final AskUserContext USER = new AskUserContext(7L, UserRole.PRO_USER, true);

    private final StubAskEngine engine = new StubAskEngine(new AskAnswerValidator(),
            mock(DriveTimeResolver.class), new ObjectMapper());

    private static AskSnapshot snapshot() {
        BriefingRegion coast = AskFixtures.region("Coast", true,
                AskFixtures.coastal(1L, "Whitby", 5, "HIGH", true),
                AskFixtures.coastal(2L, "Saltburn", 4, "LOW", false),
                AskFixtures.slot(3L, "Inland Edge", 4),
                AskFixtures.slot(4L, "Poor Moor", 2),
                AskFixtures.wood(5L, "Hollin Wood", 5));
        BriefingDay today = AskFixtures.sunsetDay(TODAY, null, coast);
        BriefingWindow sunrise = AskFixtures.window(TODAY.plusDays(1).atTime(6, 0),
                DisplayVerdict.WORTH_IT, 4, null);
        BriefingDay tomorrow = AskFixtures.day(TODAY.plusDays(1), AskFixtures.summary(TargetType.SUNRISE, sunrise,
                AskFixtures.region("Coast", true, AskFixtures.slot(1L, "Whitby", 4))));
        return AskFixtures.snapshotOf(AskFixtures.briefing(List.of(today, tomorrow), List.of()));
    }

    private AskRun run(String text, ThreadExchange.PickRef... picks) {
        AskRunOptions options = AskRunOptions.typed(new AskThread(List.of(new ThreadExchange(
                "Where is the best spot?", "Whitby.", List.of(picks), List.of(),
                LocalDateTime.of(2026, 10, 5, 12, 0), false))));
        return engine.run(new AskQuestion(text, text.toLowerCase(), null, AskScope.ALL, "plan"), snapshot(),
                USER, options);
    }

    @Test
    @DisplayName("more than three earlier picks are cut to three, the summary joining them with 'then' and 'and'")
    void cutsToThreeDistinctPlaces() {
        AskRun run = run("Rank those", new ThreadExchange.PickRef(1L, TODAY_SUNSET),
                new ThreadExchange.PickRef(1L, TOMORROW_SUNRISE), new ThreadExchange.PickRef(2L, TODAY_SUNSET),
                new ThreadExchange.PickRef(3L, TODAY_SUNSET), new ThreadExchange.PickRef(5L, TODAY_SUNSET));

        assertThat(run.outcome().answer().picks()).hasSize(3);
        assertThat(run.outcome().answer().summary())
                .startsWith("Of your earlier options, ")
                .contains(", then ").contains(" and ").endsWith(".");
    }

    @Test
    @DisplayName("a thread whose picks are none still eligible falls through to the ordinary script")
    void noEligibleEarlierPickFallsThrough() {
        AskRun run = run("Rank those", new ThreadExchange.PickRef(4L, TODAY_SUNSET));

        assertThat(run.outcome().answer().summary()).doesNotStartWith("Of your earlier options");
        assertThat(run.trace()).extracting(AskTools.ToolCall::tool).contains("rank_spots");
    }
}
