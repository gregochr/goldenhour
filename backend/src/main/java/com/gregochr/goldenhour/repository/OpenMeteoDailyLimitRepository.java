package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.OpenMeteoDailyLimitEntity;
import org.springframework.data.jpa.repository.JpaRepository;

import java.time.LocalDate;
import java.util.List;

/** The first daily-limit refusal of each day (V249). */
public interface OpenMeteoDailyLimitRepository extends JpaRepository<OpenMeteoDailyLimitEntity, LocalDate> {

    /**
     * Refusals from a day onwards.
     *
     * @param from earliest UTC day
     * @return the rows
     */
    List<OpenMeteoDailyLimitEntity> findByUsageDateGreaterThanEqual(LocalDate from);
}
