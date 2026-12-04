package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.entity.ServiceName;
import com.gregochr.goldenhour.model.PrefetchCall;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.web.client.HttpServerErrorException;
import org.springframework.web.client.ResourceAccessException;

import java.net.SocketTimeoutException;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Unit tests for {@link OpenMeteoChunkRunner}, driven directly with a scripted fetch function so the
 * runner's retry, pacing, cool-off, recording and logging rules are pinned for both batch specs.
 */
class OpenMeteoChunkRunnerTest {

    private static final long INTER_CHUNK_MS = 7;
    private static final long RATE_LIMIT_MS = 61_000;
    private static final long CHUNK_RETRY_MS = 2;
    private static final long TIMEOUT_RETRY_MS = 30;

    private final List<Long> sleeps = new ArrayList<>();
    private final List<PrefetchCall> calls = new ArrayList<>();
    private final List<double[]> fetched = new ArrayList<>();
    private final OpenMeteoCoolOff coolOff = new OpenMeteoCoolOff(() -> 0L);
    private final OpenMeteoChunkRunner runner = new OpenMeteoChunkRunner(coolOff,
            () -> new OpenMeteoChunkRunner.Pacing(INTER_CHUNK_MS, RATE_LIMIT_MS, CHUNK_RETRY_MS,
                    TIMEOUT_RETRY_MS, sleeps::add));

    private final OpenMeteoChunkRunner.Spec<String> briefing = spec(ServiceName.OPEN_METEO_FORECAST,
            "forecast", "briefing batch", "chunk", "Chunk");
    private final OpenMeteoChunkRunner.Spec<String> airQuality = spec(ServiceName.OPEN_METEO_AIR_QUALITY,
            "air-quality", "air quality batch", "air quality chunk", "Air quality chunk");

    private Function<List<double[]>, List<String>> behaviour = chunk -> responses(chunk.size());
    private Logger clientLogger;
    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void captureLogs() {
        clientLogger = (Logger) LoggerFactory.getLogger(OpenMeteoClient.class);
        appender = new ListAppender<>();
        appender.start();
        clientLogger.addAppender(appender);
        clientLogger.setLevel(Level.INFO);
    }

    @AfterEach
    void releaseLogs() {
        clientLogger.detachAppender(appender);
        clientLogger.setLevel(null);
    }

    private OpenMeteoChunkRunner.Spec<String> spec(ServiceName service, String kind, String batch,
            String noun, String exhausted) {
        return new OpenMeteoChunkRunner.Spec<>(service, kind, batch, noun, exhausted, chunk -> {
            fetched.addAll(chunk);
            return behaviour.apply(chunk);
        });
    }

    private static List<String> responses(int size) {
        return IntStream.range(0, size).mapToObj(i -> "r" + i).toList();
    }

    private static List<double[]> coords(int count) {
        return IntStream.range(0, count).mapToObj(i -> new double[] {i, i}).toList();
    }

    private List<String> logged(Level level) {
        return appender.list.stream().filter(e -> e.getLevel() == level)
                .map(ILoggingEvent::getFormattedMessage).toList();
    }

    private static ResourceAccessException timeout() {
        return new ResourceAccessException("timed out", new SocketTimeoutException("read timed out"));
    }

    private static HttpServerErrorException serverError() {
        return new HttpServerErrorException(HttpStatus.BAD_GATEWAY);
    }

    @Test
    @DisplayName("an empty batch returns an empty list and fetches nothing")
    void emptyBatch() {
        assertThat(runner.run(briefing, List.of(), calls::add)).isEmpty();

        assertThat(fetched).isEmpty();
        assertThat(calls).isEmpty();
        assertThat(sleeps).isEmpty();
    }

    @Test
    @DisplayName("a single chunk returns the parser's list as is, without null pre-fill")
    void singleChunkPassthrough() {
        List<String> parsed = new ArrayList<>(List.of("a", "b"));
        parsed.add(null);
        behaviour = chunk -> parsed;

        List<String> result = runner.run(briefing, coords(3), calls::add);

        assertThat(result).isSameAs(parsed);
        assertThat(calls).hasSize(1);
        PrefetchCall call = calls.get(0);
        assertThat(call.service()).isEqualTo(ServiceName.OPEN_METEO_FORECAST);
        assertThat(call.label()).isEqualTo("batch-prefetch forecast chunk 1/1");
        assertThat(call.coordsRequested()).isEqualTo(3);
        assertThat(call.coordsReturned()).isEqualTo(2);
        assertThat(call.statusCode()).isEqualTo(200);
        assertThat(call.succeeded()).isTrue();
        assertThat(call.error()).isNull();
        assertThat(call.attempts()).isEqualTo(1);
        assertThat(sleeps).isEmpty();
    }

