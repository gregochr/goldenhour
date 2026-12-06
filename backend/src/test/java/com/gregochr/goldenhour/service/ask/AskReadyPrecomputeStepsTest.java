package com.gregochr.goldenhour.service.ask;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.repository.JobRunRepository;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.service.HotTopicSimulationService;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.function.Function;

import static com.gregochr.goldenhour.service.ask.ReadyFixtures.oct;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * The per-question steps {@link AskReadyPrecompute} runs for each (scope, question): the engine call, the
 * outcome screen, the relevant part, the may-it-be-stored checks and the store. Each case runs one question in
 * the {@code ALL} scope and pins the counts, the job run's accounting, the store's calls and the exact log line.
 */
class AskReadyPrecomputeStepsTest {

    private static final long JOB_RUN_ID = 700L;
    private static final Instant FRIDAY = Instant.parse("2026-10-09T12:00:00Z");
    private static final Set<ReadyQuestion> PICK = Set.of(ReadyQuestion.BEST_NEXT);
    private static final Set<ReadyQuestion> EVENTS = Set.of(ReadyQuestion.SNOW_TOPS);
    private static final AskEvent SNOW = new AskEvent("SNOW_TOPS", "Snow on the Cheviot", oct(12), "Fresh snow.",
            null);
    private static final AskEvent AURORA = new AskEvent("AURORA", "Aurora tonight", oct(12), "Kp 6.", null);

    private final AskProperties properties = new AskProperties();
    private final AskSnapshotBuilder snapshotBuilder = mock(AskSnapshotBuilder.class);
    private final RegionRepository regions = mock(RegionRepository.class);
    private final AskReadyStore store = mock(AskReadyStore.class);
    private final JobRunService jobRunService = mock(JobRunService.class);
    private final JobRunRepository jobRunRepository = mock(JobRunRepository.class);
    private final HotTopicSimulationService hotTopicSimulation = mock(HotTopicSimulationService.class);
    private final AuroraStateCache auroraStateCache = mock(AuroraStateCache.class);
    private final MutableClock clock = new MutableClock(FRIDAY);
    private final JobRunEntity job = JobRunEntity.builder().id(JOB_RUN_ID).runType(RunType.ASK_READY).build();
    private final ListAppender<ILoggingEvent> logs = new ListAppender<>();
    private final Logger logger = (Logger) LoggerFactory.getLogger(AskReadyPrecompute.class);

    private Function<AskQuestion, AskRun> engineAnswer;
    private int engineCalls;
    private AskSnapshot snapshot;
    private ModelSelectionService modelSelection;
    private AskReadyPrecompute service;

    @BeforeEach
    void setUp() {
        properties.setEnabled(true);
        snapshot = ReadyFixtures.fridaySnapshot();
        when(snapshotBuilder.build()).thenReturn(Optional.of(snapshot));
        modelSelection = AskModelFixtures.haiku();
        when(jobRunService.startRun(RunType.ASK_READY, false, EvaluationModel.HAIKU)).thenReturn(job);
        when(regions.findAllByEnabledTrueOrderByNameAsc()).thenReturn(List.of());
        AskEngine engine = (question, snap, user, options) -> {
            engineCalls++;
            return engineAnswer.apply(question);
        };
        service = new AskReadyPrecompute(properties, modelSelection, snapshotBuilder, engine, regions, store,
                jobRunService, jobRunRepository, hotTopicSimulation, auroraStateCache, clock,
                Duration.ofMinutes(5));
        logs.start();
        logger.addAppender(logs);
        logger.setLevel(Level.INFO);
    }

    @AfterEach
    void detach() {
        logger.detachAppender(logs);
    }

    private AskRun okRun(AskAnswer answer) {
        return new AskRun(new AskOutcome(AskOutcome.Status.OK, answer, false, 2), List.of(), null);
    }

    private AskAnswer goodPick() {
        ReadyQuestion.Offer offer = ReadyQuestion.BEST_NEXT.offer(snapshot, AskScope.ALL).orElseThrow();
        AskSnapshot.Window window = snapshot.window(offer.windowIds().getFirst()).orElseThrow();
        AskSnapshot.Candidate chosen = snapshot.candidates(window, AskScope.ALL).getFirst();
        AskPick pick = new AskPick(1, chosen.slot().locationId(), chosen.slot().name(), chosen.region().name(),
                chosen.window().date(), AskWindowKind.of(chosen.window().targetType()), chosen.window().id(), "Why.",
                chosen.slot().rating(), chosen.slot().verdict().name());
        return new AskAnswer(true, "Go there.", List.of(pick), List.of(), null);
    }

