package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.exception.RunInProgressException;
import com.gregochr.goldenhour.model.SunsetEvaluation;
import com.gregochr.goldenhour.model.TokenUsage;
import com.gregochr.goldenhour.service.evaluation.ClaudeBatchOutcome;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.context.annotation.AnnotationConfigApplicationContext;
import org.springframework.context.annotation.ClassPathBeanDefinitionScanner;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/** Runs that would be left RUNNING, or whose paid results would be thrown away. */
class SkyEvalLostRunsTest {

    private final SkyEvalWorld world = new SkyEvalWorld();

    private List<SkyRatingEvalRunEntity> stored() {
        return List.copyOf(world.runs.values());
    }

    private void allFailed(String reason) {
        assertThat(stored()).isNotEmpty().allSatisfy(run -> {
            assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.FAILED);
            assertThat(run.getErrorMessage()).isEqualTo(reason);
        });
    }

    @Test
    @DisplayName("two failed saves of the batch id are retried, and every run gets it")
    void attachRetried() {
        world.writesToFail.set(SkyEvalBatchIdWriter.ATTEMPTS - 1);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> world.batch.runScheduledBatched());

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(stored()).hasSizeGreaterThan(1)
                .allSatisfy(run -> assertThat(run.getBatchId()).isEqualTo("msgbatch_1"));
        assertThat(world.pauses).hasValue(SkyEvalBatchIdWriter.ATTEMPTS - 1);
    }

    @Test
    @DisplayName("when the batch id cannot be saved the runs fail and name the batch")
    void attachGivenUp() {
        world.writesToFail.set(SkyEvalBatchIdWriter.ATTEMPTS);
        String reason = "Batch msgbatch_1 was sent but its id could not be saved, so its results will not be "
                + "collected";

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> world.batch.runScheduledBatched());

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo(reason);
        allFailed(reason);
    }

    @Test
    @DisplayName("a batch that cannot be prepared leaves no run RUNNING")
    void startFailsPartWay() {
        world.insertsBeforeFailure.set(1);

        assertThatThrownBy(() -> world.batch.runScheduledBatched()).hasMessage("insert failed");

        allFailed("Never sent: the batch could not be prepared or sent");
    }

    @Test
    @DisplayName("an Error while sending leaves no run RUNNING")
    void submitThrowsAnError() {
        doThrow(new AssertionError("boom")).when(world.client).submit(anyList());

        assertThatThrownBy(() -> world.batch.runScheduledBatched()).hasMessage("boom");

        allFailed("Never sent: the batch could not be prepared or sent");
    }

    @Test
    @DisplayName("a manual check that cannot start every model fails the ones it did create")
    void manualCheckStartsPartWay() {
        world.insertsBeforeFailure.set(1);

        assertThatThrownBy(() -> world.eval.startChecks(
                List.of(EvaluationModel.HAIKU, EvaluationModel.SONNET), 1, null)).hasMessage("insert failed");

        allFailed("Never started: another run of the same check failed to start");
    }

    @Test
    @DisplayName("a run the background will not take is failed, a finished one is left")
    void neverDispatched() {
        SkyRatingEvalRunEntity refused = world.eval.startManualRun(EvaluationModel.SONNET, 1);
        SkyRatingEvalRunEntity done = world.eval.startManualRun(EvaluationModel.HAIKU, 1);
        done.setStatus(SkyRatingEvalStatus.COMPLETED);

        world.eval.releaseManualClaim(refused.getId());
        world.eval.releaseManualClaim(done.getId());

        assertThat(refused.getErrorMessage()).isEqualTo("Never started: it could not be handed to the background");
        assertThat(refused.getStatus()).isEqualTo(SkyRatingEvalStatus.FAILED);
        assertThat(done.getStatus()).isEqualTo(SkyRatingEvalStatus.COMPLETED);
    }

    @Test
    @DisplayName("marking a run failed never throws over the error being handled")
    void abandonSwallows() {
        SkyRatingEvalRunEntity unsaved = SkyRatingEvalRunEntity.builder().build();

        assertThatCode(() -> world.eval.abandon(unsaved, "why")).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("a restart fails only the RUNNING runs that have no batch id")
    void restartFailsUnsentRuns() {
        SkyRatingEvalRunEntity unsent = world.eval.startRun(EvaluationModel.HAIKU, SkyRatingEvalTrigger.MANUAL, 1);
        SkyRatingEvalRunEntity blank = world.eval.startRun(EvaluationModel.HAIKU, SkyRatingEvalTrigger.MANUAL, 1);
        blank.setBatchId(" ");
        SkyRatingEvalRunEntity sent = world.eval.startRun(EvaluationModel.SONNET,
                SkyRatingEvalTrigger.SCHEDULED, 1);
        sent.setBatchId("msgbatch_9");
        SkyRatingEvalRunEntity weekly = world.eval.startRun(EvaluationModel.OPUS,
                SkyRatingEvalTrigger.SCHEDULED, 1);
        SkyRatingEvalRunEntity done = world.eval.startRun(EvaluationModel.OPUS, SkyRatingEvalTrigger.MANUAL, 1);
        done.setStatus(SkyRatingEvalStatus.COMPLETED);

        new SkyRatingEvalRestartCleanup(world.newEvalService()).afterSingletonsInstantiated();

        assertThat(List.of(unsent, blank)).allSatisfy(run -> {
            assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.FAILED);
            assertThat(run.getErrorMessage()).isEqualTo("Interrupted by a restart");
        });
        assertThat(weekly.getStatus()).isEqualTo(SkyRatingEvalStatus.FAILED);
        assertThat(weekly.getErrorMessage()).isEqualTo(
                "Interrupted by a restart. A batch may already have been sent: look before pressing again");
        assertThat(sent.getStatus()).isEqualTo(SkyRatingEvalStatus.RUNNING);
        assertThat(done.getStatus()).isEqualTo(SkyRatingEvalStatus.COMPLETED);
    }

    @Test
    @DisplayName("a batch sent before a restart is still scored after it")
    void batchedRunSurvivesARestart() {
        SkyRatingEvalRunEntity run = world.eval.startRun(EvaluationModel.SONNET, SkyRatingEvalTrigger.SCHEDULED, 1);
        world.eval.attachBatchId(List.of(run), "msgbatch_9");
        SkyRatingEvalService after = world.newEvalService();
        new SkyRatingEvalRestartCleanup(after).afterSingletonsInstantiated();
        when(world.client.isEnded("msgbatch_9")).thenReturn(true);
        when(world.client.collectResults("msgbatch_9")).thenReturn(List.of(ClaudeBatchOutcome.success(
                SkyRatingEvalBatchService.customId(run.getId(), 0, 1), "{}", TokenUsage.EMPTY, null)));
        when(world.parser.parseEvaluation("{}", world.mapper)).thenReturn(
                new SunsetEvaluation(3, 50, 50, "ok", null, null, null, null));

        world.newBatchService(after, mock(PaidWork.class)).reconcilePendingBatches();

        assertThat(run.getStatus()).isEqualTo(SkyRatingEvalStatus.COMPLETED);
        assertThat(run.getTotalRuns()).isEqualTo(SkyRatingEvalFixtures.ALL.size());
    }

    @Test
    @DisplayName("a component scan runs the restart clean-up, and a failing look does not stop start-up")
    void cleanupIsWired() {
        SkyRatingEvalService eval = mock(SkyRatingEvalService.class);
        doThrow(new IllegalStateException("no database")).when(eval).findRunning();
        try (AnnotationConfigApplicationContext context = new AnnotationConfigApplicationContext()) {
            context.registerBean(SkyRatingEvalService.class, () -> eval);
            ClassPathBeanDefinitionScanner scanner = new ClassPathBeanDefinitionScanner(context);
            scanner.addExcludeFilter((reader, factory) -> !SkyRatingEvalRestartCleanup.class.getName()
                    .equals(reader.getClassMetadata().getClassName()));
            scanner.scan(SkyRatingEvalRestartCleanup.class.getPackageName());

            assertThatCode(context::refresh).doesNotThrowAnyException();
        }

        verify(eval).findRunning();
        verifyNoMoreInteractions(eval);
    }

    @Test
    @DisplayName("the poll cannot be run while it is running")
    void pollRunsOneAtATime() {
        world.press(SkyRatingEvalBatchService.POLL_JOB_KEY);

        assertThatThrownBy(() -> world.press(SkyRatingEvalBatchService.POLL_JOB_KEY))
                .isExactlyInstanceOf(RunInProgressException.class);
    }
}
