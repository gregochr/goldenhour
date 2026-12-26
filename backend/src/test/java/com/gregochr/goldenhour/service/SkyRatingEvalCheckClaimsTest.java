package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.exception.RunInProgressException;
import com.gregochr.goldenhour.repository.SkyRatingEvalModelExclusionRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalResultRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalRunRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * An identical manual check is refused while one is still running: the claim taken by
 * {@link SkyRatingEvalService#startChecks} and given up at the end of {@link SkyRatingEvalService#executeRun}.
 * No Claude call is made: executing a run here finds no fixtures to score or fails on purpose.
 */
@ExtendWith(MockitoExtension.class)
@Timeout(30)
class SkyRatingEvalCheckClaimsTest {

    private static final List<EvaluationModel> SONNET = List.of(EvaluationModel.SONNET);
    private static final String BUSY_SONNET =
            "A check of SONNET with the same runs and fixtures is already running. Wait for it to finish.";

    @Mock private EvaluationService evaluationService;
    @Mock private CostCalculator costCalculator;
    @Mock private GitInfoService gitInfoService;
    @Mock private SkyRatingEvalRunRepository runRepository;
    @Mock private SkyRatingEvalResultRepository resultRepository;
    @Mock private SkyRatingEvalModelExclusionRepository exclusionRepository;

    private final AtomicLong ids = new AtomicLong();
    private final List<SkyRatingEvalRunEntity> saved = new ArrayList<>();
    private SkyRatingEvalService service;
    private Runnable beforeSave = () -> { };

    @BeforeEach
    void setUp() {
        service = new SkyRatingEvalService(evaluationService, costCalculator, gitInfoService,
                runRepository, resultRepository, exclusionRepository);
        when(runRepository.save(argThat(row -> row != null && row.getTriggerSource() != null)))
                .thenAnswer(invocation -> {
                    beforeSave.run();
                    SkyRatingEvalRunEntity run = invocation.getArgument(0);
                    if (run.getId() == null) {
                        run.setId(ids.incrementAndGet());
                        saved.add(run);
                    }
                    return run;
                });
    }

    private static boolean await(CountDownLatch latch) {
        try {
            return latch.await(20, TimeUnit.SECONDS);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    /** A saved or to-be-saved row scoring with the model. */
    private static SkyRatingEvalRunEntity rowOf(EvaluationModel model) {
        return argThat(row -> row != null && row.getModel() == model);
    }

    private List<SkyRatingEvalRunEntity> check(List<EvaluationModel> models, int runs, List<String> fixtures) {
        return service.startChecks(models, runs, fixtures);
    }

    /** Executes a run with nothing to score, so it completes without a Claude call. */
    private void finish(SkyRatingEvalRunEntity run) {
        run.setFixtureNames("no-such-fixture");
        when(runRepository.findById(run.getId())).thenReturn(Optional.of(run));
        service.executeRun(run.getId());
    }

    @Test
    @DisplayName("an identical check is refused before any row is written")
    void identicalCheckIsRefused() {
        check(SONNET, 3, null);

        assertThatThrownBy(() -> check(SONNET, 3, null))
                .isInstanceOf(RunInProgressException.class).hasMessage(BUSY_SONNET);

        assertThat(saved).hasSize(1);
    }

    @Test
    @DisplayName("naming every fixture is the same check as naming none")
    void everyFixtureNamedIsTheSameCheck() {
        check(SONNET, 3, null);

        List<String> all = SkyRatingEvalFixtures.ALL.stream().map(f -> f.name()).toList();
        assertThatThrownBy(() -> check(SONNET, 3, all.reversed())).isInstanceOf(RunInProgressException.class);
    }

    @Test
    @DisplayName("another model, repeat count or fixture set is a different check")
    void differentChecksAreAllowed() {
        check(SONNET, 3, null);

        check(List.of(EvaluationModel.HAIKU), 3, null);
        check(SONNET, 8, null);
        check(SONNET, 3, List.of(SkyRatingEvalFixtures.ALL.get(0).name()));

        assertThat(saved).hasSize(4);
    }

    @Test
    @DisplayName("several models with one already running are refused whole, naming it")
    void severalModelsAreRefusedWhole() {
        check(SONNET, 3, null);

        assertThatThrownBy(() -> check(List.of(EvaluationModel.HAIKU, EvaluationModel.SONNET), 3, null))
                .isInstanceOf(RunInProgressException.class).hasMessage(BUSY_SONNET);

        assertThat(saved).hasSize(1);
        check(List.of(EvaluationModel.HAIKU), 3, null);
        assertThat(saved).hasSize(2);
    }

    @Test
    @DisplayName("a finished check may be run again")
    void releasedWhenTheRunCompletes() {
        finish(check(SONNET, 3, null).get(0));

        check(SONNET, 3, null);

        assertThat(saved).hasSize(2);
    }

    @Test
    @DisplayName("the claim is still held while the run is being scored")
    void heldWhileScoring() {
        SkyRatingEvalRunEntity run = check(SONNET, 3, null).get(0);
        AtomicInteger refusals = new AtomicInteger();
        when(runRepository.findById(run.getId())).thenAnswer(invocation -> {
            assertThatThrownBy(() -> service.startManualRun(EvaluationModel.SONNET, 3))
                    .isInstanceOf(RunInProgressException.class);
            refusals.incrementAndGet();
            return Optional.of(run);
        });

        run.setFixtureNames("no-such-fixture");

        service.executeRun(run.getId());

        assertThat(refusals).hasPositiveValue();
        assertThat(saved).hasSize(1);
    }

    @Test
    @DisplayName("each model is released by its own run")
    void releasedRunByRun() {
        List<SkyRatingEvalRunEntity> pair =
                check(List.of(EvaluationModel.SONNET, EvaluationModel.HAIKU), 3, null);

        finish(pair.get(0));

        check(SONNET, 3, null);
        assertThatThrownBy(() -> check(List.of(EvaluationModel.HAIKU), 3, null))
                .isInstanceOf(RunInProgressException.class);
    }

    @Test
    @DisplayName("a run that dies on an Error is released")
    void releasedAfterAnError() {
        SkyRatingEvalRunEntity run = check(SONNET, 3, null).get(0);
        when(runRepository.findById(run.getId())).thenThrow(new StackOverflowError("deep"));

        assertThatThrownBy(() -> service.executeRun(run.getId())).isInstanceOf(StackOverflowError.class);

        check(SONNET, 3, null);
        assertThat(saved).hasSize(2);
    }

    @Test
    @DisplayName("a run whose row has gone is released")
    void releasedWhenTheRowIsMissing() {
        SkyRatingEvalRunEntity run = check(SONNET, 3, null).get(0);
        when(runRepository.findById(run.getId())).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.executeRun(run.getId())).isInstanceOf(IllegalArgumentException.class);

        check(SONNET, 3, null);
        assertThat(saved).hasSize(2);
    }

    @Test
    @DisplayName("a start that fails part-way releases every model it claimed")
    void releasedWhenTheStartFails() {
        doThrow(new IllegalStateException("database gone"))
                .when(runRepository).save(rowOf(EvaluationModel.HAIKU));

        assertThatThrownBy(() -> check(List.of(EvaluationModel.SONNET, EvaluationModel.HAIKU), 3, null))
                .hasMessage("database gone");

        assertThat(check(SONNET, 3, null)).hasSize(1);
    }

    @Test
    @DisplayName("the weekly run is neither blocked by a manual check nor blocks one")
    void weeklyRunIsSeparate() {
        SkyRatingEvalRunEntity manual = check(SONNET, SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE, null).get(0);

        SkyRatingEvalRunEntity weekly = service.startRun(EvaluationModel.SONNET, SkyRatingEvalTrigger.SCHEDULED,
                SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE);
        finish(weekly);

        // The weekly run finishing did not give up the manual check's claim.
        assertThatThrownBy(() -> check(SONNET, SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE, null))
                .isInstanceOf(RunInProgressException.class);
        finish(manual);
        service.startRun(EvaluationModel.SONNET, SkyRatingEvalTrigger.SCHEDULED,
                SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE);
        assertThat(check(SONNET, SkyRatingEvalService.DEFAULT_RUNS_PER_FIXTURE, null)).hasSize(1);
    }

    @Test
    @DisplayName("a single run and a check of the same model, repeats and fixtures block each other")
    void singleRunSharesTheGuard() {
        SkyRatingEvalRunEntity single = service.startManualRun(EvaluationModel.SONNET, 3);

        assertThat(single.getTriggerSource()).isEqualTo(SkyRatingEvalTrigger.MANUAL);
        assertThatThrownBy(() -> check(SONNET, 3, null)).isInstanceOf(RunInProgressException.class);
        assertThatThrownBy(() -> service.startManualRun(EvaluationModel.SONNET, 3))
                .isInstanceOf(RunInProgressException.class).hasMessage(BUSY_SONNET);
        assertThat(saved).hasSize(1);
    }

    @Test
    @DisplayName("a run that will never be executed gives up its claim when told to")
    void releaseManualClaimFreesTheCheck() {
        SkyRatingEvalRunEntity single = service.startManualRun(EvaluationModel.SONNET, 3);

        service.releaseManualClaim(single.getId());

        assertThat(check(SONNET, 3, null)).hasSize(1);
    }

    @Test
    @DisplayName("two identical checks arriving together write one run")
    void simultaneousChecksStartOne() throws Exception {
        CountDownLatch firstSaving = new CountDownLatch(1);
        CountDownLatch letFirstSave = new CountDownLatch(1);
        AtomicLong saves = new AtomicLong();
        beforeSave = () -> {
            if (saves.incrementAndGet() == 1) {
                firstSaving.countDown();
                assertThat(await(letFirstSave)).isTrue();
            }
        };
        ExecutorService executor = Executors.newSingleThreadExecutor();
        try {
            CompletableFuture<List<SkyRatingEvalRunEntity>> first =
                    CompletableFuture.supplyAsync(() -> check(SONNET, 3, null), executor);
            assertThat(firstSaving.await(20, TimeUnit.SECONDS)).isTrue();

            assertThatThrownBy(() -> check(SONNET, 3, null)).isInstanceOf(RunInProgressException.class);

            letFirstSave.countDown();
            assertThat(first.get(20, TimeUnit.SECONDS)).hasSize(1);
        } finally {
            letFirstSave.countDown();
            executor.shutdown();
            assertThat(executor.awaitTermination(20, TimeUnit.SECONDS)).isTrue();
        }
        verify(runRepository, times(1)).save(rowOf(EvaluationModel.SONNET));
    }
}
