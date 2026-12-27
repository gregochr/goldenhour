package com.gregochr.goldenhour.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;

import static org.assertj.core.api.Assertions.assertThat;

/** {@link SignInFailureCounter}: the places, the fixed window, the bound on names and the name key. */
class SignInFailureCounterTest {

    private static final long WINDOW = Duration.ofMinutes(15).toNanos();

    private final AtomicLong nanos = new AtomicLong();
    private final SignInFailureCounter counter = new SignInFailureCounter(nanos::get, 3);

    private void failName(String name, int times) {
        for (int i = 0; i < times; i++) {
            counter.takeForName(name, 10).orElseThrow().settle(true);
        }
    }

    private void failAccount(long id, int times) {
        for (int i = 0; i < times; i++) {
            counter.takeForAccount(id, 10).orElseThrow().settle(true);
        }
    }

    private int nameLeft(String name) {
        return SignInPlaces.left(() -> counter.takeForName(name, 10));
    }

    private int accountLeft(long id) {
        return SignInPlaces.left(() -> counter.takeForAccount(id, 10));
    }

    @Test
    @DisplayName("places in progress count against the limit until handed back")
    void placesInProgressCount() {
        List<SignInFailureCounter.Place> places = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            places.add(counter.takeForAccount(1L, 10).orElseThrow());
        }
        assertThat(counter.takeForAccount(1L, 10)).isEmpty();

        places.get(0).settle(false);

