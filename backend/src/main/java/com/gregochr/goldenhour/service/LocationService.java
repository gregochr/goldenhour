package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.exception.RegionStateConflictException;
import com.gregochr.goldenhour.model.AddLocationRequest;
import com.gregochr.goldenhour.model.DrivePoint;
import com.gregochr.goldenhour.model.ParkingSpot;
import com.gregochr.goldenhour.model.PlaceSeason;
import com.gregochr.goldenhour.model.UpdateLocationRequest;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.RegionRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;
import java.util.Objects;

/**
 * Manages the persisted set of forecast locations.
 *
 * <p>Locations are managed exclusively via the REST API. The database is the sole
 * source of truth for location metadata. Disabled locations are excluded from
 * forecast runs.
 *
 * <p>The field checks and rules applied to a request before it is written are in {@link LocationFields}.
 */
@Service
public class LocationService {

    private static final Logger LOG = LoggerFactory.getLogger(LocationService.class);

    private final LocationRepository locationRepository;
    private final RegionRepository regionRepository;
    private final TideService tideService;
    private final LocationEnrichmentService locationEnrichmentService;
    private final NameNamespaceGuard nameGuard;
    private final SubRegionMembershipService subRegionMembership;
    private final ServedBriefingEpoch servedEpoch;
    private final UserDriveTimeWriter userDriveTimeWriter;
    private final RegionDriveTimeWriter regionDriveTimeWriter;
    private final ParkingSpotService parkingSpotService;
    private final PlaceSeasonService placeSeasonService;
    private final SeasonCalendar seasonCalendar;

    /**
     * Constructs a {@code LocationService}.
     *
     * @param locationRepository repository for {@link LocationEntity}
     * @param regionRepository   repository for {@link RegionEntity}
     * @param tideService        used to fetch tide extremes for coastal locations
     * @param locationEnrichmentService supplies the Open-Meteo snapped grid cell when a location
     *                                  is saved without one, or is moved
     * @param nameGuard          the shared name rules: a location name may not shadow a named area or an alias
     * @param subRegionMembership the only writer of which sub-region a location belongs to
     * @param servedEpoch bumped after commit on every location save, enable and failure reset
     * @param userDriveTimeWriter   discards every user's drive time to a location whose coordinates moved
     * @param regionDriveTimeWriter discards every region base's drive time to a moved location
     * @param parkingSpotService    reads and writes a location's other parking spots
     * @param placeSeasonService    checks and writes which seasons a location has
     * @param seasonCalendar        told when a location is added or switched, which changes the served seasons
     */
    public LocationService(LocationRepository locationRepository,
                           RegionRepository regionRepository,
                           TideService tideService,
                           LocationEnrichmentService locationEnrichmentService,
                           NameNamespaceGuard nameGuard,
                           SubRegionMembershipService subRegionMembership,
                           ServedBriefingEpoch servedEpoch,
                           UserDriveTimeWriter userDriveTimeWriter,
                           RegionDriveTimeWriter regionDriveTimeWriter,
                           ParkingSpotService parkingSpotService,
                           PlaceSeasonService placeSeasonService,
                           SeasonCalendar seasonCalendar) {
        this.placeSeasonService = placeSeasonService;
        this.seasonCalendar = seasonCalendar;
        this.parkingSpotService = parkingSpotService;
        this.userDriveTimeWriter = userDriveTimeWriter;
        this.regionDriveTimeWriter = regionDriveTimeWriter;
        this.nameGuard = nameGuard;
        this.subRegionMembership = subRegionMembership;
        this.servedEpoch = servedEpoch;
        this.locationRepository = locationRepository;
        this.regionRepository = regionRepository;
        this.tideService = tideService;
        this.locationEnrichmentService = locationEnrichmentService;
    }

    /**
     * Returns all persisted locations ordered alphabetically by name.
     *
     * @return list of location entities
     */
    public List<LocationEntity> findAll() {
        return locationRepository.findAllByOrderByNameAsc();
    }

    /**
     * Returns all enabled locations ordered alphabetically by name.
     *
     * @return list of enabled location entities
     */
    public List<LocationEntity> findAllEnabled() {
        return locationRepository.findAllByEnabledTrueOrderByNameAsc();
    }

