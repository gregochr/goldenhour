package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.JwtProperties;
import com.gregochr.goldenhour.entity.RefreshRevocationReason;
import com.gregochr.goldenhour.entity.RefreshTokenEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.repository.RefreshTokenRepository;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Shared set-up for the renewal-allowance tests: a clock the test drives, the JWT beans a JPA slice does
 * not provide, and helpers that write and read refresh rows exactly.
 */
final class RenewalTestSupport {

    /** The instant every case starts from. */
    static final Instant START = Instant.parse("2026-12-20T12:00:00Z");

    private RenewalTestSupport() {
    }

    /** A clock that only moves when the test moves it. */
    static final class DrivenClock extends Clock {
        private volatile Instant now = START;

        void set(Instant instant) {
            now = instant;
        }

        void advance(Duration duration) {
            now = now.plus(duration);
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

    /** The beans the issuer, the writer and the allowance need beside the JPA slice. */
    @TestConfiguration
    static class Config {
        @Bean
        DrivenClock clock() {
            return new DrivenClock();
        }

        @Bean
        JwtProperties jwtProperties() {
            JwtProperties properties = new JwtProperties();
            properties.setSecret("dGVzdC1zZWNyZXQta2V5LWZvci10ZXN0aW5nLW9ubHktMzI=");
            return properties;
        }

        @Bean
        JwtService jwtService(JwtProperties properties) {
            return new JwtService(properties);
        }
    }

    /** An instant as the wall-clock time the expiry column holds. */
    static LocalDateTime local(Instant instant) {
        return LocalDateTime.ofInstant(instant, ZoneId.systemDefault());
    }

    static long insertUser(JdbcTemplate jdbc, String name, boolean enabled) {
        jdbc.update("INSERT INTO app_user (username, password, role, enabled, created_at, "
                + "password_change_required, marketing_email_opt_in, credentials_version) "
                + "VALUES (?, 'hash', ?, ?, CURRENT_TIMESTAMP, FALSE, FALSE, 0)",
                name, UserRole.PRO_USER.name(), enabled);
        return jdbc.queryForObject("SELECT id FROM app_user WHERE username = ?", Long.class, name);
    }

    /** Builds and saves a refresh row; {@code reason} null with {@code revoked} true is a pre-column row. */
    static RefreshTokenEntity insertToken(RefreshTokenRepository tokens, String hash, long userId,
            LocalDateTime expiresAt, boolean revoked, RefreshRevocationReason reason) {
        return tokens.save(RefreshTokenEntity.builder().tokenHash(hash).userId(userId).expiresAt(expiresAt)
                .revoked(revoked).revokedReason(reason == null ? null : reason.name()).build());
    }

    /** Every refresh row, by hash, as a comparable line. */
    static Map<String, String> rows(JdbcTemplate jdbc) {
        Map<String, String> rows = new LinkedHashMap<>();
        List<Map<String, Object>> all = jdbc.queryForList("SELECT token_hash, revoked, revoked_reason, "
                + "rotated_at, replaced_by_id, user_id, expires_at FROM refresh_token ORDER BY id");
        for (Map<String, Object> row : all) {
            rows.put((String) row.get("token_hash"), row.get("revoked") + "|" + row.get("revoked_reason") + "|"
                    + row.get("rotated_at") + "|" + row.get("replaced_by_id") + "|" + row.get("user_id") + "|"
                    + row.get("expires_at"));
        }
        return rows;
    }
}
