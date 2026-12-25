package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.exception.RegionStateConflictException;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.AddLocationRequest;
import com.gregochr.goldenhour.model.DrivePoint;
import com.gregochr.goldenhour.model.UpdateLocationRequest;
import com.gregochr.goldenhour.repository.LocationRepository;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.util.GeoUtils;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Manages the persisted set of forecast locations.
 *
 * <p>Locations are managed exclusively via the REST API. The database is the sole
 * source of truth for location metadata. Disabled locations are excluded from
 * forecast runs.
 */
@Service
public class LocationService {

    private static final Logger LOG = LoggerFactory.getLogger(LocationService.class);

    /** Lowest accepted elevation or valley-floor height in metres. */
    private static final int MIN_HEIGHT_M = -50;

    /** Highest accepted elevation or valley-floor height in metres. */
    private static final int MAX_HEIGHT_M = 1500;

    /** The valley floor must lie within this distance of the location, in kilometres. */
    private static final double MAX_FLOOR_DISTANCE_KM = 10.0;

    /**
     * Furthest a tide point may sit from the location's pin. A tide point is a neighbouring coastal point a few
     * kilometres away that WorldTides models better than the pin's own cell; 25 km is generous for that and
     * rejects a mistyped coordinate or a point on another stretch of coast.
     */
    private static final double MAX_TIDE_POINT_DISTANCE_KM = 25.0;

    private static final double MIN_LAT = -90.0;
    private static final double MAX_LAT = 90.0;
    private static final double MIN_LON = -180.0;
    private static final double MAX_LON = 180.0;
    private static final String LATITUDE_OUT_OF_RANGE = "Latitude must be between -90 and 90";
    private static final String LONGITUDE_OUT_OF_RANGE = "Longitude must be between -180 and 180";

