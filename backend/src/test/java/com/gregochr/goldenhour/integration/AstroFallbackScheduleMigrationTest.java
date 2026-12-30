package com.gregochr.goldenhour.integration;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.core.io.ClassPathResource;

import javax.sql.DataSource;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V251 against a real Postgres: the seeded astro row moves to sunset minus 60 minutes, and a row an
 * owner has edited is left as it is.
 *
 * <p>CI-only: it needs the Postgres Testcontainer.
 */
class AstroFallbackScheduleMigrationTest extends IntegrationTestBase {

    private static final String SELECT = "SELECT schedule_type, cron_expression, solar_event, "
            + "solar_offset_minutes, status, description FROM scheduler_job_config "
            + "WHERE job_key = 'astro_conditions_refresh'";

    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private DataSource dataSource;

    private void rerun() {
        new ResourceDatabasePopulator(
                new ClassPathResource("db/migration/V251__astro_conditions_fallback_after_cycle.sql"))
                .execute(dataSource);
    }

    private void set(String cron, String status) {
        jdbc.update("UPDATE scheduler_job_config SET schedule_type = 'CRON', solar_event = NULL, "
                + "solar_offset_minutes = NULL, cron_expression = ?, status = ? "
                + "WHERE job_key = 'astro_conditions_refresh'", cron, status);
    }

    @Test
    @DisplayName("the migrated row is sun-relative; an edited row is left alone and status is never touched")
    void seededMovesEditedStays() {
        Map<String, Object> migrated = jdbc.queryForMap(SELECT);
        assertThat(migrated.get("schedule_type")).isEqualTo("SOLAR_OFFSET");
        assertThat(migrated.get("solar_event")).isEqualTo("SUNSET");
        assertThat(migrated.get("solar_offset_minutes")).isEqualTo(60);
        assertThat(migrated.get("cron_expression")).isEqualTo("0 30 19 * * *");
        assertThat((String) migrated.get("description")).startsWith("Fallback for tonight's");

        set("0 0 16 * * *", "ACTIVE");
        rerun();
        Map<String, Object> edited = jdbc.queryForMap(SELECT);
        assertThat(edited.get("schedule_type")).isEqualTo("CRON");
        assertThat(edited.get("cron_expression")).isEqualTo("0 0 16 * * *");

        set("0 30 15 * * *", "PAUSED");
        rerun();
        Map<String, Object> seeded = jdbc.queryForMap(SELECT);
        assertThat(seeded.get("schedule_type")).isEqualTo("SOLAR_OFFSET");
        assertThat(seeded.get("status")).isEqualTo("PAUSED");

        jdbc.update("UPDATE scheduler_job_config SET status = 'ACTIVE' WHERE job_key = 'astro_conditions_refresh'");
    }
}
