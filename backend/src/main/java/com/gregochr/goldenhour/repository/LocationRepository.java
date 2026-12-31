package com.gregochr.goldenhour.repository;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.model.LocationNameRow;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;

/**
 * Spring Data repository for {@link LocationEntity}.
 */
public interface LocationRepository extends JpaRepository<LocationEntity, Long> {

    /**
     * Returns {@code true} if a location with the given name already exists.
     *
     * @param name location name to check
     * @return {@code true} if a matching row exists
     */
    boolean existsByName(String name);

    /**
     * Returns every location's id and name only (no collections, no region).
     *
     * @return the id and name of every location
     */
    @Query("SELECT new com.gregochr.goldenhour.model.LocationNameRow(l.id, l.name) FROM LocationEntity l")
    List<LocationNameRow> findAllNames();

    /**
     * Finds a location by its exact name.
     *
     * @param name the location name to look up
     * @return an {@link Optional} containing the entity if found
     */
    Optional<LocationEntity> findByName(String name);

    /**
     * Returns all locations ordered alphabetically by name.
     *
     * @return locations sorted by name ascending
     */
    List<LocationEntity> findAllByOrderByNameAsc();

    /**
     * Returns all enabled locations ordered alphabetically by name.
     *
     * @return enabled locations sorted by name ascending
     */
    List<LocationEntity> findAllByEnabledTrueOrderByNameAsc();

    /**
     * Returns the id of every enabled location, in no particular order: one flat statement, for the readers
     * that only need to know which members of an area are enabled.
     *
     * @return the enabled locations' ids
     */
    @Query("SELECT l.id FROM LocationEntity l WHERE l.enabled = true")
    List<Long> findEnabledIds();

    /**
     * Returns which of the given ids are locations (enabled or not): one flat statement, for a write that
     * must refuse an unknown id.
     *
     * @param ids the ids to look for
     * @return the ids that exist, in no particular order
     */
    @Query("SELECT l.id FROM LocationEntity l WHERE l.id IN :ids")
    List<Long> findExistingIds(@Param("ids") Collection<Long> ids);

    /**
     * Returns every enabled location that has a region, with the region fetched.
     *
     * <p>Ask's later-window roster: the Ready precompute builds its snapshot outside any transaction, where a
     * lazily-loaded region would be a {@code LazyInitializationException}. The inner join drops a location with no
     * region, which the briefing never walks for Ask.
     *
     * @return enabled locations with their regions loaded
     */
    @Query("SELECT l FROM LocationEntity l JOIN FETCH l.region WHERE l.enabled = true")
    List<LocationEntity> findEnabledFetchingRegion();

    /**
     * Returns the id, coordinates and elevation of every enabled location, in no particular order.
     *
     * <p>The neighbour guard's read: a projection, so the serve path pays one narrow query (memoised
     * for a minute by {@code LocationPointProvider}) rather than hydrating entities.
     *
     * @return one {@link LocationPoint} per enabled location
     */
    @Query("SELECT new com.gregochr.goldenhour.repository.LocationPoint("
            + "l.id, l.lat, l.lon, l.elevationMetres) FROM LocationEntity l WHERE l.enabled = true")
    List<LocationPoint> findEnabledPoints();

    /**
     * Returns every location missing an Open-Meteo grid cell, in name order.
     *
     * <p>Either column being null is enough. They are only ever written as a pair, so a row with
     * one of the two is not a state the code can produce — but a half-populated row would be
     * unusable to {@code LocationEntity.gridCellKey()} either way, and an OR costs nothing.
     *
     * @return locations with no grid cell, sorted by name ascending
     */
    List<LocationEntity> findByGridLatIsNullOrGridLngIsNullOrderByNameAsc();

    /**
     * Returns all locations where {@code bortle_class} has not yet been populated.
     *
     * <p>Used by the Bortle enrichment job to find locations pending enrichment.
     *
     * @return locations with a {@code null} Bortle class
     */
    List<LocationEntity> findByBortleClassIsNull();

    /**
     * Returns all enabled locations with a Bortle class at or below the given threshold.
     *
     * <p>Used by the aurora polling job to find dark-sky-eligible locations.
     * Locations with a {@code null} Bortle class are excluded.
     *
     * @param maxBortleClass the maximum Bortle class to include (inclusive)
     * @return enabled locations with {@code bortle_class <= maxBortleClass}
     */
    List<LocationEntity> findByBortleClassLessThanEqualAndEnabledTrue(int maxBortleClass);

