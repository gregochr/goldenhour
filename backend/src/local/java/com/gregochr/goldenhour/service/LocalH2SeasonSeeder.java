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
 * The local twin of Flyway's {@code V255} seed, which local H2 runs never apply ({@code ddl-auto: update}): when the
 * {@code season} table is empty it adds the bluebell row and links every location typed {@code BLUEBELL}. Once any
 * season exists it does nothing, so a developer's own edits stay. Under the {@code local} profile only, it does nothing
 * unless the database is H2, and it never fails startup.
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
            LOG.warn("[LOCAL H2] Could not seed the season list: {}", e.toString());
        }
    }

    /**
     * Seeds the bluebell season and its places when there are no seasons at all.
     *
     * @return how many places were linked; zero when nothing was seeded
     * @throws SQLException if the database cannot be read or written
     */
    int seed() throws SQLException {
        try (Connection connection = dataSource.getConnection()) {
            if (!"H2".equalsIgnoreCase(connection.getMetaData().getDatabaseProductName())
                    || !tableExists(connection, "season") || !tableExists(connection, "location_season")) {
                return 0;
            }
            try (Statement statement = connection.createStatement()) {
                try (ResultSet rows = statement.executeQuery("select count(*) from season")) {
                    if (rows.next() && rows.getInt(1) > 0) {
                        return 0;
                    }
                }
            }
            return insertInOneTransaction(connection);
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
