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

/**
 * Another place to park at a location, beside its drive point (docs/engineering/parking-spots-plan.md).
 *
 * <p>Deliberately its own entity with a plain {@code locationId}: {@link LocationEntity} has no collection of these,
 * so no whole-entity save of a location can touch them and they are never part of its add and update responses.
 * A changed list is rewritten (delete by location, insert), never updated in place, so there are no setters.
 */
@Entity
@Table(name = "location_parking_spot",
        uniqueConstraints = @UniqueConstraint(name = "uq_parking_spot_position",
                columnNames = {"location_id", "position"}))
@Getter
@Builder
@NoArgsConstructor
@AllArgsConstructor
public class LocationParkingSpotEntity {

    /** Database primary key. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /** The location this spot belongs to. */
    @Column(name = "location_id", nullable = false)
    private Long locationId;

    /** The spot's name, e.g. "Example Farm shore". */
    @Column(nullable = false, length = 120)
    private String name;

    /** WGS84 latitude. */
    @Column(nullable = false)
    private double latitude;

    /** WGS84 longitude. */
    @Column(nullable = false)
    private double longitude;

    /** When to use this spot, or null. */
    @Column(name = "when_to_use", length = 80)
    private String whenToUse;

    /** The walk from the spot in minutes, or null when not recorded. */
    @Column(name = "walk_minutes")
    private Integer walkMinutes;

    /** Order in the list, 0 to 3. */
    @Column(nullable = false)
    private int position;
}
