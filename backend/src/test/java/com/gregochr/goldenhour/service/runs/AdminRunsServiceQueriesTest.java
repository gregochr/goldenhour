package com.gregochr.goldenhour.service.runs;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.runs.RunKind;
import com.gregochr.goldenhour.model.runs.RunListItem;
import com.gregochr.goldenhour.model.runs.RunListResponse;
import com.gregochr.goldenhour.model.runs.RunRange;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.JobRunRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.service.BatchSummaryDeriver;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageRequest;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;
import java.util.stream.LongStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.verifyNoMoreInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins which queries the merged Runs list makes, with what arguments and in what order, including the running cycle
 * that started before the range.
 */
@ExtendWith(MockitoExtension.class)
class AdminRunsServiceQueriesTest {

    private static final Instant NOW = Instant.parse("2026-10-31T12:00:00Z");
    private static final LocalDateTime FROM_UTC = LocalDateTime.of(2026, 10, 31, 0, 0);

    @Mock
    private JobRunRepository jobRuns;
    @Mock
    private PipelineRunRepository pipelineRuns;
    @Mock
    private ForecastBatchRepository batches;
    @Mock
    private BatchSummaryDeriver deriver;
    @Mock
    private DynamicSchedulerService scheduler;

    private static PipelineRunEntity cycle(long id, String trigger, PipelineRunStatus status) {
        PipelineRunEntity cycle = new PipelineRunEntity(CycleType.NIGHTLY, Instant.parse(trigger));
        cycle.setId(id);
        cycle.setStatus(status);
        return cycle;
    }

    private static JobRunEntity openRun(long id, LocalDateTime started) {
        return JobRunEntity.builder().id(id).runType(RunType.TIDE).startedAt(started).succeeded(0).failed(0)
                .locationsProcessed(0).triggeredManually(false).build();
    }

    @Test
    @DisplayName("the queries run in a fixed order and a running cycle from before the range is loaded and counted "
            + "but not listed")
    void queriesAndTheOutOfRangeRunningCycle() {
        JobRunEntity inRange = openRun(7L, LocalDateTime.of(2026, 10, 31, 11, 0));
        JobRunEntity openOlder = openRun(6L, LocalDateTime.of(2026, 10, 30, 23, 0));
        PipelineRunEntity today = cycle(2L, "2026-10-31T01:00:00Z", PipelineRunStatus.COMPLETED);
        PipelineRunEntity older = cycle(1L, "2026-10-30T13:00:00Z", PipelineRunStatus.RUNNING);
        ForecastBatchEntity batch = new ForecastBatchEntity("msgbatch_t", BatchType.FORECAST, 3, NOW);
        batch.setPipelineRunId(2L);
        batch.setJobRunId(9L);
        when(jobRuns.findByStartedAtGreaterThanEqualOrderByStartedAtDescIdDesc(FROM_UTC,
                PageRequest.of(0, AdminRunsService.SCAN_CAP + 1))).thenReturn(List.of(inRange));
        when(jobRuns.findByCompletedAtIsNullAndStartedAtGreaterThanEqual(
                LocalDateTime.of(2026, 10, 30, 10, 0))).thenReturn(List.of(inRange, openOlder));
        when(batches.findCycleBatchJobRunIdsFrom(6L)).thenReturn(List.of());
        when(pipelineRuns.findDispositionJobRunIdsFrom(6L)).thenReturn(List.of());
        when(pipelineRuns.findByTriggerTimeGreaterThanEqualOrderByTriggerTimeDescIdDesc(
                FROM_UTC.toInstant(ZoneOffset.UTC))).thenReturn(List.of(today));
        when(pipelineRuns.findByStatusOrderByTriggerTimeDesc(PipelineRunStatus.RUNNING)).thenReturn(List.of(older));
        when(batches.findByPipelineRunIdIn(List.of(2L, 1L))).thenReturn(List.of(batch));
        when(jobRuns.findAllById(Set.of(9L))).thenReturn(List.of());
        when(scheduler.getAll()).thenReturn(List.of());
        AdminRunsService service = new AdminRunsService(jobRuns, pipelineRuns, batches, deriver, scheduler,
                Clock.fixed(NOW, ZoneOffset.UTC));

        RunListResponse response = service.list(RunRange.TODAY, null, false, null, 20);

        assertThat(response.items()).extracting(RunListItem::kind, RunListItem::id)
                .containsExactly(tuple(RunKind.JOB, 7L), tuple(RunKind.CYCLE, 2L));
        assertThat(response.runningCount()).isEqualTo(2);
        assertThat(response.liveCycleId()).isEqualTo(1L);
        assertThat(response.total()).isEqualTo(2);
        assertThat(response.nextCursor()).isNull();
        assertThat(response.truncated()).isFalse();
        InOrder order = inOrder(jobRuns, pipelineRuns, batches, scheduler);
        order.verify(jobRuns).findByStartedAtGreaterThanEqualOrderByStartedAtDescIdDesc(FROM_UTC,
                PageRequest.of(0, AdminRunsService.SCAN_CAP + 1));
        order.verify(jobRuns).findByCompletedAtIsNullAndStartedAtGreaterThanEqual(
                LocalDateTime.of(2026, 10, 30, 10, 0));
        order.verify(batches).findCycleBatchJobRunIdsFrom(6L);
        order.verify(pipelineRuns).findDispositionJobRunIdsFrom(6L);
        order.verify(pipelineRuns).findByTriggerTimeGreaterThanEqualOrderByTriggerTimeDescIdDesc(
                FROM_UTC.toInstant(ZoneOffset.UTC));
        order.verify(pipelineRuns).findByStatusOrderByTriggerTimeDesc(PipelineRunStatus.RUNNING);
        order.verify(batches).findByPipelineRunIdIn(List.of(2L, 1L));
        order.verify(jobRuns).findAllById(Set.of(9L));
        order.verify(scheduler).getAll();
        verifyNoMoreInteractions(jobRuns, pipelineRuns, batches, deriver, scheduler);
    }

