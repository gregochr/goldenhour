package com.gregochr.goldenhour.client;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.service.MutableTestClock;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.RepeatedTest;
import org.junit.jupiter.api.RepetitionInfo;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.mock.http.client.MockClientHttpResponse;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/**
 * The one request a feed has out: how long it is waited for, who may share its answer, and what a
 * request that has been given up on may still do. The limit is timed by a ticker the test moves.
 */
@Timeout(20)
class NoaaSwpcFlightTest {

    private static final Instant START = Instant.parse("2025-08-01T12:00:00Z");
    private static final long LIMIT = NoaaFeed.LIMIT.toNanos();

    /** One request to NOAA: what it answers, if anything. */
    @FunctionalInterface
    private interface Answer {
        String reply() throws IOException, InterruptedException;
    }

    private final MutableTestClock clock = new MutableTestClock(START);
    private final AtomicLong ticker = new AtomicLong();
    private final AtomicInteger requests = new AtomicInteger();
    /** Answers the next requests, one each, then {@link #answer} the rest. */
    private final List<Answer> queued = new CopyOnWriteArrayList<>();
    private final AtomicReference<Answer> answer = new AtomicReference<>(() -> kp(3));

    private static String kp(int value) {
        return "[{\"time_tag\":\"2025-08-01T09:00:00\",\"Kp\":" + value + "}]";
    }

    private synchronized Answer next() {
        return queued.isEmpty() ? answer.get() : queued.remove(0);
    }

    private NoaaSwpcClient client(Executor refresher) {
        RestClient restClient = RestClient.builder().requestFactory((uri, method) -> new MockClientHttpRequest(
                method, uri) {
            @Override
            protected ClientHttpResponse executeInternal() throws IOException {
                requests.incrementAndGet();
                try {
                    return new MockClientHttpResponse(next().reply().getBytes(StandardCharsets.UTF_8),
                            HttpStatus.OK);
                } catch (InterruptedException e) {
                    throw new IOException("interrupted", e);
                }
            }
        }).build();
        return new NoaaSwpcClient(restClient, new AuroraProperties(), new ObjectMapper(), clock, refresher,
                ticker::get);
    }

    private NoaaSwpcClient client() {
        return client(Thread::startVirtualThread);
    }

    /** A request that signals {@code entered} and never ends unless {@code release} opens. */
    private static Answer held(CountDownLatch entered, CountDownLatch release, Answer then) {
        return () -> {
            entered.countDown();
            release.await();
            return then.reply();
        };
    }

    private static List<Double> values(List<KpReading> readings) {
        return readings.stream().map(KpReading::kp).toList();
    }

    private static Thread poller(NoaaSwpcClient client, AtomicReference<List<KpReading>> answered) {
        return Thread.startVirtualThread(() -> answered.set(client.fetchKp()));
    }

    private static void awaitParked(Thread thread) {
        await().atMost(5, TimeUnit.SECONDS).pollDelay(Duration.ZERO).pollInterval(Duration.ofMillis(2))
                .until(() -> thread.getState() == Thread.State.WAITING);
    }

    private static void awaitEnd(Thread thread) throws InterruptedException {
        assertThat(thread.join(Duration.ofSeconds(5))).isTrue();
    }

    @Test
    @DisplayName("a request that never ends is abandoned: the poller asks for itself and is answered")
    void neverEndingRequestThenThePoller() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        queued.add(held(entered, new CountDownLatch(1), () -> kp(9)));
        NoaaSwpcClient client = client();
        client.getOrRefreshAsyncKp();
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        ticker.set(LIMIT);

