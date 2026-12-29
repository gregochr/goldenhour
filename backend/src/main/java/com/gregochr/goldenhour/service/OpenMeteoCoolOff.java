package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.service.OpenMeteoClient.CoolOffReason;
import com.gregochr.goldenhour.service.OpenMeteoClient.CoolOffState;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.client.RestClientResponseException;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoUnit;
import java.util.Locale;
import java.util.Optional;
import java.util.function.LongSupplier;

import static com.gregochr.goldenhour.service.OpenMeteoFailures.HTTP_TOO_MANY_REQUESTS;
import static com.gregochr.goldenhour.service.OpenMeteoFailures.chunkStatusCode;
import static com.gregochr.goldenhour.service.OpenMeteoFailures.isTimeout;

/**
 * The Open-Meteo client's cool-off: when it starts, extends and ends, and what the rest of the client
 * is told about it. In memory only: a restart clears it.
 *
 * <p>The clock is read only while a cool-off is set, so the common path costs one volatile read and
 * the budget tests' clock sequences are undisturbed. A cool-off is only ever extended, never shortened.
 *
 * <p>Locking: {@link #startCoolOffUntil} and the expiry clear in {@link #activeCoolOff} synchronise on
 * this tracker. Nothing else locks on {@link OpenMeteoClient}, so moving the lock off the client
 * changes no contention.
 *
 * <p>Logs under the {@link OpenMeteoClient} category, as the client always has.
 */
final class OpenMeteoCoolOff {

    private static final Logger LOG = LoggerFactory.getLogger(OpenMeteoClient.class);

    /** How long the client stays quiet after a concurrent-requests refusal or repeated timeouts. */
    private static final long COOL_OFF_MS = Duration.ofMinutes(10).toMillis();

    /** Consecutive timed-out chunks, in a loop with no in-method retry, that start a cool-off. */
    private static final int TIMEOUT_CHUNKS_BEFORE_COOL_OFF = 2;

    private static final DateTimeFormatter COOL_OFF_END_TIME =
            DateTimeFormatter.ofPattern("HH:mm").withZone(ZoneOffset.UTC);

    private final LongSupplier clockMs;

    /** Run when a daily-limit refusal is seen, so the day's count can record it. */
    private final Runnable onDailyLimit;

    /**
     * The client-wide cool-off, or {@code null} when none has been started. Read on every request,
     * but the clock is read only while this is non-null.
     */
    private volatile CoolOffState coolOff;

    /**
     * Creates a tracker with no cool-off set.
     *
     * @param clockMs the client's elapsed-time source, read lazily so a test that swaps the client's
     *                clock after construction is honoured
     */
    OpenMeteoCoolOff(LongSupplier clockMs) {
        this(clockMs, () -> { });
    }

    /**
     * As {@link #OpenMeteoCoolOff(LongSupplier)}, telling {@code onDailyLimit} about each daily-limit
     * refusal.
     *
     * @param clockMs      the client's elapsed-time source
     * @param onDailyLimit run when a daily-limit refusal is seen
     */
    OpenMeteoCoolOff(LongSupplier clockMs, Runnable onDailyLimit) {
        this.clockMs = clockMs;
        this.onDailyLimit = onDailyLimit;
    }

    /** Fails fast with {@link OpenMeteoCoolOffException} while a cool-off is in force. */
    void requireNoCoolOff() {
        CoolOffState active = activeCoolOff();
        if (active != null) {
            throw new OpenMeteoCoolOffException(active.reason().label(), active.until());
        }
    }

    /** True while a cool-off is in force. */
    boolean coolOffInForce() {
        return activeCoolOff() != null;
    }

    /** A short, fixed-format summary of the cool-off in force, or empty when none is. */
    Optional<String> summary() {
        CoolOffState active = activeCoolOff();
        if (active == null) {
            return Optional.empty();
        }
        return Optional.of("until " + COOL_OFF_END_TIME.format(active.until())
                + " UTC (" + active.reason().label() + ")");
    }

    /**
     * The cool-off in force, or {@code null}. The clock is read only when a cool-off has been set.
     * An expired cool-off is cleared here.
     */
    CoolOffState activeCoolOff() {
        CoolOffState current = coolOff;
        if (current == null) {
            return null;
        }
        if (clockMs.getAsLong() < current.until().toEpochMilli()) {
            return current;
        }
        synchronized (this) {
            if (coolOff == current) {
                coolOff = null;
            }
        }
        return null;
    }

    /** Starts (or extends, never shortens) a cool-off lasting {@code durationMs} from now. */
    void startCoolOff(CoolOffReason reason, long durationMs) {
        startCoolOffUntil(reason, clockMs.getAsLong() + durationMs);
    }