    /**
     * Returns a location by its exact name.
     *
     * @param name the location name to look up
     * @return the matching {@link LocationEntity}
     * @throws java.util.NoSuchElementException if no location with that name exists
     */
    public LocationEntity findByName(String name) {
        return locationRepository.findByName(name)
                .orElseThrow(() -> new java.util.NoSuchElementException("No location named '" + name + "'"));
    }

    /**
     * Returns a location by its database ID.
     *
     * @param id the location primary key
     * @return the matching {@link LocationEntity}
     * @throws java.util.NoSuchElementException if no location with that ID exists
     */
    public LocationEntity findById(Long id) {
        return locationRepository.findById(id)
                .orElseThrow(() -> new java.util.NoSuchElementException("No location with id " + id));
    }

    /**
     * Adds a new location and persists it to the database.
     *
     * @param request the location details including name, coordinates, and metadata
     * @return the saved {@link LocationEntity}
     * @throws IllegalArgumentException if name is blank, lat/lon are out of range,
     *                                  or a location with the same name already exists
     */
    @Transactional
    public LocationEntity add(AddLocationRequest request) {
        String name = requireValidNewLocation(request);
        LocationFields.TypeSets types = LocationFields.typeSetsFor(request);

        RegionEntity region = resolveRegion(request.regionId());
        // A new location starts switched on, so it may not join a switched-off region.
        requireRegionOn(region);
        if (request.subRegionId() != null) {
            // Refuse a sub-region of another region BEFORE the location exists, so nothing is left half-made.
            subRegionMembership.requireAssignable(request.subRegionId(), region);
        }

        DrivePoint drivePoint = DrivePoint.parse(
                request.drivePointName(), request.drivePointLat(), request.drivePointLon());
        if (drivePoint != null) {
            drivePoint.requireWithinRangeOf(request.lat(), request.lon());
        }
        LocationFields.requireValidWalk(request.drivePointWalkMinutes(), drivePoint);
        List<ParkingSpot> spots = request.parkingSpots() == null
                ? List.of() : ParkingSpot.parseList(request.parkingSpots());
        ParkingSpot.requireFits(spots, request.lat(), request.lon(), drivePoint);
        Highlights highlights = resolveHighlights(request.seasons(), request.knownFor());
        LocationEntity entity = LocationFields.newLocationEntity(request, name, types, region, drivePoint);
        entity.setKnownFor(highlights.knownFor());
        LocationEntity saved = locationRepository.save(entity);
        servedEpoch.bump();
        writeSeasons(saved, highlights);
        if (!spots.isEmpty()) {
            parkingSpotService.replace(saved.getId(), spots);
        }
        if (request.subRegionId() != null) {
            subRegionMembership.assign(saved, request.subRegionId());
        }

        if (isCoastal(saved) && !tideService.hasStoredExtremes(saved.getId())) {
            tideService.fetchAndStoreTideExtremes(saved);
        }

        LOG.info("Added location '{}' ({}, {}) — type={}, solar={}, tide={}",
                saved.getName(), saved.getLat(), saved.getLon(),
                types.location(), types.solar(), types.tide());
        return saved;
    }

    /**
     * Rejects a new location whose name is blank, whose fields are out of range, or whose trimmed name is already
     * taken or shadows a named area or an alias. The checks run in this order, so the first failure is the one
     * the caller sees.
     *
     * @param request the new location's details
     * @return the name to store: the request's, trimmed
     * @throws IllegalArgumentException on the first failed check
     */
    private String requireValidNewLocation(AddLocationRequest request) {
        LocationFields.requireValidNewFields(request);
        String name = request.name().trim();
        if (locationRepository.existsByName(name)) {
            throw new IllegalArgumentException("A location named '" + name + "' already exists");
        }
        nameGuard.locationNameClash(name, null).ifPresent(clash -> {
            throw new IllegalArgumentException(clash);
        });
        return name;
    }

