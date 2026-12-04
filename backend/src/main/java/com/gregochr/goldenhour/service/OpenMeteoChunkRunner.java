package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.model.PrefetchCall;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.Consumer;
import java.util.function.Function;
import java.util.function.LongConsumer;
import java.util.function.Supplier;

/**
 * The resilient chunk loop shared by Open-Meteo's briefing forecast and air-quality batches.
 *
 * <p>A batch longer than {@link OpenMeteoClient#BATCH_COORD_LIMIT} is split into chunks; each chunk
 * is retried on transient failures, a failed chunk leaves {@code null} entries at its positions
 * instead of discarding the chunks that succeeded, a 429 stretches the pause before the next
 * chunk, a cool-off stops the batch, and one {@link PrefetchCall} per chunk goes to the caller's
 * sink. The two batches differ only in their {@link Spec}.
 *
 * <p>Pacing is read from the client's overridable seam fields on every run (through the supplied
 * {@link Pacing} supplier), never captured at construction, because unit tests assign those fields
 * after the client is built.
 */
final class OpenMeteoChunkRunner {

    /** Logs under the client's name, so the lines are exactly those the client always wrote. */
    private static final Logger LOG = LoggerFactory.getLogger(OpenMeteoClient.class);

    /** Retries after the first attempt of a chunk, for transient failures only. */
    static final int CHUNK_MAX_RETRIES = 2;

    /** Sink used by the one-argument batch methods, which record nothing. */
    static final Consumer<PrefetchCall> NO_SINK = call -> { };

    private final OpenMeteoCoolOff coolOff;
    private final Supplier<Pacing> pacing;

    /**
     * What differs between the batches.
     *
     * @param service         the service the {@link PrefetchCall} records are attributed to
     * @param prefetchKind    the kind in the record label {@code batch-prefetch <kind> chunk i/n}
     * @param batchLabel      the batch's name in the failure WARN, the cool-off stop and the summary
     * @param retryNoun       the chunk's name in the retry log lines
     * @param exhaustedPrefix the start of the exception thrown when every attempt failed
     * @param fetch           fetches and parses one chunk of coordinates
     * @param <T>             the parsed response type
     */
    record Spec<T>(ServiceName service, String prefetchKind, String batchLabel, String retryNoun,
            String exhaustedPrefix, Function<List<double[]>, List<T>> fetch) { }

    /**
     * The waits, snapshotted from the client's seam fields when a run starts.
     *
     * @param interChunkDelayMs     pause between chunks
     * @param rateLimitBackoffMs    pause after a 429
     * @param chunkRetryBackoffMs   base retry wait
     * @param timeoutRetryBackoffMs base retry wait after a timeout
     * @param sleeper               sleeps for the given milliseconds
     */
    record Pacing(long interChunkDelayMs, long rateLimitBackoffMs, long chunkRetryBackoffMs,
            long timeoutRetryBackoffMs, LongConsumer sleeper) { }

    /** One chunk's identity and clock, for reporting it to the sink. */
    private record ChunkCall(Consumer<PrefetchCall> sink, Spec<?> spec, int index, int total,
            int requested, LocalDateTime calledAt, long startMs) {

        /** Starts timing a chunk now. */
        static ChunkCall start(Consumer<PrefetchCall> sink, Spec<?> spec, int index, int total,
                int requested) {
            return new ChunkCall(sink, spec, index, total, requested,
                    LocalDateTime.now(ZoneOffset.UTC), System.currentTimeMillis());
        }

        /**
         * Reports the chunk to the sink. Never throws: a faulty sink must not change what the
         * fetch returns or throws.
         */
        void record(int returned, int attempts, Exception failure) {
            try {
                String label = "batch-prefetch " + spec.prefetchKind() + " chunk " + index + "/" + total;
                long durationMs = System.currentTimeMillis() - startMs;
                if (failure == null) {
                    sink.accept(new PrefetchCall(spec.service(), label, requested, returned, calledAt,
                            durationMs, 200, true, null, attempts));
                } else {
                    String message = reasonOf(failure);
                    sink.accept(new PrefetchCall(spec.service(), label, requested, 0, calledAt,
                            durationMs, OpenMeteoFailures.chunkStatusCode(failure, message), false,
                            message, attempts));
                }
            } catch (RuntimeException sinkFailure) {
                LOG.warn("Open-Meteo pre-fetch call could not be recorded: {}",
                        sinkFailure.getMessage());
            }
        }
    }