    synchronized void startCoolOffUntil(CoolOffReason reason, long untilMs) {
        CoolOffState existing = coolOff;
        if (existing != null && existing.until().toEpochMilli() >= untilMs) {
            return;
        }
        coolOff = new CoolOffState(reason, Instant.ofEpochMilli(untilMs));
        LOG.warn("Open-Meteo cool-off until {} UTC: {}",
                COOL_OFF_END_TIME.format(Instant.ofEpochMilli(untilMs)), reason.label());
    }

    /** True when {@code e} is a 429 naming concurrent requests. */
    boolean isConcurrentRefusal(Throwable e) {
        String message = e.getMessage() != null ? e.getMessage() : "";
        if (!Integer.valueOf(HTTP_TOO_MANY_REQUESTS).equals(chunkStatusCode(e, message))) {
            return false;
        }
        String body = e instanceof RestClientResponseException rex ? rex.getResponseBodyAsString() : "";
        return (message + " " + body).toLowerCase(Locale.ROOT).contains("too many concurrent requests");
    }

    /**
     * Starts a cool-off when {@code e} is a refusal that says Open-Meteo will keep refusing: a 429
     * naming concurrent requests (10 minutes), the hourly limit (to the next whole UTC hour) or the
     * daily limit (to the next UTC midnight). Any other 429, the minutely limit included, starts
     * nothing: the loops' 61 second backoff handles it. The exception itself is never altered.
     */
    void noteRefusal(Throwable e) {
        String message = e.getMessage() != null ? e.getMessage() : "";
        if (e instanceof OpenMeteoCoolOffException || !Integer.valueOf(HTTP_TOO_MANY_REQUESTS)
                .equals(chunkStatusCode(e, message))) {
            return;
        }
        // The message normally carries the response body; read the body too in case it does not.
        String body = e instanceof RestClientResponseException rex ? rex.getResponseBodyAsString() : "";
        String lower = (message + " " + body).toLowerCase(Locale.ROOT);
        if (lower.contains("too many concurrent requests")) {
            startCoolOff(CoolOffReason.CONCURRENT, COOL_OFF_MS);
        } else if (lower.contains("hourly api request limit")) {
            Instant now = Instant.ofEpochMilli(clockMs.getAsLong());
            startCoolOffUntil(CoolOffReason.HOURLY_LIMIT,
                    now.truncatedTo(ChronoUnit.HOURS).plus(1, ChronoUnit.HOURS).toEpochMilli());
        } else if (OpenMeteoFailures.isDailyLimitText(lower)) {
            onDailyLimit.run();
            Instant now = Instant.ofEpochMilli(clockMs.getAsLong());
            startCoolOffUntil(CoolOffReason.DAILY_LIMIT,
                    now.truncatedTo(ChronoUnit.DAYS).plus(1, ChronoUnit.DAYS).toEpochMilli());
        }
    }

    /** A chunk that used every attempt and last failed on a timeout starts a ten minute cool-off. */
    void noteExhaustedTimeout(Exception lastFailure) {
        if (isTimeout(lastFailure)) {
            startCoolOff(CoolOffReason.TIMEOUTS, COOL_OFF_MS);
        }
    }

    /**
     * Counts back-to-back timed-out chunks in a loop with no in-method retry and starts a cool-off
     * once {@value #TIMEOUT_CHUNKS_BEFORE_COOL_OFF} in a row have timed out.
     *
     * @param e      the chunk's failure
     * @param streak the timed-out chunks in a row before this one
     * @return the new streak: one more when {@code e} is a timeout, otherwise zero
     */
    int countTimeouts(Exception e, int streak) {
        if (!isTimeout(e)) {
            return 0;
        }
        int next = streak + 1;
        if (next >= TIMEOUT_CHUNKS_BEFORE_COOL_OFF) {
            startCoolOff(CoolOffReason.TIMEOUTS, COOL_OFF_MS);
        }
        return next;
    }

    /**
     * Called after a chunk failure inside a batch loop. When a cool-off is in force, logs one WARN
     * and returns true so the loop stops, leaving the unfetched positions null.
     */
    boolean stopForCoolOff(String batch, int chunksLeft) {
        CoolOffState active = activeCoolOff();
        if (active == null) {
            return false;
        }
        LOG.warn("Open-Meteo {} stopping early: cooling off until {} UTC ({}), {} chunk(s) left unfetched",
                batch, COOL_OFF_END_TIME.format(active.until()),
                active.reason().label(), chunksLeft);
        return true;
    }

    /**
     * Called before a snow-state fetch. When a cool-off is in force, logs one WARN and returns true
     * so the fetch is skipped.
     */
    boolean skipSnowFetch(int points) {
        CoolOffState active = activeCoolOff();
        if (active == null) {
            return false;
        }
        LOG.warn("Snow state fetch skipped: Open-Meteo cooling off until {} UTC ({}), {} points not fetched",
                COOL_OFF_END_TIME.format(active.until()), active.reason().label(), points);
        return true;
    }
}
