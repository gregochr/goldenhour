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
     * Deletes every link of one place in one statement, ahead of writing the new set.
     *
     * @param locationId the place
     * @return rows deleted
     */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM LocationSeasonEntity l WHERE l.id.locationId = :locationId")
    int deleteByLocation(@Param("locationId") Long locationId);
}
