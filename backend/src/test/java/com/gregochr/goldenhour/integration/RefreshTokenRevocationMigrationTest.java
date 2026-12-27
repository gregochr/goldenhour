package com.gregochr.goldenhour.integration;

import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.exception.InvalidCredentialsException;
import com.gregochr.goldenhour.model.AuthTokens;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.service.AuthenticationService;
import com.gregochr.goldenhour.service.JwtService;
import com.gregochr.goldenhour.service.TokenIssuer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/**
 * Proves V242 (the three {@code refresh_token} revocation columns) and the renewal statements on a real
 * Postgres: the columns are additive and nullable, a row written without them behaves as before, and two
 * renewals of one token leave exactly one usable pair.
 *
 * <p>CI-only: it needs the Postgres Testcontainer, and there is no Docker on the development machine.
 */
class RefreshTokenRevocationMigrationTest extends IntegrationTestBase {

    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private AppUserRepository users;
    @Autowired
    private TokenIssuer issuer;
    @Autowired
    private AuthenticationService service;
    @Autowired
    private JwtService jwtService;

    @AfterEach
    void clean() {
        jdbc.update("DELETE FROM refresh_token");
        jdbc.update("DELETE FROM app_user WHERE username LIKE 'v242-%'");
    }

    private long newUser(String name) {
        return users.save(AppUserEntity.builder().username(name).email(name + "@example.com")
                .password("the-hash").role(UserRole.PRO_USER).enabled(true)
                .createdAt(LocalDateTime.of(2026, 1, 1, 12, 0)).build()).getId();
    }

    private int active(long userId) {
        return jdbc.queryForObject("SELECT count(*) FROM refresh_token WHERE user_id = ? AND revoked = FALSE",
                Integer.class, userId);
    }

    @Test
    @DisplayName("the three columns exist, nullable, with no default")
    void columnsExist() {
        List<Map<String, Object>> columns = jdbc.queryForList(
                "SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns "
                        + "WHERE table_name = 'refresh_token' AND column_name IN "
                        + "('revoked_reason', 'rotated_at', 'replaced_by_id') ORDER BY column_name");

        assertThat(columns).extracting(c -> c.get("column_name"), c -> c.get("data_type"),
                        c -> c.get("is_nullable"), c -> c.get("column_default"))
                .containsExactly(
                        org.assertj.core.groups.Tuple.tuple("replaced_by_id", "bigint", "YES", null),
                        org.assertj.core.groups.Tuple.tuple("revoked_reason", "character varying", "YES", null),
                        org.assertj.core.groups.Tuple.tuple("rotated_at", "timestamp with time zone", "YES", null));
    }

    @Test
    @DisplayName("a row written without the columns, as the previous release writes it, is judged as before: "
            + "revoked and presented, it ends every session")
    void anUnrecordedRevocationBehavesAsBefore() {
        long id = newUser("v242-legacy");
        AuthTokens other = issuer.issue(id, "the-hash");
        jdbc.update("INSERT INTO refresh_token (token_hash, user_id, expires_at, revoked) VALUES (?, ?, ?, TRUE)",
                jwtService.hashToken("legacy"), id, java.sql.Timestamp.valueOf(LocalDateTime.now().plusDays(10)));

        assertThatThrownBy(() -> service.refresh("legacy")).isInstanceOf(InvalidCredentialsException.class);

        assertThat(active(id)).isZero();
        assertThatThrownBy(() -> service.refresh(other.refreshToken()))
                .isInstanceOf(InvalidCredentialsException.class);
    }

    @Test
    @DisplayName("on Postgres a resent token is renewed once more, leaving one usable pair")
    void renewsOnceMore() {
        long id = newUser("v242-again");
        String raw = issuer.issue(id, "the-hash").refreshToken();

        service.refresh(raw);
        AuthTokens again = service.refresh(raw);

        assertThat(active(id)).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT credentials_version FROM app_user WHERE id = ?", Long.class, id))
                .isEqualTo(1L);
        assertThat(jwtService.extractCredentialsVersion(again.accessToken())).isEqualTo(1L);
        service.refresh(again.refreshToken());
        assertThat(active(id)).isEqualTo(1);
    }

    @Test
    @DisplayName("sign-out ends the renewal of a swapped token on Postgres")
    void signOutEndsTheRenewal() {
        long id = newUser("v242-logout");
        String raw = issuer.issue(id, "the-hash").refreshToken();
        service.refresh(raw);

        service.logout(raw, null);

        assertThat(active(id)).isZero();
    }

    @Test
    @DisplayName("two renewals of one token together, 100 times: both answered and one usable pair, on the "
            + "row lock and READ COMMITTED Postgres uses in production")
    void concurrentRenewalsOnPostgres() throws Exception {
        long id = newUser("v242-race");
        ExecutorService executor = Executors.newFixedThreadPool(2);
        try {
            for (int round = 0; round < 100; round++) {
                String raw = issuer.issue(id, "the-hash").refreshToken();
                CountDownLatch go = new CountDownLatch(1);
                Future<AuthTokens> one = executor.submit(() -> {
                    go.await();
                    return service.refresh(raw);
                });
                Future<AuthTokens> two = executor.submit(() -> {
                    go.await();
                    return service.refresh(raw);
                });
                go.countDown();

                assertThat(one.get(20, TimeUnit.SECONDS)).isNotNull();
                assertThat(two.get(20, TimeUnit.SECONDS)).isNotNull();
                assertThat(active(id)).as("round %d", round).isEqualTo(1);
                jdbc.update("DELETE FROM refresh_token");
            }
        } finally {
            executor.shutdownNow();
        }
    }
}
