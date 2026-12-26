package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.exception.InvalidCredentialsException;
import com.gregochr.goldenhour.model.AuthTokens;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.RefreshTokenRepository;
import com.gregochr.goldenhour.service.CredentialChangeWriter.Change;
import com.gregochr.goldenhour.service.CredentialChangeWriter.VersionExpectation;
import org.hibernate.resource.jdbc.spi.StatementInspector;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static com.gregochr.goldenhour.service.RenewalTestSupport.insertUser;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * Two requests on one refresh token at once, decided by the database. The first request is held before
 * each of its statements in turn (and before its commit) while the second runs: to completion where the
 * first holds no lock yet, else up to the lock it has to wait for. Then both free-run many times.
 */
@DataJpaTest(properties = {
    "spring.datasource.url=jdbc:h2:mem:renewal-race;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=20000",
    "spring.jpa.properties.hibernate.session_factory.statement_inspector="
            + "com.gregochr.goldenhour.service.RenewalRaceTest$Holding"})
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Import({TokenIssuer.class, RenewalAllowance.class, CredentialChangeWriter.class, RefreshFamilyRevoker.class,
        RenewalTestSupport.Config.class})
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class RenewalRaceTest {

    private static final int WAIT_SECONDS = 20;

    /** Holds the watched thread before its n-th statement, and reports when another reaches its lock. */
    public static final class Holding implements StatementInspector {
        private static volatile Thread held;
        private static volatile int holdAt;
        private static volatile int seen;
        private static volatile boolean heldLocks;
        private static volatile CountDownLatch paused;
        private static volatile CountDownLatch resume;
        private static volatile Thread second;
        private static volatile CountDownLatch secondAtLock;

        @Override
        public String inspect(String sql) {
            Thread current = Thread.currentThread();
            if (current == held) {
                if (seen == 0) {
                    pauseBeforeCommit();
                }
                point();
                if (sql.toLowerCase(java.util.Locale.ROOT).contains("for update")) {
                    heldLocks = true;
                }
            } else if (current == second && sql.toLowerCase(java.util.Locale.ROOT).contains("for update")) {
                secondAtLock.countDown();
            }
            return sql;
        }

        private static void pauseBeforeCommit() {
            if (TransactionSynchronizationManager.isSynchronizationActive()) {
                TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                    @Override
                    public void beforeCommit(boolean readOnly) {
                        if (Thread.currentThread() == held) {
                            point();
                        }
                    }
                });
            }
        }

        private static void point() {
            if (seen++ == holdAt) {
                paused.countDown();
                await(resume);
            }
        }

        static void await(CountDownLatch latch) {
            try {
                if (!latch.await(WAIT_SECONDS, TimeUnit.SECONDS)) {
                    throw new IllegalStateException("latch never opened");
                }
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException(ex);
            }
        }
    }

    /** What the second request does while the first is held. */
    enum Other {
        SAME_RENEWAL, SIGN_OUT, SIGN_OUT_WITHOUT_PRINCIPAL, PASSWORD_CHANGE, END_EVERY_SESSION
    }

    @Autowired
    private TokenIssuer issuer;
    @Autowired
    private RefreshFamilyRevoker revoker;
    @Autowired
    private CredentialChangeWriter writer;
    @Autowired
    private JwtService jwtService;
    @Autowired
    private AppUserRepository users;
    @Autowired
    private RefreshTokenRepository tokens;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private org.springframework.transaction.PlatformTransactionManager transactionManager;

    private AuthenticationService service;
    private ExecutorService first;
    private ExecutorService other;
    private long userId;

    @BeforeEach
    void setUp() {
        service = new AuthenticationService(users, tokens, jwtService, mock(PasswordEncoder.class),
                mock(AuthAttemptLimiter.class), issuer, revoker, writer);
        first = Executors.newSingleThreadExecutor();
        other = Executors.newSingleThreadExecutor();
        userId = insertUser(jdbc, "racer", true);
    }

    @AfterEach
    void tearDown() throws InterruptedException {
        Holding.held = null;
        Holding.second = null;
        first.shutdownNow();
        other.shutdownNow();
        first.awaitTermination(WAIT_SECONDS, TimeUnit.SECONDS);
        other.awaitTermination(WAIT_SECONDS, TimeUnit.SECONDS);
        jdbc.update("DELETE FROM refresh_token");
        jdbc.update("DELETE FROM app_user");
    }

    @Test
    @DisplayName("two renewals of one token, held at every statement of the first: both are answered, exactly "
            + "one usable refresh token is left and nothing is signed out")
    void twoRenewalsAtEveryPoint() throws Exception {
        int points = 0;
        for (int point = 0; ; point++) {
            String raw = login();
            Held result = race(raw, point, Other.SAME_RENEWAL);
            if (!result.reached()) {
                break;
            }
            points++;
            assertThat(result.first()).as("point %d, first", point).isNotNull();
            assertThat(result.second()).as("point %d, second", point).isNotNull();
            assertThat(active()).as("point %d", point).isEqualTo(1);
            assertThat(countReason("THEFT")).as("point %d", point).isZero();
            assertThat(oneIsUsable(result)).as("point %d", point).isTrue();
            jdbc.update("DELETE FROM refresh_token");
        }
        assertThat(points).isGreaterThanOrEqualTo(6);
    }

    @ParameterizedTest(name = "a renewal against {0}, held at every statement")
    @EnumSource(value = Other.class, names = {"SIGN_OUT", "PASSWORD_CHANGE", "END_EVERY_SESSION"})
    void aRenewalAgainstWhatEndsSessionsLeavesNothingAlive(Other action) throws Exception {
        for (int point = 0; ; point++) {
            String raw = login();
            Held result = race(raw, point, action);
            if (!result.reached()) {
                break;
            }
            assertThat(active()).as("point %d", point).isZero();
            jdbc.update("DELETE FROM refresh_token");
            jdbc.update("UPDATE app_user SET credentials_changed_at = NULL");
        }
    }

    @Test
    @DisplayName("a repeated renewal against a sign-out of the same used token, with no principal, held at every "
            + "statement: nothing is left renewable or live")
    void aRepeatedRenewalAgainstASignOutLeavesNothingAlive() throws Exception {
        for (int point = 0; ; point++) {
            String raw = login();
            service.refresh(raw);
            Held result = race(raw, point, Other.SIGN_OUT_WITHOUT_PRINCIPAL);
            if (!result.reached()) {
                break;
            }
            assertThat(active()).as("point %d", point).isZero();
            jdbc.update("DELETE FROM refresh_token");
        }
    }

    @Test
    @DisplayName("500 free-running pairs: both answered, one usable token, never an all-sessions sign-out")
    void freeRunningPairs() throws Exception {
        for (int round = 0; round < 500; round++) {
            String raw = login();
            CountDownLatch go = new CountDownLatch(1);
            Future<AuthTokens> one = first.submit(() -> {
                go.await();
                return service.refresh(raw);
            });
            Future<AuthTokens> two = other.submit(() -> {
                go.await();
                return service.refresh(raw);
            });
            go.countDown();
            AuthTokens a = one.get(WAIT_SECONDS, TimeUnit.SECONDS);
            AuthTokens b = two.get(WAIT_SECONDS, TimeUnit.SECONDS);

            assertThat(active()).as("round %d", round).isEqualTo(1);
            assertThat(countReason("THEFT")).as("round %d", round).isZero();
            assertThat(oneIsUsable(new Held(true, a, b))).as("round %d", round).isTrue();
            jdbc.update("DELETE FROM refresh_token");
        }
    }

    @Test
    @DisplayName("a crash before commit leaves the presented token exactly as renewable as before")
    void aRolledBackRenewalChangesNothing() {
        String raw = login();
        service.refresh(raw);
        var before = RenewalTestSupport.rows(jdbc);

        new org.springframework.transaction.support.TransactionTemplate(transactionManager)
                .executeWithoutResult(status -> {
                    issuer.rotate(jwtService.hashToken(raw));
                    status.setRollbackOnly();
                });

        assertThat(RenewalTestSupport.rows(jdbc)).isEqualTo(before);
        service.refresh(raw);
        assertThat(active()).isEqualTo(1);
    }

    private record Held(boolean reached, AuthTokens first, AuthTokens second) {
    }

    private Held race(String raw, int point, Other action) throws Exception {
        Holding.seen = 0;
        Holding.holdAt = point;
        Holding.heldLocks = false;
        Holding.paused = new CountDownLatch(1);
        Holding.resume = new CountDownLatch(1);
        Holding.secondAtLock = new CountDownLatch(1);
        Future<AuthTokens> one = first.submit(() -> {
            Holding.held = Thread.currentThread();
            try {
                return renewQuietly(raw);
            } finally {
                Holding.held = null;
                Holding.paused.countDown();
            }
        });
        Holding.await(Holding.paused);
        if (one.isDone()) {
            Holding.resume.countDown();
            one.get(WAIT_SECONDS, TimeUnit.SECONDS);
            return new Held(false, null, null);
        }
        Future<AuthTokens> two = other.submit(() -> {
            Holding.second = Thread.currentThread();
            return run(action, raw);
        });
        if (Holding.heldLocks) {
            // The second request has to wait for the first's row lock: release once it is there.
            while (Holding.secondAtLock.getCount() > 0 && !two.isDone()) {
                Holding.secondAtLock.await(1, TimeUnit.MILLISECONDS);
            }
        } else {
            two.get(WAIT_SECONDS, TimeUnit.SECONDS);
        }
        Holding.resume.countDown();
        AuthTokens a = one.get(WAIT_SECONDS, TimeUnit.SECONDS);
        AuthTokens b = two.get(WAIT_SECONDS, TimeUnit.SECONDS);
        Holding.second = null;
        return new Held(true, a, b);
    }

    private AuthTokens run(Other action, String raw) {
        switch (action) {
            case SAME_RENEWAL -> {
                return renewQuietly(raw);
            }
            case SIGN_OUT -> signOut(raw, "racer");
            case SIGN_OUT_WITHOUT_PRINCIPAL -> signOut(raw, null);
            case PASSWORD_CHANGE -> writer.apply(userId, "hash", Change.changePassword(),
                    VersionExpectation.trusted());
            default -> revoker.revokeAll(userId, "test");
        }
        return null;
    }

    private void signOut(String raw, String principal) {
        new org.springframework.transaction.support.TransactionTemplate(transactionManager)
                .executeWithoutResult(status -> service.logout(raw, principal));
    }

    private AuthTokens renewQuietly(String raw) {
        try {
            return service.refresh(raw);
        } catch (InvalidCredentialsException ex) {
            return null;
        }
    }

    /** Exactly one of the two answered pairs still has a live refresh row. */
    private boolean oneIsUsable(Held result) {
        List<String> live = new ArrayList<>();
        for (AuthTokens pair : List.of(result.first(), result.second())) {
            Integer count = jdbc.queryForObject("SELECT COUNT(*) FROM refresh_token WHERE token_hash = ? "
                    + "AND revoked = FALSE", Integer.class, jwtService.hashToken(pair.refreshToken()));
            if (count == 1) {
                live.add(pair.refreshToken());
            }
        }
        return live.size() == 1;
    }

    private String login() {
        return issuer.issue(userId, "hash").refreshToken();
    }

    private int active() {
        return jdbc.queryForObject("SELECT COUNT(*) FROM refresh_token WHERE revoked = FALSE", Integer.class);
    }

    private int countReason(String reason) {
        return jdbc.queryForObject("SELECT COUNT(*) FROM refresh_token WHERE revoked_reason = ?", Integer.class,
                reason);
    }
}
