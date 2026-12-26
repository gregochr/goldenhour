package com.gregochr.goldenhour.service;

import com.github.benmanes.caffeine.cache.Ticker;
import com.gregochr.goldenhour.service.AuthAttemptLimiter.Window;
import com.gregochr.goldenhour.util.EmailIdentifier;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashMap;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

/**
 * Counts failed password sign-ins, taking each attempt's place before its password is checked, so the
 * limit holds exactly when attempts arrive together.
 *
 * <p>An attempt for an account is counted under the account's id; an attempt that resolves to no account
 * is counted under the name as the lookup reads it ({@link #nameKey}). The two are held apart: what is
 * remembered for names is bounded to {@value #MAX_NAMES} entries (the oldest window goes first) and
 * never displaces an account's count, which is bounded by the number of accounts.
 *
 * <p>A window is fixed: it starts at the first failure and lasts {@link Window#QUARTER_HOUR}. Counts
 * live in memory, so a restart forgets them. Every method holds this object's monitor for map work
 * only, never while a password is compared.
 */
@Component
public class SignInFailureCounter {

    /** No more than this many names with no account are remembered. */
    static final int MAX_NAMES = 100_000;

    private final Ticker ticker;
    private final Tally<Long> accounts = new Tally<>(Integer.MAX_VALUE);
    private final Tally<String> names;

    /**
     * Creates the counter on the system clock.
     */
    @Autowired
    public SignInFailureCounter() {
        this(Ticker.systemTicker(), MAX_NAMES);
    }

    /**
     * Creates the counter on a supplied time source and name bound (tests).
     *
     * @param ticker   the time source the windows run against
     * @param maxNames how many names with no account are remembered
     */
    SignInFailureCounter(Ticker ticker, int maxNames) {
        this.ticker = ticker;
        this.names = new Tally<>(maxNames);
    }

    /**
     * Takes a place for one attempt against an account.
     *
     * @param accountId the account's primary key
     * @param limit     the failures and attempts in progress a window admits
     * @return the place, or empty when the limit is reached
     */
    public Optional<Place> takeForAccount(long accountId, int limit) {
        return take(accounts, accountId, limit);
    }

    /**
     * Takes a place for one attempt against a name that resolves to no account.
     *
     * @param nameKey the name's key, from {@link #nameKey}
     * @param limit   the failures and attempts in progress a window admits
     * @return the place, or empty when the limit is reached
     */
    public Optional<Place> takeForName(String nameKey, int limit) {
        return take(names, nameKey, limit);
    }

    /**
     * Returns the fixed-length key of a name, read the way the sign-in lookup reads it: a username is
     * matched exactly; an address (containing {@code @}) is trimmed and, when pure ASCII, matched
     * regardless of case.
     *
     * @param identifier the identifier as typed; may be null
     * @return a SHA-256 of the lookup form, so a key's size does not depend on the name's
     */
    public static String nameKey(String identifier) {
        String form = identifier == null ? "" : identifier;
        if (form.contains("@")) {
            String trimmed = form.trim();
            form = EmailIdentifier.isAscii(trimmed) ? EmailIdentifier.normalise(trimmed) : trimmed;
        }
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(form.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is required of every Java platform", e);
        }
    }

    /**
     * Forgets every count (tests).
     */
    public synchronized void clear() {
        accounts.clear();
        names.clear();
    }

    private synchronized <K> Optional<Place> take(Tally<K> tally, K key, int limit) {
        tally.dropExpired(ticker.read());
        Failures failures = tally.failed.get(key);
        int counted = failures == null ? 0 : failures.count;
        if (counted + tally.held.getOrDefault(key, 0) >= limit) {
            return Optional.empty();
        }
        tally.held.merge(key, 1, Integer::sum);
        return Optional.of(new Place(() -> settle(tally, key, true), () -> settle(tally, key, false)));
    }

    private synchronized <K> void settle(Tally<K> tally, K key, boolean failed) {
        tally.held.computeIfPresent(key, (k, count) -> count == 1 ? null : count - 1);
        if (failed) {
            long now = ticker.read();
            tally.dropExpired(now);
            tally.count(key, now);
        }
    }

    /** One attempt's place, settled once: counted as a failure or handed back. */
    public static final class Place {

        private final Runnable onFailed;
        private final Runnable onHandBack;
        private boolean settled;

        private Place(Runnable onFailed, Runnable onHandBack) {
            this.onFailed = onFailed;
            this.onHandBack = onHandBack;
        }

        /** Counts this attempt as a failed sign-in. Does nothing if already settled. */
        public void failed() {
            settleWith(onFailed);
        }

        /** Gives the place back with nothing counted. Does nothing if already settled. */
        public void handBack() {
            settleWith(onHandBack);
        }

        private void settleWith(Runnable action) {
            if (!settled) {
                settled = true;
                action.run();
            }
        }
    }

    /** The failures of one key's window. */
    private static final class Failures {

        private final long startedAt;
        private int count;

        private Failures(long startedAt) {
            this.startedAt = startedAt;
        }
    }

    /**
     * The counts of one kind of key. {@code failed} is in insertion order, which is window-start order
     * because an entry is only ever inserted at the current time, so expired windows are at the head.
     */
    private static final class Tally<K> {

        private final int capacity;
        private final Map<K, Integer> held = new HashMap<>();
        private final LinkedHashMap<K, Failures> failed = new LinkedHashMap<>();

        private Tally(int capacity) {
            this.capacity = capacity;
        }

        private void dropExpired(long now) {
            long length = Window.QUARTER_HOUR.length().toNanos();
            Iterator<Failures> oldest = failed.values().iterator();
            while (oldest.hasNext() && now - oldest.next().startedAt >= length) {
                oldest.remove();
            }
        }

        private void count(K key, long now) {
            Failures failures = failed.get(key);
            if (failures == null) {
                if (failed.size() >= capacity) {
                    Iterator<K> oldest = failed.keySet().iterator();
                    oldest.next();
                    oldest.remove();
                }
                failures = new Failures(now);
                failed.put(key, failures);
            }
            failures.count++;
        }

        private void clear() {
            held.clear();
            failed.clear();
        }
    }
}
