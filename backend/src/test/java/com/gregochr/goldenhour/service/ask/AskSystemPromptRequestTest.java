package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.service.ask.AskPromptBuilder.StayHome;
import com.gregochr.goldenhour.service.ask.AskPromptBuilder.SystemPromptRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/** Unit tests for {@link AskPromptBuilder.SystemPromptRequest} and the short {@code systemPrompt} conveniences. */
class AskSystemPromptRequestTest {

    private static final LocalDate MONDAY = LocalDate.of(2026, 10, 5);

    private final AskPromptBuilder builder = new AskPromptBuilder();

    private final AskSnapshot.Window window = new AskSnapshot.Window("2026-10-10_sunrise",
            LocalDate.of(2026, 10, 10), TargetType.SUNRISE, LocalDateTime.of(2026, 10, 10, 6, 0), null, null, null,
            List.of());

    @Test
    @DisplayName("of: today, scope and hasUser are set; everything else is null, false or empty")
    void ofSetsOnlyTheThreeArguments() {
        AskScope scope = TestScopes.of("Teesdale");

        SystemPromptRequest request = SystemPromptRequest.of(MONDAY, scope, true);

        assertThat(request.today()).isEqualTo(MONDAY);
        assertThat(request.scope()).isEqualTo(scope);
        assertThat(request.hasUser()).isTrue();
        assertThat(request.contextWindow()).isNull();
        assertThat(request.contextNight()).isNull();
        assertThat(request.tonight()).isNull();
        assertThat(request.hasThread()).isFalse();
        assertThat(request.coveredWindowIds()).isEmpty();
        assertThat(request.warningsInForce()).isFalse();
        assertThat(request.emptyDates()).isEmpty();
        assertThat(request.stayHome()).isEqualTo(StayHome.NONE);
    }

    @Test
    @DisplayName("each with method sets only its own field or fields")
    void eachWithMethodSetsOnlyItsField() {
        SystemPromptRequest base = SystemPromptRequest.of(MONDAY, TestScopes.of(), false);
        AskSnapshot.Night night = AskNightFixtures.astroNight(MONDAY);
        List<String> covered = List.of("2026-10-10_sunrise");
        List<LocalDate> empty = List.of(LocalDate.of(2026, 10, 10));

        assertThat(base.withContextWindow(window))
                .isEqualTo(new SystemPromptRequest(MONDAY, base.scope(), window, null, null, false, false,
                        List.of(), false, List.of(), StayHome.NONE, false, null));
        assertThat(base.withContextNight(night, MONDAY))
                .isEqualTo(new SystemPromptRequest(MONDAY, base.scope(), null, night, MONDAY, false, false,
                        List.of(), false, List.of(), StayHome.NONE, false, null));
        assertThat(base.withThread(true))
                .isEqualTo(new SystemPromptRequest(MONDAY, base.scope(), null, null, null, false, true,
                        List.of(), false, List.of(), StayHome.NONE, false, null));
        assertThat(base.covering(covered))
                .isEqualTo(new SystemPromptRequest(MONDAY, base.scope(), null, null, null, false, false,
                        covered, false, List.of(), StayHome.NONE, false, null));
        assertThat(base.withWarningsInForce(true))
                .isEqualTo(new SystemPromptRequest(MONDAY, base.scope(), null, null, null, false, false,
                        List.of(), true, List.of(), StayHome.NONE, false, null));
        assertThat(base.withEmptyDates(empty))
                .isEqualTo(new SystemPromptRequest(MONDAY, base.scope(), null, null, null, false, false,
                        List.of(), false, empty, StayHome.NONE, false, null));
        for (StayHome line : new StayHome[] {StayHome.WITH_PICK, StayHome.WITHOUT_PICK}) {
            assertThat(base.withStayHome(line))
                    .isEqualTo(new SystemPromptRequest(MONDAY, base.scope(), null, null, null, false, false,
                            List.of(), false, List.of(), line, false, null));
        }
        QuestionWindows.TonightReading reading = QuestionWindows.TonightReading.NIGHT_SKY;
        assertThat(base.withTonightReading(reading))
                .isEqualTo(new SystemPromptRequest(MONDAY, base.scope(), null, null, null, false, false,
                        List.of(), false, List.of(), StayHome.NONE, false, reading));
        assertThat(base.withComparisonPicks(true))
                .isEqualTo(new SystemPromptRequest(MONDAY, base.scope(), null, null, null, false, false,
                        List.of(), false, List.of(), StayHome.NONE, true, null));
        assertThat(base).isEqualTo(SystemPromptRequest.of(MONDAY, base.scope(), false));
    }

    @Test
    @DisplayName("a null list in the canonical constructor reads back as an empty list")
    void nullListsReadAsEmpty() {
        SystemPromptRequest request = new SystemPromptRequest(MONDAY, TestScopes.of(), null, null, null, false,
                false, null, false, null, null, false, null);

        assertThat(request.stayHome()).isEqualTo(StayHome.NONE);
        assertThat(request.tonightReading()).isEqualTo(QuestionWindows.TonightReading.NONE);

        assertThat(request.coveredWindowIds()).isEmpty();
        assertThat(request.emptyDates()).isEmpty();
        assertThat(SystemPromptRequest.of(MONDAY, TestScopes.of(), false).covering(null).coveredWindowIds())
                .isEmpty();
        assertThat(SystemPromptRequest.of(MONDAY, TestScopes.of(), false).withEmptyDates(null).emptyDates())
                .isEmpty();
    }

    @Test
    @DisplayName("the short conveniences are byte for byte the prompt of the equivalent request")
    void conveniencesEqualTheRequestForm() {
        for (boolean hasUser : new boolean[] {true, false}) {
            assertThat(builder.systemPrompt(MONDAY, TestScopes.of("Teesdale"), window, hasUser))
                    .isEqualTo(builder.systemPrompt(SystemPromptRequest.of(MONDAY, TestScopes.of("Teesdale"), hasUser)
                            .withContextWindow(window)));
            assertThat(builder.systemPrompt(MONDAY, TestScopes.of("Teesdale"), window, hasUser, true))
                    .isEqualTo(builder.systemPrompt(SystemPromptRequest.of(MONDAY, TestScopes.of("Teesdale"), hasUser)
                            .withContextWindow(window).withThread(true)));
        }
    }

    @Test
    @DisplayName("systemPrompt(request) is the two blocks joined, with every optional line present")
    void promptIsTheBlocksJoined() {
        SystemPromptRequest request = SystemPromptRequest.of(MONDAY, TestScopes.of(), true)
                .withContextWindow(window).withContextNight(AskNightFixtures.astroNight(MONDAY), MONDAY)
                .withThread(true).covering(List.of("2026-10-10_sunrise")).withWarningsInForce(true)
                .withEmptyDates(List.of(LocalDate.of(2026, 10, 10))).withStayHome(StayHome.WITH_PICK);

        AskPromptBuilder.SystemPrompt blocks = builder.systemPromptBlocks(request);

        assertThat(builder.systemPrompt(request)).isEqualTo(blocks.text());
        assertThat(blocks.dynamicPart())
                .contains("The question is about these windows: 2026-10-10_sunrise")
                .contains("Saturday 10 October has no place worth going to")
                .contains(AskPromptBuilder.STAY_HOME_LINE)
                .contains("looking at Saturday 10 October sunrise")
                .contains("looking at tonight's astro night")
                .contains(AskPromptBuilder.WARNING_RULES.strip().substring(0, 40))
                .contains(AskPromptBuilder.THREAD_RULES.strip().substring(0, 40));
    }
}
