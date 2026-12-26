package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.exception.InvalidCredentialsException;
import com.gregochr.goldenhour.model.AuthTokens;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.repository.RefreshTokenRepository;
import com.gregochr.goldenhour.service.CredentialChangeWriter.Change;
import com.gregochr.goldenhour.service.CredentialChangeWriter.VersionExpectation;
import com.gregochr.goldenhour.service.RenewalTestSupport.DrivenClock;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jdbc.test.autoconfigure.AutoConfigureTestDatabase;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.sql.Timestamp;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;
import java.util.stream.Collectors;

import static com.gregochr.goldenhour.service.RenewalTestSupport.START;
import static com.gregochr.goldenhour.service.RenewalTestSupport.insertUser;
import static com.gregochr.goldenhour.service.RenewalTestSupport.local;
import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

/**
 * A generated run of devices signing in, renewing, losing answers, retrying, signing out and changing
 * passwords. Before each renewal, the rules as they were before the allowance are applied to the same
 * rows; the new answer may differ only where the allowance, or the recorded sign-out, says so.
 */
@DataJpaTest(properties = "spring.datasource.url=jdbc:h2:mem:renewal-run;DB_CLOSE_DELAY=-1;LOCK_TIMEOUT=20000")
@AutoConfigureTestDatabase(replace = AutoConfigureTestDatabase.Replace.NONE)
@Import({TokenIssuer.class, RenewalAllowance.class, CredentialChangeWriter.class, RefreshFamilyRevoker.class,
        RenewalTestSupport.Config.class})
@Transactional(propagation = Propagation.NOT_SUPPORTED)
class RenewalGeneratedRunTest {

    private static final int RUNS = 400;
    private static final int STEPS = 40;

    private enum Answer {
        NEW_PAIR, REFUSED, SIGN_OUT
    }

    private enum Allowed {
        RENEWED_AGAIN, SIGNED_OUT_TOKEN
    }

    /** A device: the token it holds, and what it sent last. */
    private static final class Device {
        private String held;
        private String lastSent;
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
    private DrivenClock clock;
    @Autowired
    private AppUserRepository users;
    @Autowired
    private RefreshTokenRepository tokens;
    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private org.springframework.transaction.PlatformTransactionManager transactionManager;

    private AuthenticationService service;
    private long userId;
    private final Map<Allowed, Integer> differences = new EnumMap<>(Allowed.class);

    @BeforeEach
    void setUp() {
        service = new AuthenticationService(users, tokens, jwtService, mock(PasswordEncoder.class),
                mock(AuthAttemptLimiter.class), issuer, revoker, writer);
        userId = insertUser(jdbc, "runner", true);
    }

    @AfterEach
    void clean() {
        jdbc.update("DELETE FROM refresh_token");
        jdbc.update("DELETE FROM app_user");
    }

    @Test
    @DisplayName("over many generated runs only the allowed cases differ from the old rules")
    void onlyTheAllowedCasesDiffer() {
        for (int seed = 0; seed < RUNS; seed++) {
            run(new Random(seed), "seed " + seed);
            jdbc.update("DELETE FROM refresh_token");
            jdbc.update("UPDATE app_user SET credentials_changed_at = NULL, credentials_version = 0");
        }
        // Both allowed differences were actually exercised.
        assertThat(differences.get(Allowed.RENEWED_AGAIN)).isGreaterThan(100);
        assertThat(differences.get(Allowed.SIGNED_OUT_TOKEN)).isGreaterThan(20);
    }

    private void run(Random random, String seed) {
        clock.set(START);
        List<Device> devices = new ArrayList<>(List.of(new Device(), new Device(), new Device()));
        for (int step = 0; step < STEPS; step++) {
            Device device = devices.get(random.nextInt(devices.size()));
            String at = seed + " step " + step;
            int action = random.nextInt(100);
            if (device.held == null || action < 8) {
                device.held = issuer.issue(userId, "hash").refreshToken();
            } else if (action < 45) {
                send(device, device.held, random.nextBoolean(), at);
            } else if (action < 60 && device.lastSent != null) {
                send(device, device.lastSent, random.nextInt(4) != 0, at);
            } else if (action < 72) {
                signOut(device, random.nextBoolean(), at);
            } else if (action < 76) {
                clock.advance(Duration.ofSeconds(1));
                writer.apply(userId, "hash", Change.changePassword(), VersionExpectation.trusted());
            } else {
                clock.advance(Duration.ofSeconds(List.of(1, 7, 30, 59, 60, 61, 400).get(random.nextInt(7))));
            }
        }
    }