    private final LocationRepository locationRepository;
    private final RegionRepository regionRepository;
    private final TideService tideService;
    private final LocationEnrichmentService locationEnrichmentService;
    private final NameNamespaceGuard nameGuard;
    private final SubRegionMembershipService subRegionMembership;
    private final ServedBriefingEpoch servedEpoch;
    private final UserDriveTimeWriter userDriveTimeWriter;
    private final RegionDriveTimeWriter regionDriveTimeWriter;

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
     */
    public LocationService(LocationRepository locationRepository,
                           RegionRepository regionRepository,
                           TideService tideService,
                           LocationEnrichmentService locationEnrichmentService,
                           NameNamespaceGuard nameGuard,
                           SubRegionMembershipService subRegionMembership,
                           ServedBriefingEpoch servedEpoch,
                           UserDriveTimeWriter userDriveTimeWriter,
                           RegionDriveTimeWriter regionDriveTimeWriter) {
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
        requireValidNewLocation(request);
        TypeSets types = typeSetsFor(request);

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
        LocationEntity saved = locationRepository.save(newLocationEntity(request, types, region, drivePoint));
        servedEpoch.bump();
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
     * Rejects a new location whose name is blank, whose coordinates are out of range, or whose name is already
     * taken or shadows a named area or an alias. The checks run in this order, so the first failure is the one
     * the caller sees.
     *
     * @param request the new location's details
     * @throws IllegalArgumentException on the first failed check
     */
    private void requireValidNewLocation(AddLocationRequest request) {
        if (request.name() == null || request.name().isBlank()) {
            throw new IllegalArgumentException("Location name must not be blank");
        }
        if (!Double.isFinite(request.lat()) || request.lat() < MIN_LAT || request.lat() > MAX_LAT) {
            throw new IllegalArgumentException(LATITUDE_OUT_OF_RANGE);
        }
        if (!Double.isFinite(request.lon()) || request.lon() < MIN_LON || request.lon() > MAX_LON) {
            throw new IllegalArgumentException(LONGITUDE_OUT_OF_RANGE);
        }
        requireWithinIfPresent(request.gridLat(), MAX_LAT, LATITUDE_OUT_OF_RANGE);
        requireWithinIfPresent(request.gridLng(), MAX_LON, LONGITUDE_OUT_OF_RANGE);
        requireFiniteIfPresent(request.skyBrightnessSqm(), "Sky brightness must be a number");
        if (locationRepository.existsByName(request.name())) {
            throw new IllegalArgumentException("A location named '" + request.name() + "' already exists");
        }
        nameGuard.locationNameClash(request.name().trim(), null).ifPresent(clash -> {
            throw new IllegalArgumentException(clash);
        });
    }

    /**
     * Rejects an optional coordinate that is present but not within {@code ±limit}; null is left alone.
     *
     * @param value   the coordinate, or null
     * @param limit   the largest magnitude allowed
     * @param message the refusal
     * @throws IllegalArgumentException if the value is out of range or not finite (HTTP 400)
     */
    private static void requireWithinIfPresent(Double value, double limit, String message) {
        // Asked as "inside the limit", so NaN (which compares false) is outside it.
        if (value != null && !(Math.abs(value) <= limit)) {
            throw new IllegalArgumentException(message);
        }
    }

    /**
     * Rejects an optional number that is present but {@code NaN} or infinite; null is left alone.
     *
     * @param value   the number, or null
     * @param message the refusal
     * @throws IllegalArgumentException if the value is not finite (HTTP 400)
     */
    private static void requireFiniteIfPresent(Double value, String message) {
        if (value != null && !Double.isFinite(value)) {
            throw new IllegalArgumentException(message);
        }
    }

    /**
     * The solar-event, location and tide type sets a new location is created with.
     *
     * @param solar    the solar events it is forecast for
     * @param location what kind of place it is
     * @param tide     the tide states it is wanted at (empty unless it is a SEASCAPE)
     */
    private record TypeSets(Set<SolarEventType> solar, Set<LocationType> location, Set<TideType> tide) {
    }

    /**
     * Resolves the type sets of a new location from the request, applying the defaults (sunrise and sunset,
     * LANDSCAPE, no tides). Each set is a fresh mutable {@link HashSet} copy.
     *
     * @param request the new location's details
     * @return the resolved type sets
     */
    private static TypeSets typeSetsFor(AddLocationRequest request) {
        Set<SolarEventType> solarEventTypes = request.solarEventTypes() != null
                && !request.solarEventTypes().isEmpty()
                ? new HashSet<>(request.solarEventTypes())
                : new HashSet<>(Set.of(SolarEventType.SUNRISE, SolarEventType.SUNSET));
        Set<LocationType> locationTypes = request.locationTypes() != null
                && !request.locationTypes().isEmpty()
                ? new HashSet<>(request.locationTypes())
                : new HashSet<>(Set.of(LocationType.LANDSCAPE));
        Set<TideType> tideTypes = request.tideTypes() != null
                ? new HashSet<>(request.tideTypes()) : new HashSet<>();

        // Force empty set when not SEASCAPE. Tested with contains() rather than equality:
        // a site can be coastal AND something else (a wooded clifftop is [SEASCAPE, WOODLAND]),
        // and an equality test would strip the tides off every such location.
        if (!locationTypes.contains(LocationType.SEASCAPE)) {
            tideTypes = new HashSet<>();
        }
        return new TypeSets(solarEventTypes, locationTypes, tideTypes);
    }

    /**
     * Builds the entity for a new location from the request and the pieces already resolved from it.
     *
     * @param request    the new location's details
     * @param types      the resolved type sets
     * @param region     the resolved region
     * @param drivePoint the parsed drive point, or null for none
     * @return the unsaved entity
     */
    private static LocationEntity newLocationEntity(AddLocationRequest request, TypeSets types,
                                                    RegionEntity region, DrivePoint drivePoint) {
        LocalDateTime createdAt = LocalDateTime.now(ZoneOffset.UTC);
        return LocationEntity.builder()
                .name(request.name())
                .lat(request.lat())
                .lon(request.lon())
                .solarEventType(types.solar())
                .locationType(types.location())
                .tideType(types.tide())
                .region(region)
                .bortleClass(request.bortleClass())
                .skyBrightnessSqm(request.skyBrightnessSqm())
                .elevationMetres(request.elevationMetres())
                .gridLat(request.gridLat())
                .gridLng(request.gridLng())
                .overlooksWater(request.overlooksWater() != null && request.overlooksWater())
                .mistProne(request.mistProne() != null && request.mistProne())
                .coastalTidal(request.coastalTidal() != null && request.coastalTidal())
                .createdAt(createdAt)
                // The routing point is new, so no drive time can describe it yet.
                .driveTargetChangedAt(createdAt)
                .drivePointName(drivePoint == null ? null : drivePoint.name())
                .drivePointLat(drivePoint == null ? null : drivePoint.lat())
                .drivePointLon(drivePoint == null ? null : drivePoint.lon())
                .build();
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
        applyCoordinates(location, request);
        applyTypes(location, request);
        boolean regionChanged = applyRegion(location, request);
        if (request.subRegionId() != null) {
            // Checked against the region as this same request leaves it, and before the save.
            subRegionMembership.requireAssignable(request.subRegionId(), location.getRegion());
        }
        applyMistProne(location, request);

        applyHeights(location, request);
        applyTidePoint(location, request);
        requireStoredTidePointNearPin(location, previous.lat(), previous.lon());
        DrivePointChange drivePointChange = resolveDrivePointChange(location, request);
        if (drivePointChange.next() != null) {
            // The drive point as this request leaves it, against the pin as this request leaves it.
            drivePointChange.next().requireWithinRangeOf(location.getLat(), location.getLon());
        }

        boolean coordinatesMoved = Double.compare(previous.lat(), location.getLat()) != 0
                || Double.compare(previous.lon(), location.getLon()) != 0;
        refreshGridCell(location, coordinatesMoved);

        LocationEntity saved = locationRepository.save(location);
        propagateUpdate(saved, request, previous, regionChanged, drivePointChange);

        LOG.info("Updated location '{}' — type={}, solar={}, tide={}",
                saved.getName(), saved.getLocationType(), saved.getSolarEventType(),
                saved.getTideType());
        return saved;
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
     * Applies the pin's latitude and longitude, each range-checked, when the request supplies them.
     *
     * @param location the location being updated, mutated in place
     * @param request  the update request
     */
    private static void applyCoordinates(LocationEntity location, UpdateLocationRequest request) {
        if (request.lat() != null) {
            if (!Double.isFinite(request.lat()) || request.lat() < MIN_LAT || request.lat() > MAX_LAT) {
                throw new IllegalArgumentException(LATITUDE_OUT_OF_RANGE);
            }
            location.setLat(request.lat());
        }
        if (request.lon() != null) {
            if (!Double.isFinite(request.lon()) || request.lon() < MIN_LON || request.lon() > MAX_LON) {
                throw new IllegalArgumentException(LONGITUDE_OUT_OF_RANGE);
            }
            location.setLon(request.lon());
        }
    }

    /**
     * Applies the solar-event, location and tide type sets of an update, enforcing "no tides unless SEASCAPE".
     *
     * @param location the location being updated, mutated in place
     * @param request  the update request
     */
    private static void applyTypes(LocationEntity location, UpdateLocationRequest request) {
        if (request.solarEventTypes() != null) {
            location.setSolarEventType(new HashSet<>(request.solarEventTypes()));
        }

        if (request.locationTypes() != null) {
            if (request.locationTypes().isEmpty()) {
                // Reject rather than ignore. Silently keeping the old types would hide a UI that
                // had let every chip be deselected, and silently writing an empty set would drop
                // the location out of every evaluation lane at once — invisible until nothing
                // was ever forecast for it again.
                throw new IllegalArgumentException("A location must have at least one type");
            }
            location.setLocationType(new HashSet<>(request.locationTypes()));
        }

        if (request.tideTypes() != null) {
            // Force empty set when not SEASCAPE
            if (!location.getLocationType().contains(LocationType.SEASCAPE)) {
                location.setTideType(new HashSet<>());
            } else {
                location.setTideType(new HashSet<>(request.tideTypes()));
            }
        }

        // A type change ALONE must still enforce "no tides unless SEASCAPE". The block above only
        // runs when the caller supplied tideTypes, so a partial update that drops SEASCAPE without
        // mentioning tides used to leave them behind — and isCoastal() is defined as a non-empty
        // tide set, so the now-inland location stayed coastal forever: billed WorldTides fetches,
        // and BriefingSlotBuilder overriding its verdict to STANDDOWN on a tide alignment it can
        // never satisfy. Scoped to requests that actually changed the types, because running it
        // unconditionally would blank any legacy non-SEASCAPE row carrying tide preferences on an
        // edit that never touched types.
        if (request.locationTypes() != null
                && !location.getLocationType().contains(LocationType.SEASCAPE)) {
            location.setTideType(new HashSet<>());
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
                                 boolean regionChanged, DrivePointChange drivePointChange) {
        servedEpoch.bump();
        if (drivePointChange.changed()) {
            writeDrivePoint(saved, drivePointChange.next());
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
     * What an update does to a location's drive point.
     *
     * @param changed whether the stored drive point differs from {@code next}
     * @param next    the drive point after the update, or null for none
     */
    private record DrivePointChange(boolean changed, DrivePoint next) {
    }

    /**
     * Reads the drive-point fields of an update (reach-scoped-card-plan R1c), mirroring the tide point: all three
     * values or none, {@code clearDrivePoint} alone nulls them and is rejected alongside any value, all null means
     * "don't change". Every failure is an {@link IllegalArgumentException} (HTTP 400). Mutates nothing.
     *
     * @param location the location being updated, with this request's other fields applied
     * @param request  the update request
     * @return whether the stored drive point changes, and what it becomes
     */
    private DrivePointChange resolveDrivePointChange(LocationEntity location, UpdateLocationRequest request) {
        DrivePoint requested = DrivePoint.parse(
                request.drivePointName(), request.drivePointLat(), request.drivePointLon());
        boolean clear = Boolean.TRUE.equals(request.clearDrivePoint());
        if (clear && requested != null) {
            throw new IllegalArgumentException("Clear the drive point or set it, not both");
        }
        DrivePoint current = location.hasDrivePoint()
                ? new DrivePoint(location.getDrivePointName(), location.getDrivePointLat(),
                        location.getDrivePointLon())
                : null;
        if (clear) {
            return new DrivePointChange(current != null, null);
        }
        if (requested == null) {
            return new DrivePointChange(false, current);
        }
        return new DrivePointChange(!requested.equals(current), requested);
    }

    /**
     * Writes a changed drive point through the column-scoped update, and onto the managed copy (the columns are
     * {@code updatable = false}, so {@code save} writes none of them).
     *
     * @param saved the saved location
     * @param next  the new drive point, or null to clear
     */
    private void writeDrivePoint(LocationEntity saved, DrivePoint next) {
        String name = next == null ? null : next.name();
        Double lat = next == null ? null : next.lat();
        Double lon = next == null ? null : next.lon();
        locationRepository.updateDrivePoint(saved.getId(), name, lat, lon);
        saved.setDrivePointName(name);
        saved.setDrivePointLat(lat);
        saved.setDrivePointLon(lon);
        LOG.info("Location '{}' drive point {}", saved.getName(),
                next == null ? "cleared" : "set to '" + next.name() + "'");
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
     * Applies the viewpoint elevation and valley-floor fields of an update (inversion v2 Phase 1-pre).
     *
     * <p>All null means "don't change". Runs after the coordinates are applied, so the distance check uses
     * the coordinates as this same request leaves them. A coordinate change touches neither height.
     * Every failure is an {@link IllegalArgumentException} (HTTP 400).
     *
     * @param location the location being updated, mutated in place
     * @param request  the update request
     */
    private void applyHeights(LocationEntity location, UpdateLocationRequest request) {
        if (request.elevationMetres() != null) {
            requireHeight(request.elevationMetres(), "Elevation");
            location.setElevationMetres(request.elevationMetres());
        }

        Integer floorMetres = request.valleyFloorMetres();
        Double floorLat = request.valleyFloorLat();
        Double floorLng = request.valleyFloorLng();
        int present = countPresent(floorMetres, floorLat, floorLng);
        if (Boolean.TRUE.equals(request.clearValleyFloor())) {
            clearValleyFloor(location, present);
            return;
        }
        if (present == 0) {
            return;
        }
        if (floorMetres == null || floorLat == null || floorLng == null) {
            throw new IllegalArgumentException(
                    "A valley floor needs its height, latitude and longitude together");
        }
        boolean differs = !floorMetres.equals(location.getValleyFloorMetres())
                || !floorLat.equals(location.getValleyFloorLat())
                || !floorLng.equals(location.getValleyFloorLng());
        if (differs) {
            requireValleyFloorPlacement(location, floorMetres, floorLat, floorLng);
        }
        location.setValleyFloorMetres(floorMetres);
        location.setValleyFloorLat(floorLat);
        location.setValleyFloorLng(floorLng);
    }

    /**
     * Counts how many of the given request values were actually supplied, so the "all, none, or clear — never a
     * mixture" rules of the valley floor and the tide point can be checked.
     *
     * @param values the optional request values
     * @return how many are non-null
     */
    private static int countPresent(Object... values) {
        int present = 0;
        for (Object value : values) {
            if (value != null) {
                present++;
            }
        }
        return present;
    }

    /**
     * Clears the valley floor. {@code clearValleyFloor} alone nulls all three fields and is rejected alongside
     * any of them.
     *
     * @param location the location being updated, mutated in place
     * @param present  how many of the three valley-floor values the request also carried
     */
    private static void clearValleyFloor(LocationEntity location, int present) {
        if (present > 0) {
            throw new IllegalArgumentException("Clear the valley floor or set it, not both");
        }
        location.setValleyFloorMetres(null);
        location.setValleyFloorLat(null);
        location.setValleyFloorLng(null);
    }

    /**
     * Rejects a valley floor whose height or coordinates are out of range, or that lies more than the allowed
     * distance from the location as this same request leaves it.
     *
     * @param location    the location, with this request's pin applied
     * @param floorMetres the requested valley-floor height
     * @param floorLat    the requested valley-floor latitude
     * @param floorLng    the requested valley-floor longitude
     */
    private static void requireValleyFloorPlacement(LocationEntity location, Integer floorMetres,
                                                    Double floorLat, Double floorLng) {
        requireHeight(floorMetres, "Valley floor height");
        if (!isValidCoordinate(floorLat, floorLng)) {
            throw new IllegalArgumentException("Valley floor coordinates are out of range");
        }
        double distanceKm = GeoUtils.distanceKm(location.getLat(), location.getLon(), floorLat, floorLng);
        if (distanceKm > MAX_FLOOR_DISTANCE_KM) {
            throw new IllegalArgumentException(
                    "The valley floor must be within 10 km of the location");
        }
    }

    /**
     * Applies the tide point of an update (tide-source-integrity-plan P1b), mirroring the valley-floor triple.
     *
     * <p>Both coordinates or neither; {@code clearTidePoint} alone nulls both and is rejected alongside either
     * value; all null means "don't change". Each coordinate is range-checked, and the point must lie within
     * {@value #MAX_TIDE_POINT_DISTANCE_KM} km of the pin as this same request leaves it. Every failure is an
     * {@link IllegalArgumentException} (HTTP 400).
     *
     * @param location the location being updated, mutated in place
     * @param request  the update request
     */
    private void applyTidePoint(LocationEntity location, UpdateLocationRequest request) {
        Double tideLat = request.tideLat();
        Double tideLng = request.tideLng();
        int present = countPresent(tideLat, tideLng);
        if (Boolean.TRUE.equals(request.clearTidePoint())) {
            clearTidePoint(location, present);
            return;
        }
        if (present == 0) {
            return;
        }
        if (tideLat == null || tideLng == null) {
            throw new IllegalArgumentException("A tide point needs its latitude and longitude together");
        }
        boolean differs = !tideLat.equals(location.getTideLat()) || !tideLng.equals(location.getTideLng());
        if (differs) {
            requireTidePointPlacement(location, tideLat, tideLng);
        }
        location.setTideLat(tideLat);
        location.setTideLng(tideLng);
    }

    /**
     * Clears the tide point. {@code clearTidePoint} alone nulls both coordinates and is rejected alongside
     * either.
     *
     * @param location the location being updated, mutated in place
     * @param present  how many of the two tide coordinates the request also carried
     */
    private static void clearTidePoint(LocationEntity location, int present) {
        if (present > 0) {
            throw new IllegalArgumentException("Clear the tide point or set it, not both");
        }
        location.setTideLat(null);
        location.setTideLng(null);
    }

    /**
     * Rejects a tide point whose coordinates are out of range, or that lies more than the allowed distance from
     * the pin as this same request leaves it.
     *
     * @param location the location, with this request's pin applied
     * @param tideLat  the requested tide point latitude
     * @param tideLng  the requested tide point longitude
     */
    private static void requireTidePointPlacement(LocationEntity location, Double tideLat, Double tideLng) {
        if (!isValidCoordinate(tideLat, tideLng)) {
            throw new IllegalArgumentException("Tide point coordinates are out of range");
        }
        double distanceKm = GeoUtils.distanceKm(location.getLat(), location.getLon(), tideLat, tideLng);
        if (distanceKm > MAX_TIDE_POINT_DISTANCE_KM) {
            throw new IllegalArgumentException("The tide point must be within 25 km of the location");
        }
    }

    /**
     * True when both values are finite numbers inside the latitude and longitude ranges. NaN and the
     * infinities fail every ordered comparison, so a range test alone lets them through.
     */
    private static boolean isValidCoordinate(double lat, double lng) {
        return Double.isFinite(lat) && Double.isFinite(lng)
                && lat >= MIN_LAT && lat <= MAX_LAT && lng >= MIN_LON && lng <= MAX_LON;
    }

    /**
     * Rejects a pin move that strands a tide point (sent or kept) more than the allowed distance from the new pin.
     *
     * @param location    the location, with this request's pin and tide point applied
     * @param previousLat the pin latitude before this request
     * @param previousLon the pin longitude before this request
     */
    private void requireStoredTidePointNearPin(LocationEntity location, double previousLat, double previousLon) {
        boolean moved = Double.compare(previousLat, location.getLat()) != 0
                || Double.compare(previousLon, location.getLon()) != 0;
        if (moved && location.getTideLat() != null && location.getTideLng() != null
                && GeoUtils.distanceKm(location.getLat(), location.getLon(),
                        location.getTideLat(), location.getTideLng()) > MAX_TIDE_POINT_DISTANCE_KM) {
            throw new IllegalArgumentException(
                    "The tide point must be within 25 km of the location — clear or move it");
        }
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

    private static void requireHeight(int metres, String what) {
        if (metres < MIN_HEIGHT_M || metres > MAX_HEIGHT_M) {
            throw new IllegalArgumentException(what + " must be between -50 and 1500 metres");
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
