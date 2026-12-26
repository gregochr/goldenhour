package com.gregochr.goldenhour.client;

import com.gregochr.goldenhour.util.LogSanitizer;
import com.gregochr.goldenhour.util.Rewind;
import io.github.resilience4j.core.IntervalFunction;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.LongSupplier;
import java.util.function.Predicate;

/**
 * One NOAA feed: the value kept from it, how old that value is, and when it may be asked again.
 *
 * <p>Two ways to read. {@link #fetch()} is for whoever decides something (the aurora poller): it
 * asks NOAA whenever the kept value is stale, whatever the back-off says, so no decision waits out
 * a pause. {@link #latest()} is for a reader's request: it answers at once with what is kept and
 * starts a refresh in the background, unless the feed is being left alone after a bad answer.
 *
 * <p>Every request runs on the refresher as a {@code Flight}, one at a time, and lasts at most
 * {@link #LIMIT}. A decision that finds one out shares it only if it ends with a good answer kept,
 * and otherwise asks for itself. A flight past its limit is dropped: it counts as a failure, and
 * whatever it brings back later is ignored.
 *
 * <p>A kept value's age is counted from the reply's own time, or from when that content was first
 * seen, whichever is earlier, so a time in the future or a repeated old reply cannot keep it young.
 *
 * @param <T> what the feed holds
 */
final class NoaaFeed<T> {

    /** The client's logger, so a feed's failures are filed where they always were. */
    private static final Logger LOG = LoggerFactory.getLogger(NoaaSwpcClient.class);

    /** The longest a request is waited for, or holds up the next one. */
    static final Duration LIMIT = Duration.ofSeconds(45);

    /**
     * One reply that holds something.
     *
     * @param content what identifies this reply's content, compared to spot a repeat (a feed with
     *                no age limit passes it too, so that one rule serves every feed)
     * @param value   the parsed value
     * @param ownTime the time the reply gives for itself, or {@code null} if it gives none
     * @param <T>     what the feed holds
     */
    record Reply<T>(Object content, T value, Instant ownTime) {
    }

    /**
     * Makes one request and reads the reply.
     *
     * @param <T> what the feed holds
     */
    @FunctionalInterface
    interface Source<T> {

        /**
         * Asks NOAA once.
         *
         * @return the reply
         * @throws Exception if the request fails or the reply holds nothing
         */
        Reply<T> ask() throws Exception;
    }

    private record Kept<T>(Object content, T value, Instant anchor, Instant fetchedAt) {
    }

    /** One request: when its limit ends on the ticker, and whether it ended with an answer kept. */
    private static final class Flight {

        private final long deadline;
        private final CompletableFuture<Boolean> kept = new CompletableFuture<>();
        private volatile Thread worker;

        private Flight(long deadline) {
            this.deadline = deadline;
        }
    }

    private final String name;
    private final Clock clock;
    private final Duration ttl;
    /** How long past its anchor a value is served, or {@code null} for no limit. */
    private final Duration keep;
    private final IntervalFunction backOff;
    private final Source<T> source;
    /** A value that is kept but still counts as a bad answer for the back-off. */
    private final Predicate<T> holdsNothing;
    /** Where a request runs. */
    private final Executor refresher;
    /** Nanoseconds from a fixed point, for the limit: a clock that jumps must not move it. */
    private final LongSupplier ticker;

    /** The request in progress. */
    private final AtomicReference<Flight> flight = new AtomicReference<>();

    private volatile Kept<T> kept;
    /** Written, with {@link #kept} and the two times below, only under this object's lock. */
    private int failures;
    private volatile Instant failedAt = Instant.MIN;
    private volatile Instant retryAt = Instant.MIN;

    NoaaFeed(String name, Clock clock, Duration ttl, Duration keep, IntervalFunction backOff,
            Source<T> source, Predicate<T> holdsNothing, Executor refresher, LongSupplier ticker) {
        this.name = name;
        this.clock = clock;
        this.ttl = ttl;
        this.keep = keep;
        this.backOff = backOff;
        this.source = source;
        this.holdsNothing = holdsNothing;
        this.refresher = refresher;
        this.ticker = ticker;
    }

    /** The kept value, or {@code null} when there is none within its limit. Never asks NOAA. */
    T peek() {
        Kept<T> current = kept;
        return current != null && withinKeep(current.anchor()) ? current.value() : null;
    }

    /**
     * The value for a decision: asks NOAA when the kept one is stale and waits for the answer, at
     * most {@link #LIMIT} for each request waited on.
     */
    T fetch() {
        // A rewound admin request never asks, as its clock would stamp what it fetched.
        if (Rewind.current() != null) {
            return peek();
        }
        while (!fresh()) {
            Flight running = flight.get();
            if (running == null) {
                Flight mine = claim();
                if (mine != null) {
                    if (!dispatch(mine)) {
                        // Refused: a decision still asks, here on its own thread.
                        work(mine);
                    }
                    await(mine);
                    break;
                }
            } else if (await(running)) {
                break;
            }
        }
        return peek();
    }

