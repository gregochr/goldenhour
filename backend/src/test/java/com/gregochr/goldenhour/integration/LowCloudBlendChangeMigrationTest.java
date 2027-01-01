package com.gregochr.goldenhour.integration;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Proves V262 against a real Postgres: {@code low_cloud_blend_change} is created empty, so both settings read
 * off, and assigns its own rising ids.
 *
 * <p>CI-only: it starts its own Testcontainer; there is no Docker on the development machine.
 */
@Testcontainers
class LowCloudBlendChangeMigrationTest {

    @Container
    @SuppressWarnings("resource")
    private final PostgreSQLContainer<?> postgres =
            new PostgreSQLContainer<>("postgres:17-alpine")
                    .withDatabaseName("goldenhour_migration_test")
                    .withUsername("test")
                    .withPassword("test");

    private Connection connect() throws SQLException {
        return DriverManager.getConnection(
                postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword());
    }

    @Test
    @DisplayName("V262 creates an empty change table with a generated id and only changed_by nullable")
    void createsAnEmptyAppendOnlyTable() throws SQLException {
        Flyway.configure()
                .dataSource(postgres.getJdbcUrl(), postgres.getUsername(), postgres.getPassword())
                .locations("classpath:db/migration")
                .target("262")
                .load()
                .migrate();

        try (Connection c = connect(); Statement st = c.createStatement()) {
            List<String> columns = new ArrayList<>();
            try (ResultSet rs = st.executeQuery("SELECT column_name, data_type, is_nullable "
                    + "FROM information_schema.columns WHERE table_name = 'low_cloud_blend_change' "
                    + "ORDER BY ordinal_position")) {
                while (rs.next()) {
                    columns.add(rs.getString(1) + " " + rs.getString(2) + " " + rs.getString(3));
                }
            }
            assertThat(columns).containsExactly(
                    "id bigint NO",
                    "scope character varying NO",
                    "setting character varying NO",
                    "changed_at timestamp with time zone NO",
                    "changed_by character varying YES");
            try (ResultSet rs = st.executeQuery("SELECT count(*) FROM low_cloud_blend_change")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getInt(1)).as("no seed rows: no row means off").isZero();
            }
            List<Long> ids = new ArrayList<>();
            for (int i = 0; i < 2; i++) {
                try (ResultSet rs = st.executeQuery("INSERT INTO low_cloud_blend_change "
                        + "(scope, setting, changed_at) VALUES ('FURTHER', 'TWO_AND_THREE_DAYS', "
                        + "TIMESTAMPTZ '2027-01-04 09:12:00+00') RETURNING id")) {
                    assertThat(rs.next()).isTrue();
                    ids.add(rs.getLong(1));
                }
            }
            assertThat(ids.get(1)).isGreaterThan(ids.get(0));

            // The cut-off as the docs give it, in the form drift.py --cutoff accepts. The earlier RECORD row
            // changed no rating, and the fraction of a second is dropped.
            st.executeUpdate("INSERT INTO low_cloud_blend_change (scope, setting, changed_at) VALUES "
                    + "('NEAR', 'RECORD', TIMESTAMPTZ '2027-01-01 00:00:00+00'), "
                    + "('NEAR', 'RESCUE', TIMESTAMPTZ '2027-01-03 22:05:06.789+00')");
            try (ResultSet rs = st.executeQuery("SELECT to_char(date_trunc('second', min(changed_at AT TIME ZONE "
                    + "'UTC')), 'YYYY-MM-DD\"T\"HH24:MI:SS') FROM low_cloud_blend_change WHERE setting IN "
                    + "('RESCUE','TWO_DAYS','TWO_AND_THREE_DAYS')")) {
                assertThat(rs.next()).isTrue();
                assertThat(rs.getString(1)).isEqualTo("2027-01-03T22:05:06");
            }
        }
    }
}
