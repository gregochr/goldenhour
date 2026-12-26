package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SkyRatingEvalResultEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.eval.MissDirection;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixture;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.EvaluationDetail;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.repository.SkyRatingEvalModelExclusionRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalResultRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalRunRepository;
import com.gregochr.goldenhour.service.evaluation.BatchRequestFactory;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import com.gregochr.goldenhour.service.evaluation.SunsetEvaluationParser;
import com.gregochr.goldenhour.util.CapturedLog;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.when;

/**
 * Pins every column of the result row the eval stores, on the synchronous and the batched path, with a real
 * {@link SkyRatingEvalService} over mocked repositories. No Claude call is made.
 */
@ExtendWith(MockitoExtension.class)
class SkyRatingEvalPersistPinTest {

    private static final SkyRatingEvalFixture FIXTURE = SkyRatingEvalFixtures.ALL.get(0);
    private static final EvaluationModel MODEL = EvaluationModel.HAIKU;
    private static final TokenUsage USAGE = new TokenUsage(3_800, 180, 500, 2_000);
    private static final TokenUsage ZERO_USAGE = new TokenUsage(0, 0, 0, 0);

    @Mock private EvaluationService evaluationService;
    @Mock private CostCalculator costCalculator;
    @Mock private GitInfoService gitInfoService;
    @Mock private SkyRatingEvalRunRepository runRepository;
    @Mock private SkyRatingEvalResultRepository resultRepository;
    @Mock private SkyRatingEvalModelExclusionRepository exclusionRepository;
    @Mock private SkyRatingEvalBatchClient batchClient;
    @Mock private BatchRequestFactory requestFactory;
    @Mock private DynamicSchedulerService scheduler;
    @Mock private SunsetEvaluationParser parser;
    @Mock private ObjectMapper objectMapper;

    private final List<SkyRatingEvalResultEntity> stored = new ArrayList<>();
    private SkyRatingEvalService service;
    private SkyRatingEvalBatchService batch;
    private CapturedLog log;

    @BeforeEach
    void setUp() {
        service = new SkyRatingEvalService(evaluationService, costCalculator, gitInfoService,
                runRepository, resultRepository, exclusionRepository);
        batch = new SkyRatingEvalBatchService(service, batchClient, requestFactory, scheduler, parser,
                objectMapper, mock(PaidWork.class), true, 60, Clock.systemUTC());
        log = new CapturedLog(SkyRatingEvalService.class);
    }

    @AfterEach
    void tearDown() {
        log.close();
    }

    private void keepRows() {
        when(resultRepository.save(argThat(row -> row != null && row.getRunId() == 9L))).thenAnswer(invocation -> {
            stored.add(invocation.getArgument(0));
            return invocation.getArgument(0);
        });
    }

    private SkyRatingEvalRunEntity run(String batchId) {
        SkyRatingEvalRunEntity run = SkyRatingEvalRunEntity.builder().id(9L).model(MODEL).runsPerFixture(1)
                .fixtureNames(FIXTURE.name()).status(SkyRatingEvalStatus.RUNNING).batchId(batchId)
                .startedAt(LocalDateTime.of(2999, 1, 1, 0, 0)).build();
        when(runRepository.save(run)).thenReturn(run);
        return run;
    }

    private void stubScorer(SunsetEvaluation evaluation, TokenUsage usage, long durationMs) {
        when(evaluationService.evaluateWithDetails(SkyRatingEvalFixtures.load(FIXTURE), MODEL))
                .thenReturn(new EvaluationDetail(evaluation, "p", "r", durationMs, usage));
    }

    private static SkyRatingEvalResultEntity expected(Integer rating, Integer fiery, Integer golden,
            MissDirection direction, String summary, TokenUsage usage, Long durationMs) {
        return SkyRatingEvalResultEntity.builder().runId(9L).fixtureName(FIXTURE.name()).runIndex(1)
                .rating(rating).fierySky(fiery).goldenHour(golden)
                .expectedMin(FIXTURE.band().min()).expectedMax(FIXTURE.band().max())
                .missDirection(direction).summary(summary)
                .inputTokens(usage.inputTokens()).outputTokens(usage.outputTokens())
                .durationMs(durationMs).build();
    }

    private static Integer ratingFor(String where) {
        return switch (where) {
            case "IN_BAND" -> FIXTURE.band().min();
            case "BELOW" -> FIXTURE.band().min() - 1;
            case "ABOVE" -> FIXTURE.band().max() + 1;
            default -> null;
        };
    }

    private static MissDirection directionFor(String where) {
        return "NONE".equals(where) ? null : MissDirection.valueOf(where);
    }

    @ParameterizedTest
    @CsvSource({"IN_BAND, 55, 60, sum, 350, 1", "BELOW, , , , 0, 0", "ABOVE, 0, 0, s, 7, 1",
        "NONE, 1, , none, 12, 0"})
    @DisplayName("a synchronous reply is stored column for column, priced at the live rate")
    void synchronousColumns(String where, Integer fiery, Integer golden, String summary, long durationMs,
            int paid) {
        keepRows();
        SkyRatingEvalRunEntity run = run(null);
        when(runRepository.findById(9L)).thenReturn(Optional.of(run));
        TokenUsage usage = paid == 1 ? USAGE : ZERO_USAGE;
        stubScorer(new SunsetEvaluation(ratingFor(where), fiery, golden, summary), usage, durationMs);
        when(costCalculator.calculateCostMicroDollars(MODEL, usage, false)).thenReturn(41L);

        SkyRatingEvalStatus status = service.executeRun(9L);

        assertThat(status).isEqualTo(SkyRatingEvalStatus.COMPLETED);
        assertThat(stored).usingRecursiveFieldByFieldElementComparator().containsExactly(expected(
                ratingFor(where), fiery, golden, directionFor(where), summary, usage, durationMs));
        assertAggregate(run, where, usage, 41L);
        assertThat(log.lines().stream().filter(line -> line.contains("returned no rating")).toList())
                .containsExactlyElementsOf("NONE".equals(where) ? List.of(SkyRatingEvalService.class.getName()
                        + " WARN Sky-rating eval run 9: fixture " + FIXTURE.name() + " run 1 returned no rating")
                        : List.of());
    }