    /** The value for a reader's request: what is kept, at once, refreshed off this thread. */
    T latest() {
        // Read before a refresh is started, so the answer does not depend on how fast that one is.
        T held = peek();
        if (Rewind.current() != null || fresh()) {
            return held;
        }
        Flight running = flight.get();
        if (running != null && running.deadline - ticker.getAsLong() <= 0) {
            drop(running);
        }
        Flight mine = claim();
        if (mine != null) {
            // Looked at once the flight is ours, so no answer can land between the look and the ask.
            if (fresh() || backingOff() || !dispatch(mine)) {
                release(mine, false);
            }
        }
        return held;
    }

    /** A new flight, or {@code null} when one is already out. */
    private Flight claim() {
        Flight mine = new Flight(ticker.getAsLong() + LIMIT.toNanos());
        return flight.compareAndSet(null, mine) ? mine : null;
    }

    /** Lets go of a flight, if it is still the current one, and tells whoever waits how it ended. */
    private void release(Flight ended, boolean answerKept) {
        flight.compareAndSet(ended, null);
        ended.kept.complete(answerKept);
    }

    /** Starts the request on the refresher; {@code false} if that would not take it. */
    private boolean dispatch(Flight mine) {
        try {
            refresher.execute(() -> {
                mine.worker = Thread.currentThread();
                try {
                    work(mine);
                } catch (RuntimeException e) {
                    LOG.warn("NOAA {} background refresh failed (retaining cached): {}", name,
                            LogSanitizer.sanitize(e.getMessage()));
                }
            });
            return true;
        } catch (RuntimeException e) {
            LOG.warn("NOAA {} refresh not started (retaining cached): {}", name,
                    LogSanitizer.sanitize(e.getMessage()));
            return false;
        }
    }

    /** Waits out what is left of a flight's limit, and drops it if it has not ended by then. */
    private boolean await(Flight running) {
        long left = Math.max(0, running.deadline - ticker.getAsLong());
        boolean answerKept = running.kept.copy().completeOnTimeout(false, left, TimeUnit.NANOSECONDS).join();
        if (!running.kept.isDone()) {
            drop(running);
        }
        return answerKept;
    }

    /** Gives up on a flight past its limit. Does nothing to any other. */
    private synchronized void drop(Flight late) {
        if (flight.compareAndSet(late, null)) {
            LOG.warn("NOAA {} request abandoned after {} seconds (retaining cached)", name, LIMIT.toSeconds());
            failed();
            if (late.worker != null) {
                late.worker.interrupt();
            }
        }
        late.kept.complete(false);
    }

    private void work(Flight mine) {
        Reply<T> reply = null;
        Exception failure = null;
        try {
            if (flight.get() == mine) {
                try {
                    reply = source.ask();
                } catch (Exception e) {
                    failure = e;
                }
                settle(mine, reply, failure);
            }
        } finally {
            // Whatever went wrong, the next caller must be able to ask.
            release(mine, false);
        }
    }

    /** Stores what a flight brought back, unless it has been dropped meanwhile. */
    private synchronized void settle(Flight mine, Reply<T> reply, Exception failure) {
        if (flight.get() != mine) {
            return;
        }
        boolean stored = false;
        boolean good = false;
        try {
            if (failure != null) {
                throw failure;
            }
            keepReply(reply);
            stored = true;
            good = !holdsNothing.test(reply.value());
        } catch (Exception e) {
            LOG.warn("NOAA {} fetch failed (retaining cached): {}", name,
                    LogSanitizer.sanitize(e.getMessage()));
        } finally {
            if (good) {
                failures = 0;
                retryAt = Instant.MIN;
            } else {
                failed();
            }
            release(mine, stored);
        }
    }

    private void failed() {
        failures++;
        failedAt = clock.instant();
        retryAt = failedAt.plusMillis(backOff.apply(failures));
    }

    private void keepReply(Reply<T> reply) {
        Instant now = clock.instant();
        Kept<T> previous = kept;
        // A first sight that now lies ahead is from a clock that had jumped: not one to count from.
        Instant anchor = previous != null && previous.content().equals(reply.content())
                        && previous.anchor().isBefore(now)
                ? previous.anchor()
                : now;
        if (reply.ownTime() != null && reply.ownTime().isBefore(anchor)) {
            anchor = reply.ownTime();
        }
        if (!withinKeep(anchor)) {
            throw new IllegalStateException("the reply is already older than its keep limit, from " + anchor);
        }
        kept = new Kept<>(reply.content(), reply.value(), anchor, now);
    }

    private boolean withinKeep(Instant anchor) {
        return keep == null || clock.instant().isBefore(anchor.plus(keep));
    }

    private boolean fresh() {
        Kept<T> current = kept;
        // Fetched in what is now the future, the clock having jumped ahead and back, is not fresh.
        return current != null && withinKeep(current.anchor())
                && !clock.instant().isBefore(current.fetchedAt())
                && clock.instant().isBefore(current.fetchedAt().plus(ttl));
    }

    private boolean backingOff() {
        Instant now = clock.instant();
        return !now.isBefore(failedAt) && now.isBefore(retryAt);
    }
}
