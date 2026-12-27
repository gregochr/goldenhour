package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.AskReadyAnswerEntity;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.repository.AskReadyAnswerRepository;
import com.gregochr.goldenhour.repository.JobRunRepository;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * {@link AskReadyStore} and the two repositories B3 reads, on H2 with the schema generated from the
 * entity annotations (no Flyway, no Docker; V165 itself is proved by the Testcontainers test in CI):
 * the unique key makes the write an idempotent upsert, a stored answer keeps its freshness record, a
 * bad row is dropped rather than thrown, and the per-day ceiling's count is exact at its boundaries.
 */
@DataJpaTest
class AskReadyStoreTest {

    private static final Instant NOW = Instant.parse("2026-10-05T12:00:00Z");
    private static final LocalDateTime BUILT = LocalDateTime.of(2026, 10, 5, 5, 2, 11);

    @Autowired
    private AskReadyAnswerRepository repository;
    @Autowired
    private JobRunRepository jobRuns;

    private AskReadyStore store() {
        return new AskReadyStore(repository, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    /** Writes an answer that is not night-bound. */
    private void upsert(String scopeKey, ReadyQuestion question, ReadyQuestion.Offer offer, AskAnswer answer,
            LocalDateTime built, Long runId, EvaluationModel model) {
        store().upsert(new AskReadyStore.Write(scopeKey, question, offer, answer, built, runId, null, model));
    }

    private static AskAnswer answer(String summary) {
        AskPick pick = new AskPick(1, 1L, "Bamburgh", "Northumberland", LocalDate.of(2026, 10, 10),
                AskWindowKind.SUNSET, "2026-10-10_sunset", "Clear sky.", 5, DisplayVerdict.WORTH_IT.name());
        AskEvent event = new AskEvent("ECLIPSE", "Partial solar eclipse", LocalDate.of(2026, 10, 14),
                "Visible.", "Certified solar filter on the lens");
        return new AskAnswer(true, summary, List.of(pick), List.of(event), null);
    }

    private static ReadyQuestion.Offer offer(String text) {
        return new ReadyQuestion.Offer(text, List.of("2026-10-10_sunrise", "2026-10-10_sunset"), null);
    }

    @Test
    @DisplayName("an answer round-trips with each pick's rating and verdict at answer time, the event's "
            + "safety note, the question text and its windows")
    void roundTrip() {
        upsert("ALL", ReadyQuestion.BEST_WEEKEND, offer("Best spot this weekend?"), answer("First."),
                BUILT, 42L, EvaluationModel.HAIKU);

        List<AskReadyStore.Stored> found = store().findScope("ALL");

        assertThat(found).singleElement().satisfies(s -> {
            assertThat(s.questionId()).isEqualTo("BEST_WEEKEND");
            assertThat(s.questionText()).isEqualTo("Best spot this weekend?");
            assertThat(s.windowIds()).containsExactly("2026-10-10_sunrise", "2026-10-10_sunset");
            assertThat(s.briefingGeneratedAt()).isEqualTo(BUILT);
            assertThat(s.answer().picks().getFirst().ratingAtAnswer()).isEqualTo(5);
            assertThat(s.answer().picks().getFirst().verdictAtAnswer()).isEqualTo("WORTH_IT");
            assertThat(s.answer().picks().getFirst().date().toString()).isEqualTo("2026-10-10");
            assertThat(s.answer().events().getFirst().safetyNote())
                    .isEqualTo("Certified solar filter on the lens");
        });
        assertThat(repository.findAll()).singleElement().satisfies(row -> {
            assertThat(row.getPipelineRunId()).isEqualTo(42L);
            assertThat(row.getCreatedAt()).isEqualTo(NOW);
            assertThat(row.getAnswerJson()).contains("\"2026-10-10\"");
        });
    }

    @Test
    @DisplayName("an upsert writes the model that wrote the answer, an update overwrites it, and Stored "
            + "exposes it")
    void upsertWritesAndOverwritesTheModel() {
        upsert("ALL", ReadyQuestion.BEST_NEXT, offer("Best spot tonight?"), answer("First."), BUILT, 1L,
                EvaluationModel.HAIKU);

        assertThat(repository.findAll()).singleElement()
                .satisfies(row -> assertThat(row.getEvaluationModel()).isEqualTo(EvaluationModel.HAIKU));
        assertThat(store().findScope("ALL")).singleElement()
                .satisfies(s -> assertThat(s.evaluationModel()).isEqualTo(EvaluationModel.HAIKU));

        upsert("ALL", ReadyQuestion.BEST_NEXT, offer("Best spot tonight?"), answer("Second."), BUILT, 2L,
                EvaluationModel.HAIKU_55);

        assertThat(repository.findAll()).singleElement()
                .satisfies(row -> assertThat(row.getEvaluationModel()).isEqualTo(EvaluationModel.HAIKU_55));
        assertThat(store().findScope("ALL")).singleElement()
                .satisfies(s -> assertThat(s.evaluationModel()).isEqualTo(EvaluationModel.HAIKU_55));
    }

    @Test
    @DisplayName("writing the same scope and question twice replaces the row: still one row, the newer "
            + "answer, the newer text and windows")
    void upsertIsIdempotent() {
        upsert("ALL", ReadyQuestion.BEST_NEXT, offer("Best spot tonight?"), answer("First."), BUILT, 1L,
                EvaluationModel.HAIKU);
        upsert("ALL", ReadyQuestion.BEST_NEXT,
                new ReadyQuestion.Offer("Best spot tomorrow morning?", List.of("2026-10-06_sunrise"), null),
                answer("Second."), BUILT.plusHours(12), null, EvaluationModel.HAIKU);

        List<AskReadyAnswerEntity> rows = repository.findAll();

        assertThat(rows).singleElement().satisfies(row -> {
            assertThat(row.getQuestionText()).isEqualTo("Best spot tomorrow morning?");
            assertThat(row.getWindowIds()).isEqualTo("2026-10-06_sunrise");
            assertThat(row.getBriefingGeneratedAt()).isEqualTo(BUILT.plusHours(12));
            assertThat(row.getPipelineRunId()).isNull();
            assertThat(row.getAnswerJson()).contains("Second.");
        });
    }

    @Test
    @DisplayName("scopes and questions are separate rows; a scope's read returns only its own")
    void scopesAreSeparate() {
        upsert("ALL", ReadyQuestion.BEST_NEXT, offer("a"), answer("all"), BUILT, 1L, EvaluationModel.HAIKU);
        upsert("3", ReadyQuestion.BEST_NEXT, offer("b"), answer("region"), BUILT, 1L, EvaluationModel.HAIKU);
        upsert("3", ReadyQuestion.SNOW_TOPS, offer("c"), answer("region snow"), BUILT, 1L,
                EvaluationModel.HAIKU);

        assertThat(store().findScope("3")).extracting(AskReadyStore.Stored::questionId)
                .containsExactlyInAnyOrder("BEST_NEXT", "SNOW_TOPS");
        assertThat(store().findScope("ALL")).hasSize(1);
        assertThat(store().findScope("9")).isEmpty();
    }

    @Test
    @DisplayName("a row that cannot be decoded is dropped, never thrown, so one bad row cannot fail a serve")
    void badRowIsDropped() {
        AskReadyAnswerEntity bad = new AskReadyAnswerEntity();
        bad.setScopeKey("ALL");
        bad.setQuestionId("BEST_NEXT");
        bad.setQuestionText("x");
        bad.setWindowIds("");
        bad.setBriefingGeneratedAt(BUILT);
        bad.setAnswerJson("{not json");
        bad.setCreatedAt(NOW);
        repository.save(bad);

        assertThat(store().findScope("ALL")).isEmpty();
    }

    @Test
    @DisplayName("a question with no windows is stored with an empty window list and read back as one")
    void emptyWindows() {
        upsert("ALL", ReadyQuestion.RARE_EVENTS, new ReadyQuestion.Offer("Any?", List.of(), null),
                answer("Events."), BUILT, null, EvaluationModel.HAIKU);

        assertThat(store().findScope("ALL").getFirst().windowIds()).isEmpty();
        assertThat(repository.findByScopeKeyAndQuestionId("ALL", "RARE_EVENTS"))
                .map(AskReadyAnswerEntity::getWindowIds).contains("");
        assertThat(repository.findByScopeKeyAndQuestionId("ALL", "SNOW_TOPS")).isEqualTo(Optional.empty());
    }

    // -- the night version (ask-night plan section 2.5) ---------------------------------------------------

    private static AskAnswer nightAnswer() {
        AskPick pick = new AskPick(1, 1L, "Whitby", "Coast", LocalDate.of(2026, 10, 5), AskWindowKind.ASTRO,
                "2026-10-05_astro", "Clear and dark.", 5, null);
        return new AskAnswer(true, "Whitby is the one.", List.of(pick), List.of(), null);
    }

    @Test
    @DisplayName("a night-bound answer keeps its night version beside the answer in answer_json, with no column, "
            + "and a night pick round-trips with a null verdict")
    void nightVersionRoundTrips() {
        String version = "n1;2026-10-05=1760000000000";
        store().upsert(new AskReadyStore.Write("ALL", ReadyQuestion.NIGHT_SKY,
                new ReadyQuestion.Offer("Anything for the night sky tonight?", List.of("2026-10-05_astro"), null),
                nightAnswer(), BUILT, null, version, EvaluationModel.HAIKU));

        AskReadyStore.Stored found = store().findScope("ALL").getFirst();

        assertThat(found.astroVersion()).isEqualTo(version);
        assertThat(found.windowIds()).containsExactly("2026-10-05_astro");
        assertThat(found.answer().summary()).isEqualTo("Whitby is the one.");
        assertThat(found.answer().picks()).singleElement().satisfies(p -> {
            assertThat(p.targetType()).isEqualTo(AskWindowKind.ASTRO);
            assertThat(p.verdictAtAnswer()).isNull();
            assertThat(p.ratingAtAnswer()).isEqualTo(5);
            assertThat(p.date()).isEqualTo(LocalDate.of(2026, 10, 5));
        });
        assertThat(repository.findAll()).singleElement().satisfies(row ->
                assertThat(row.getAnswerJson()).contains("\"astroVersion\":\"" + version + "\""));
    }

    @Test
    @DisplayName("an answer written with no version (every other question, every row from before the property "
            + "existed) reads back with a null version and carries no such property")
    void noVersionByDefault() {
        upsert("ALL", ReadyQuestion.BEST_WEEKEND, offer("Best spot this weekend?"), answer("First."),
                BUILT, 42L, EvaluationModel.HAIKU);

        assertThat(store().findScope("ALL").getFirst().astroVersion()).isNull();
        assertThat(repository.findAll().getFirst().getAnswerJson()).doesNotContain("astroVersion");
    }

    @Test
    @DisplayName("a row written before the version existed, with no such property, still decodes")
    void aLegacyRowStillDecodes() {
        AskReadyAnswerEntity legacy = new AskReadyAnswerEntity();
        legacy.setScopeKey("ALL");
        legacy.setQuestionId("BEST_NEXT");
        legacy.setQuestionText("Best spot tonight?");
        legacy.setWindowIds("2026-10-05_sunset");
        legacy.setBriefingGeneratedAt(BUILT);
        legacy.setAnswerJson("{\"answerable\":true,\"summary\":\"Old.\",\"picks\":[],\"events\":[],"
                + "\"missing\":null}");
        legacy.setCreatedAt(NOW);
        repository.save(legacy);

        assertThat(store().findScope("ALL")).singleElement().satisfies(s -> {
            assertThat(s.astroVersion()).isNull();
            assertThat(s.answer().summary()).isEqualTo("Old.");
        });
    }

    @Test
    @DisplayName("a later write replaces the earlier version, and one without a version clears it: the old version "
            + "never outlives its answer")
    void aLaterWriteReplacesTheVersion() {
        ReadyQuestion.Offer offer = new ReadyQuestion.Offer("Anything for the night sky tonight?",
                List.of("2026-10-05_astro"), null);
        store().upsert(new AskReadyStore.Write("ALL", ReadyQuestion.NIGHT_SKY, offer, nightAnswer(), BUILT, null,
                "n1;2026-10-05=1", EvaluationModel.HAIKU));
        store().upsert(new AskReadyStore.Write("ALL", ReadyQuestion.NIGHT_SKY, offer, nightAnswer(), BUILT, null,
                "n1;2026-10-05=2", EvaluationModel.HAIKU));
        assertThat(store().findScope("ALL").getFirst().astroVersion()).isEqualTo("n1;2026-10-05=2");

        upsert("ALL", ReadyQuestion.NIGHT_SKY, offer, nightAnswer(), BUILT, null, EvaluationModel.HAIKU);

        assertThat(repository.findAll()).hasSize(1);
        assertThat(store().findScope("ALL").getFirst().astroVersion()).isNull();
    }

    // -- the daily ceiling's count ----------------------------------------------------------

    private void run(RunType type, boolean manual, LocalDateTime startedAt) {
        jobRuns.save(JobRunEntity.builder().runType(type).triggeredManually(manual).startedAt(startedAt)
                .build());
    }

    @Test
    @DisplayName("the ceiling's count: scheduled ASK_READY runs started at or after UK midnight; not manual "
            + "ones, not other run types, not the day before (BST midnight is 23:00 UTC)")
    void ceilingCount() {
        LocalDateTime ukMidnight = ForecastHorizon.ukDayStartUtc(LocalDate.of(2026, 10, 5));
        assertThat(ukMidnight).isEqualTo(LocalDateTime.of(2026, 10, 4, 23, 0));
        run(RunType.ASK_READY, false, ukMidnight.minusSeconds(1));
        run(RunType.ASK_READY, false, ukMidnight);
        run(RunType.ASK_READY, false, ukMidnight.plusHours(6));
        run(RunType.ASK_READY, true, ukMidnight.plusHours(7));
        run(RunType.ASK, false, ukMidnight.plusHours(8));

        assertThat(jobRuns.countByRunTypeAndTriggeredManuallyAndStartedAtGreaterThanEqual(RunType.ASK_READY,
                false, ukMidnight)).isEqualTo(2);
        assertThat(jobRuns.countByRunTypeAndTriggeredManuallyAndStartedAtGreaterThanEqual(RunType.ASK_READY,
                true, ukMidnight)).isEqualTo(1);
    }

    // -- the carried window figures (ask-window-context plan §2.4) ---------------------------------------

    private static AskAnswer answerWithWindows() {
        AskSnapshot.Spread spread = new AskSnapshot.Spread("every region", 180, List.of(0, 56, 122, 2, 0), 2, 1, 0,
                178, 56, null, null, null, new AskSnapshot.Spread.Regions(1, null, null, null),
                List.of(new AskSnapshot.Spread.Pocket("Northumberland", 2, 2.7)), null);
        return answer("First.").withWindows(List.of(new AskAnswer.WindowSpread("2026-10-10_sunset", spread)));
    }

    @Test
    @DisplayName("a solar pick answer round-trips with its whole spread per window and the covered windows it was "
            + "built over, in answer_json with no column")
    void windowsAndCoveredRoundTrip() {
        ReadyQuestion.Offer offer = new ReadyQuestion.Offer("Best spot this weekend?",
                List.of("2026-10-10_sunset"), null, List.of("2026-10-10_sunrise", "2026-10-10_sunset"));
        upsert("ALL", ReadyQuestion.BEST_WEEKEND, offer, answerWithWindows(), BUILT, 1L, EvaluationModel.HAIKU);

        AskReadyStore.Stored found = store().findScope("ALL").getFirst();

        assertThat(found.answer().windows()).isEqualTo(answerWithWindows().windows());
        assertThat(found.coveredWindowIds()).containsExactly("2026-10-10_sunrise", "2026-10-10_sunset");
        assertThat(found.windowIds()).containsExactly("2026-10-10_sunset");
        assertThat(repository.findAll().getFirst().getAnswerJson()).contains("\"coveredWindowIds\"")
                .contains("\"windows\"");
    }

    @Test
    @DisplayName("a night-bound or events question stores no covered windows, and reads back with none")
    void nightAndEventsStoreNoCoveredWindows() {
        store().upsert(new AskReadyStore.Write("ALL", ReadyQuestion.NIGHT_SKY,
                new ReadyQuestion.Offer("Anything for the night sky tonight?", List.of("2026-10-05_astro"), null),
                nightAnswer(), BUILT, null, "n1;2026-10-05=1", EvaluationModel.HAIKU));
        upsert("ALL", ReadyQuestion.RARE_EVENTS, new ReadyQuestion.Offer("Any?", List.of(), null),
                answer("Events."), BUILT, null, EvaluationModel.HAIKU);

        assertThat(store().findScope("ALL")).extracting(AskReadyStore.Stored::coveredWindowIds)
                .containsOnlyNulls();
        assertThat(repository.findAll()).extracting(AskReadyAnswerEntity::getAnswerJson)
                .noneMatch(json -> json.contains("coveredWindowIds"));
    }

    @Test
    @DisplayName("a row written before the figures existed, and a row carrying a property this build does not "
            + "know, both decode: unknown is not stale, and an unknown field never drops the row")
    void legacyAndFutureRowsDecode() {
        for (String json : List.of(
                "{\"answerable\":true,\"summary\":\"Old.\",\"picks\":[],\"events\":[],\"missing\":null}",
                "{\"answerable\":true,\"summary\":\"New.\",\"picks\":[],\"events\":[],\"missing\":null,"
                        + "\"windows\":[],\"aFutureField\":{\"x\":1}}")) {
            AskReadyAnswerEntity row = new AskReadyAnswerEntity();
            row.setScopeKey("ALL");
            row.setQuestionId("BEST_NEXT");
            row.setQuestionText("Best spot tonight?");
            row.setWindowIds("2026-10-05_sunset");
            row.setBriefingGeneratedAt(BUILT);
            row.setAnswerJson(json);
            row.setCreatedAt(NOW);
            repository.deleteAllInBatch();
            repository.flush();
            repository.saveAndFlush(row);

            List<AskReadyStore.Stored> found = store().findScope("ALL");

            assertThat(found).singleElement().satisfies(s -> {
                assertThat(s.answer().windows()).isEmpty();
                assertThat(s.coveredWindowIds()).isNull();
            });
        }
    }
}
