package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.OpenMeteoUsageEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** The daily Open-Meteo counts (V249). */
public interface OpenMeteoUsageRepository extends JpaRepository<OpenMeteoUsageEntity, Long> {

    /**
     * Adds to an existing row, in the database so two writers cannot overwrite each other.
     *
     * @param date   UTC day
     * @param source source key
     * @param amount weighted calls to add
     * @return 1 when the row exists, else 0
     */
    @Modifying(clearAutomatically = true, flushAutomatically = true)
    @Query("update OpenMeteoUsageEntity u set u.weightedCalls = u.weightedCalls + :amount "
            + "where u.usageDate = :date and u.source = :source")
    int add(@Param("date") LocalDate date, @Param("source") String source, @Param("amount") BigDecimal amount);

    /**
     * Every row from a day onwards.
     *
     * @param from earliest UTC day
     * @return the rows
     */
    List<OpenMeteoUsageEntity> findByUsageDateGreaterThanEqual(LocalDate from);

    /**
     * The earliest day with a row.
     *
     * @return the day, or null when the table is empty
     */
    @Query("select min(u.usageDate) from OpenMeteoUsageEntity u")
    LocalDate findFirstDate();
}