    /**
     * Updates metadata for an existing location.
     *
     * <p>If the location type changes to SEASCAPE,
     * tide data is fetched if not already stored.
     *
     * @param id      the location primary key
     * @param request the updated metadata
     * @return the updated {@link LocationEntity}
     * @throws java.util.NoSuchElementException if no location with that ID exists
     */
    @Transactional
    public LocationEntity update(Long id, UpdateLocationRequest request) {
        LocationEntity location = findById(id);
        PreviousPosition previous = PreviousPosition.of(location);

        applyName(location, request);
        LocationFields.applyCoordinates(location, request);
        LocationFields.applyTypes(location, request);
        boolean regionChanged = applyRegion(location, request);
        if (request.subRegionId() != null) {
            // Checked against the region as this same request leaves it, and before the save.
            subRegionMembership.requireAssignable(request.subRegionId(), location.getRegion());
        }
        applyMistProne(location, request);

        LocationFields.applyHeights(location, request);
        LocationFields.applyTidePoint(location, request);
        LocationFields.requireStoredTidePointNearPin(location, previous.lat(), previous.lon());
        LocationFields.DrivePointChange drivePointChange =
                LocationFields.resolveDrivePointChange(location, request);
        if (drivePointChange.next() != null) {
            // The drive point as this request leaves it, against the pin as this request leaves it.
            drivePointChange.next().requireWithinRangeOf(location.getLat(), location.getLon());
        }
        List<ParkingSpot> newSpots = resolveParkingSpots(location, request, previous, drivePointChange);
        Highlights highlights = resolveHighlights(request.seasons(), request.knownFor());

        boolean coordinatesMoved = Double.compare(previous.lat(), location.getLat()) != 0
                || Double.compare(previous.lon(), location.getLon()) != 0;
        refreshGridCell(location, coordinatesMoved);

        LocationEntity saved = locationRepository.save(location);
        if (newSpots != null) {
            parkingSpotService.replace(saved.getId(), newSpots);
        }
        writeSeasons(saved, highlights);
        if (request.knownFor() != null) {
            writeKnownFor(saved, highlights.knownFor());
        }
        propagateUpdate(saved, request, previous, regionChanged, drivePointChange);

        LOG.info("Updated location '{}' — type={}, solar={}, tide={}",
                saved.getName(), saved.getLocationType(), saved.getSolarEventType(),
                saved.getTideType());
        return saved;
    }

    /**
     * A request's seasons and "known for", checked before anything is written.
     *
     * @param seasons  note by season id, or null when the request names no seasons
     * @param knownFor the words to store, or null for none
     */
    private record Highlights(Map<Long, String> seasons, String knownFor) {
    }

    private Highlights resolveHighlights(List<PlaceSeason> seasons, String knownFor) {
        return new Highlights(seasons == null ? null : placeSeasonService.resolve(seasons),
                LocationFields.cleanKnownFor(knownFor));
    }

    private void writeSeasons(LocationEntity saved, Highlights highlights) {
        if (highlights.seasons() != null) {
            placeSeasonService.replace(saved.getId(), highlights.seasons());
        }
    }

    /** {@code known_for} is {@code updatable = false}: written here and onto the managed copy, never by save. */
    private void writeKnownFor(LocationEntity saved, String knownFor) {
        if (!Objects.equals(saved.getKnownFor(), knownFor)) {
            locationRepository.updateKnownFor(saved.getId(), knownFor);
            saved.setKnownFor(knownFor);
        }
    }

    /**
     * Checks the parking spots against the location as this request leaves it (so a pin move and a spot fix can be one
     * save) and returns the list to write. A request that names no list, moves no pin and touches no drive point
     * cannot break a rule, so the stored spots are not even read.
     *
     * @return the list the request replaces them with, or null when the request leaves them alone
     */
    private List<ParkingSpot> resolveParkingSpots(LocationEntity location, UpdateLocationRequest request,
            PreviousPosition previous, LocationFields.DrivePointChange drivePointChange) {
        List<ParkingSpot> requested = request.parkingSpots() == null
                ? null : ParkingSpot.parseList(request.parkingSpots());
        boolean pinMoved = Double.compare(previous.lat(), location.getLat()) != 0
                || Double.compare(previous.lon(), location.getLon()) != 0;
        if (requested == null && !pinMoved && !drivePointChange.changed()) {
            return null;
        }
        List<ParkingSpot> effective = requested != null ? requested : parkingSpotService.forLocation(location.getId());
        ParkingSpot.requireFits(effective, location.getLat(), location.getLon(), drivePointChange.next());
        return requested;
    }

