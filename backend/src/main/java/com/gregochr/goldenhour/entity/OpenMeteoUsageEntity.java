package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * The weighted Open-Meteo calls one source made on one UTC day (V249). The source is a plain string
 * ({@code OpenMeteoSource.key()}), so a new source needs no migration.
 */
@Entity
@Table(name = "open_meteo_usage", uniqueConstraints = @UniqueConstraint(
        name = "uq_open_meteo_usage_date_source", columnNames = {"usage_date", "source"}))
@Getter
@NoArgsConstructor
public class OpenMeteoUsageEntity {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "usage_date", nullable = false)
    private LocalDate usageDate;

    @Column(name = "source", nullable = false, length = 40)
    private String source;

    @Column(name = "weighted_calls", nullable = false, precision = 10, scale = 1)
    private BigDecimal weightedCalls;

    /**
     * Creates a row.
     *
     * @param usageDate     UTC day
     * @param source        source key
     * @param weightedCalls weighted calls
     */
    public OpenMeteoUsageEntity(LocalDate usageDate, String source, BigDecimal weightedCalls) {
        this.usageDate = usageDate;
        this.source = source;
        this.weightedCalls = weightedCalls;
    }
}