    /**
     * Creates a runner.
     *
     * @param coolOff the cool-off rules shared with the client
     * @param pacing  reads the client's current waits; called once per run
     */
    OpenMeteoChunkRunner(OpenMeteoCoolOff coolOff, Supplier<Pacing> pacing) {
        this.coolOff = coolOff;
        this.pacing = pacing;
    }

    /**
     * Fetches {@code coords} chunk by chunk, resiliently.
     *
     * @param spec   what differs for this batch
     * @param coords list of [lat, lon] pairs
     * @param sink   receives one call per chunk
     * @param <T>    the parsed response type
     * @return list of length {@code coords.size()}, {@code null} where a chunk failed (a single
     *         chunk instead returns the parser's list and rethrows its failure)
     */
    <T> List<T> run(Spec<T> spec, List<double[]> coords, Consumer<PrefetchCall> sink) {
        if (coords.isEmpty()) {
            return new ArrayList<>();
        }
        Pacing p = pacing.get();
        if (coords.size() <= OpenMeteoClient.BATCH_COORD_LIMIT) {
            return runSingle(spec, coords, sink, p);
        }
        return runChunks(spec, coords, sink, p);
    }

    private <T> List<T> runSingle(Spec<T> spec, List<double[]> coords, Consumer<PrefetchCall> sink,
            Pacing p) {
        ChunkCall call = ChunkCall.start(sink, spec, 1, 1, coords.size());
        int[] retries = {0};
        try {
            List<T> single = fetchWithRetry(spec, coords, 1, 1, retries, p);
            call.record(countNonNull(single), retries[0] + 1, null);
            return single;
        } catch (RuntimeException e) {
            call.record(0, retries[0] + 1, e);
            throw e;
        }
    }

    private <T> List<T> runChunks(Spec<T> spec, List<double[]> coords, Consumer<PrefetchCall> sink,
            Pacing p) {
        int limit = OpenMeteoClient.BATCH_COORD_LIMIT;
        int totalChunks = (int) Math.ceil((double) coords.size() / limit);
        int succeededChunks = 0;
        int totalRetries = 0;
        boolean hitRateLimit = false;

        // Pre-fill with nulls: failed chunk positions remain null
        List<T> results = new ArrayList<>(Collections.nCopies(coords.size(), null));

        for (int i = 0; i < coords.size(); i += limit) {
            int chunkIndex = i / limit + 1;
            if (i > 0) {
                p.sleeper().accept(hitRateLimit ? p.rateLimitBackoffMs() : p.interChunkDelayMs());
            }
            List<double[]> chunk = coords.subList(i, Math.min(i + limit, coords.size()));
            int[] retries = {0};
            ChunkCall call = ChunkCall.start(sink, spec, chunkIndex, totalChunks, chunk.size());
            try {
                List<T> chunkResults = fetchWithRetry(spec, chunk, chunkIndex, totalChunks, retries, p);
                for (int j = 0; j < chunkResults.size(); j++) {
                    results.set(i + j, chunkResults.get(j));
                }
                succeededChunks++;
                totalRetries += retries[0];
                hitRateLimit = false;
                call.record(countNonNull(chunkResults), retries[0] + 1, null);
            } catch (Exception e) {
                call.record(0, retries[0] + 1, e);
                String reason = reasonOf(e);
                LOG.warn("Open-Meteo {} chunk {}/{} failed ({} coords): {}",
                        spec.batchLabel(), chunkIndex, totalChunks, chunk.size(), reason);
                if (coolOff.stopForCoolOff(spec.batchLabel(), totalChunks - chunkIndex)) {
                    break;
                }
                if (reason.contains("429")) {
                    hitRateLimit = true;
                    LOG.warn("Rate limit detected — applying {}s backoff before next chunk",
                            p.rateLimitBackoffMs() / 1000);
                }
            }
        }

        LOG.info("Open-Meteo {}: {}/{} chunks succeeded ({} retries used), {}/{} responses populated",
                spec.batchLabel(), succeededChunks, totalChunks, totalRetries,
                countNonNull(results), coords.size());
        return results;
    }

