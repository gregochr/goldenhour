package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.WeatherWarningVersionEntity;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;
import org.springframework.boot.jpa.test.autoconfigure.TestEntityManager;

import java.math.BigDecimal;
import java.time.Instant;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Runs {@link WeatherWarningVersionRepository#deleteSimulated()} against a database holding real and simulated rows.
 * Uses an H2 in-memory database with schema generated from the JPA entities.
 */
@DataJpaTest
class WeatherWarningSimulatedDeleteTest {

    @Autowired
    private WeatherWarningVersionRepository repository;

    @Autowired
    private TestEntityManager entityManager;

    private void store(String id, String version, boolean simulated, String validTo) {
        WeatherWarningVersionEntity row = new WeatherWarningVersionEntity();
        row.setWarningId(id);
        row.setWarningVersion(new BigDecimal(version));
        row.setStatus(WeatherWarningVersionEntity.STATUS_ACTIVE);
        row.setValidTo(Instant.parse(validTo));
        row.setReceivedAt(Instant.parse("2031-03-10T09:00:00Z"));
        row.setSimulated(simulated);
        repository.save(row);
    }

    @Test
    @DisplayName("removes simulated rows, in force and expired, and leaves every real version beside them")
    void removesOnlySimulatedRows() {
        store("real-1", "1.0", false, "2031-03-11T00:00:00Z");
        store("real-1", "2.0", false, "2031-03-11T00:00:00Z");
        store("real-old", "1.0", false, "2030-01-01T00:00:00Z");
        store("SIM-aaaaaaaa", "1.0", true, "2031-03-11T00:00:00Z");
        store("SIM-bbbbbbbb", "1.0", true, "2030-01-01T00:00:00Z");
        entityManager.flush();

        int removed = repository.deleteSimulated();
        entityManager.clear();

        assertThat(removed).isEqualTo(2);
        assertThat(repository.countBySimulated(true)).isZero();
        assertThat(repository.countBySimulated(false)).isEqualTo(3);
        assertThat(repository.existsByWarningIdAndWarningVersion("real-1", new BigDecimal("2.0"))).isTrue();
    }
}