    private AskAnswer snowAnswer(AskEvent... events) {
        return new AskAnswer(true, "Snow.", List.of(), List.of(events), null);
    }

    private List<String> messages() {
        return logs.list.stream().map(ILoggingEvent::getFormattedMessage).toList();
    }

    private List<Level> levels() {
        return logs.list.stream().map(ILoggingEvent::getLevel).toList();
    }

    private static final String FINISHED = "[ASK] Ready precompute finished: %d written, %d skipped, %d failed "
            + "(job run 700)";

    @Test
    @DisplayName("an engine that throws counts one failure, logs the exception at WARN and stores nothing")
    void engineExceptionIsOneFailure() {
        engineAnswer = q -> {
            throw new IllegalStateException("boom");
        };

        AskReadyPrecompute.Result result = service.precompute(null, PICK);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 0, 1, null));
        assertThat(messages()).containsExactly("[ASK] Ready ALL/BEST_NEXT threw: java.lang.IllegalStateException: boom",
                String.format(FINISHED, 0, 0, 1));
        assertThat(levels()).containsExactly(Level.WARN, Level.INFO);
        verify(jobRunService).completeRun(job, 0, 1);
        verifyNoInteractions(store);
    }

    @Test
    @DisplayName("an engine that returns null (not throws) fails with a NullPointerException out of the "
            + "precompute: no failure is counted, the job run is still completed, and the guard is released")
    void nullEngineReturnPropagatesAsANullPointerException() {
        engineAnswer = q -> null;

        org.assertj.core.api.Assertions.assertThatThrownBy(() -> service.precompute(null, PICK))
                .isInstanceOf(NullPointerException.class);

        verify(jobRunService).completeRun(job, 0, 0);
        assertThat(job.getLocationsProcessed()).isZero();
        verifyNoInteractions(store);
        engineAnswer = q -> okRun(goodPick());
        assertThat(service.precompute(null, PICK)).isEqualTo(new AskReadyPrecompute.Result(1, 0, 0, null));
    }

    @Test
    @DisplayName("an unrecordable model cost on the first of three questions stops the run: one failure, two "
            + "skipped, an ERROR line, and the job run is still completed")
    void accountingLatchStopsTheRun() {
        engineAnswer = q -> AskRun.failed(AskRun.ACCOUNTING_UNAVAILABLE, 0, false, List.of());

        AskReadyPrecompute.Result result = service.precompute(null,
                Set.of(ReadyQuestion.BEST_NEXT, ReadyQuestion.RARE_EVENTS, ReadyQuestion.SNOW_TOPS));

        assertThat(engineCalls).isEqualTo(1);
        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 2, 1, null));
        assertThat(messages()).containsExactly(
                "[ASK] Ready precompute stopping: a model call's cost could not be recorded",
                String.format(FINISHED, 0, 2, 1));
        assertThat(levels()).containsExactly(Level.ERROR, Level.INFO);
        verify(jobRunService).completeRun(job, 0, 1);
        assertThat(job.getLocationsProcessed()).isEqualTo(1);
        verifyNoInteractions(store);
    }

    @Test
    @DisplayName("a 'can't' with an answer on an events question is a skip with the missing text logged at INFO")
    void cantOnAnEventsQuestionIsASkip() {
        engineAnswer = q -> new AskRun(new AskOutcome(AskOutcome.Status.CANT,
                new AskAnswer(false, "No.", List.of(), List.of(), "snow data"), false, 1), List.of(), null);

        AskReadyPrecompute.Result result = service.precompute(null, EVENTS);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 1, 0, null));
        assertThat(messages()).containsExactly(
                "[ASK] Ready ALL/SNOW_TOPS found nothing to show (CANT: snow data); not stored",
                String.format(FINISHED, 0, 1, 0));
        assertThat(levels()).containsExactly(Level.INFO, Level.INFO);
        verifyNoInteractions(store);
    }

    @Test
    @DisplayName("a 'can't' with no answer on an events question is a failure, the run's reason logged")
    void cantWithoutAnAnswerIsAFailure() {
        engineAnswer = q -> new AskRun(new AskOutcome(AskOutcome.Status.CANT, null, false, 1), List.of(), "no data");

        AskReadyPrecompute.Result result = service.precompute(null, EVENTS);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 0, 1, null));
        assertThat(messages().getFirst()).isEqualTo("[ASK] Ready ALL/SNOW_TOPS produced no answer: CANT no data");
        assertThat(levels().getFirst()).isEqualTo(Level.WARN);
    }

    @Test
    @DisplayName("a personal 'can't' on an events question is a failure, not a skip")
    void personalCantIsAFailure() {
        engineAnswer = q -> new AskRun(new AskOutcome(AskOutcome.Status.CANT,
                new AskAnswer(false, "No.", List.of(), List.of(), "drive times"), true, 1), List.of(), null);

        AskReadyPrecompute.Result result = service.precompute(null, EVENTS);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 0, 1, null));
        assertThat(messages().getFirst())
                .isEqualTo("[ASK] Ready ALL/SNOW_TOPS produced no answer: CANT drive times");
    }

    @Test
    @DisplayName("a 'can't' on a pick question is a failure, the answer's missing text logged")
    void cantOnAPickQuestionIsAFailure() {
        engineAnswer = q -> new AskRun(new AskOutcome(AskOutcome.Status.CANT,
                new AskAnswer(false, "No.", List.of(), List.of(), "tide data"), false, 1), List.of(), null);

        AskReadyPrecompute.Result result = service.precompute(null, PICK);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 0, 1, null));
        assertThat(messages().getFirst()).isEqualTo("[ASK] Ready ALL/BEST_NEXT produced no answer: CANT tide data");
        verifyNoInteractions(store);
    }

    @Test
    @DisplayName("a no-answer outcome logs the run's reason first, then the answer's missing text, then nothing")
    void noAnswerDetailPrefersTheReasonThenMissingThenEmpty() {
        engineAnswer = q -> AskRun.failed("the model refused", 1, false, List.of());
        service.precompute(null, PICK);

        engineAnswer = q -> new AskRun(new AskOutcome(AskOutcome.Status.CANT,
                new AskAnswer(false, "No.", List.of(), List.of(), null), false, 1), List.of(), null);
        service.precompute(null, PICK);

        engineAnswer = q -> new AskRun(new AskOutcome(AskOutcome.Status.FAILED, null, false, 1), List.of(), null);
        service.precompute(null, PICK);

        assertThat(messages().stream().filter(m -> m.contains("produced no answer")).toList()).containsExactly(
                "[ASK] Ready ALL/BEST_NEXT produced no answer: FAILED the model refused",
                "[ASK] Ready ALL/BEST_NEXT produced no answer: CANT ",
                "[ASK] Ready ALL/BEST_NEXT produced no answer: FAILED ");
    }

    @Test
    @DisplayName("an OK outcome that is personal, or that has no answer, is a failure")
    void okThatIsPersonalOrEmptyIsAFailure() {
        engineAnswer = q -> new AskRun(new AskOutcome(AskOutcome.Status.OK, goodPick(), true, 2), List.of(), null);
        AskReadyPrecompute.Result personal = service.precompute(null, PICK);

        engineAnswer = q -> new AskRun(new AskOutcome(AskOutcome.Status.OK, null, false, 2), List.of(), null);
        AskReadyPrecompute.Result empty = service.precompute(null, PICK);

        assertThat(personal).isEqualTo(new AskReadyPrecompute.Result(0, 0, 1, null));
        assertThat(empty).isEqualTo(new AskReadyPrecompute.Result(0, 0, 1, null));
        verifyNoInteractions(store);
    }

    @Test
    @DisplayName("an answer that would lose an event carrying a safety warning is discarded and counted failed")
    void droppedWarningIsDiscarded() {
        AskEvent eclipse = new AskEvent("ECLIPSE", "Partial solar eclipse", oct(12), "Visible.", "Solar filter");
        engineAnswer = q -> okRun(snowAnswer(eclipse, SNOW));

        AskReadyPrecompute.Result result = service.precompute(null, EVENTS);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 0, 1, null));
        assertThat(messages().getFirst()).isEqualTo(
                "[ASK] Ready ALL/SNOW_TOPS discarded: it carries a warned event the question would drop");
        verifyNoInteractions(store);
    }

    @Test
    @DisplayName("an event the question does not admit is removed, logged at INFO, and the rest is stored")
    void irrelevantEventIsRemovedAndTheRestStored() {
        engineAnswer = q -> okRun(snowAnswer(AURORA, SNOW));

        AskReadyPrecompute.Result result = service.precompute(null, EVENTS);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(1, 0, 0, null));
        assertThat(messages().getFirst())
                .isEqualTo("[ASK] Ready ALL/SNOW_TOPS had events or picks it may not carry; they were removed");
        ReadyQuestion.Offer offer = ReadyQuestion.SNOW_TOPS.offer(snapshot, AskScope.ALL).orElseThrow();
        verify(store).upsert(eq("ALL"), eq(ReadyQuestion.SNOW_TOPS), eq(offer), eq(snowAnswer(SNOW)),
                eq(snapshot.generatedAt()), isNull(), isNull(), eq(EvaluationModel.HAIKU));
    }

    @Test
    @DisplayName("an answer with nothing to remove logs no removal line")
    void nothingToRemoveLogsNothing() {
        engineAnswer = q -> okRun(snowAnswer(SNOW));

        service.precompute(null, EVENTS);

        assertThat(messages()).containsExactly(String.format(FINISHED, 1, 0, 0));
    }

    @Test
    @DisplayName("an events question left with nothing once the irrelevant events go is a skip, not stored")
    void eventsQuestionWithNothingLeftIsASkip() {
        engineAnswer = q -> okRun(snowAnswer(AURORA));

        AskReadyPrecompute.Result result = service.precompute(null, EVENTS);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 1, 0, null));
        assertThat(messages()).containsExactly(
                "[ASK] Ready ALL/SNOW_TOPS had events or picks it may not carry; they were removed",
                "[ASK] Ready ALL/SNOW_TOPS found nothing to show; not stored",
                String.format(FINISHED, 0, 1, 0));
        verifyNoInteractions(store);
    }

    @Test
    @DisplayName("a pick question that returns no pick is a rule violation: a failure, the violation logged")
    void pickQuestionWithNoPickIsAViolation() {
        engineAnswer = q -> okRun(new AskAnswer(true, "None.", List.of(), List.of(), null));

        AskReadyPrecompute.Result result = service.precompute(null, PICK);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 0, 1, null));
        assertThat(messages().getFirst())
                .isEqualTo("[ASK] Ready ALL/BEST_NEXT discarded: a pick question with no pick");
        verifyNoInteractions(store);
    }

    @Test
    @DisplayName("a simulation switched on after the engine returns drops the answer as a skip, WARN logged")
    void simulationAfterTheEngineIsASkip() {
        engineAnswer = q -> {
            when(hotTopicSimulation.isEnabled()).thenReturn(true);
            return okRun(goodPick());
        };

        AskReadyPrecompute.Result result = service.precompute(null, PICK);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 1, 0, null));
        assertThat(messages().getFirst())
                .isEqualTo("[ASK] Ready ALL/BEST_NEXT discarded: a simulation became active while it ran");
        verifyNoInteractions(store);
    }

    @Test
    @DisplayName("a valid pick is written with the scope, question, offer, answer, build time, no cycle and the "
            + "pinned model, and counted written")
    void validPickIsWritten() {
        AskAnswer pick = goodPick();
        engineAnswer = q -> okRun(pick);

        AskReadyPrecompute.Result result = service.precompute(null, PICK);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(1, 0, 0, null));
        ReadyQuestion.Offer offer = ReadyQuestion.BEST_NEXT.offer(snapshot, AskScope.ALL).orElseThrow();
        verify(store).upsert(eq("ALL"), eq(ReadyQuestion.BEST_NEXT), eq(offer), eq(pick),
                eq(snapshot.generatedAt()), isNull(), isNull(), eq(EvaluationModel.HAIKU));
        verify(jobRunService).completeRun(job, 1, 0);
        assertThat(messages()).containsExactly(String.format(FINISHED, 1, 0, 0));
    }

    @Test
    @DisplayName("a store that throws is one failure, logged at WARN with the exception, and the run goes on")
    void storeFailureIsOneFailure() {
        AskAnswer pick = goodPick();
        engineAnswer = q -> okRun(pick);
        ReadyQuestion.Offer offer = ReadyQuestion.BEST_NEXT.offer(snapshot, AskScope.ALL).orElseThrow();
        doThrow(new IllegalStateException("db down")).when(store).upsert(eq("ALL"), eq(ReadyQuestion.BEST_NEXT),
                eq(offer), eq(pick), eq(snapshot.generatedAt()), isNull(), isNull(), eq(EvaluationModel.HAIKU));

        AskReadyPrecompute.Result result = service.precompute(null, PICK);

        assertThat(result).isEqualTo(new AskReadyPrecompute.Result(0, 0, 1, null));
        assertThat(messages()).containsExactly(
                "[ASK] Ready ALL/BEST_NEXT could not be stored: java.lang.IllegalStateException: db down",
                String.format(FINISHED, 0, 0, 1));
        verify(store, never()).upsert(eq("ALL"), eq(ReadyQuestion.SNOW_TOPS), eq(offer), eq(pick),
                eq(snapshot.generatedAt()), isNull(), isNull(), eq(EvaluationModel.HAIKU));
    }
}
