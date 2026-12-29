package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.LocalDate;
import java.time.LocalDateTime;

/** The first time on a UTC day that Open-Meteo refused a request for the daily limit (V249). */
@Entity
@Table(name = "open_meteo_daily_limit")
@Getter
@NoArgsConstructor
public class OpenMeteoDailyLimitEntity {

    @Id
    @Column(name = "usage_date")
    private LocalDate usageDate;

    /** UTC. */
    @Column(name = "first_refused_at", nullable = false)
    private LocalDateTime firstRefusedAt;

    /**
     * Creates a row.
     *
     * @param usageDate      UTC day
     * @param firstRefusedAt the refusal, UTC
     */
    public OpenMeteoDailyLimitEntity(LocalDate usageDate, LocalDateTime firstRefusedAt) {
        this.usageDate = usageDate;
        this.firstRefusedAt = firstRefusedAt;
    }
}
