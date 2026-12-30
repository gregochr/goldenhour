package com.gregochr.goldenhour.integration;

import com.gregochr.goldenhour.entity.OpenMeteoDailyLimitEntity;
import com.gregochr.goldenhour.entity.OpenMeteoUsageEntity;
import com.gregochr.goldenhour.repository.OpenMeteoDailyLimitRepository;
import com.gregochr.goldenhour.repository.OpenMeteoUsageRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;

/**
 * Proves V249 against a real Postgres: the two tables, the unique (usage_date, source) key, and that the
 * entities and the atomic add work against them.
 *
 * <p>CI-only: it needs the Postgres Testcontainer.
 */
class OpenMeteoUsageMigrationTest extends IntegrationTestBase {

    private static final LocalDate DAY = LocalDate.of(2025, 12, 29);

    @Autowired
    private JdbcTemplate jdbc;
    @Autowired
    private OpenMeteoUsageRepository usage;
    @Autowired
    private OpenMeteoDailyLimitRepository limits;
    @Autowired
    private PlatformTransactionManager transactionManager;

    @AfterEach
    void clean() {
        jdbc.update("DELETE FROM open_meteo_usage");
        jdbc.update("DELETE FROM open_meteo_daily_limit");
    }

    @Test
    @DisplayName("open_meteo_usage has the expected columns, types and nullability")
    void columns() {
        List<Map<String, Object>> columns = jdbc.queryForList(
                "SELECT column_name, data_type, is_nullable FROM information_schema.columns "
                        + "WHERE table_name = 'open_meteo_usage' ORDER BY column_name");

        assertThat(columns).extracting(c -> c.get("column_name"), c -> c.get("data_type"),
                        c -> c.get("is_nullable"))
                .containsExactly(tuple("id", "bigint", "NO"), tuple("source", "character varying", "NO"),
                        tuple("usage_date", "date", "NO"), tuple("weighted_calls", "numeric", "NO"));
    }

    @Test
    @DisplayName("one row per day and source, added to in place")
    void uniqueAndAdd() {
        usage.saveAndFlush(new OpenMeteoUsageEntity(DAY, "snow", new BigDecimal("290.4")));
        Integer updated = new TransactionTemplate(transactionManager)
                .execute(status -> usage.add(DAY, "snow", new BigDecimal("0.2")));

        assertThat(updated).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT weighted_calls FROM open_meteo_usage", BigDecimal.class))
                .isEqualByComparingTo("290.6");
        assertThat(usage.findFirstDate()).isEqualTo(DAY);
        assertThatThrownBy(() -> usage.saveAndFlush(new OpenMeteoUsageEntity(DAY, "snow", BigDecimal.ONE)))
                .isInstanceOf(DataIntegrityViolationException.class);
    }

    @Test
    @DisplayName("the daily limit table holds one time per day")
    void dailyLimit() {
        LocalDateTime at = DAY.atTime(21, 7);
        limits.saveAndFlush(new OpenMeteoDailyLimitEntity(DAY, at));

        assertThat(limits.findByUsageDateGreaterThanEqual(DAY))
                .extracting(OpenMeteoDailyLimitEntity::getFirstRefusedAt)
                .containsExactly(at);
    }
}
