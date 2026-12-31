package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.LocationSeasonEntity;
import com.gregochr.goldenhour.entity.LocationSeasonId;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Spring Data repository for {@link LocationSeasonEntity}.
 */
public interface LocationSeasonRepository extends JpaRepository<LocationSeasonEntity, LocationSeasonId> {

    /**
     * One place's links.
     *
     * @param locationId the place
     * @return its links, possibly empty
     */
    @Query("SELECT l FROM LocationSeasonEntity l WHERE l.id.locationId = :locationId")
    List<LocationSeasonEntity> findByLocation(@Param("locationId") Long locationId);

    /**
     * The seasons that at least one enabled place has.
     *
     * @return their ids
     */
    @Query("SELECT DISTINCT l.id.seasonId FROM LocationSeasonEntity l, LocationEntity loc "
            + "WHERE loc.id = l.id.locationId AND loc.enabled = true")
    List<Long> findSeasonIdsWithEnabledPlaces();

    /**
     * How many places have a season.
     *
     * @param seasonId the season
     * @return the number of links
     */
    @Query("SELECT COUNT(l) FROM LocationSeasonEntity l WHERE l.id.seasonId = :seasonId")
    long countBySeason(@Param("seasonId") Long seasonId);

    /**
     * Writes one link's note and nothing else.
     *
     * @param locationId the place
     * @param seasonId   the season
     * @param note       the note, or null to clear
     * @return rows updated (0 or 1)
     */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("UPDATE LocationSeasonEntity l SET l.note = :note "
            + "WHERE l.id.locationId = :locationId AND l.id.seasonId = :seasonId")
    int updateNote(@Param("locationId") Long locationId, @Param("seasonId") Long seasonId,
            @Param("note") String note);
}
