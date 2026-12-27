package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.entity.TripPlanEntity;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.Repository;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

/**
 * Reads and writes {@code trip_plan} and {@code trip_plan_place} (V246). Every query names the reader or a plan
 * id already read for the reader.
 *
 * <p>Extends the bare {@code Repository} marker so there is no {@code save}; the trip plan service is the only
 * caller of the writers, and takes the reader's row lock before adding or removing.
 */
@org.springframework.stereotype.Repository
public interface TripPlanRepository extends Repository<TripPlanEntity, Long> {

    /**
     * A reader's plan for one window.
     *
     * @param userId    the reader
     * @param eventDate the date
     * @param eventType SUNRISE or SUNSET
     * @return the plan, or empty
     */
    Optional<TripPlanEntity> findByUserIdAndEventDateAndEventType(Long userId, LocalDate eventDate,
            TargetType eventType);

    /**
     * A reader's plans on or after a date, earliest first, sunrise before sunset.
     *
     * @param userId the reader
     * @param from   the first date
     * @return the plans
     */
    @Query("select p from TripPlanEntity p where p.userId = :userId and p.eventDate >= :from "
            + "order by p.eventDate, p.eventType")
    List<TripPlanEntity> findFrom(@Param("userId") Long userId, @Param("from") LocalDate from);

    /**
     * The ids of a reader's plans dated before a date.
     *
     * @param userId the reader
     * @param before the first date to keep
     * @return the plan ids
     */
    @Query("select p.id from TripPlanEntity p where p.userId = :userId and p.eventDate < :before")
    List<Long> findIdsBefore(@Param("userId") Long userId, @Param("before") LocalDate before);

    /**
     * The places in some plans, in the order added.
     *
     * @param planIds the plans
     * @return the rows
     */
    @Query("select new com.gregochr.goldenhour.repository.TripPlanRepository$PlaceRow(p.tripPlanId, "
            + "p.locationId) from TripPlanPlaceEntity p where p.tripPlanId in :planIds order by p.addedAt, p.id")
    List<PlaceRow> findPlaces(@Param("planIds") Collection<Long> planIds);

    /**
     * One place of one plan.
     *
     * @param tripPlanId the plan
     * @param locationId the place
     */
    record PlaceRow(Long tripPlanId, Long locationId) {
    }

    /**
     * Creates an empty plan.
     *
     * @param userId    the reader
     * @param eventDate the date
     * @param eventType SUNRISE or SUNSET, by name
     * @param createdAt when
     * @return rows inserted (1)
     */
    @Modifying(flushAutomatically = true)
    @Transactional
    @Query(value = "INSERT INTO trip_plan (user_id, event_date, event_type, created_at) "
            + "VALUES (:userId, :eventDate, :eventType, :createdAt)", nativeQuery = true)
    int insertPlan(@Param("userId") Long userId, @Param("eventDate") LocalDate eventDate,
            @Param("eventType") String eventType, @Param("createdAt") Instant createdAt);

    /**
     * Adds one place to a plan.
     *
     * @param tripPlanId the plan
     * @param locationId the place
     * @param addedAt    when
     * @return rows inserted (1)
     */
    @Modifying(flushAutomatically = true)
    @Transactional
    @Query(value = "INSERT INTO trip_plan_place (trip_plan_id, location_id, added_at) "
            + "VALUES (:tripPlanId, :locationId, :addedAt)", nativeQuery = true)
    int insertPlace(@Param("tripPlanId") Long tripPlanId, @Param("locationId") Long locationId,
            @Param("addedAt") Instant addedAt);

    /**
     * Removes one place from a plan.
     *
     * @param tripPlanId the plan
     * @param locationId the place
     * @return rows deleted
     */
    @Modifying(flushAutomatically = true)
    @Transactional
    @Query("delete from TripPlanPlaceEntity p where p.tripPlanId = :tripPlanId and p.locationId = :locationId")
    int deletePlace(@Param("tripPlanId") Long tripPlanId, @Param("locationId") Long locationId);

    /**
     * Removes every place of some plans (local H2 has no cascade).
     *
     * @param planIds the plans
     * @return rows deleted
     */
    @Modifying(flushAutomatically = true)
    @Transactional
    @Query("delete from TripPlanPlaceEntity p where p.tripPlanId in :planIds")
    int deletePlacesOf(@Param("planIds") Collection<Long> planIds);

    /**
     * Removes some plans.
     *
     * @param planIds the plans
     * @return rows deleted
     */
    @Modifying(flushAutomatically = true)
    @Transactional
    @Query("delete from TripPlanEntity p where p.id in :planIds")
    int deletePlans(@Param("planIds") Collection<Long> planIds);

    /**
     * Records that a plan's page opened by itself; only the first call writes.
     *
     * @param planId the plan
     * @param at     when
     * @return rows written
     */
    @Modifying(flushAutomatically = true)
    @Transactional
    @Query("update TripPlanEntity p set p.openedAt = :at where p.id = :planId and p.openedAt is null")
    int markOpened(@Param("planId") Long planId, @Param("at") Instant at);

    /**
     * Records that "How was it?" is finished with; only the first call writes.
     *
     * @param planId the plan
     * @param at     when
     * @return rows written
     */
    @Modifying(flushAutomatically = true)
    @Transactional
    @Query("update TripPlanEntity p set p.outcomeDoneAt = :at where p.id = :planId and p.outcomeDoneAt is null")
    int markOutcomeDone(@Param("planId") Long planId, @Param("at") Instant at);
}