        assertThat(counter.takeForAccount(1L, 10)).isPresent();
        assertThat(counter.takeForAccount(1L, 10)).isEmpty();
    }

    @Test
    @DisplayName("a place is settled once: a second call of either kind changes nothing")
    void settledOnce() {
        SignInFailureCounter.Place counted = counter.takeForAccount(1L, 10).orElseThrow();
        SignInFailureCounter.Place returned = counter.takeForAccount(1L, 10).orElseThrow();
        counter.takeForAccount(1L, 10).orElseThrow();

        counted.settle(true);
        counted.settle(true);
        counted.settle(false);
        returned.settle(false);
        returned.settle(true);
        returned.settle(false);

        assertThat(accountLeft(1L)).isEqualTo(8);
    }

    @Test
    @DisplayName("a window runs from the first failure, not the first attempt, and ends at exactly its length")
    void windowFromTheFirstFailure() {
        SignInFailureCounter.Place early = counter.takeForAccount(1L, 10).orElseThrow();
        early.settle(false);
        nanos.set(100);
        failAccount(1L, 1);
        nanos.set(100 + WINDOW - 1);
        failAccount(1L, 9);
        assertThat(accountLeft(1L)).isZero();

        nanos.set(100 + WINDOW);

        assertThat(accountLeft(1L)).isEqualTo(10);
    }

    @Test
    @DisplayName("every window that has ended is dropped by the first call after it, not only the oldest")
    void everyEndedWindowIsDropped() {
        failAccount(1L, 10);
        failAccount(2L, 10);
        failAccount(3L, 10);
        nanos.set(WINDOW);

        assertThat(counter.takeForAccount(3L, 10)).isPresent();
    }

    @Test
    @DisplayName("nothing is left held once every place is settled, counted or given back")
    void nothingLeftHeld() {
        SignInFailureCounter.Place first = counter.takeForAccount(1L, 10).orElseThrow();
        SignInFailureCounter.Place second = counter.takeForAccount(1L, 10).orElseThrow();
        SignInFailureCounter.Place name = counter.takeForName("a", 10).orElseThrow();
        assertThat(counter.heldKeys()).isEqualTo(2);

        first.settle(true);
        second.settle(false);
        name.settle(true);

        assertThat(counter.heldKeys()).isZero();
    }

    @Test
    @DisplayName("threads taking and failing places together are admitted exactly the limit")
    void exactUnderContention() throws Exception {
        int threads = 8;
        try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
            for (int round = 0; round < 50; round++) {
                SignInFailureCounter shared = new SignInFailureCounter(nanos::get, 3);
                AtomicInteger admitted = new AtomicInteger();
                CyclicBarrier together = new CyclicBarrier(threads);
                List<Callable<Void>> work = Collections.nCopies(threads, () -> {
                    together.await(10, TimeUnit.SECONDS);
                    for (int i = 0; i < 200; i++) {
                        shared.takeForAccount(1L, 1_000).ifPresent(place -> {
                            admitted.incrementAndGet();
                            place.settle(true);
                        });
                    }
                    return null;
                });

                for (Future<Void> done : pool.invokeAll(work, 30, TimeUnit.SECONDS)) {
                    done.get();
                }

                assertThat(admitted.get()).as("round %d", round).isEqualTo(1_000);
            }
        }
    }

    @Test
    @DisplayName("an attempt in progress across the end of a window starts the next one when it fails")
    void failureAfterTheWindowStartsANewOne() {
        failAccount(1L, 9);
        SignInFailureCounter.Place slow = counter.takeForAccount(1L, 10).orElseThrow();
        nanos.set(WINDOW);

        slow.settle(true);

        assertThat(accountLeft(1L)).isEqualTo(9);
    }

    @Test
    @DisplayName("names are bounded: the oldest window makes room, and the newest is kept")
    void namesAreBounded() {
        for (String name : List.of("a", "b", "c", "d")) {
            failName(name, 10);
        }

        assertThat(nameLeft("a")).isEqualTo(10);
        assertThat(nameLeft("b")).isZero();
        assertThat(nameLeft("c")).isZero();
        assertThat(nameLeft("d")).isZero();
    }

    @Test
    @DisplayName("any number of names never moves an account's count")
    void namesNeverDisplaceAccounts() {
        failAccount(1L, 10);

        for (int i = 0; i < 1_000; i++) {
            failName("name" + i, 1);
        }

        assertThat(accountLeft(1L)).isZero();
    }

    @Test
    @DisplayName("the bound on names is not a bound on accounts")
    void accountsAreNotBounded() {
        for (long id = 1; id <= 10; id++) {
            failAccount(id, 10);
        }

        for (long id = 1; id <= 10; id++) {
            assertThat(accountLeft(id)).isZero();
        }
    }

    @Test
    @DisplayName("a name's count ends with its window, making room without evicting a live one")
    void expiredNamesMakeRoom() {
        failName("a", 10);
        nanos.set(10);
        failName("b", 10);
        failName("c", 10);
        nanos.set(WINDOW);
        failName("d", 10);

        assertThat(nameLeft("a")).isEqualTo(10);
        assertThat(nameLeft("b")).isZero();
        assertThat(nameLeft("c")).isZero();
        assertThat(nameLeft("d")).isZero();
    }

    @Test
    @DisplayName("accounts and names are separate counts")
    void separateCounts() {
        failName("1", 10);

        assertThat(accountLeft(1L)).isEqualTo(10);
    }

    @Test
    @DisplayName("clear forgets failures and places in progress")
    void clearForgets() {
        failAccount(1L, 9);
        counter.takeForAccount(1L, 10).orElseThrow();
        failName("a", 10);

        counter.clear();

        assertThat(accountLeft(1L)).isEqualTo(10);
        assertThat(nameLeft("a")).isEqualTo(10);
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', quoteCharacter = '"', value = {
        "ghost|ghost|true",
        "ghost|Ghost|false",
        "ghost|\" ghost \"|false",
        "a@b.com|\"  A@B.Com  \"|true",
        "a@b.com|a@c.com|false",
        "é@b.com|\" é@b.com \"|true",
        "é@b.com|É@b.com|false"})
    @DisplayName("names share a key exactly when the lookup would read them as one")
    void nameKeys(String first, String second, boolean same) {
        assertThat(SignInFailureCounter.nameKey(first).equals(SignInFailureCounter.nameKey(second)))
                .isEqualTo(same);
    }

    @Test
    @DisplayName("a key has one length whatever the name's, and a missing name is the empty one")
    void keyLength() {
        assertThat(SignInFailureCounter.nameKey("n".repeat(100_000))).hasSize(64);
        assertThat(SignInFailureCounter.nameKey(null)).isEqualTo(SignInFailureCounter.nameKey(""));
    }

    @Test
    @DisplayName("the public constructor works on the system clock")
    void systemClock() {
        SignInFailureCounter real = new SignInFailureCounter();

        real.takeForAccount(1L, 1).orElseThrow().settle(true);

        assertThat(real.takeForAccount(1L, 1)).isEmpty();
    }
}
