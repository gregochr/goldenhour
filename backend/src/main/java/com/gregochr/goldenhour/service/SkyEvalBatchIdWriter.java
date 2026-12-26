package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Duration;
import java.util.List;
import java.util.function.BiConsumer;
import java.util.concurrent.locks.LockSupport;

/**
 * Saves the id of a sent sky-rating batch on its runs. One write for all of them, tried {@value #ATTEMPTS} times:
 * the batch is already paid for, and without the id its results cannot be collected.
 */
final class SkyEvalBatchIdWriter {

    private static final Logger LOG = LoggerFactory.getLogger(SkyEvalBatchIdWriter.class);

    /** How often saving is tried. */
    static final int ATTEMPTS = 3;
    private static final Duration PAUSE = Duration.ofMillis(500);

    private final BiConsumer<List<SkyRatingEvalRunEntity>, String> save;
    private Runnable pause = () -> LockSupport.parkNanos(PAUSE.toNanos());

    SkyEvalBatchIdWriter(BiConsumer<List<SkyRatingEvalRunEntity>, String> save) {
        this.save = save;
    }

    /** Replaces the wait between attempts. */
    void pauseBetweenAttempts(Runnable replacement) {
        pause = replacement;
    }

    /**
     * Saves the batch id on the given runs.
     *
     * @param runs    the runs sent in the batch
     * @param batchId the Anthropic message-batch id
     * @throws RuntimeException the last failure, when every attempt failed
     */
    void write(List<SkyRatingEvalRunEntity> runs, String batchId) {
        for (int attempt = 1; ; attempt++) {
            try {
                save.accept(runs, batchId);
                return;
            } catch (RuntimeException e) {
                if (attempt == ATTEMPTS) {
                    LOG.error("Sky-rating eval batch {} WAS SENT but its id could not be saved on runs {} after "
                            + "{} attempts; collect its results by hand", batchId,
                            runs.stream().map(SkyRatingEvalRunEntity::getId).toList(), attempt, e);
                    throw e;
                }
                LOG.warn("Sky-rating eval batch {}: saving its id failed (attempt {}), retrying", batchId,
                        attempt, e);
                pause.run();
            }
        }
    }
}
