package com.gregochr.goldenhour.entity;

import jakarta.persistence.Column;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

/**
 * Says a place has a season. Plain ids and no setters, like {@link LocationParkingSpotEntity}, so no save of a location
 * can touch them. A link that stays is never deleted and re-inserted: its key would still be held by the persistence
 * context, and the insert would be lost.
 */
@Entity
@Table(name = "location_season")
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class LocationSeasonEntity {

    /** The place and the season. */
    @EmbeddedId
    private LocationSeasonId id;

    /** An optional note, e.g. "Across the moor above Example Farm". */
    @Column(length = 90)
    private String note;
}
