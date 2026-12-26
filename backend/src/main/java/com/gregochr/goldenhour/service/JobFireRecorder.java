package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.repository.SchedulerFireLogRepository;
import com.gregochr.goldenhour.util.LogSanitizer;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Instant;

/**
 * Writes the scheduler fire log for {@link DynamicSchedulerService}: the row a fire starts, its completion, and the
 * start-up sweep of rows a previous process left running. No failure here is ever thrown, so the log can never stop
 * or fail a job. It logs under the service's name.
 */
final class JobFireRecorder {

    private static final Logger LOG = LoggerFactory.getLogger(DynamicSchedulerService.class);

    private final SchedulerFireLogRepository fireLogRepository;
    private final Clock clock;

    /**
     * Creates the recorder.
     *
     * @param fireLogRepository the scheduler fire-log repository
     * @param clock             the application clock
     */
    JobFireRecorder(SchedulerFireLogRepository fireLogRepository, Clock clock) {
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