    @Test
    @DisplayName("a last page that is exactly full offers no next page")
    void exactlyFullPageHasNoCursor() {
        AdminRunsService service = serviceOver(List.of(doneRun(2L), doneRun(1L)));

        RunListResponse response = service.list(RunRange.TODAY, null, false, null, 2);

        assertThat(response.items()).hasSize(2);
        assertThat(response.nextCursor()).isNull();
    }

    @Test
    @DisplayName("exactly as many job runs as the scan cap is not truncated")
    void exactlyTheScanCapIsNotTruncated() {
        AdminRunsService service = serviceOver(
                LongStream.rangeClosed(1, AdminRunsService.SCAN_CAP).mapToObj(AdminRunsServiceQueriesTest::doneRun)
                        .toList());

        RunListResponse response = service.list(RunRange.TODAY, null, false, null, 1);

        assertThat(response.total()).isEqualTo(AdminRunsService.SCAN_CAP);
        assertThat(response.truncated()).isFalse();
    }

    private static JobRunEntity doneRun(long id) {
        JobRunEntity run = openRun(id, LocalDateTime.of(2026, 10, 31, 1, 0));
        run.setCompletedAt(LocalDateTime.of(2026, 10, 31, 1, 1));
        return run;
    }

    /** The service over a day holding only these finished job runs, the lowest id being 1. */
    private AdminRunsService serviceOver(List<JobRunEntity> scanned) {
        when(jobRuns.findByStartedAtGreaterThanEqualOrderByStartedAtDescIdDesc(FROM_UTC,
                PageRequest.of(0, AdminRunsService.SCAN_CAP + 1))).thenReturn(scanned);
        when(jobRuns.findByCompletedAtIsNullAndStartedAtGreaterThanEqual(
                LocalDateTime.of(2026, 10, 30, 10, 0))).thenReturn(List.of());
        when(batches.findCycleBatchJobRunIdsFrom(1L)).thenReturn(List.of());
        when(pipelineRuns.findDispositionJobRunIdsFrom(1L)).thenReturn(List.of());
        when(pipelineRuns.findByTriggerTimeGreaterThanEqualOrderByTriggerTimeDescIdDesc(
                FROM_UTC.toInstant(ZoneOffset.UTC))).thenReturn(List.of());
        when(pipelineRuns.findByStatusOrderByTriggerTimeDesc(PipelineRunStatus.RUNNING)).thenReturn(List.of());
        when(scheduler.getAll()).thenReturn(List.of());
        return new AdminRunsService(jobRuns, pipelineRuns, batches, deriver, scheduler,
                Clock.fixed(NOW, ZoneOffset.UTC));
    }
}
