package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.LocationParkingSpotEntity;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;

/**
 * Spring Data repository for {@link LocationParkingSpotEntity}.
 */
public interface LocationParkingSpotRepository extends JpaRepository<LocationParkingSpotEntity, Long> {

    /**
     * Returns one location's spots in list order.
     *
     * @param locationId the location
     * @return its spots, possibly empty
     */
    List<LocationParkingSpotEntity> findByLocationIdOrderByPositionAsc(Long locationId);

    /**
     * Returns every spot of every location, so the roster is labelled from one read.
     *
     * @return every spot, by location then position
     */
    List<LocationParkingSpotEntity> findAllByOrderByLocationIdAscPositionAsc();

    /**
     * Deletes every spot of one location in one statement, ahead of writing the new list: positions are unique, so
     * updating them in place would fail part-way.
     *
     * @param locationId the location
     * @return rows deleted
     */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("DELETE FROM LocationParkingSpotEntity s WHERE s.locationId = :locationId")
    int deleteByLocationId(@Param("locationId") Long locationId);
}