    @ParameterizedTest
    @CsvSource({"IN_BAND, 55, 60, sum", "BELOW, , , ", "ABOVE, 0, 0, s", "NONE, , 4, t"})
    @DisplayName("a batched reply is stored with no duration and priced at the batch rate")
    void batchedColumns(String where, Integer fiery, Integer golden, String summary) {
        keepRows();
        SkyRatingEvalRunEntity run = run("b");
        when(batchClient.collectResults("b")).thenReturn(oneResultPerFixtureFirst());
        when(parser.parseEvaluation("raw", objectMapper))
                .thenReturn(new SunsetEvaluation(ratingFor(where), fiery, golden, summary));
        when(costCalculator.calculateCostMicroDollars(MODEL, USAGE, true)).thenReturn(17L);

        batch.processResults("b", List.of(run));

        assertThat(stored.get(0)).usingRecursiveComparison().isEqualTo(expected(
                ratingFor(where), fiery, golden, directionFor(where), summary, USAGE, null));
        assertThat(run.getCostMicroDollars()).isEqualTo(17L);
        assertThat(run.getInputTokens()).isEqualTo(USAGE.inputTokens());
    }

    private List<ClaudeBatchOutcome> oneResultPerFixtureFirst() {
        return List.of(ClaudeBatchOutcome.success("e_9_0_1", "raw", USAGE, null));
    }

    private void assertAggregate(SkyRatingEvalRunEntity run, String where, TokenUsage usage, long cost) {
        assertThat(run.getTotalRuns()).isEqualTo(1);
        assertThat(run.getTotalPasses()).isEqualTo("IN_BAND".equals(where) ? 1 : 0);
        assertThat(run.getBelowMisses()).isEqualTo("BELOW".equals(where) ? 1 : 0);
        assertThat(run.getAboveMisses()).isEqualTo("ABOVE".equals(where) ? 1 : 0);
        assertThat(run.getInputTokens()).isEqualTo(usage.inputTokens());
        assertThat(run.getOutputTokens()).isEqualTo(usage.outputTokens());
        assertThat(run.getPromptTokens()).isEqualTo(
                usage.inputTokens() + usage.cacheCreationInputTokens() + usage.cacheReadInputTokens());
        assertThat(run.getCostMicroDollars()).isEqualTo(cost);
    }

    @Test
    @DisplayName("a row that fails to save is not counted: the run is FAILED, rethrown and its claim freed")
    void saveFails() {
        when(runRepository.save(argThat(row -> row != null && row.getTriggerSource() == SkyRatingEvalTrigger.MANUAL)))
                .thenAnswer(invocation -> {
                    SkyRatingEvalRunEntity saved = invocation.getArgument(0);
                    saved.setId(9L);
                    return saved;
                });
        SkyRatingEvalRunEntity claimed = service.startManualRun(MODEL, 1);
        claimed.setFixtureNames(FIXTURE.name());
        when(runRepository.findById(9L)).thenReturn(Optional.of(claimed));
        stubScorer(new SunsetEvaluation(3, 1, 2, "s"), USAGE, 5);
        when(costCalculator.calculateCostMicroDollars(MODEL, USAGE, false)).thenReturn(41L);
        IllegalStateException failure = new IllegalStateException("insert down");
        doAnswer(invocation -> {
            throw failure;
        }).when(resultRepository)
                .save(argThat(row -> row != null && row.getRunId() == 9L && row.getRunIndex() == 1));

        assertThatThrownBy(() -> service.executeRun(9L)).isSameAs(failure);

        assertThat(claimed.getStatus()).isEqualTo(SkyRatingEvalStatus.FAILED);
        assertThat(claimed.getErrorMessage()).isEqualTo("insert down");
        assertThat(claimed.getTotalRuns()).isZero();
        assertThat(claimed.getCostMicroDollars()).isZero();
        assertThat(service.startManualRun(MODEL, 1)).isNotNull();
    }

    @Test
    @DisplayName("a reply with no token usage fails the run with the same message, saving nothing")
    void noUsage() {
        SkyRatingEvalRunEntity run = run(null);
        when(runRepository.findById(9L)).thenReturn(Optional.of(run));
        stubScorer(new SunsetEvaluation(3, 1, 2, "s"), null, 5);

        assertThatThrownBy(() -> service.executeRun(9L)).isInstanceOf(NullPointerException.class);

        assertThat(run.getErrorMessage()).isEqualTo("Cannot invoke "
                + "\"com.gregochr.goldenhour.model.TokenUsage.inputTokens()\" because \"usage\" is null");
        assertThat(stored).isEmpty();
    }

    @Test
    @DisplayName("a detail with no evaluation fails the run before anything is priced or saved")
    void noEvaluation() {
        SkyRatingEvalRunEntity run = run(null);
        when(runRepository.findById(9L)).thenReturn(Optional.of(run));
        stubScorer(null, USAGE, 5);

        assertThatThrownBy(() -> service.executeRun(9L)).isInstanceOf(NullPointerException.class);

        assertThat(run.getErrorMessage()).isEqualTo("Cannot invoke "
                + "\"com.gregochr.goldenhour.model.SunsetEvaluation.rating()\" because \"eval\" is null");
        assertThat(stored).isEmpty();
    }
}
