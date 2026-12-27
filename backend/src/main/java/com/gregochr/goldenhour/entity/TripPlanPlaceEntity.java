package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;

/**
 * One row of {@code trip_plan_place} (V246): a place in a plan. No association to {@link TripPlanEntity} or
 * {@link LocationEntity}; the database cascades both foreign keys. Rows are written only by
 * {@code TripPlanRepository}.
 */
@Entity
@Table(name = "trip_plan_place", uniqueConstraints = @UniqueConstraint(name = "uq_trip_plan_place",
        columnNames = {"trip_plan_id", "location_id"}))
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class TripPlanPlaceEntity {

    /** Surrogate primary key. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** The plan. */
    @Column(name = "trip_plan_id", nullable = false)
    private Long tripPlanId;

    /** The place. */
    @Column(name = "location_id", nullable = false)
    private Long locationId;

    /** When it was added; the order a plan's places follow. */
    @Column(name = "added_at", nullable = false)
    private Instant addedAt;
}