    /**
     * Returns all enabled locations that have been enriched with a Bortle class.
     *
     * <p>Used by the astro conditions scorer to find all dark-sky-eligible locations
     * regardless of Bortle threshold.
     *
     * @return enabled locations with a non-null {@code bortle_class}
     */
    List<LocationEntity> findByBortleClassIsNotNullAndEnabledTrue();

    /**
     * Returns all enabled locations that have the {@code BLUEBELL} location type.
     *
     * <p>Used by the bluebell hot topic detector to find candidate locations
     * during bluebell season.
     *
     * @return enabled bluebell locations
     */
    @Query("SELECT l FROM LocationEntity l JOIN l.locationType lt"
            + " WHERE lt = com.gregochr.goldenhour.entity.LocationType.BLUEBELL"
            + " AND l.enabled = true")
    List<LocationEntity> findBluebellLocations();

    /**
     * Returns all enabled locations that have at least one tide type preference.
     *
     * <p>A non-empty {@code tideType} set indicates a coastal location where
     * tide data is relevant. Used by tide hot topic strategies to identify
     * which regions have coastal locations.
     *
     * @return enabled coastal locations (those with at least one tide type)
     */
    @Query("SELECT DISTINCT l FROM LocationEntity l JOIN l.tideType tt WHERE l.enabled = true")
    List<LocationEntity> findCoastalLocations();

    /**
     * Returns the most recent {@code drive_target_changed_at} across the whole location roster: the newest
     * moment any location became a new routing destination (its creation, or a coordinate move).
     *
     * <p>One query, so a caller deciding "has anything been added or moved" never needs to page through
     * locations or query per candidate. Scoped to every location, not just enabled ones, to match
     * the roster {@code DriveDurationService.measureForUser} actually measures against — that
     * method calls {@link #findAll()} with no {@code enabled} filter. It replaces a query for the newest
     * {@code created_at}, which saw a new location but not a moved one: a moved location's drive times are
     * deleted ({@code LocationService.update}), and it is this maximum that makes every home measure it again.
     *
     * <p>The column is a UTC wall-clock value when the application writes it
     * ({@code LocationService.add} sets it from {@code LocalDateTime.now(ZoneOffset.UTC)}, and
     * {@link #updateDriveTargetChangedAt} is handed the same), but
     * it is stored without a time zone (Postgres {@code timestamp without time zone}), and several
     * Flyway migrations (V84, V138, V143) insert location rows by raw SQL using the column default
     * {@code NOW()} instead of going through the application. Postgres's {@code NOW()} is
     * timezone-aware internally, but writing it into a zone-less column converts it to the
     * database session's {@code TimeZone} setting first — so treating every row in this column as
     * UTC (as {@code DriveTimeRefreshJob.usersNeedingRefresh} does) is only correct while every
     * writer's session runs in UTC, application and migration alike. Nothing in this repository
     * pins that; it is an environmental assumption, not an enforced one.
     *
     * @return the newest drive-target change, or {@code null} if the roster is empty
     */
    @Query("SELECT MAX(l.driveTargetChangedAt) FROM LocationEntity l")
    LocalDateTime findMaxDriveTargetChangedAt();

    /**
     * Records that a location's routing destination changed, touching no other column.
     * {@code LocationEntity.driveTargetChangedAt} is {@code updatable = false}, so this is its only writer after
     * the insert (the column-scoped writes invariant). It deliberately does not clear the persistence context:
     * {@code LocationService.update} calls it with the entity still managed and sets the in-memory field to the
     * same instant.
     *
     * @param id        the location id
     * @param changedAt UTC instant of the change
     * @return rows updated (0 or 1)
     */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("UPDATE LocationEntity l SET l.driveTargetChangedAt = :changedAt WHERE l.id = :id")
    int updateDriveTargetChangedAt(@Param("id") Long id, @Param("changedAt") LocalDateTime changedAt);

