package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.EqualsAndHashCode;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.io.Serializable;

/**
 * The key of a place-to-season link.
 */
@Embeddable
@Getter
@EqualsAndHashCode
@NoArgsConstructor
@AllArgsConstructor
public class LocationSeasonId implements Serializable {

    /** The place. */
    @Column(name = "location_id", nullable = false)
    private Long locationId;

    /** The season. */
    @Column(name = "season_id", nullable = false)
    private Long seasonId;
}
