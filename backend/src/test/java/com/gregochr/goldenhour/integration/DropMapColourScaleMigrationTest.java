package com.gregochr.goldenhour.integration;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V235 ({@code app_user.map_colour_scale} dropped) against a real Postgres (Flyway runs every
 * migration in {@link IntegrationTestBase}): V147 added the column, Fell F3a unmapped it, V235 removes it.
 *
 * <p>CI-only: it needs the Postgres Testcontainer, and there is no Docker on the development machine
 * (see CLAUDE.md).
 */
class DropMapColourScaleMigrationTest extends IntegrationTestBase {

    @Autowired
    private JdbcTemplate jdbc;

    @Test
    @DisplayName("app_user no longer has a map_colour_scale column")
    void columnIsGone() {
        Integer count = jdbc.queryForObject(
                "SELECT count(*) FROM information_schema.columns "
                        + "WHERE table_name = 'app_user' AND column_name = 'map_colour_scale'",
                Integer.class);

        assertThat(count).isZero();
    }

    @Test
    @DisplayName("the neighbouring map preference column (V155 map_tide_mode) is untouched")
    void neighbouringColumnSurvives() {
        Integer count = jdbc.queryForObject(
                "SELECT count(*) FROM information_schema.columns "
                        + "WHERE table_name = 'app_user' AND column_name = 'map_tide_mode'",
                Integer.class);

        assertThat(count).isEqualTo(1);
    }
}
