package com.gregochr.goldenhour.client;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.model.KpReading;
import com.gregochr.goldenhour.util.RestClientMocks;
import com.gregochr.goldenhour.util.Rewind;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.doAnswer;

/**
 * A reader's NOAA reads on {@link NoaaSwpcClient} never wait, and all callers of a feed share one
 * request; the poller's synchronous fetches still answer with what NOAA said.
 */
@ExtendWith(MockitoExtension.class)
class NoaaSwpcClientAsyncRefreshTest {

    private static final String KP_JSON_A = """
            [["time_tag","Kp","Kp_fraction","Kp_int"],
             ["2026-07-17 06:00:00","3.33","3.333","3"]]
            """;
    private static final String KP_JSON_B = """
            [["time_tag","Kp","Kp_fraction","Kp_int"],
             ["2026-07-17 09:00:00","5.67","5.667","6"]]
            """;

    @Mock
    private RestClient restClient;

    private MutableClock clock;
    private NoaaSwpcClient client;
    private RestClient.ResponseSpec responseSpec;
    private final CountDownLatch entered = new CountDownLatch(1);
    private final AtomicInteger httpCalls = new AtomicInteger();
    private final AtomicReference<Supplier<String>> behaviour = new AtomicReference<>(() -> KP_JSON_A);

    @BeforeEach
    void setUp() {
        clock = new MutableClock(Instant.parse("2026-07-17T12:00:00Z"));
        client = new NoaaSwpcClient(restClient, new AuroraProperties(), new ObjectMapper(), clock);
        // Plumb the fluent chain once, then re-stub its terminal body() per test.
        RestClientMocks.stubGet(restClient, String.class, KP_JSON_A);
        responseSpec = restClient.get().uri("x").retrieve();
        // Touch the placeholder stub once so strict stubbing counts it as used, then route every
        // call through one answer whose behaviour tests swap (re-stubbing a mock a background
        // thread is calling would race).
        responseSpec.body(String.class);
        doAnswer(inv -> {
            httpCalls.incrementAndGet();
            return behaviour.get().get();
        }).when(responseSpec).body(String.class);
    }

    private void answerWith(Supplier<String> body) {
        behaviour.set(body);
    }

    @Test
    @DisplayName("a cold read answers none while its request is still out, and serves the value once it lands")
    void coldReadDoesNotWait() throws Exception {
        CountDownLatch release = holdThenAnswer(KP_JSON_A);

        assertThat(client.getOrRefreshAsyncKp()).isEmpty();

        release.countDown();
        assertThat(client.fetchKp()).extracting(KpReading::kp).containsExactly(3.33);
        assertThat(client.getOrRefreshAsyncKp()).extracting(KpReading::kp).containsExactly(3.33);
        assertThat(httpCalls).hasValue(1);
    }

    @Test
    @DisplayName("readers and the poller arriving while a request is out all share it")
    void manyCallersShareOneRequest() throws Exception {
        CountDownLatch release = holdThenAnswer(KP_JSON_A);
        client.getOrRefreshAsyncKp();
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();

        List<Thread> pollers = new ArrayList<>();
        List<List<KpReading>> polled = new CopyOnWriteArrayList<>();
        for (int i = 0; i < 10; i++) {
            assertThat(client.getOrRefreshAsyncKp()).isEmpty();
            pollers.add(Thread.startVirtualThread(() -> polled.add(client.fetchKp())));
        }
        // Every poller is parked on the request that is out before it is allowed to answer.
        await().atMost(5, TimeUnit.SECONDS).until(() -> pollers.stream()
                .allMatch(poller -> poller.getState() == Thread.State.WAITING));
        release.countDown();
        for (Thread poller : pollers) {
            assertThat(poller.join(Duration.ofSeconds(5))).isTrue();
        }

        assertThat(httpCalls).hasValue(1);
        assertThat(polled).hasSize(10).allSatisfy(
                readings -> assertThat(readings).extracting(KpReading::kp).containsExactly(3.33));
    }

    @Test
    @DisplayName("a stale read is served the kept value at once while one refresh is out")
    void staleReadServesTheKeptValue() throws Exception {
        List<KpReading> kept = client.fetchKp();
        clock.advanceMinutes(16);
        CountDownLatch release = holdThenAnswer(KP_JSON_B);

        assertThat(client.getOrRefreshAsyncKp()).isSameAs(kept);
        assertThat(client.getOrRefreshAsyncKp()).isSameAs(kept);

        release.countDown();
        assertThat(client.fetchKp()).extracting(KpReading::kp).containsExactly(5.67);
        assertThat(httpCalls).hasValue(2);
    }

