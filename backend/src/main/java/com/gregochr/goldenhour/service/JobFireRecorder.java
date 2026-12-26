package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.repository.SchedulerFireLogRepository;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Instant;
import java.util.function.BooleanSupplier;

/**
 * Records the fires of {@link DynamicSchedulerService}'s jobs: the fire-log row a fire starts and completes, the
 * job's last fire and completion times, and the start-up sweep of rows a previous process left running. No failure
 * to write the fire log is ever thrown, so the log can never stop or fail a job. It logs under the service's name.
 */
final class JobFireRecorder {

    private static final Logger LOG = LoggerFactory.getLogger(DynamicSchedulerService.class);

    /** Summary stamped on a fire that was queued before a pause and reached its work after it. */
    private static final String PAUSED_SUMMARY = "Paused after it was queued";

    private final SchedulerJobConfigRepository repository;
    private final SchedulerFireLogRepository fireLogRepository;
    private final Clock clock;

    /**
     * Creates the recorder.
     *
     * @param repository        the job config repository, for the fire and completion times
     * @param fireLogRepository the scheduler fire-log repository
     * @param clock             the application clock
     */
    JobFireRecorder(SchedulerJobConfigRepository repository, SchedulerFireLogRepository fireLogRepository,
            Clock clock) {
        this.repository = repository;
        this.fireLogRepository = fireLogRepository;
        this.clock = clock;
    }

    /**
     * Marks every fire left {@code RUNNING} as {@code FAILED}; a failure is logged.
     */
    void sweepOrphans() {
        try {
            int swept = fireLogRepository.markOrphans(clock.instant(), DynamicSchedulerService.ORPHAN_SUMMARY);
            if (swept > 0) {
                LOG.info("Marked {} scheduler fire(s) left running by the previous process as FAILED", swept);
            }
        } catch (RuntimeException e) {
            LOG.warn("Could not sweep orphaned scheduler fires; startup continues: {}",
                    LogSanitizer.sanitize(e.toString()));
        }
    }

    /**
     * Wraps a job's work so that each fire is recorded (scheduler-redesign-plan.md D1, D2).
     *
     * <p>Per fire: an insert into {@code scheduler_fire_log} (RUNNING), the job body run with a
     * {@link SchedulerFireOutcome} carrier bound, and one scoped update completing the row. The job's
     * {@code last_fire_time} and {@code last_completion_time} are scoped updates too, not a read and a
     * whole-entity save, so a Pause or schedule edit committed while the job runs cannot be reverted by the
     * fire's own write. Nothing the log does can stop or fail a job; a job that throws is recorded FAILED
     * and the exception is rethrown unchanged.
     *
     * <p>A fire that is not a manual one asks, just before its work, whether the job has been paused or switched
     * off since it was armed; if so it is recorded SKIPPED and the work does not run.
     *
     * @param jobKey     the job key
     * @param trigger    what causes these fires
     * @param notStopped asked just before the work; when it answers {@code false} the fire is recorded SKIPPED and
     *                   the work does not run
     * @param work       the job's work
     * @return the runnable to hand to the task scheduler
     */
    Runnable recorded(String jobKey, SchedulerFireTrigger trigger, BooleanSupplier notStopped, Runnable work) {
        return () -> {
            Instant fireTime = clock.instant();
            Long logId = start(jobKey, fireTime, trigger);
            SchedulerFireOutcome.Carrier carrier = new SchedulerFireOutcome.Carrier(trigger);
            SchedulerFireStatus status = SchedulerFireStatus.SUCCEEDED;
            String summary = null;
            try {
                repository.updateLastFireTime(jobKey, fireTime);
                if (notStopped.getAsBoolean()) {
                    SchedulerFireOutcome.runBound(carrier, work);
                    if (carrier.status() != null) {
                        status = carrier.status();
                    }
                    summary = carrier.summary();
                } else {
                    status = SchedulerFireStatus.SKIPPED;
                    summary = PAUSED_SUMMARY;
                    LOG.info("Job '{}' was paused after this fire was queued; skipped",
                            LogSanitizer.sanitize(jobKey));
                }
            } catch (RuntimeException | Error e) {
                status = SchedulerFireStatus.FAILED;
                summary = e.getClass().getSimpleName() + ": " + e.getMessage();
                throw e;
            } finally {
                try {
                    repository.updateLastCompletionTime(jobKey, clock.instant());
                } finally {
                    complete(jobKey, logId, status, summary, carrier.pipelineRunId());
                }
            }
        };
    }

    /**
     * Inserts the RUNNING row for a fire; a failure is logged and the fire goes ahead unlogged.
     *
     * @param jobKey   the job key
     * @param fireTime when the fire started
     * @param trigger  what caused the fire
     * @return the row's id, or {@code null} when it could not be written
     */
    Long start(String jobKey, Instant fireTime, SchedulerFireTrigger trigger) {
        try {
            SchedulerFireLogEntity row = new SchedulerFireLogEntity();
            row.setJobKey(jobKey);
            row.setFiredAt(fireTime);
            row.setStatus(SchedulerFireStatus.RUNNING);
            row.setTriggerKind(trigger);
            return fireLogRepository.save(row).getId();
        } catch (RuntimeException e) {
            LOG.warn("Could not record the start of a fire of job '{}'; the job runs unlogged: {}",
                    LogSanitizer.sanitize(jobKey), LogSanitizer.sanitize(e.toString()));
            return null;
        }
    }

    /**
     * Completes a fire's log row; a failure is logged and never thrown.
     *
     * @param jobKey        the job key, for the log
     * @param logId         the row's id from {@link #start}; {@code null} writes nothing
     * @param status        how the fire ended
     * @param summary       the job's summary, stored sanitised and cut to the column
     * @param pipelineRunId the pipeline run the fire started, if any
     */
    void complete(String jobKey, Long logId, SchedulerFireStatus status, String summary, Long pipelineRunId) {
        if (logId == null) {
            return;
        }
        try {
            fireLogRepository.complete(logId, clock.instant(), status, fireSummary(summary), pipelineRunId);
        } catch (RuntimeException e) {
            LOG.warn("Could not record the end of a fire of job '{}': {}", LogSanitizer.sanitize(jobKey),
                    LogSanitizer.sanitize(e.toString()));
        }
    }

    /**
     * Sanitises a summary for storage and cuts it to the column's
     * {@value DynamicSchedulerService#MAX_SUMMARY_LENGTH} characters.
     */
    private static String fireSummary(String summary) {
        if (summary == null || summary.isBlank()) {
            return null;
        }
        String clean = LogSanitizer.sanitize(summary);
        return clean.length() <= DynamicSchedulerService.MAX_SUMMARY_LENGTH ? clean
                : clean.substring(0, DynamicSchedulerService.MAX_SUMMARY_LENGTH);
    }
}