    @Test
    @DisplayName("a single chunk counts a null parser result as zero returned")
    void singleChunkNullResult() {
        behaviour = chunk -> null;

        assertThat(runner.run(airQuality, coords(2), calls::add)).isNull();

        assertThat(calls.get(0).coordsReturned()).isZero();
        assertThat(calls.get(0).label()).isEqualTo("batch-prefetch air-quality chunk 1/1");
        assertThat(calls.get(0).service()).isEqualTo(ServiceName.OPEN_METEO_AIR_QUALITY);
    }

    @Test
    @DisplayName("a failed single chunk records the failure, then rethrows it")
    void singleChunkFailureRethrown() {
        IllegalStateException failure = new IllegalStateException("bad payload");
        behaviour = chunk -> {
            throw failure;
        };

        assertThatThrownBy(() -> runner.run(briefing, coords(2), calls::add)).isSameAs(failure);

        PrefetchCall call = calls.get(0);
        assertThat(call.succeeded()).isFalse();
        assertThat(call.error()).isEqualTo("bad payload");
        assertThat(call.coordsReturned()).isZero();
        assertThat(call.attempts()).isEqualTo(1);
        assertThat(call.statusCode()).isNull();
    }

    @Test
    @DisplayName("a failure with no message is reported by its class name")
    void failureWithoutMessageUsesClassName() {
        behaviour = chunk -> {
            throw new IllegalStateException();
        };

        assertThatThrownBy(() -> runner.run(briefing, coords(2), calls::add))
                .isInstanceOf(IllegalStateException.class);

        assertThat(calls.get(0).error()).isEqualTo("IllegalStateException");
    }

    @Test
    @DisplayName("a 429 on a single chunk is not retried and records status 429")
    void singleChunk429() {
        behaviour = chunk -> {
            throw new RuntimeException("HTTP 429 too many requests");
        };

        assertThatThrownBy(() -> runner.run(briefing, coords(2), calls::add))
                .hasMessageContaining("429");

        assertThat(fetched).hasSize(2);
        assertThat(calls.get(0).statusCode()).isEqualTo(429);
        assertThat(sleeps).isEmpty();
    }

    @Test
    @DisplayName("multiple chunks are copied into place, paced and summarised per spec")
    void multipleChunksSucceed() {
        List<String> result = runner.run(briefing, coords(45), calls::add);

        assertThat(result).hasSize(45).doesNotContainNull();
        assertThat(result.get(20)).isEqualTo("r0");
        assertThat(sleeps).containsExactly(INTER_CHUNK_MS, INTER_CHUNK_MS);
        assertThat(calls).extracting(PrefetchCall::label).containsExactly(
                "batch-prefetch forecast chunk 1/3", "batch-prefetch forecast chunk 2/3",
                "batch-prefetch forecast chunk 3/3");
        assertThat(calls).extracting(PrefetchCall::coordsRequested).containsExactly(20, 20, 5);
        assertThat(logged(Level.INFO)).containsExactly(
                "Open-Meteo briefing batch: 3/3 chunks succeeded (0 retries used), 45/45 responses populated");
    }

    @Test
    @DisplayName("the air quality spec names its summary, labels and service its own way")
    void airQualitySummary() {
        runner.run(airQuality, coords(25), calls::add);

        assertThat(logged(Level.INFO)).containsExactly(
                "Open-Meteo air quality batch: 2/2 chunks succeeded (0 retries used), 25/25 responses populated");
        assertThat(calls).extracting(PrefetchCall::service)
                .containsOnly(ServiceName.OPEN_METEO_AIR_QUALITY);
        assertThat(calls.get(1).label()).isEqualTo("batch-prefetch air-quality chunk 2/2");
    }

    @Test
    @DisplayName("a failed chunk leaves nulls, logs a WARN per spec and the batch carries on")
    void failedChunkLeavesNulls() {
        int[] call = {0};
        behaviour = chunk -> {
            if (call[0]++ == 1) {
                throw new IllegalStateException("boom");
            }
            return responses(chunk.size());
        };

        List<String> result = runner.run(airQuality, coords(45), calls::add);

        assertThat(result.subList(0, 20)).doesNotContainNull();
        assertThat(result.subList(20, 40)).containsOnlyNulls();
        assertThat(result.subList(40, 45)).doesNotContainNull();
        assertThat(logged(Level.WARN)).containsExactly(
                "Open-Meteo air quality batch chunk 2/3 failed (20 coords): boom");
        assertThat(logged(Level.INFO)).containsExactly(
                "Open-Meteo air quality batch: 2/3 chunks succeeded (0 retries used), 25/45 responses populated");
        assertThat(calls.get(1).succeeded()).isFalse();
        assertThat(calls.get(1).error()).isEqualTo("boom");
    }

