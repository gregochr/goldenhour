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
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Predicate;

/**
 * One NOAA feed: the value kept from it, how old that value is, and when it may be asked again.
 *
 * <p>Two ways to read. {@link #fetch()} is for whoever decides something (the aurora poller): it
 * asks NOAA whenever the kept value is stale, whatever the back-off says, so no decision waits out
 * a pause. {@link #latest()} is for a reader's request: it answers at once with what is kept and
 * starts a refresh in the background, unless the feed is being left alone after a bad answer. Either
 * way only one request is out at a time.
 *
 * <p>A kept value's age is counted from the reply's own time, or from when that content was first
 * seen, whichever is earlier, so a time in the future or a repeated old reply cannot keep it young.
 *
 * @param <T> what the feed holds
 */
final class NoaaFeed<T> {

    /** The client's logger, so a feed's failures are filed where they always were. */
    private static final Logger LOG = LoggerFactory.getLogger(NoaaSwpcClient.class);

    /** Enough doublings to reach any sensible ceiling; stops the count running away. */
    private static final int MAX_COUNTED_FAILURES = 30;

    /**
     * One reply that holds something.
     *
     * @param content what identifies this reply's content, compared to spot a repeat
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

    private final String name;
    private final Clock clock;
    private final Duration ttl;
    /** How long past its anchor a value is served, or {@code null} for no limit. */
    private final Duration keep;
    private final IntervalFunction backOff;
    private final Source<T> source;
    /** A value that is kept but still counts as a bad answer for the back-off. */
    private final Predicate<T> holdsNothing;
    /** Where a reader's refresh runs. */
    private final Executor refresher;

    /** The request in progress; completes with whether it asked NOAA. */
    private final AtomicReference<CompletableFuture<Boolean>> flight = new AtomicReference<>();

    private volatile Kept<T> kept;
    /** Written only by the holder of {@link #flight}. */
    private int failures;
    private volatile Instant retryAt = Instant.MIN;

    NoaaFeed(String name, Clock clock, Duration ttl, Duration keep, IntervalFunction backOff,
            Source<T> source, Predicate<T> holdsNothing, Executor refresher) {
        this.name = name;
        this.clock = clock;
        this.ttl = ttl;
        this.keep = keep;
        this.backOff = backOff;
        this.source = source;
        this.holdsNothing = holdsNothing;
        this.refresher = refresher;
    }

    /** The kept value, or {@code null} when there is none within its limit. Never asks NOAA. */
    T peek() {
        Kept<T> current = kept;
        return current != null && withinKeep(current.anchor()) ? current.value() : null;
    }

    /**
     * The value for a decision: asks NOAA when the kept one is stale, waiting for the answer. A
     * request already out is shared; one that turned out not to ask is followed by our own.
     */
    T fetch() {
        CompletableFuture<Boolean> mine = new CompletableFuture<>();
        while (!fresh()) {
            CompletableFuture<Boolean> running = claim(mine);
            if (running == null) {
                run(mine, true);
                break;
            }
            if (running.join()) {
                break;
            }
        }
        return peek();
    }

    /** The value for a reader's request: what is kept, at once, refreshed off this thread. */
    T latest() {
        // Read before a refresh is started, so the answer does not depend on how fast that one is.
        T held = peek();
        if (mayRefresh()) {
            CompletableFuture<Boolean> mine = new CompletableFuture<>();
            if (claim(mine) == null) {
                refresher.execute(() -> refresh(mine));
            }
        }
        return held;
    }

    private void refresh(CompletableFuture<Boolean> mine) {
        try {
            run(mine, false);
        } catch (RuntimeException e) {
            LOG.warn("NOAA {} background refresh failed (retaining cached): {}", name,
                    LogSanitizer.sanitize(e.getMessage()));
        }
    }

    private boolean mayRefresh() {
        return !fresh() && !backingOff() && flight.get() == null;
    }

    private CompletableFuture<Boolean> claim(CompletableFuture<Boolean> mine) {
        CompletableFuture<Boolean> running = flight.get();
        while (running == null && !flight.compareAndSet(null, mine)) {
            running = flight.get();
        }
        return running;
    }

    private void run(CompletableFuture<Boolean> mine, boolean decides) {
        boolean asked = false;
        try {
            // Looked at again now the flight is ours: one may have landed since the first look. A
            // rewound admin request never asks, as its clock would stamp what it fetched.
            if (!fresh() && (decides || !backingOff()) && Rewind.current() == null) {
                asked = true;
                ask();
            }
        } finally {
            flight.set(null);
            mine.complete(asked);
        }
    }

    private void ask() {
        boolean good = false;
        try {
            Reply<T> reply = source.ask();
            keepReply(reply);
            good = !holdsNothing.test(reply.value());
        } catch (Exception e) {
            LOG.warn("NOAA {} fetch failed (retaining cached): {}", name,
                    LogSanitizer.sanitize(e.getMessage()));
        } finally {
            if (good) {
                failures = 0;
                retryAt = Instant.MIN;
            } else {
                failures = Math.min(failures + 1, MAX_COUNTED_FAILURES);
                retryAt = clock.instant().plusMillis(backOff.apply(failures));
            }
        }
    }

    private void keepReply(Reply<T> reply) {
        Instant now = clock.instant();
        Kept<T> previous = kept;
        Instant anchor = previous != null && previous.content().equals(reply.content())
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
        return current != null && withinKeep(current.anchor())
                && clock.instant().isBefore(current.fetchedAt().plus(ttl));
    }

    private boolean backingOff() {
        return clock.instant().isBefore(retryAt);
    }
}