    @Test
    @DisplayName("a poller that finds a reader's request failing does not ask a second time")
    void joinedFailureIsNotAskedAgain() throws Exception {
        CountDownLatch release = holdThenFail();
        client.getOrRefreshAsyncKp();
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        AtomicReference<List<KpReading>> polled = new AtomicReference<>();
        Thread poller = Thread.startVirtualThread(() -> polled.set(client.fetchKp()));
        await().atMost(5, TimeUnit.SECONDS).until(() -> poller.getState() == Thread.State.WAITING);

        release.countDown();

        assertThat(poller.join(Duration.ofSeconds(5))).isTrue();
        assertThat(polled.get()).isEmpty();
        assertThat(httpCalls).hasValue(1);
    }

    @Test
    @DisplayName("a poller that shared a refresh which never asked NOAA then asks for itself")
    void pollerAsksWhenTheSharedRefreshDidNot() throws Exception {
        List<Runnable> waiting = new ArrayList<>();
        NoaaSwpcClient held = new NoaaSwpcClient(restClient, new AuroraProperties(), new ObjectMapper(), clock,
                waiting::add);
        held.getOrRefreshAsyncKp();
        AtomicReference<List<KpReading>> polled = new AtomicReference<>();
        Thread poller = Thread.startVirtualThread(() -> polled.set(held.fetchKp()));
        await().atMost(5, TimeUnit.SECONDS).until(() -> poller.getState() == Thread.State.WAITING);

        // A rewound request never asks: the refresh finishes without a request of its own.
        Rewind.set(clock.instant());
        try {
            waiting.get(0).run();
        } finally {
            Rewind.clear();
        }

        assertThat(poller.join(Duration.ofSeconds(5))).isTrue();
        assertThat(polled.get()).extracting(KpReading::kp).containsExactly(3.33);
        assertThat(httpCalls).hasValue(1);
    }

    @Test
    @DisplayName("fetchKp stays synchronous: a stale cache is refreshed on the calling thread")
    void fetchKpStillSynchronous() {
        client.fetchKp();
        clock.advanceMinutes(16);
        AtomicReference<Thread> fetchedOn = new AtomicReference<>();
        answerWith(() -> {
            fetchedOn.set(Thread.currentThread());
            return KP_JSON_B;
        });

        List<KpReading> fresh = client.fetchKp();

        assertThat(fetchedOn.get()).isSameAs(Thread.currentThread());
        assertThat(fresh.get(0).kp()).isEqualTo(5.67);
    }

    @Test
    @DisplayName("fetchAll still fetches on the calling thread")
    void fetchAllStillSynchronous() {
        AtomicReference<Thread> fetchedOn = new AtomicReference<>();
        answerWith(() -> {
            fetchedOn.compareAndSet(null, Thread.currentThread());
            return KP_JSON_A;
        });

        client.fetchAll();

        assertThat(fetchedOn.get()).isSameAs(Thread.currentThread());
    }

    /** Makes every request signal {@link #entered} and then wait for the returned latch. */
    private CountDownLatch holdThenAnswer(String body) {
        CountDownLatch release = new CountDownLatch(1);
        answerWith(() -> {
            hold(release);
            return body;
        });
        return release;
    }

    private CountDownLatch holdThenFail() {
        CountDownLatch release = new CountDownLatch(1);
        answerWith(() -> {
            hold(release);
            throw new RestClientException("NOAA down");
        });
        return release;
    }

    private void hold(CountDownLatch release) {
        entered.countDown();
        try {
            assertThat(release.await(5, TimeUnit.SECONDS)).isTrue();
        } catch (InterruptedException e) {
            throw new IllegalStateException(e);
        }
    }

    /** A Clock whose instant the test advances by hand. */
    private static final class MutableClock extends Clock {
        private volatile Instant now;

        private MutableClock(Instant now) {
            this.now = now;
        }

        void advanceMinutes(long minutes) {
            now = now.plus(Duration.ofMinutes(minutes));
        }

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now;
        }
    }
}