    /**
     * Sets or clears a location's drive point and the walk from it (reach-scoped-card-plan R1c, parking-spots-plan),
     * touching no other column, in one statement so no statement leaves a walk without a drive point. The four
     * {@code LocationEntity.drivePoint*} fields are {@code updatable = false}, so this is their only writer after
     * the insert (the column-scoped writes invariant). Like {@link #updateDriveTargetChangedAt} it does not clear
     * the persistence context: {@code LocationService.update} calls it with the entity still managed and sets the
     * in-memory fields to the same values.
     *
     * @param id   the location's primary key
     * @param name the drive point name, or null to clear
     * @param lat  the drive point latitude, or null to clear
     * @param lon  the drive point longitude, or null to clear
     * @param walk the walk from the drive point in minutes, or null when not recorded
     * @return rows updated (0 or 1)
     */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("UPDATE LocationEntity l SET l.drivePointName = :name, l.drivePointLat = :lat, l.drivePointLon = :lon, "
            + "l.drivePointWalkMinutes = :walk WHERE l.id = :id")
    int updateDrivePoint(@Param("id") Long id, @Param("name") String name, @Param("lat") Double lat,
            @Param("lon") Double lon, @Param("walk") Integer walk);

    /**
     * Writes what a location is known for and nothing else.
     *
     * @param id       the location's primary key
     * @param knownFor the words, or null to clear
     * @return rows updated (0 or 1)
     */
    @Transactional
    @Modifying(flushAutomatically = true)
    @Query("UPDATE LocationEntity l SET l.knownFor = :knownFor WHERE l.id = :id")
    int updateKnownFor(@Param("id") Long id, @Param("knownFor") String knownFor);

    /**
     * Records one counted failed scheduled cycle against an enabled location: sets the consecutive
     * failure count and the time of the failure and touches no other column.
     *
     * <p>Column-scoped on purpose. A whole-entity {@code save} would write every column, including
     * the tide, type and solar-event sets, from whatever copy the caller held, so it could undo an
     * admin's concurrent edit of the same place. The {@code enabled = true} guard makes the update
     * a no-op for a place an admin disabled mid-cycle.
     *
     * <p>The increment is done by the database, not computed by the caller from an entity read
     * earlier, so two writers can never overwrite each other with a stale absolute value. Read the
     * result back with {@link #findConsecutiveFailuresById}.
     *
     * @param id            the location id
     * @param lastFailureAt UTC time of this failure
     * @return rows updated (0 or 1)
     */
    @Modifying
    @Query("UPDATE LocationEntity l SET "
            + "l.consecutiveFailures = COALESCE(l.consecutiveFailures, 0) + 1, "
            + "l.lastFailureAt = :lastFailureAt WHERE l.id = :id AND l.enabled = true")
    int recordFailure(@Param("id") Long id, @Param("lastFailureAt") LocalDateTime lastFailureAt);

    /**
     * Reads the consecutive failure count straight from the database. A scalar projection, so it
     * never returns a value cached in the persistence context: after {@link #recordFailure} it is
     * the number that update produced.
     *
     * @param id the location id
     * @return the stored count, or {@code null} if the column is null
     */
    @Query("SELECT l.consecutiveFailures FROM LocationEntity l WHERE l.id = :id")
    Integer findConsecutiveFailuresById(@Param("id") Long id);

    /**
     * Auto-disables an enabled location: sets {@code enabled = false}, the reason, the consecutive
     * failure count and the time of the last failure, and touches no other column.
     *
     * @param id            the location id
     * @param failureCount  the consecutive failure count that tripped the disable
     * @param lastFailureAt UTC time of the failure that tripped it
     * @param reason        the fixed-shape reason shown on the admin Locations alerts
     * @return rows updated (0 or 1)
     */
    @Modifying
    @Query("UPDATE LocationEntity l SET l.enabled = false, l.consecutiveFailures = :failureCount, "
            + "l.lastFailureAt = :lastFailureAt, l.disabledReason = :reason "
            + "WHERE l.id = :id AND l.enabled = true")
    int autoDisable(@Param("id") Long id, @Param("failureCount") int failureCount,
            @Param("lastFailureAt") LocalDateTime lastFailureAt, @Param("reason") String reason);

    /**
     * Counts the switched-on locations in one region. Backs the region-off guard: a region may only be turned
     * off when this is zero.
     *
     * @param regionId the region primary key
     * @return how many locations in that region have {@code enabled = true}
     */
    @Query("SELECT COUNT(l) FROM LocationEntity l WHERE l.region.id = :regionId AND l.enabled = true")
    long countEnabledInRegion(@Param("regionId") Long regionId);