    /**
     * A location's pin, routing point and effective tide point as they stood before an update touched them.
     *
     * @param lat       the pin latitude
     * @param lon       the pin longitude
     * @param routeLat  the routing point latitude (the drive point when there is one, else the pin)
     * @param routeLon  the routing point longitude
     * @param tidePoint the effective tide point
     */
    private record PreviousPosition(double lat, double lon, double routeLat, double routeLon,
                                    LocationEntity.TidePoint tidePoint) {

        /**
         * Snapshots a location's position. Read BEFORE the setters run, or the comparison is against the new
         * value and every coordinate edit looks like a no-op.
         *
         * @param location the location, not yet modified by the update
         * @return its position before the update
         */
        static PreviousPosition of(LocationEntity location) {
            return new PreviousPosition(location.getLat(), location.getLon(),
                    location.routingLat(), location.routingLon(), location.getEffectiveTidePoint());
        }
    }

    /**
     * Applies a rename — no cascade needed, forecast_evaluation references location by ID, so renaming is a
     * single-row update. A blank or unchanged name is ignored; a taken name, or one that shadows a named area
     * or an alias, is rejected.
     *
     * @param location the location being updated, mutated in place
     * @param request  the update request
     */
    private void applyName(LocationEntity location, UpdateLocationRequest request) {
        if (request.name() != null && !request.name().isBlank()
                && !request.name().equals(location.getName())) {
            String newName = request.name().trim();
            if (locationRepository.existsByName(newName)) {
                throw new IllegalArgumentException(
                        "A location named '" + newName + "' already exists.");
            }
            nameGuard.locationNameClash(newName, location.getId()).ifPresent(clash -> {
                throw new IllegalArgumentException(clash);
            });
            String oldName = location.getName();
            location.setName(newName);
            LOG.info("Renamed location '{}' → '{}'", oldName, newName);
        }
    }

    /**
     * Applies a region move when the request names a region.
     *
     * @param location the location being updated, mutated in place
     * @param request  the update request
     * @return true when the location's region actually changed; false when the request names none
     */
    private boolean applyRegion(LocationEntity location, UpdateLocationRequest request) {
        boolean regionChanged = false;
        if (request.regionId() != null) {
            RegionEntity newRegion = resolveRegion(request.regionId());
            regionChanged = location.getRegion() == null
                    || !location.getRegion().getId().equals(newRegion.getId());
            if (regionChanged && location.isEnabled()) {
                // Moving a switched-off location into a switched-off region is fine; a switched-on one is not.
                requireRegionOn(newRegion);
            }
            location.setRegion(newRegion);
        }
        return regionChanged;
    }

    /**
     * Applies the mist-prone flag when the request supplies it, logging a real change.
     *
     * @param location the location being updated, mutated in place
     * @param request  the update request
     */
    private static void applyMistProne(LocationEntity location, UpdateLocationRequest request) {
        if (request.mistProne() != null) {
            if (request.mistProne() != location.isMistProne()) {
                LOG.info("Location '{}' mist_prone {} → {}", location.getName(),
                        location.isMistProne(), request.mistProne());
            }
            location.setMistProne(request.mistProne());
        }
    }

    /**
     * Everything an update does after the row is saved: bumps the served epoch, writes a changed drive point,
     * discards drive times to a moved routing point, reconciles sub-region membership, and re-reads tides when
     * the effective tide point changed. Runs in this order.
     *
     * @param saved            the saved location
     * @param request          the update request
     * @param previous         the location's position before the update
     * @param regionChanged    whether the update moved the location to another region
     * @param drivePointChange what the update did to the drive point
     */
    private void propagateUpdate(LocationEntity saved, UpdateLocationRequest request, PreviousPosition previous,
                                 boolean regionChanged, LocationFields.DrivePointChange drivePointChange) {
        servedEpoch.bump();
        if (drivePointChange.changed()) {
            writeDrivePoint(saved, drivePointChange.next(), drivePointChange.walkMinutes());
        }
        // The point ORS routes to is the drive point when there is one, else the pin: a pin move behind a drive
        // point, or a drive point set to where the pin already was, changes nothing a stored drive time describes.
        if (Double.compare(previous.routeLat(), saved.routingLat()) != 0
                || Double.compare(previous.routeLon(), saved.routingLon()) != 0) {
            invalidateDriveTimes(saved);
        }

        // A region change strands a membership in a sub-region of the old region: drop it (and say so), then
        // honour a sub-region this same request names.
        if (regionChanged) {
            subRegionMembership.reconcileRegion(saved);
        }
        if (request.subRegionId() != null) {
            subRegionMembership.assign(saved, request.subRegionId());
        }

        if (isCoastal(saved) && !tideService.hasStoredExtremes(saved.getId())) {
            tideService.fetchAndStoreTideExtremes(saved);
        } else if (isCoastal(saved) && !previous.tidePoint().equals(saved.getEffectiveTidePoint())) {
            refetchTidesAfterCommit(saved);
        }
    }

