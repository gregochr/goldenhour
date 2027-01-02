package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.AddLocationRequest;
import com.gregochr.goldenhour.model.DrivePoint;
import com.gregochr.goldenhour.model.ParkingSpot;
import com.gregochr.goldenhour.model.UpdateLocationRequest;
import com.gregochr.goldenhour.util.GeoUtils;

import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.Objects;
import java.util.Set;

/**
 * The checks and field rules {@link LocationService} applies to a location: validating a request, building a new
 * entity, and copying an update's fields onto it. Nothing here reads or writes a repository, publishes anything or
 * logs; the service does all of that.
 */
final class LocationFields {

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

    private LocationFields() {
    }

    /** The longest "known for" line, as the column. */
    private static final int MAX_KNOWN_FOR = 200;

    /**
     * Reads a request's "known for" words: trimmed, blank meaning none.
     *
     * @param value the request's words, or null
     * @return the words to store, or null
     * @throws IllegalArgumentException if they are too long (HTTP 400)
     */
    static String cleanKnownFor(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        String words = value.strip();
        if (words.length() > MAX_KNOWN_FOR) {
            throw new IllegalArgumentException("'Known for' must be at most " + MAX_KNOWN_FOR + " characters");
        }
        return words;
    }

    // ---- Add rules ----

