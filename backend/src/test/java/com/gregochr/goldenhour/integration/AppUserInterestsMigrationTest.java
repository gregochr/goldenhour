package com.gregochr.goldenhour.integration;

import com.gregochr.goldenhour.entity.AppUserEntity;
import com.gregochr.goldenhour.entity.UserRole;
import com.gregochr.goldenhour.repository.AppUserRepository;
import com.gregochr.goldenhour.service.UserService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.Instant;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V253 ({@code app_user.night_sky_events}, {@code dark_sky_nights}, {@code interests_asked_at})
 * against a real Postgres: the columns' types and defaults, what a row that predates them reads, what
 * an account created by {@link UserService} gets, and the two scoped updates.
 *
 * <p>CI-only: it needs the Postgres Testcontainer, and there is no Docker on the development machine
 * (see CLAUDE.md). The same behaviour runs locally on H2 in {@code InterestsRoundTripTest}.
 */
class AppUserInterestsMigrationTest extends IntegrationTestBase {

    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private AppUserRepository users;
    @Autowired
    private UserService userService;

    @AfterEach
    void clean() {
        jdbc.update("DELETE FROM app_user_email_claim WHERE email_lower LIKE 'v253-%'");
        jdbc.update("DELETE FROM app_user WHERE username LIKE 'v253-%'");
    }

    private Map<String, Object> column(String name) {
        return jdbc.queryForMap("SELECT data_type, is_nullable, column_default "
                + "FROM information_schema.columns WHERE table_name = 'app_user' AND column_name = ?", name);
    }

    @Test
    @DisplayName("two NOT NULL booleans defaulting TRUE and FALSE, and a nullable timestamp with no default")
    void columnsExist() {
        assertThat(column("night_sky_events")).containsEntry("data_type", "boolean")
                .containsEntry("is_nullable", "NO").containsEntry("column_default", "true");
        assertThat(column("dark_sky_nights")).containsEntry("data_type", "boolean")
                .containsEntry("is_nullable", "NO").containsEntry("column_default", "false");
        assertThat(column("interests_asked_at")).containsEntry("data_type", "timestamp with time zone")
                .containsEntry("is_nullable", "YES").containsEntry("column_default", null);
    }

    @Test
    @DisplayName("a row inserted without the columns (every pre-V253 account): events on, dark sky off, not asked")
    void legacyRowReadsTheDefaults() {
        jdbc.update("INSERT INTO app_user (username, password, role, enabled, created_at, "
                + "password_change_required, marketing_email_opt_in) "
                + "VALUES ('v253-legacy', 'hash', 'LITE_USER', TRUE, now(), FALSE, TRUE)");

        AppUserEntity user = users.findByUsername("v253-legacy").orElseThrow();

        assertThat(user.isNightSkyEvents()).isTrue();
        assertThat(user.isDarkSkyNights()).isFalse();
        assertThat(user.getInterestsAskedAt()).isNull();
    }

    @Test
    @DisplayName("accounts created by UserService, admin-created and pending, get the same defaults")
    void userServiceCreationGetsTheDefaults() {
        userService.createUser("v253-created", "Passw0rd!x", UserRole.LITE_USER, "v253-created@example.com");
        userService.createPendingUser("v253-pending", "v253-pending@example.com", false, UserRole.LITE_USER);

        for (String username : new String[] {"v253-created", "v253-pending"}) {
            AppUserEntity user = users.findByUsername(username).orElseThrow();
            assertThat(user.isNightSkyEvents()).as(username).isTrue();
            assertThat(user.isDarkSkyNights()).as(username).isFalse();
            assertThat(user.getInterestsAskedAt()).as(username).isNull();
        }
    }

    @Test
    @DisplayName("the scoped updates: the save writes all three, the dismissal only the instant")
    void scopedUpdatesOnPostgres() {
        userService.createUser("v253-write", "Passw0rd!x", UserRole.PRO_USER, "v253-write@example.com");
        Instant first = Instant.parse("2027-01-02T08:00:00Z");
        Instant second = Instant.parse("2027-01-03T09:30:00Z");

        assertThat(users.updateInterestsByUsername("v253-nobody", false, true, first)).isZero();
        assertThat(users.updateInterestsByUsername("v253-write", false, true, first)).isEqualTo(1);
        assertThat(users.updateInterestsAskedAtByUsername("v253-write", second)).isEqualTo(1);

        AppUserEntity user = users.findByUsername("v253-write").orElseThrow();
        assertThat(user.isNightSkyEvents()).isFalse();
        assertThat(user.isDarkSkyNights()).isTrue();
        assertThat(user.getInterestsAskedAt()).isEqualTo(second);
    }
}