    private void send(Device device, String raw, boolean delivered, String at) {
        String hash = jwtService.hashToken(raw);
        Answer before = oldRules(hash);
        boolean renewable = renewable(hash);
        String reason = reasonOf(hash);
        Set<Long> activeBefore = activeIds();

        AuthTokens pair = null;
        try {
            pair = service.refresh(raw);
        } catch (InvalidCredentialsException ex) {
            assertThat(ex.getMessage()).isNotBlank();
        }
        Set<Long> activeAfter = activeIds();
        Answer now = pair != null ? Answer.NEW_PAIR
                : activeAfter.isEmpty() && !activeBefore.isEmpty() ? Answer.SIGN_OUT : Answer.REFUSED;
        Answer expectedOld = before == Answer.SIGN_OUT && activeBefore.isEmpty() ? Answer.REFUSED : before;

        if (now != expectedOld) {
            if (now == Answer.NEW_PAIR) {
                assertThat(expectedOld).as(at).isNotEqualTo(Answer.NEW_PAIR);
                assertThat(renewable).as(at + " renewed a token that may not be").isTrue();
                differences.merge(Allowed.RENEWED_AGAIN, 1, Integer::sum);
            } else {
                assertThat(now).as(at).isEqualTo(Answer.REFUSED);
                assertThat(expectedOld).as(at).isEqualTo(Answer.SIGN_OUT);
                assertThat(reason).as(at + " only a signed-out token is spared").isEqualTo("LOGGED_OUT");
                differences.merge(Allowed.SIGNED_OUT_TOKEN, 1, Integer::sum);
            }
        } else {
            assertThat(renewable && now != Answer.NEW_PAIR).as(at + " a renewable token was refused").isFalse();
        }
        if (now == Answer.REFUSED) {
            assertThat(activeAfter).as(at).isEqualTo(activeBefore);
        } else if (now == Answer.NEW_PAIR) {
            // One row ends (the presented one, or the unused replacement) and one begins.
            assertThat(activeAfter).as(at).hasSize(activeBefore.size());
        }
        device.lastSent = raw;
        if (pair != null && delivered) {
            device.held = pair.refreshToken();
        }
    }

    private void signOut(Device device, boolean signedIn, String at) {
        String hash = jwtService.hashToken(device.held);
        Set<Long> before = activeIds();
        Long presented = jdbc.query("SELECT id FROM refresh_token WHERE token_hash = ? AND revoked = FALSE",
                (rs, row) -> rs.getLong(1), hash).stream().findFirst().orElse(null);
        Long replacement = renewable(hash) ? jdbc.queryForObject(
                "SELECT replaced_by_id FROM refresh_token WHERE token_hash = ?", Long.class, hash) : null;
        new TransactionTemplate(transactionManager).executeWithoutResult(status ->
                service.logout(device.held, signedIn ? "runner" : null));
        Set<Long> expected = before.stream().filter(id -> !id.equals(presented) && !id.equals(replacement))
                .collect(Collectors.toSet());
        assertThat(activeIds()).as(at).isEqualTo(expected);
        device.lastSent = device.held;
        device.held = null;
    }

    /** What the rules before the allowance would answer to this token, given these rows. */
    private Answer oldRules(String hash) {
        Map<String, Object> row = jdbc.queryForMap("SELECT revoked, expires_at FROM refresh_token "
                + "WHERE token_hash = ?", hash);
        LocalDateTime expires = ((Timestamp) row.get("expires_at")).toLocalDateTime();
        if ((Boolean) row.get("revoked")) {
            Instant changed = jdbc.queryForObject("SELECT credentials_changed_at FROM app_user WHERE id = ?",
                    Timestamp.class, userId) == null ? null : jdbc.queryForObject(
                            "SELECT credentials_changed_at FROM app_user WHERE id = ?", Timestamp.class, userId)
                            .toInstant();
            Instant issued = expires.minusDays(30).atZone(java.time.ZoneId.systemDefault()).toInstant();
            return changed != null && issued.isBefore(changed) ? Answer.REFUSED : Answer.SIGN_OUT;
        }
        return expires.isBefore(local(clock.instant())) ? Answer.REFUSED : Answer.NEW_PAIR;
    }

    /** The allowance stated on its own: swapped by a renewal, at most 60 s ago, replacement unused. */
    private boolean renewable(String hash) {
        return jdbc.queryForList("SELECT p.rotated_at FROM refresh_token p JOIN refresh_token n "
                + "ON n.id = p.replaced_by_id WHERE p.token_hash = ? AND p.revoked_reason = 'ROTATED' "
                + "AND n.revoked = FALSE", Timestamp.class, hash).stream()
                .anyMatch(at -> Duration.between(at.toInstant(), clock.instant()).getSeconds() <= 60
                        && !clock.instant().isBefore(at.toInstant()));
    }

    private String reasonOf(String hash) {
        return jdbc.queryForObject("SELECT revoked_reason FROM refresh_token WHERE token_hash = ?", String.class,
                hash);
    }

    private Set<Long> activeIds() {
        return jdbc.queryForList("SELECT id FROM refresh_token WHERE revoked = FALSE", Long.class).stream()
                .collect(Collectors.toSet());
    }
}