    /**
     * Writes a changed drive point and walk through the column-scoped update, and onto the managed copy (the columns
     * are {@code updatable = false}, so {@code save} writes none of them).
     *
     * @param saved the saved location
     * @param next  the new drive point, or null to clear
     * @param walk  the walk from it, or null
     */
    private void writeDrivePoint(LocationEntity saved, DrivePoint next, Integer walk) {
        String name = next == null ? null : next.name();
        Double lat = next == null ? null : next.lat();
        Double lon = next == null ? null : next.lon();
        locationRepository.updateDrivePoint(saved.getId(), name, lat, lon, walk);
        saved.setDrivePointName(name);
        saved.setDrivePointLat(lat);
        saved.setDrivePointLon(lon);
        saved.setDrivePointWalkMinutes(walk);
        LOG.info("Location '{}' drive point {}, walk {}", saved.getName(),
                next == null ? "cleared" : "set to '" + next.name() + "'", walk == null ? "not recorded" : walk);
    }

    /**
     * Stamps {@code drive_target_changed_at} with now, on the row and on the managed copy. Used by a coordinate move
     * and by a re-enable (reach-scoped-card-plan D1a): the nightly roster reads only enabled places, so a place that
     * was off during a sweep must read PENDING, never UNROUTABLE, until it is measured again.
     *
     * @param saved the location whose routing destination changed or re-entered the roster
     */
    private void bumpDriveTargetChangedAt(LocationEntity saved) {
        LocalDateTime changedAt = LocalDateTime.now(ZoneOffset.UTC);
        locationRepository.updateDriveTargetChangedAt(saved.getId(), changedAt);
        // The column is updatable = false, so the managed copy would otherwise keep serving the old instant.
        saved.setDriveTargetChangedAt(changedAt);
    }

    /**
     * Records that a moved location is a new routing destination, and discards every drive time to the old one
     * (reach-scoped-card-plan D1a), in the caller's transaction.
     *
     * <p>Moving the pin (or, behind a drive point, the drive point itself) changes the point OpenRouteService routes
     * to, so each stored home and region-base drive time
     * describes a journey to somewhere else. They are deleted, and {@code drive_target_changed_at} is bumped, which
     * does two things: the location reads PENDING (kept in by a reach tier) rather than UNROUTABLE until it is
     * measured again, and {@code DriveTimeRefreshJob} re-measures every home that night with no other change. The
     * region matrix needs no trigger: its nightly job measures every base.
     *
     * @param saved the location that has just been saved with new coordinates
     */
    private void invalidateDriveTimes(LocationEntity saved) {
        bumpDriveTargetChangedAt(saved);
        userDriveTimeWriter.clearForLocation(saved.getId());
        regionDriveTimeWriter.clearForLocation(saved.getId());
        LOG.info("Location '{}' drive target changed — drive times to it discarded, to be re-measured",
                saved.getName());
    }