    /**
     * Rejects a new location whose name is blank, or whose coordinates, sky brightness or elevation are not
     * acceptable. The checks run in this order, so the first failure is the one the caller sees.
     *
     * @param request the new location's details
     * @throws IllegalArgumentException on the first failed check
     */
    static void requireValidNewFields(AddLocationRequest request) {
        // trim() also strips control characters that isBlank() does not count, so both are asked.
        if (request.name() == null || request.name().isBlank() || request.name().trim().isEmpty()) {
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
        if (request.elevationMetres() != null) {
            requireHeight(request.elevationMetres(), "Elevation");
        }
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
    record TypeSets(Set<SolarEventType> solar, Set<LocationType> location, Set<TideType> tide) {
    }

    /**
     * Resolves the type sets of a new location from the request, applying the defaults (sunrise and sunset,
     * LANDSCAPE, no tides). Each set is a fresh mutable {@link HashSet} copy.
     *
     * @param request the new location's details
     * @return the resolved type sets
     */
    static TypeSets typeSetsFor(AddLocationRequest request) {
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
     * @param name       the request's name, trimmed
     * @param types      the resolved type sets
     * @param region     the resolved region
     * @param drivePoint the parsed drive point, or null for none
     * @return the unsaved entity
     */
    static LocationEntity newLocationEntity(AddLocationRequest request, String name, TypeSets types,
                                            RegionEntity region, DrivePoint drivePoint) {
        LocalDateTime createdAt = LocalDateTime.now(ZoneOffset.UTC);
        return LocationEntity.builder()
                .name(name)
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
                .drivePointWalkMinutes(drivePoint == null ? null : request.drivePointWalkMinutes())
                .build();
    }

    // ---- Update rules ----

    /**
     * Applies the pin's latitude and longitude, each range-checked, when the request supplies them.
     *
     * @param location the location being updated, mutated in place
     * @param request  the update request
     */
    static void applyCoordinates(LocationEntity location, UpdateLocationRequest request) {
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
    static void applyTypes(LocationEntity location, UpdateLocationRequest request) {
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
     * What an update does to a location's drive point and the walk from it.
     *
     * @param changed whether the stored drive point or walk differs from {@code next} and {@code walkMinutes}
     * @param next    the drive point after the update, or null for none
     * @param walkMinutes the walk after the update, or null when none; always null with no drive point
     */
    record DrivePointChange(boolean changed, DrivePoint next, Integer walkMinutes) {
    }

    /**
     * Reads the drive-point fields of an update (reach-scoped-card-plan R1c), mirroring the tide point: all three
     * values or none, {@code clearDrivePoint} alone nulls them and is rejected alongside any value, all null means
     * "don't change". The walk (parking-spots-plan) is its own optional field with its own clear flag. Every failure
     * is an {@link IllegalArgumentException} (HTTP 400). Mutates nothing.
     *
     * @param location the location being updated, with this request's other fields applied
     * @param request  the update request
     * @return whether the stored drive point or walk changes, and what they become
     */
    static DrivePointChange resolveDrivePointChange(LocationEntity location, UpdateLocationRequest request) {
        DrivePoint requested = DrivePoint.parse(
                request.drivePointName(), request.drivePointLat(), request.drivePointLon());
        boolean clear = Boolean.TRUE.equals(request.clearDrivePoint());
        if (clear && requested != null) {
            throw new IllegalArgumentException("Clear the drive point or set it, not both");
        }
        DrivePoint current = currentDrivePoint(location);
        DrivePoint next = clear ? null : (requested != null ? requested : current);
        Integer walk = resolveWalk(location, request, current, next);
        boolean changed = !Objects.equals(current, next)
                || !Objects.equals(location.getDrivePointWalkMinutes(), walk);
        return new DrivePointChange(changed, next, walk);
    }

    /**
     * The stored drive point of a location.
     *
     * @param location the location
     * @return its drive point, or null when it has none
     */
    static DrivePoint currentDrivePoint(LocationEntity location) {
        return location.hasDrivePoint()
                ? new DrivePoint(location.getDrivePointName(), location.getDrivePointLat(),
                        location.getDrivePointLon())
                : null;
    }

    /**
     * The walk the location will have: the request's if given, else none when the request clears it, there is no
     * drive point or the drive point's coordinates change (a walk belongs to the place it was measured from, a rename
     * keeps it), else the stored one.
     */
    private static Integer resolveWalk(LocationEntity location, UpdateLocationRequest request,
            DrivePoint current, DrivePoint next) {
        Integer requested = request.drivePointWalkMinutes();
        boolean clearWalk = Boolean.TRUE.equals(request.clearDrivePointWalk());
        if (clearWalk && requested != null) {
            throw new IllegalArgumentException("Clear the walk or set it, not both");
        }
        requireValidWalk(requested, next);
        if (requested != null) {
            return requested;
        }
        boolean sameSpot = current != null && next != null
                && Double.compare(current.lat(), next.lat()) == 0
                && Double.compare(current.lon(), next.lon()) == 0;
        return clearWalk || !sameSpot ? null : location.getDrivePointWalkMinutes();
    }

    /**
     * Rejects a walk that has no drive point to be walked from, or is out of range; null is left alone.
     *
     * @param walk       the walk, or null
     * @param drivePoint the drive point it would belong to, or null
     * @throws IllegalArgumentException on either (HTTP 400)
     */
    static void requireValidWalk(Integer walk, DrivePoint drivePoint) {
        if (walk == null) {
            return;
        }
        if (drivePoint == null) {
            throw new IllegalArgumentException("A walk needs a drive point. Set a drive point at the car park");
        }
        if (walk < 0 || walk > ParkingSpot.MAX_WALK_MINUTES) {
            throw new IllegalArgumentException(
                    "The walk must be between 0 and " + ParkingSpot.MAX_WALK_MINUTES + " minutes");
        }
    }

    /**
     * Applies the viewpoint elevation and valley-floor fields of an update (inversion v2 Phase 1-pre).
     *
     * <p>All null means "don't change", and a restated elevation or valley floor is not range-checked again, so a
     * value already stored outside the range never blocks an edit. Runs after the coordinates are applied, so the
     * distance check uses the coordinates as this same request leaves them. A coordinate change touches neither height.
     * Every failure is an {@link IllegalArgumentException} (HTTP 400).
     *
     * @param location the location being updated, mutated in place
     * @param request  the update request
     */
    static void applyHeights(LocationEntity location, UpdateLocationRequest request) {
        if (request.elevationMetres() != null) {
            if (!request.elevationMetres().equals(location.getElevationMetres())) {
                requireHeight(request.elevationMetres(), "Elevation");
            }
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
    static void applyTidePoint(LocationEntity location, UpdateLocationRequest request) {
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
     * True when both values are finite numbers inside the latitude and longitude ranges. NaN fails every
     * ordered comparison and the infinities fall outside the limits, so the range test refuses them on its own.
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
    static void requireStoredTidePointNearPin(LocationEntity location, double previousLat, double previousLon) {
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
     * Rejects a height outside the accepted range.
     *
     * @param metres the height
     * @param what   what the height is, as the start of the refusal
     * @throws IllegalArgumentException if the height is out of range (HTTP 400)
     */
    private static void requireHeight(int metres, String what) {
        if (metres < MIN_HEIGHT_M || metres > MAX_HEIGHT_M) {
            throw new IllegalArgumentException(what + " must be between -50 and 1500 metres");
        }
    }
}