    @Test
    @DisplayName("an over-long response throws mid-copy and becomes a failed chunk")
    void overLongResponseFailsTheChunk() {
        behaviour = chunk -> responses(chunk.size() + 1);

        List<String> result = runner.run(briefing, coords(25), calls::add);

        // Chunk 1 (20 coords) copies 21 entries into positions 0-20, so chunk 2's slot 20 is overwritten
        // and the second chunk (5 coords, 6 responses) runs off the end of the list on its sixth copy.
        assertThat(result).hasSize(25);
        assertThat(calls).extracting(PrefetchCall::succeeded).containsExactly(true, false);
        assertThat(calls.get(1).error()).contains("25");
        assertThat(logged(Level.WARN)).hasSize(1)
                .allMatch(m -> m.startsWith("Open-Meteo briefing batch chunk 2/2 failed (5 coords): "));
        assertThat(logged(Level.INFO)).singleElement().asString()
                .startsWith("Open-Meteo briefing batch: 1/2 chunks succeeded (0 retries used), ");
    }

    @Test
    @DisplayName("after a 429 the next pause is the rate-limit backoff, then the normal pause resumes")
    void rateLimitBackoffThenNormalPause() {
        int[] call = {0};
        behaviour = chunk -> {
            if (call[0]++ == 0) {
                throw new RuntimeException("HTTP 429");
            }
            return responses(chunk.size());
        };

        runner.run(briefing, coords(45), calls::add);

        assertThat(sleeps).containsExactly(RATE_LIMIT_MS, INTER_CHUNK_MS);
        assertThat(logged(Level.WARN)).contains(
                "Rate limit detected — applying 61s backoff before next chunk");
        assertThat(calls.get(0).statusCode()).isEqualTo(429);
    }

    @Test
    @DisplayName("a non-429 failure after a 429 leaves the rate-limit pause in force")
    void nonRateLimitFailureKeepsFlag() {
        int[] call = {0};
        behaviour = chunk -> {
            int n = call[0]++;
            if (n == 0) {
                throw new RuntimeException("HTTP 429");
            }
            if (n == 1) {
                throw new IllegalStateException("bad");
            }
            return responses(chunk.size());
        };

        runner.run(briefing, coords(45), calls::add);

        assertThat(sleeps).containsExactly(RATE_LIMIT_MS, RATE_LIMIT_MS);
    }

    @Test
    @DisplayName("a transient failure is retried with the chunk backoff and logged per spec")
    void transientRetry() {
        int[] call = {0};
        behaviour = chunk -> {
            if (call[0]++ == 0) {
                throw serverError();
            }
            return responses(chunk.size());
        };

        assertThat(runner.run(briefing, coords(3), calls::add)).hasSize(3);

        assertThat(sleeps).containsExactly(CHUNK_RETRY_MS);
        assertThat(calls.get(0).attempts()).isEqualTo(2);
        assertThat(calls.get(0).succeeded()).isTrue();
        assertThat(logged(Level.WARN)).containsExactly(
                "Open-Meteo chunk 1/1 attempt 1 failed (502 BAD_GATEWAY) — retrying in 2ms");
        assertThat(logged(Level.INFO)).containsExactly("Open-Meteo chunk 1/1 succeeded on retry attempt 2");
    }

    @Test
    @DisplayName("the air quality retry lines use the air quality noun")
    void airQualityRetryLogs() {
        int[] call = {0};
        behaviour = chunk -> {
            if (call[0]++ == 0) {
                throw serverError();
            }
            return responses(chunk.size());
        };

        runner.run(airQuality, coords(3), calls::add);

        assertThat(logged(Level.WARN)).containsExactly(
                "Open-Meteo air quality chunk 1/1 attempt 1 failed (502 BAD_GATEWAY) — retrying in 2ms");
        assertThat(logged(Level.INFO)).containsExactly(
                "Open-Meteo air quality chunk 1/1 succeeded on retry attempt 2");
    }