    /**
     * Fetches one chunk, retrying up to {@value #CHUNK_MAX_RETRIES} times on transient failures
     * (timeouts, connection errors, 5xx). A cool-off refusal, a 429 and a non-transient error are
     * re-thrown at once for the caller to handle.
     */
    private <T> List<T> fetchWithRetry(Spec<T> spec, List<double[]> chunk, int chunkIndex,
            int totalChunks, int[] retryCounter, Pacing p) {
        Exception lastFailure = null;
        for (int attempt = 0; attempt <= CHUNK_MAX_RETRIES; attempt++) {
            try {
                List<T> result = spec.fetch().apply(chunk);
                if (attempt > 0) {
                    LOG.info("Open-Meteo {} {}/{} succeeded on retry attempt {}",
                            spec.retryNoun(), chunkIndex, totalChunks, attempt + 1);
                }
                return result;
            } catch (Exception e) {
                lastFailure = e;
                if (isNotRetryable(e)) {
                    throw e;
                }
                if (attempt == CHUNK_MAX_RETRIES) {
                    coolOff.noteExhaustedTimeout(e);
                    break;
                }
                // A cool-off started meanwhile (another thread's refusal): stop retrying
                if (coolOff.coolOffInForce()) {
                    throw e;
                }
                retryCounter[0]++;
                long backoffMs = retryBackoffMs(e, attempt, p); // 2s, 4s; 30s, 60s after a timeout
                LOG.warn("Open-Meteo {} {}/{} attempt {} failed ({}) — retrying in {}ms",
                        spec.retryNoun(), chunkIndex, totalChunks, attempt + 1, reasonOf(e), backoffMs);
                p.sleeper().accept(backoffMs);
            }
        }
        throw new RuntimeException(
                spec.exhaustedPrefix() + " " + chunkIndex + "/" + totalChunks + " failed after "
                + (CHUNK_MAX_RETRIES + 1) + " attempts", lastFailure);
    }

    /**
     * Failures that must not be retried, checked in this order: cooling off (never retry into a
     * refusal), a 429 (the caller backs off), and anything not transient.
     */
    private static boolean isNotRetryable(Exception e) {
        return e instanceof OpenMeteoCoolOffException
                || reasonOf(e).contains("429")
                || !OpenMeteoFailures.isTransientFailure(e);
    }

    /** Wait before retry number {@code attempt + 1}: 2 s, 4 s; 30 s, 60 s after a timeout. */
    private static long retryBackoffMs(Exception failure, int attempt, Pacing p) {
        long base = OpenMeteoFailures.isTimeout(failure) ? p.timeoutRetryBackoffMs()
                : p.chunkRetryBackoffMs();
        return base * (1L << attempt);
    }

    private static String reasonOf(Exception e) {
        return e.getMessage() != null ? e.getMessage() : e.getClass().getSimpleName();
    }

    private static int countNonNull(List<?> list) {
        return list == null ? 0 : (int) list.stream().filter(r -> r != null).count();
    }

    /**
     * Sleeps for the given number of milliseconds, swallowing {@code InterruptedException}.
     * Used to add a small pause between batch chunks so we do not burst Open-Meteo with many
     * back-to-back requests within a single decorated method call.
     *
     * @param millis how long to sleep
     */
    static void sleepQuietly(long millis) {
        try {
            Thread.sleep(millis);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
    }
}
