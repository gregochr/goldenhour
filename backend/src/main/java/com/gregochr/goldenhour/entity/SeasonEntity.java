package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.LocalDate;

/**
 * A season: a calendar and a name, attached to places by {@link LocationSeasonEntity}
 * (docs/engineering/place-highlights-plan.md). No code branches on which season it is.
 */
@Entity
@Table(name = "season", uniqueConstraints = @UniqueConstraint(name = "uq_season_code", columnNames = "code"))
@Getter
@Setter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class SeasonEntity {

    /** Database primary key. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** Made from the name once, then fixed. */
    @Column(nullable = false, length = 30, updatable = false)
    private String code;

    /** The served name, e.g. "Example Bloom". */
    @Column(nullable = false, length = 40)
    private String label;

    /** A key from the shipped icon set. */
    @Column(nullable = false, length = 20)
    private String icon;

    /** Usual first day, {@code MM-dd}. */
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "start_day", nullable = false, length = 5)
    private String startDay;

    /** Usual last day, {@code MM-dd}. */
    @JdbcTypeCode(SqlTypes.CHAR)
    @Column(name = "end_day", nullable = false, length = 5)
    private String endDay;

    /** The day it was reported out, applied to that year only, or null. */
    @Column(name = "out_on")
    private LocalDate outOn;

    /** The day it was reported over, applied to that year only, or null. */
    @Column(name = "over_on")
    private LocalDate overOn;

    /** Switched-off seasons are not served. */
    @Column(nullable = false)
    @Builder.Default
    private boolean enabled = true;
}