    @Test
    @DisplayName("a timeout waits the timeout base, doubling per attempt")
    void timeoutBackoff() {
        int[] call = {0};
        behaviour = chunk -> {
            if (call[0]++ < 2) {
                throw timeout();
            }
            return responses(chunk.size());
        };

        runner.run(briefing, coords(3), calls::add);

        assertThat(sleeps).containsExactly(TIMEOUT_RETRY_MS, TIMEOUT_RETRY_MS * 2);
        assertThat(calls.get(0).attempts()).isEqualTo(3);
        assertThat(coolOff.coolOffInForce()).isFalse();
    }

    @Test
    @DisplayName("exhausting every attempt throws the spec's message with the last failure as cause")
    void exhaustedMessagePerSpec() {
        behaviour = chunk -> {
            throw serverError();
        };

        assertThatThrownBy(() -> runner.run(briefing, coords(3), calls::add))
                .isInstanceOf(RuntimeException.class)
                .hasMessage("Chunk 1/1 failed after 3 attempts")
                .hasCauseInstanceOf(HttpServerErrorException.class);
        assertThatThrownBy(() -> runner.run(airQuality, coords(3), calls::add))
                .hasMessage("Air quality chunk 1/1 failed after 3 attempts");

        assertThat(fetched).hasSize(18);
        assertThat(sleeps).containsExactly(CHUNK_RETRY_MS, CHUNK_RETRY_MS * 2,
                CHUNK_RETRY_MS, CHUNK_RETRY_MS * 2);
        assertThat(calls).extracting(PrefetchCall::attempts).containsExactly(3, 3);
        assertThat(calls.get(0).error()).isEqualTo("Chunk 1/1 failed after 3 attempts");
        assertThat(calls.get(1).error()).isEqualTo("Air quality chunk 1/1 failed after 3 attempts");
        assertThat(coolOff.coolOffInForce()).isFalse();
    }

    @Test
    @DisplayName("a chunk that exhausts its attempts on timeouts starts a cool-off and stops the batch")
    void exhaustedTimeoutStopsBatch() {
        behaviour = chunk -> {
            throw timeout();
        };

        List<String> result = runner.run(briefing, coords(45), calls::add);

        assertThat(coolOff.coolOffInForce()).isTrue();
        assertThat(result).hasSize(45).containsOnlyNulls();
        assertThat(calls).hasSize(1);
        assertThat(logged(Level.WARN)).anyMatch(m -> m.startsWith("Open-Meteo briefing batch stopping early: "));
        assertThat(logged(Level.WARN)).noneMatch(m -> m.startsWith("Rate limit detected"));
        assertThat(logged(Level.INFO)).containsExactly(
                "Open-Meteo briefing batch: 0/3 chunks succeeded (0 retries used), 0/45 responses populated");
    }

    @Test
    @DisplayName("a cool-off refusal is rethrown without a retry")
    void coolOffRefusalNotRetried() {
        behaviour = chunk -> {
            throw new OpenMeteoCoolOffException("timeouts", java.time.Instant.EPOCH);
        };

        assertThatThrownBy(() -> runner.run(briefing, coords(3), calls::add))
                .isInstanceOf(OpenMeteoCoolOffException.class);

        assertThat(fetched).hasSize(3);
        assertThat(sleeps).isEmpty();
    }

    @Test
    @DisplayName("a cool-off that starts between attempts stops the retries")
    void coolOffStartedMeanwhileStopsRetrying() {
        behaviour = chunk -> {
            coolOff.startCoolOff(OpenMeteoClient.CoolOffReason.TIMEOUTS, 600_000);
            throw serverError();
        };

        assertThatThrownBy(() -> runner.run(briefing, coords(3), calls::add))
                .isInstanceOf(HttpServerErrorException.class);

        assertThat(fetched).hasSize(3);
        assertThat(sleeps).isEmpty();
        assertThat(calls.get(0).attempts()).isEqualTo(1);
    }

    @Test
    @DisplayName("a sink that throws changes neither the result nor the exception")
    void faultySinkIsHarmless() {
        List<String> result = runner.run(briefing, coords(3), call -> {
            throw new IllegalArgumentException("sink down");
        });

        assertThat(result).hasSize(3);
        assertThat(logged(Level.WARN)).containsExactly(
                "Open-Meteo pre-fetch call could not be recorded: sink down");
    }

    @Test
    @DisplayName("sleepQuietly sleeps, and keeps the interrupt flag when interrupted")
    void sleepQuietlyKeepsInterrupt() {
        OpenMeteoChunkRunner.sleepQuietly(1);
        assertThat(Thread.currentThread().isInterrupted()).isFalse();

        Thread.currentThread().interrupt();
        OpenMeteoChunkRunner.sleepQuietly(1000);

        assertThat(Thread.interrupted()).isTrue();
    }
}
