package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.AskReadyAnswerEntity;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.repository.AskReadyAnswerRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Every column {@link AskReadyStore} writes to {@code ask_ready_answer}, pinned to a literal over a table of
 * inputs with each nullable one both present and absent.
 */
@DataJpaTest
class AskReadyStoreColumnsTest {

    private static final Instant NOW = Instant.parse("2026-10-05T12:00:00Z");
    private static final LocalDateTime BUILT = LocalDateTime.of(2026, 10, 5, 5, 2, 11);
    private static final String VERSION = "n1;2026-10-05=1760000000000";
    private static final String BARE = "{\"answerable\":true,\"summary\":\"S.\",\"picks\":[],\"events\":[],"
            + "\"missing\":null,\"windows\":[]";
    private static final ReadyQuestion.Offer SOLAR = new ReadyQuestion.Offer("Solar?",
            List.of("2026-10-10_sunrise", "2026-10-10_sunset"), "2026-10-10_sunrise",
            List.of("2026-10-10_sunset", "2026-10-11_sunrise"));
    private static final ReadyQuestion.Offer NIGHT = new ReadyQuestion.Offer("Night?",
            List.of("2026-10-05_astro"), null, List.of("2026-10-05_astro"));
    private static final ReadyQuestion.Offer EVENTS = new ReadyQuestion.Offer("Events?", List.of(), null, List.of());

    @Autowired
    private AskReadyAnswerRepository repository;

    private void write(String scopeKey, ReadyQuestion question, ReadyQuestion.Offer offer,
            Long pipelineRunId, String astroVersion, EvaluationModel model) {
        new AskReadyStore(repository, Clock.fixed(NOW, ZoneOffset.UTC)).upsert(new AskReadyStore.Write(
                scopeKey, question, offer, new AskAnswer(true, "S.", List.of(), List.of(), null), BUILT,
                pipelineRunId, astroVersion, model));
    }

    static Stream<Arguments> writes() {
        String covered = ",\"coveredWindowIds\":[\"2026-10-10_sunset\",\"2026-10-11_sunrise\"]";
        String version = ",\"astroVersion\":\"" + VERSION + "\"";
        String solarIds = "2026-10-10_sunrise,2026-10-10_sunset";
        return Stream.of(
                Arguments.of("ALL", ReadyQuestion.BEST_WEEKEND, SOLAR, 42L, null, EvaluationModel.HAIKU,
                        solarIds, BARE + covered + "}"),
                Arguments.of("3", ReadyQuestion.BEST_NEXT, SOLAR, null, VERSION, null,
                        solarIds, BARE + version + covered + "}"),
                Arguments.of("ALL", ReadyQuestion.NIGHT_SKY, NIGHT, null, VERSION, EvaluationModel.HAIKU_55,
                        "2026-10-05_astro", BARE + version + "}"),
                Arguments.of("3", ReadyQuestion.NIGHT_SKY, NIGHT, 7L, null, null,
                        "2026-10-05_astro", BARE + "}"),
                Arguments.of("ALL", ReadyQuestion.RARE_EVENTS, EVENTS, null, null, EvaluationModel.SONNET,
                        "", BARE + "}"));
    }

    @ParameterizedTest(name = "{0} {1} run={3} version={4} model={5}")
    @MethodSource("writes")
    @DisplayName("each column holds exactly what was given")
    void everyColumn(String scopeKey, ReadyQuestion question, ReadyQuestion.Offer offer, Long pipelineRunId,
            String astroVersion, EvaluationModel model, String windowIds, String json) {
        write(scopeKey, question, offer, pipelineRunId, astroVersion, model);

        assertThat(repository.findAll()).singleElement().satisfies(row ->
                assertRow(row, scopeKey, question, offer.text(), windowIds, pipelineRunId, json, model));
    }

    @Test
    @DisplayName("a second write of the same key overwrites every column, a null included")
    void anUpdateOverwritesEveryColumn() {
        write("ALL", ReadyQuestion.BEST_NEXT, SOLAR, 42L, VERSION, EvaluationModel.HAIKU);
        Long id = repository.findAll().getFirst().getId();

        write("ALL", ReadyQuestion.BEST_NEXT, EVENTS, null, null, null);

        assertThat(repository.findAll()).singleElement().satisfies(row -> {
            assertThat(row.getId()).isEqualTo(id);
            assertRow(row, "ALL", ReadyQuestion.BEST_NEXT, "Events?", "", null, BARE + "}", null);
        });
    }

    private static void assertRow(AskReadyAnswerEntity row, String scopeKey, ReadyQuestion question, String text,
            String windowIds, Long pipelineRunId, String json, EvaluationModel model) {
        assertThat(row.getScopeKey()).isEqualTo(scopeKey);
        assertThat(row.getQuestionId()).isEqualTo(question.name());
        assertThat(row.getQuestionText()).isEqualTo(text);
        assertThat(row.getWindowIds()).isEqualTo(windowIds);
        assertThat(row.getBriefingGeneratedAt()).isEqualTo(BUILT);
        assertThat(row.getPipelineRunId()).isEqualTo(pipelineRunId);
        assertThat(row.getAnswerJson()).isEqualTo(json);
        assertThat(row.getEvaluationModel()).isEqualTo(model);
        assertThat(row.getCreatedAt()).isEqualTo(NOW);
    }
}
