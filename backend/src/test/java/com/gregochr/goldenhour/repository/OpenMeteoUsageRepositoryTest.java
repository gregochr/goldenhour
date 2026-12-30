package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.OpenMeteoUsageEntity;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.data.jpa.test.autoconfigure.DataJpaTest;

import java.math.BigDecimal;
import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

/** The queries behind the Open-Meteo day count. */
@DataJpaTest
class OpenMeteoUsageRepositoryTest {

    private static final LocalDate DAY = LocalDate.of(2025, 12, 29);

    @Autowired
    private OpenMeteoUsageRepository repository;

    @Test
    @DisplayName("add updates only the matching row and says whether there was one")
    void add() {
        assertThat(repository.add(DAY, "snow", BigDecimal.ONE)).isZero();
        repository.saveAndFlush(new OpenMeteoUsageEntity(DAY, "snow", new BigDecimal("290.0")));
        repository.saveAndFlush(new OpenMeteoUsageEntity(DAY, "astro", new BigDecimal("640.0")));

        assertThat(repository.add(DAY, "snow", new BigDecimal("10.5"))).isEqualTo(1);

        repository.flush();
        assertThat(repository.findByUsageDateGreaterThanEqual(DAY))
                .extracting(r -> r.getSource() + " " + r.getWeightedCalls().doubleValue())
                .containsExactlyInAnyOrder("snow 300.5", "astro 640.0");
    }

    @Test
    @DisplayName("the first day is the earliest stored, or null when there is none")
    void firstDate() {
        assertThat(repository.findFirstDate()).isNull();
        repository.saveAndFlush(new OpenMeteoUsageEntity(DAY, "snow", BigDecimal.ONE));
        repository.saveAndFlush(new OpenMeteoUsageEntity(DAY.minusDays(3), "snow", BigDecimal.ONE));

        assertThat(repository.findFirstDate()).isEqualTo(DAY.minusDays(3));
    }
}
