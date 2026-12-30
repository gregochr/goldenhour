package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.time.LocalDate;

/**
 * One row of {@code trip_plan} (V246): a Pro or Admin reader's plan for one sunrise or sunset.
 *
 * <p>No association to {@link AppUserEntity}, so saving a user can never rewrite a plan; the database cascades
 * the foreign key. Rows are written only by {@code TripPlanRepository}.
 */
@Entity
@Table(name = "trip_plan", uniqueConstraints = @UniqueConstraint(name = "uq_trip_plan_slot",
        columnNames = {"user_id", "event_date", "event_type"}))
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class TripPlanEntity {

    /** Surrogate primary key. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** The reader. */
    @Column(name = "user_id", nullable = false)
    private Long userId;

    /** The date of the sunrise or sunset. */
    @Column(name = "event_date", nullable = false)
    private LocalDate eventDate;

    /** SUNRISE or SUNSET. */
    @Enumerated(EnumType.STRING)
    @Column(name = "event_type", nullable = false, length = 10)
    private TargetType eventType;

    /** When the first place was added. */
    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    /** When the page first opened by itself, or null. */
    @Column(name = "opened_at")
    private Instant openedAt;

    /** When "How was it?" was finished with, or null. */
    @Column(name = "outcome_done_at")
    private Instant outcomeDoneAt;
}
