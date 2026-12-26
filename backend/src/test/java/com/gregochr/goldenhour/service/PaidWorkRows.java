package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.ForecastBatchEntity;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchStatus;
import com.gregochr.goldenhour.entity.ForecastBatchEntity.BatchType;
import com.gregochr.goldenhour.entity.PipelineRunEntity;
import com.gregochr.goldenhour.entity.PipelineRunStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalRunRepository;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.withSettings;

/** Stored pipeline runs and batches for tests of {@link PaidWork}, filtered by status as the real queries are. */
final class PaidWorkRows {

    final List<PipelineRunEntity> runs = new CopyOnWriteArrayList<>();
    final List<ForecastBatchEntity> batches = new CopyOnWriteArrayList<>();

    final List<SkyRatingEvalRunEntity> skyRuns = new CopyOnWriteArrayList<>();

    PaidWork gate(Clock clock) {
        PipelineRunRepository runRepository = mock(PipelineRunRepository.class, withSettings().stubOnly()
                .defaultAnswer(call -> runs.stream()
                        .filter(run -> run.getStatus() == call.getArgument(0)).toList()));
        ForecastBatchRepository batchRepository = mock(ForecastBatchRepository.class, withSettings().stubOnly()
                .defaultAnswer(call -> batches.stream()
                        .filter(batch -> batch.getStatus() == call.getArgument(0)).toList()));
        SkyRatingEvalRunRepository skyRepository = mock(SkyRatingEvalRunRepository.class, withSettings().stubOnly()
                .defaultAnswer(call -> skyRuns.stream()
                        .filter(run -> run.getStatus() == call.getArgument(0)).toList()));
        return new PaidWork(runRepository, batchRepository, skyRepository, clock);
    }

    void skyEval(Instant started, String batchId, SkyRatingEvalStatus status) {
        skyRuns.add(SkyRatingEvalRunEntity.builder().startedAt(LocalDateTime.ofInstant(started, ZoneOffset.UTC))
                .batchId(batchId).status(status).build());
    }

    void run(Instant started, PipelineRunStatus status) {
        PipelineRunEntity run = new PipelineRunEntity(CycleType.NIGHTLY, started);
        run.setStatus(status);
        runs.add(run);
    }

    void batch(BatchType type, Instant submitted, BatchStatus status) {
        ForecastBatchEntity batch = new ForecastBatchEntity("msgbatch_" + batches.size(), type, 1,
                submitted.plusSeconds(86_400));
        batch.setSubmittedAt(submitted);
        batch.setStatus(status);
        batches.add(batch);
    }
}
