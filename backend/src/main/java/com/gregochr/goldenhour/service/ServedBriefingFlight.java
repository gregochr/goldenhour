package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.util.ForecastHorizon;
import com.gregochr.goldenhour.util.Rewind;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

/**
 * Shares the served briefing between callers: the memo of the last assembled result, the one build at a time per
 * key that concurrent misses join, the lock that guards both, and the freshness rule. What a build does is the
 * caller's ({@link BriefingService#getCachedBriefingForApi()}, whose javadoc states the contract).
 */
class ServedBriefingFlight {

    /**
     * How long {@link #serve()} reuses an assembled result, in seconds: the value (and clock style) of
     * {@code AskSnapshotBuilder.MEMO_SECONDS}.
     */
    static final int SERVED_MEMO_SECONDS = 30;

    private final Clock clock;
    private final ServedBriefingEpoch servedEpoch;
    private final AtomicReference<DailyBriefingResponse> cache;
    private final Supplier<DailyBriefingResponse> assembly;

    /** Guards {@link #servedMemo} writes and {@link #inFlight}; held only for short, non-I/O sections. */
    private final Object flightLock = new Object();

    /** The memoised served result and what it was built from. */
    private volatile ServedMemo servedMemo;

    /** The build a miss is running right now, so concurrent callers for the same key join it. */
    private InFlight inFlight;

    /** A running served-briefing build and the key it is for. */
    private record InFlight(DailyBriefingResponse source, LocalDate date, long epoch,
            CompletableFuture<DailyBriefingResponse> future) {
        boolean matches(DailyBriefingResponse otherSource, LocalDate otherDate, long otherEpoch) {
            return source == otherSource && date.equals(otherDate) && epoch == otherEpoch;
        }
    }

    /**
     * One memoised served briefing, with the key it is valid for.
     *
     * @param source  the identity of the {@code cache.get()} object it was built from
     * @param date    the UK civil date it was built on
     * @param epoch   the serve epoch read BEFORE it was assembled
     * @param builtAt when it was built, on the injected clock
     * @param result  the assembled result, before role shaping (may be null: nothing built yet)
     */
    private record ServedMemo(DailyBriefingResponse source, LocalDate date, long epoch, Instant builtAt,
            DailyBriefingResponse result) {
        boolean matches(DailyBriefingResponse otherSource, LocalDate otherDate, long otherEpoch) {
            return source == otherSource && date.equals(otherDate) && epoch == otherEpoch;
        }
    }

    /** The in-flight build a caller will use, and whether this caller started it (and so must build). */
    private record FlightClaim(InFlight flight, boolean owner) {
    }

    /**
     * @param clock       the injected clock: the memo's age and the UK civil date of its key
     * @param servedEpoch the serve epoch writers bump
     * @param cache       the service's cached briefing; its identity is part of the key
     * @param assembly    builds the served result from the cache
     */
    ServedBriefingFlight(Clock clock, ServedBriefingEpoch servedEpoch,
            AtomicReference<DailyBriefingResponse> cache, Supplier<DailyBriefingResponse> assembly) {
        this.clock = clock;
        this.servedEpoch = servedEpoch;
        this.cache = cache;
        this.assembly = assembly;
    }

    /**
     * The served briefing: the memo when it is for the current key and fresh, otherwise the result of the one
     * build for that key. Under Rewind, a build of its own.
     *
     * @return the served result, or null if nothing has been built yet
     */
    DailyBriefingResponse serve() {
        if (Rewind.isActive()) {
            // Never reads, writes or waits on the memo or an in-flight build.
            return assembly.get();
        }
        Instant now = clock.instant();
        LocalDate today = ForecastHorizon.today(clock);
        // Read the epoch BEFORE assembling: a write that lands during assembly leaves the stored
        // epoch behind the live one, so the next call rebuilds.
        long epochBefore = servedEpoch.current();
        DailyBriefingResponse source = cache.get();
        ServedMemo memo = servedMemo;
        if (memo != null && memo.matches(source, today, epochBefore)
                && isMemoFresh(Duration.between(memo.builtAt(), now))) {
            return memo.result();
        }
        FlightClaim claim = claimFlight(source, today, epochBefore);
        if (!claim.owner()) {
            return joinFlight(claim.flight());
        }
        return buildServedAsOwner(claim.flight(), source, today, epochBefore, now);
    }

    /**
     * Joins the build already running for this key, or registers a new one for this caller to run.
     * A caller for a newer epoch starts its own build; it is not queued behind an older one.
     */
    private FlightClaim claimFlight(DailyBriefingResponse source, LocalDate today, long epochBefore) {
        synchronized (flightLock) {
            InFlight flight = inFlight;
            if (flight == null || !flight.matches(source, today, epochBefore)) {
                InFlight mine = new InFlight(source, today, epochBefore, new CompletableFuture<>());
                inFlight = mine;
                return new FlightClaim(mine, true);
            }
            return new FlightClaim(flight, false);
        }
    }

    /** Single-flight: waits for the build already running for this very key and returns its result. */
    private static DailyBriefingResponse joinFlight(InFlight flight) {
        try {
            return flight.future().join();
        } catch (CompletionException e) {
            if (e.getCause() instanceof RuntimeException re) {
                throw re;
            }
            throw e;
        }
    }

    /**
     * Runs the build this caller owns: assembles, stores the memo if no newer one is stored,
     * completes the flight (normally or exceptionally) and always clears it.
     */
    private DailyBriefingResponse buildServedAsOwner(InFlight mine, DailyBriefingResponse source,
            LocalDate today, long epochBefore, Instant now) {
        try {
            DailyBriefingResponse result = assembly.get();
            storeMemoIfNewest(new ServedMemo(source, today, epochBefore, now, result));
            mine.future().complete(result);
            return result;
        } catch (RuntimeException | Error e) {
            mine.future().completeExceptionally(e);
            throw e;
        } finally {
            synchronized (flightLock) {
                if (inFlight == mine) {
                    inFlight = null;
                }
            }
        }
    }

    /** Stored only if no newer result is already stored. */
    private void storeMemoIfNewest(ServedMemo candidate) {
        synchronized (flightLock) {
            ServedMemo stored = servedMemo;
            if (stored == null || stored.epoch() <= candidate.epoch()) {
                servedMemo = candidate;
            }
        }
    }

    /** Whether a memo of this age may be reused: not negative, and under the memo window. */
    private static boolean isMemoFresh(Duration age) {
        return !age.isNegative() && age.compareTo(Duration.ofSeconds(SERVED_MEMO_SECONDS)) < 0;
    }
}