        assertThat(values(client.fetchKp())).containsExactly(3.0);
        assertThat(requests).hasValue(2);
    }

    @Test
    @DisplayName("the limit is 45 seconds: a reader starts a new request then, and no sooner")
    void requestIsAbandonedAtFortyFiveSeconds() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        queued.add(held(entered, release, () -> kp(9)));
        NoaaSwpcClient client = client();
        client.getOrRefreshAsyncKp();
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();

        ticker.set(Duration.ofSeconds(45).toNanos() - 1);
        client.getOrRefreshAsyncKp();
        assertThat(requests).hasValue(1);

        // Abandoned at the limit; readers then leave the feed alone for the back-off.
        ticker.set(Duration.ofSeconds(45).toNanos());
        client.getOrRefreshAsyncKp();
        clock.advance(Duration.ofMinutes(1));
        client.getOrRefreshAsyncKp();

        await().atMost(5, TimeUnit.SECONDS).pollDelay(Duration.ZERO).pollInterval(Duration.ofMillis(2))
                .untilAsserted(() -> assertThat(requests).hasValue(2));
        release.countDown();
    }

    @Test
    @DisplayName("a poller already waiting gives up when the limit runs out, then asks for itself")
    void waitingPollerGivesUpAtTheLimit() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        queued.add(held(entered, new CountDownLatch(1), () -> kp(9)));
        NoaaSwpcClient client = client();
        client.getOrRefreshAsyncKp();
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        // Thirty real milliseconds of the limit are left.
        ticker.set(LIMIT - TimeUnit.MILLISECONDS.toNanos(30));

        assertThat(values(client.fetchKp())).containsExactly(3.0);
        assertThat(requests).hasValue(2);
    }

    @Test
    @DisplayName("the poller's own request that never ends is interrupted and the poller let go")
    void pollersOwnRequestIsBounded() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch interrupted = new CountDownLatch(1);
        queued.add(() -> {
            entered.countDown();
            try {
                new CountDownLatch(1).await();
            } catch (InterruptedException e) {
                interrupted.countDown();
                throw e;
            }
            return kp(9);
        });
        NoaaSwpcClient client = client();
        AtomicReference<List<KpReading>> answered = new AtomicReference<>();
        Thread poller = poller(client, answered);
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        ticker.set(LIMIT);

        client.getOrRefreshAsyncKp();

        awaitEnd(poller);
        assertThat(answered.get()).isEmpty();
        assertThat(interrupted.await(5, TimeUnit.SECONDS)).isTrue();
    }

    @Test
    @DisplayName("a shared request that fails is not the poller's answer: it asks for itself")
    void sharedFailureIsAskedAgain() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        queued.add(held(entered, release, () -> "<html>"));
        NoaaSwpcClient client = client();
        client.getOrRefreshAsyncKp();
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        AtomicReference<List<KpReading>> answered = new AtomicReference<>();
        Thread poller = poller(client, answered);
        awaitParked(poller);

        release.countDown();

        awaitEnd(poller);
        assertThat(values(answered.get())).containsExactly(3.0);
        assertThat(requests).hasValue(2);
    }

    @Test
    @DisplayName("a refused refresh lets go of the request, and the poller still gets its answer")
    void refusedExecutor() {
        AtomicInteger offered = new AtomicInteger();
        NoaaSwpcClient client = client(task -> {
            offered.incrementAndGet();
            throw new RejectedExecutionException("full");
        });

        assertThat(client.getOrRefreshAsyncKp()).isEmpty();
        assertThat(client.getOrRefreshAsyncKp()).isEmpty();
        assertThat(offered).hasValue(2);
        assertThat(requests).hasValue(0);

        assertThat(values(client.fetchKp())).containsExactly(3.0);
        clock.advance(Duration.ofMinutes(16));
        assertThat(values(client.getOrRefreshAsyncKp())).containsExactly(3.0);
    }

    @ParameterizedTest(name = "late success: {0}")
    @ValueSource(booleans = {true, false})
    @DisplayName("a request given up on stores nothing and leaves the back-off alone when it does answer")
    void lateAnswerIsIgnored(boolean success) throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        CountDownLatch answeredLate = new CountDownLatch(1);
        AtomicReference<Thread> worker = new AtomicReference<>();
        queued.add(() -> {
            worker.set(Thread.currentThread());
            entered.countDown();
            // A read that does not notice the interrupt.
            while (release.getCount() > 0) {
                try {
                    release.await();
                } catch (InterruptedException e) {
                    continue;
                }
            }
            answeredLate.countDown();
            return success ? kp(9) : "<html>";
        });
        answer.set(() -> "<html>");
        NoaaSwpcClient client = client();
        client.getOrRefreshAsyncKp();
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        ticker.set(LIMIT);
        client.getOrRefreshAsyncKp();

        release.countDown();
        assertThat(answeredLate.await(5, TimeUnit.SECONDS)).isTrue();
        awaitEnd(worker.get());

        assertThat(client.getOrRefreshAsyncKp()).isEmpty();
        assertThat(requests).as("still left alone: a late success did not reset it").hasValue(1);
        clock.advance(Duration.ofMinutes(1));
        client.getOrRefreshAsyncKp();
        await().atMost(5, TimeUnit.SECONDS).untilAsserted(() -> assertThat(requests)
                .as("one failure counted, not two").hasValue(2));
    }

    @RepeatedTest(100)
    @DisplayName("many callers, with requests hanging and being abandoned, all come back and leave none behind")
    void manyCallersWithDrops(RepetitionInfo repetition) throws Exception {
        CountDownLatch never = new CountDownLatch(1);
        Random random = new Random(repetition.getCurrentRepetition());
        for (int i = 0; i < 6; i++) {
            queued.add(random.nextBoolean()
                    ? () -> {
                        never.await();
                        return kp(9);
                    }
                    : () -> "<html>");
        }
        NoaaSwpcClient client = client();
        List<Thread> callers = new ArrayList<>();
        for (int i = 0; i < 24; i++) {
            boolean decides = i % 2 == 0;
            callers.add(Thread.startVirtualThread(() -> {
                if (decides) {
                    client.fetchKp();
                } else {
                    client.getOrRefreshAsyncKp();
                }
            }));
        }
        // Every hung request is run past its limit until all the callers are home.
        await().atMost(10, TimeUnit.SECONDS).pollDelay(Duration.ZERO).pollInterval(Duration.ofMillis(2)).until(() -> {
            ticker.addAndGet(LIMIT);
            client.getOrRefreshAsyncKp();
            return callers.stream().noneMatch(Thread::isAlive);
        });
        queued.clear();
        clock.advance(Duration.ofHours(1));
        ticker.addAndGet(LIMIT);

        assertThat(values(client.fetchKp())).containsExactly(3.0);
        never.countDown();
    }
}