    /**
     * Re-reads tides for a coastal location whose effective tide point has just changed, once the edit has
     * committed, so the new point takes effect without waiting for the weekly refresh.
     *
     * <p>Runs after commit and in a transaction of its own, so a WorldTides failure can never roll back the
     * admin's edit; it is logged and the weekly refresh retries. With no transaction in progress it runs at once.
     *
     * @param saved the saved location
     */
    private void refetchTidesAfterCommit(LocationEntity saved) {
        Runnable refetch = () -> {
            try {
                tideService.fetchAndStoreTideExtremesInNewTransaction(saved);
            } catch (RuntimeException e) {
                LOG.warn("Tide re-read after a tide point change failed for '{}'; the weekly refresh will retry: {}",
                        saved.getName(), e.getMessage());
            }
        };
        if (TransactionSynchronizationManager.isSynchronizationActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    refetch.run();
                }
            });
        } else {
            refetch.run();
        }
    }

    /**
     * Brings the stored Open-Meteo grid cell into line with the location's coordinates.
     *
     * <p>Runs on two conditions, which are different problems with the same fix:
     * <ul>
     *   <li><b>The cell is absent.</b> Every location inserted by raw SQL arrives this way —
     *       V84's sixteen bluebell sites, V138's ten Heritage Coast entries, V143's Penshaw
     *       Monument. {@code gridLat}/{@code gridLng} are written only by {@link #addLocation},
     *       from the enrichment the admin Add-location form runs client-side, so a migration
     *       cannot populate them and nothing else ever did. Such a location is skipped by
     *       {@code GridCellStabilityService} and falls back to its own key in
     *       {@code BriefingService} instead of being deduplicated against neighbours in the same
     *       ~2 km cell.</li>
     *   <li><b>The coordinates moved.</b> Editing lat/lon used to leave the old cell in place,
     *       which is worse than the absent case: the location is then grouped, classified and
     *       deduplicated against a cell it is no longer in.</li>
     * </ul>
     *
     * <p>On a lookup failure the two cases part company, and the asymmetry is the point. If the
     * coordinates moved, the stored pair is now known-wrong and is CLEARED: absent means "excluded
     * from dedup and stability", which is degraded but honest, where stale means "confidently
     * grouped with a different place's weather". If the cell was merely absent to begin with,
     * nothing is lost by leaving it absent and the next save will try again.
     *
     * <p>Never fails the save. The grid cell is an optimisation — a coordinate correction must
     * still land when Open-Meteo is unreachable.
     *
     * @param location         the location being updated, mutated in place
     * @param coordinatesMoved whether this update changed lat or lon
     */
    private void refreshGridCell(LocationEntity location, boolean coordinatesMoved) {
        if (!coordinatesMoved && location.hasGridCell()) {
            return;
        }
        double[] cell = locationEnrichmentService.fetchGridCell(location.getLat(),
                location.getLon());
        if (cell != null) {
            location.setGridLat(cell[0]);
            location.setGridLng(cell[1]);
            LOG.info("Grid cell for '{}' set to {},{}", location.getName(), cell[0], cell[1]);
            return;
        }
        if (coordinatesMoved && location.hasGridCell()) {
            location.setGridLat(null);
            location.setGridLng(null);
            LOG.warn("Grid cell lookup failed for '{}' after a coordinate change — cleared the "
                    + "previous cell rather than leaving it pointing at the old position. It will "
                    + "be refetched on the next save.", location.getName());
            return;
        }
        LOG.warn("Grid cell lookup failed for '{}'; it remains without one.", location.getName());
    }

    /**
     * Toggles the enabled state of a location.
     *
     * <p>When re-enabling, also clears failure tracking fields. Switching a location on in a switched-off
     * region is refused with a {@link RegionStateConflictException} (HTTP 409), so a switched-on location never
     * sits in a switched-off region (data-tabs-redesign-plan D3). The region check and the write are not one
     * atomic step against a concurrent region toggle; accepted.
     *
     * @param id      the location primary key
     * @param enabled the new enabled state
     * @return the updated {@link LocationEntity}
     * @throws java.util.NoSuchElementException if no location with that ID exists
     * @throws RegionStateConflictException      if enabling while the location's region is switched off
     */
    @Transactional
    public LocationEntity setEnabled(Long id, boolean enabled) {
        LocationEntity saved = findById(id);
        if (enabled) {
            requireRegionOn(saved.getRegion());
        }
        // enabled and the failure columns are not updatable through the entity (see LocationEntity):
        // write them with scoped updates, and mirror that on the in-memory copy that is returned.
        boolean reEnabled = enabled && !saved.isEnabled();
        locationRepository.updateEnabled(saved.getId(), enabled);
        servedEpoch.bump();
        // Which seasons have an enabled place may have changed.
        seasonCalendar.invalidate();
        saved.setEnabled(enabled);
        if (reEnabled) {
            bumpDriveTargetChangedAt(saved);
        }
        if (enabled) {
            locationRepository.clearFailureState(saved.getId());
            saved.setConsecutiveFailures(0);
            saved.setDisabledReason(null);
            saved.setLastFailureAt(null);
        }
        LOG.info("Location '{}' {}", saved.getName(), enabled ? "enabled" : "disabled");
        return saved;
    }

    /**
     * Returns {@code true} if this location is coastal and tide data should be fetched.
     *
     * <p>A location is coastal when its tide type set is non-empty.
     *
     * @param location the location to check
     * @return {@code true} if the tide type set contains at least one preference
     */
    public boolean isCoastal(LocationEntity location) {
        return !location.getTideType().isEmpty();
    }

    /**
     * Resets the consecutive failure counter, last-failure time and disabled reason for a
     * location — and re-enables it if it was auto-disabled.
     *
     * <p>This is what the admin Locations alert's "Re-enable" button calls. A place is treated as
     * auto-disabled when it carries a {@code disabledReason}: only the scheduled-cycle auto-disable
     * (see {@link LocationFailureService}) writes one, whereas an admin's own disable through
     * {@link #setEnabled} leaves it null. So a reason means "re-enable it" and the place goes back
     * on the roster ({@code enabled = true}); a place with no reason that is disabled was switched
     * off by an admin on purpose and stays disabled, with only its counters cleared.
     *
     * <p>D3: a place that would be re-enabled (it carries a {@code disabledReason}) in a switched-off region is
     * refused with a {@link RegionStateConflictException} (HTTP 409, "Turn {region} on first.") <b>before any
     * write</b>, so the auto-disabled record, its reason and its failure counters all survive and it stays in the
     * Needs-attention list. Clearing the reason alone would silently turn it into a manually-disabled place. A
     * place with no reason is not re-enabled by this call, so it only has its counters cleared as before (in a
     * switched-off region that is legacy data the invariant no longer lets arise).
     *
     * @param name the location name to reset
     * @return the updated {@link LocationEntity}
     * @throws java.util.NoSuchElementException if no location with that name exists
     * @throws RegionStateConflictException      if it would be re-enabled while its region is switched off
     */
    @Transactional
    public LocationEntity resetFailures(String name) {
        LocationEntity saved = findByName(name);
        if (saved.getDisabledReason() != null) {
            requireRegionOn(saved.getRegion());
        }
        // enabled and the failure columns are not updatable through the entity (see LocationEntity):
        // write them with scoped updates, and mirror that on the in-memory copy that is returned.
        if (saved.getDisabledReason() != null) {
            boolean wasEnabled = saved.isEnabled();
            locationRepository.updateEnabled(saved.getId(), true);
            saved.setEnabled(true);
            if (!wasEnabled) {
                bumpDriveTargetChangedAt(saved);
            }
        }
        servedEpoch.bump();
        // A re-enabled place may bring its season back.
        seasonCalendar.invalidate();
        locationRepository.clearFailureState(saved.getId());
        saved.setConsecutiveFailures(0);
        saved.setDisabledReason(null);
        saved.setLastFailureAt(null);
        return saved;
    }

    /**
     * Whether a region is switched on; a location with no region is never held back.
     *
     * @param region the region, or null
     * @return {@code false} only for a present, switched-off region
     */
    private static boolean isRegionOn(RegionEntity region) {
        return region == null || region.isEnabled();
    }

    /**
     * Refuses a switched-on location in a switched-off region.
     *
     * @param region the region the location is in or is joining, or null
     * @throws RegionStateConflictException if the region is switched off
     */
    private static void requireRegionOn(RegionEntity region) {
        if (!isRegionOn(region)) {
            throw new RegionStateConflictException("Turn " + region.getName() + " on first.");
        }
    }

    /**
     * Resolves a region ID to a {@link RegionEntity}, or returns null if the ID is null.
     *
     * @param regionId the region primary key, or null
     * @return the matching region, or null
     * @throws java.util.NoSuchElementException if the ID is non-null but no region exists
     */
    private RegionEntity resolveRegion(Long regionId) {
        if (regionId == null) {
            return null;
        }
        return regionRepository.findById(regionId)
                .orElseThrow(() -> new java.util.NoSuchElementException(
                        "No region with id " + regionId));
    }
}
