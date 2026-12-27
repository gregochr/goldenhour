package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.repository.ForecastBatchRepository;
import com.gregochr.goldenhour.repository.PipelineRunRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalModelExclusionRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalResultRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalRunRepository;
import com.gregochr.goldenhour.service.evaluation.BatchRequestFactory;
import com.gregochr.goldenhour.service.evaluation.SunsetEvaluationParser;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.mockito.Mockito.withSettings;

/**
 * The batched sky-rating eval over stored runs in memory: real services and scheduler, a stubbed Anthropic batch
 * client, so nothing is ever sent.
 */
final class SkyEvalWorld {

    final DynamicSchedulerWorld scheduling = new DynamicSchedulerWorld();
    final Map<Long, SkyRatingEvalRunEntity> runs = new ConcurrentHashMap<>();
    final SkyRatingEvalBatchClient client = mock(SkyRatingEvalBatchClient.class);
    final AtomicInteger sent = new AtomicInteger();
    final AtomicInteger writesToFail = new AtomicInteger();
    final AtomicInteger insertsBeforeFailure = new AtomicInteger(Integer.MAX_VALUE);
    final AtomicInteger pauses = new AtomicInteger();
    final SunsetEvaluationParser parser = mock(SunsetEvaluationParser.class);
    final ObjectMapper mapper = mock(ObjectMapper.class);
    final SkyRatingEvalService eval;
    final SkyRatingEvalBatchService batch;

    private final AtomicLong ids = new AtomicLong();
    private final SkyRatingEvalRunRepository repository;

    SkyEvalWorld() {
        SkyRatingEvalRunRepository repository = mock(SkyRatingEvalRunRepository.class,
                withSettings().stubOnly().defaultAnswer(call -> switch (call.getMethod().getName()) {
                    case "save" -> save(call.getArgument(0));
                    case "findById" -> Optional.ofNullable(runs.get((Long) call.getArgument(0)));
                    case "findByStatus" -> runs.values().stream()
                            .filter(run -> run.getStatus() == call.getArgument(0)).toList();
                    case "attachBatchId" -> attach(call.getArgument(0), call.getArgument(1));
                    default -> List.of();
                }));
        this.repository = repository;
        when(client.submit(anyList())).thenAnswer(call -> "msgbatch_" + sent.incrementAndGet());
        eval = newEvalService();
        PaidWork work = new PaidWork(mock(PipelineRunRepository.class), mock(ForecastBatchRepository.class),
                repository, Clock.systemUTC());
        batch = newBatchService(eval, work);
        for (String key : List.of(SkyRatingEvalService.JOB_KEY, SkyRatingEvalBatchService.POLL_JOB_KEY)) {
            scheduling.add(key, SchedulerJobStatus.ACTIVE);
        }
        batch.registerJob();
        new PaidJobs(scheduling.service, work).register();
    }

    /** A service over the same stored runs with nothing in memory, as after a restart. */
    SkyRatingEvalService newEvalService() {
        SkyRatingEvalService service = new SkyRatingEvalService(mock(EvaluationService.class),
                mock(CostCalculator.class), mock(GitInfoService.class), repository,
                mock(SkyRatingEvalResultRepository.class), mock(SkyRatingEvalModelExclusionRepository.class));
        return service;
    }

    SkyRatingEvalBatchService newBatchService(SkyRatingEvalService service, PaidWork work) {
        SkyRatingEvalBatchService built = new SkyRatingEvalBatchService(service, client,
                mock(BatchRequestFactory.class), scheduling.service, parser, mapper, work, true, 86_400,
                Clock.systemUTC());
        built.pauseBetweenAttachAttempts(pauses::incrementAndGet);
        return built;
    }

    Runnable timetabled() {
        scheduling.service.scheduleJob(scheduling.rows.get(SkyRatingEvalService.JOB_KEY));
        return scheduling.armed.getLast().task();
    }

    private SkyRatingEvalRunEntity save(SkyRatingEvalRunEntity run) {
        if (run.getId() == null) {
            if (insertsBeforeFailure.getAndDecrement() <= 0) {
                throw new IllegalStateException("insert failed");
            }
            run.setId(ids.incrementAndGet());
        }
        runs.put(run.getId(), run);
        return run;
    }

    private int attach(List<Long> runIds, String batchId) {
        if (writesToFail.getAndDecrement() > 0) {
            throw new IllegalStateException("write failed");
        }
        runIds.forEach(id -> runs.get(id).setBatchId(batchId));
        return runIds.size();
    }

    Runnable press(String jobKey) {
        scheduling.service.triggerNow(jobKey);
        return scheduling.armed.getLast().task();
    }
}
