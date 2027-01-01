package com.gregochr.goldenhour.service;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;

/**
 * The local twin of Flyway's {@code V255} seed and the {@code V257} and {@code V263} removals, which local H2 runs never apply
 * ({@code ddl-auto: update}). When the {@code season} table is empty it first adds the bluebell row and links every
 * location typed {@code BLUEBELL}; then it removes what {@code V257} removes, which an old file may still hold and the
 * code can no longer read: those type rows (locations load their types eagerly, so one would fail every location read),
 * the retired score, job-run and model rows, and the old exposure column. Once any season exists it seeds nothing, so a
 * developer's own edits stay. Under the {@code local} profile only, it does nothing unless the database is H2, and it
 * never fails startup.
 */
@Component
@Profile("local")
public class LocalH2SeasonSeeder implements SmartInitializingSingleton {

    private static final Logger LOG = LoggerFactory.getLogger(LocalH2SeasonSeeder.class);

    private final DataSource dataSource;

    /**
     * Creates the seeder.
     *
     * @param dataSource the application's datasource
     */
    public LocalH2SeasonSeeder(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    public void afterSingletonsInstantiated() {
        try {
            seed();
        } catch (SQLException | RuntimeException e) {
            LOG.warn("[LOCAL H2] Could not seed the season list or clear the retired rows; location reads may fail "
                    + "until backend/data is deleted: {}", e.toString());
        }
    }

    /**
     * Seeds the season list when there is none, then removes the retired rows and column.
     *
     * @return how many places were linked to the seeded season; zero when nothing was seeded
     * @throws SQLException if the database cannot be read or written
     */
    int seed() throws SQLException {
        try (Connection connection = dataSource.getConnection()) {
            if (!"H2".equalsIgnoreCase(connection.getMetaData().getDatabaseProductName())) {
                return 0;
            }
            // Seeded before anything is removed: the old type rows are what says which places get the season.
            int linked = 0;
            if (tableExists(connection, "season") && tableExists(connection, "location_season")
                    && count(connection, "select count(*) from season") == 0) {
                linked = insertInOneTransaction(connection);
            }
            removeRetired(connection);
            return linked;
        }
    }

    /**
     * The season and its links together or not at all: a season left without them would stop any later start from
     * trying again.
     */
    private static int insertInOneTransaction(Connection connection) throws SQLException {
        connection.setAutoCommit(false);
        try (Statement statement = connection.createStatement()) {
            statement.executeUpdate("insert into season (code, label, icon, start_day, end_day, enabled) "
                    + "values ('bluebells', 'Bluebells', 'bell', '04-18', '05-18', true)");
            int linked = 0;
            if (tableExists(connection, "location_location_type")) {
                linked = statement.executeUpdate("insert into location_season (location_id, season_id) "
                        + "select t.location_id, s.id from location_location_type t, season s "
                        + "where cast(t.location_type as varchar) = 'BLUEBELL' and s.code = 'bluebells'");
            }
            connection.commit();
            LOG.info("[LOCAL H2] Seeded the bluebell season with {} places", linked);
            return linked;
        } catch (SQLException | RuntimeException e) {
            connection.rollback();
            throw e;
        } finally {
            connection.setAutoCommit(true);
        }
    }

    /** What {@code V257} removes. Text comparisons work whether or not an old H2 enum column still lists a label. */
    private static void removeRetired(Connection connection) throws SQLException {
        int removed = 0;
        if (tableExists(connection, "location_location_type")) {
            removed += execute(connection,
                    "delete from location_location_type where cast(location_type as varchar) = 'BLUEBELL'");
        }
        if (tableExists(connection, "forecast_score")) {
            // 5 is the retired forecast type's id; a row holding it could not be loaded.
            removed += execute(connection, "delete from forecast_score where forecast_type_id = 5");
        }
        if (tableExists(connection, "job_run")) {
            if (tableExists(connection, "api_call_log")) {
                removed += execute(connection, "delete from api_call_log where job_run_id in "
                        + "(select id from job_run where cast(run_type as varchar) = 'BLUEBELL_GLOSS')");
            }
            removed += execute(connection,
                    "delete from job_run where cast(run_type as varchar) = 'BLUEBELL_GLOSS'");
        }
        if (tableExists(connection, "model_selection")) {
            removed += execute(connection,
                    "delete from model_selection where cast(run_type as varchar) = 'BLUEBELL_GLOSS'");
        }
        if (tableExists(connection, "locations")) {
            execute(connection, "alter table locations drop column if exists bluebell_exposure");
        }
        if (removed > 0) {
            LOG.info("[LOCAL H2] Removed {} rows the code no longer reads", removed);
        }
    }

    private static int execute(Connection connection, String sql) throws SQLException {
        try (Statement statement = connection.createStatement()) {
            return statement.executeUpdate(sql);
        }
    }

    private static int count(Connection connection, String sql) throws SQLException {
        try (Statement statement = connection.createStatement(); ResultSet rows = statement.executeQuery(sql)) {
            return rows.next() ? rows.getInt(1) : 0;
        }
    }

    private static boolean tableExists(Connection connection, String table) throws SQLException {
        String sql = "select count(*) from information_schema.tables "
                + "where table_schema = schema() and upper(table_name) = upper(?)";
        try (PreparedStatement statement = connection.prepareStatement(sql)) {
            statement.setString(1, table);
            try (ResultSet rows = statement.executeQuery()) {
                return rows.next() && rows.getInt(1) > 0;
            }
        }
    }
}
