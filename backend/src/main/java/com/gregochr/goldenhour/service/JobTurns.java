package com.gregochr.goldenhour.service;

import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.BooleanSupplier;
import java.util.function.Supplier;

/**
 * Makes the changes to one scheduled job happen one at a time, and tells a waiting fire whether the job has been
 * stopped since it was armed. For {@link DynamicSchedulerService}; everything here is in memory, which is enough
 * because one server process owns the schedules.
 *
 * <p>A thread holds at most one job's turn: no change to one job ever makes a change to another, so turns cannot
 * deadlock against each other. A fire never takes a turn, so a change never waits for a running job.
 */
final class JobTurns {

    private static final class State {
        private final ReentrantLock turn = new ReentrantLock();
        private final AtomicLong stops = new AtomicLong();
        private volatile long changedAt;
    }

    private final ConcurrentHashMap<String, State> jobs = new ConcurrentHashMap<>();
    private final AtomicLong changes = new AtomicLong();

    /**
     * Runs a change to a job when no other change to that job is running.
     *
     * @param jobKey the job
     * @param change reads, checks, writes and arms or cancels
     * @param <T>    what the change answers
     * @return the change's answer
     */
    <T> T change(String jobKey, Supplier<T> change) {
        State state = state(jobKey);
        state.turn.lock();
        try {
            return change.get();
        } finally {
            state.changedAt = changes.incrementAndGet();
            state.turn.unlock();
        }
    }

    /**
     * A point to ask {@link #changedSince} about later.
     *
     * @return the number of changes finished so far
     */
    long mark() {
        return changes.get();
    }

    /**
     * Whether a change to the job has finished since {@code mark}, so a row read before it may be out of date.
     *
     * @param jobKey the job
     * @param mark   from {@link #mark}
     * @return {@code true} when one has
     */
    boolean changedSince(String jobKey, long mark) {
        return state(jobKey).changedAt > mark;
    }

    /**
     * Records that the job has been stopped: every fire armed before now must not start.
     *
     * @param jobKey the job
     */
    void stop(String jobKey) {
        state(jobKey).stops.incrementAndGet();
    }

    /**
     * Arms a fire.
     *
     * @param jobKey the job
     * @return answers {@code true} until the job is next stopped
     */
    BooleanSupplier arm(String jobKey) {
        State state = state(jobKey);
        long armedAt = state.stops.get();
        return () -> state.stops.get() == armedAt;
    }

    private State state(String jobKey) {
        return jobs.computeIfAbsent(jobKey, key -> new State());
    }
}
