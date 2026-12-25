package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.exception.RunInProgressException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;

/**
 * A scheduler job target that runs once at a time, for a job whose second run would be billed again. A manual run is
 * claimed on the request thread, before it is queued, so the second request is refused; a timetabled fire that finds
 * the job running is skipped, logged and recorded. In memory only: a restart forgets the claim and resumes no run
 * that was out (startup marks its fire log row FAILED), so the job can be run again.
 */
final class OneAtATimeTarget implements Consumer<Boolean> {

    private static final Logger LOG = LoggerFactory.getLogger(OneAtATimeTarget.class);

    private final String jobKey;
    private final Runnable job;
    private final AtomicBoolean running = new AtomicBoolean(false);

    OneAtATimeTarget(String jobKey, Runnable job) {
        this.jobKey = jobKey;
        this.job = job;
    }

    /** A fire. A manual one already holds the claim taken by {@link #submit}. */
    @Override
    public void accept(Boolean manual) {
        if (manual) {
            job.run();
            return;
        }
        if (!running.compareAndSet(false, true)) {
            LOG.warn("Timetabled fire of job '{}' skipped: a run is already going", jobKey);
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Already running — skipped");
            return;
        }
        try {
            job.run();
        } finally {
            running.set(false);
        }
    }

    /**
     * Claims the job and hands a manual fire to the queue, freeing the claim when the fire ends or is not taken.
     *
     * @param fire  the wrapped fire, which calls {@link #accept} with {@code true}
     * @param queue takes the fire to run it
     * @throws RunInProgressException if the job is already claimed
     */
    void submit(Runnable fire, Consumer<Runnable> queue) {
        if (!running.compareAndSet(false, true)) {
            throw new RunInProgressException("This job is already running. Wait for it to finish.");
        }
        boolean queued = false;
        try {
            queue.accept(() -> {
                try {
                    fire.run();
                } finally {
                    running.set(false);
                }
            });
            queued = true;
        } finally {
            if (!queued) {
                running.set(false);
            }
        }
    }
}