    /**
     * Sets {@code enabled} on one location and touches no other column. {@code enabled} is
     * {@code updatable = false} on the entity, so this (and {@link #autoDisable}) are its only
     * writers after the insert: no whole-entity save or detached merge can flip it.
     *
     * @param id      the location id
     * @param enabled the new state
     * @return rows updated (0 or 1)
     */
    @Transactional
    @Modifying
    @Query("UPDATE LocationEntity l SET l.enabled = :enabled WHERE l.id = :id")
    int updateEnabled(@Param("id") Long id, @Param("enabled") boolean enabled);

    /**
     * Sets the Open-Meteo grid cell of one location and touches no other column. For writers that
     * hold a possibly stale, detached snapshot and must not rewrite what an admin has since edited.
     *
     * @param id      the location id
     * @param gridLat snapped grid latitude
     * @param gridLng snapped grid longitude
     * @return rows updated (0 or 1)
     */
    @Transactional
    @Modifying
    @Query("UPDATE LocationEntity l SET l.gridLat = :gridLat, l.gridLng = :gridLng WHERE l.id = :id")
    int updateGridCell(@Param("id") Long id, @Param("gridLat") double gridLat,
            @Param("gridLng") double gridLng);

    /**
     * Stores the looked-up surface height of one location with the coordinates it was read for, touching no other
     * column. The three {@code LocationEntity.surfaceHeight*} fields are {@code updatable = false}, so this is
     * their only writer after the insert (the column-scoped writes invariant). It writes only while the place is
     * still at those coordinates: one moved during the lookup is left alone, to be looked up again.
     *
     * @param id     the location id
     * @param lat    the latitude the height was looked up for
     * @param lon    the longitude the height was looked up for
     * @param metres the surface height in metres
     * @return rows updated (0 when the place has moved or gone)
     */
    @Transactional
    @Modifying
    @Query("UPDATE LocationEntity l SET l.surfaceHeightMetres = :metres, l.surfaceHeightLat = :lat, "
            + "l.surfaceHeightLon = :lon WHERE l.id = :id AND l.lat = :lat AND l.lon = :lon")
    int updateSurfaceHeight(@Param("id") Long id, @Param("lat") double lat, @Param("lon") double lon,
            @Param("metres") double metres);

    /**
     * Sets the measured sky brightness and Bortle class of one location and touches no other column.
     *
     * @param id                the location id
     * @param skyBrightnessSqm  sky quality reading in magnitudes per square arcsecond
     * @param bortleClass       Bortle class
     * @return rows updated (0 or 1)
     */
    @Transactional
    @Modifying
    @Query("UPDATE LocationEntity l SET l.skyBrightnessSqm = :skyBrightnessSqm, "
            + "l.bortleClass = :bortleClass WHERE l.id = :id")
    int updateSkyBrightness(@Param("id") Long id,
            @Param("skyBrightnessSqm") Double skyBrightnessSqm,
            @Param("bortleClass") Integer bortleClass);

    /**
     * Clears the whole failure state of one location: counter to zero, last-failure time and
     * disabled reason to null. Used when an admin re-enables a place or resets its failures; those
     * columns are {@code updatable = false} on the entity, so this is the only way to clear them.
     * It does not touch {@code enabled}, which the caller sets through the entity.
     *
     * @param id the location id
     * @return rows updated (0 or 1)
     */
    @Modifying
    @Query("UPDATE LocationEntity l SET l.consecutiveFailures = 0, l.lastFailureAt = NULL, "
            + "l.disabledReason = NULL WHERE l.id = :id")
    int clearFailureState(@Param("id") Long id);

    /**
     * Resets the consecutive failure count to zero for every enabled location in the given set
     * whose count is above zero. The time of the last failure is left as the historical fact it is.
     *
     * @param ids the location ids that got through a scheduled cycle
     * @return rows updated
     */
    @Modifying
    @Query("UPDATE LocationEntity l SET l.consecutiveFailures = 0 "
            + "WHERE l.id IN :ids AND l.enabled = true AND l.consecutiveFailures > 0")
    int resetFailureCounts(@Param("ids") Collection<Long> ids);
}
