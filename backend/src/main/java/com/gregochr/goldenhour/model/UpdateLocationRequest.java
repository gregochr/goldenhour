package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;

/**
 * Request body for updating location metadata via {@code PUT /api/locations/{id}}.
 *
 * <p><strong>{@code locationTypes} is a set, not a scalar.</strong> The entity has always stored
 * {@code Set<LocationType>}, but this record carried a single value and {@code LocationService}
 * expanded it with {@code Set.of(...)} — a full replace. Editing a location's name therefore
 * silently reduced its type set to one arbitrary element (arbitrary because the set arrives from a
 * {@code HashSet}, whose iteration order is not stable). A wood typed {@code [LANDSCAPE, WOODLAND]}
 * lost {@code WOODLAND} and went back to being scored against a sky it cannot see.
 *
 * @param name             optional new name (cascades to forecast_evaluation)
 * @param lat              optional new latitude (null = don't change)
 * @param lon              optional new longitude (null = don't change)
 * @param solarEventTypes  which solar events to evaluate (null = don't change)
 * @param locationTypes    photography types, e.g. [SEASCAPE, WOODLAND] (null = don't change;
 *                         empty is rejected — a location with no type is not a state the
 *                         evaluation lanes can route)
 * @param tideTypes        tide preferences (null = don't change; only retained when SEASCAPE)
 * @param regionId         optional region ID (null to clear, absent to leave unchanged)
 * @param mistProne        whether mist forms around this location; the only way to set the flag
 *                         on an EXISTING location (null = don't change)
 * @param subRegionId      the sub-region (an area of kind SUB_REGION) to move the location into; it must be
 *                         in the location's region, as changed by this same request (null = don't change)
 * @param elevationMetres   the viewpoint's height in metres, -50 to 1,500 (null = don't change; an elevation
 *                         cannot be cleared through this API)
 * @param valleyFloorMetres height of the valley floor below the viewpoint in metres, -50 to 1,500; set with
 *                         {@code valleyFloorLat} and {@code valleyFloorLng} or not at all (null = don't change)
 * @param valleyFloorLat   latitude of the valley-floor point (null = don't change)
 * @param valleyFloorLng   longitude of the valley-floor point (null = don't change)
 * @param clearValleyFloor {@code true} to null all three valley-floor columns; rejected alongside any of the
 *                         three values (null or false = don't clear)
 * @param tideLat          latitude of the point WorldTides is asked about in place of the pin, for a coastal
 *                         location whose own sea area is unreliable; set with {@code tideLng} or not at all
 *                         (null = don't change)
 * @param tideLng          longitude of the tide point (null = don't change)
 * @param clearTidePoint   {@code true} to null both tide-point columns (the pin is used again); rejected
 *                         alongside either value (null or false = don't clear)
 * @param drivePointName   name of the drive point drive times are routed to instead of the pin (e.g.
 *                         "Glenridding"); set with {@code drivePointLat} and {@code drivePointLon} or not at all
 *                         (null = don't change)
 * @param drivePointLat    latitude of the drive point (null = don't change)
 * @param drivePointLon    longitude of the drive point (null = don't change)
 * @param clearDrivePoint  {@code true} to null all three drive-point columns (the pin is routed to again); rejected
 *                         alongside any of the three values (null or false = don't clear)
 * @param drivePointWalkMinutes the walk from the drive point in minutes, 0 to 180; refused with no resulting drive
 *                         point (null = don't change; a change of the drive point's coordinates clears it unless given)
 * @param clearDrivePointWalk {@code true} to remove the walk; rejected alongside a walk value
 * @param parkingSpots     every other parking spot, in order (null = don't change; empty = remove them all)
 * @param seasons          the seasons the place has (null = don't change; empty = none)
 * @param knownFor         what the place is known for (null = don't change; blank = clear)
 */
public record UpdateLocationRequest(
        String name,
        Double lat,
        Double lon,
        Set<SolarEventType> solarEventTypes,
        Set<LocationType> locationTypes,
        Set<TideType> tideTypes,
        Long regionId,
        Boolean mistProne,
        Long subRegionId,
        Integer elevationMetres,
        Integer valleyFloorMetres,
        Double valleyFloorLat,
        Double valleyFloorLng,
        Boolean clearValleyFloor,
        Double tideLat,
        Double tideLng,
        Boolean clearTidePoint,
        String drivePointName,
        Double drivePointLat,
        Double drivePointLon,
        Boolean clearDrivePoint,
        Integer drivePointWalkMinutes,
        Boolean clearDrivePointWalk,
        List<ParkingSpot> parkingSpots,
        List<PlaceSeason> seasons,
        String knownFor
) {
    /**
     * Constructor for callers that predate the walk and the other parking spots: all three read as "don't change".
     *
     * @param name              optional new name
     * @param lat               optional new latitude
     * @param lon               optional new longitude
     * @param solarEventTypes   which solar events to evaluate (null = don't change)
     * @param locationTypes     photography types (null = don't change)
     * @param tideTypes         tide preferences (null = don't change)
     * @param regionId          optional region ID
     * @param mistProne         whether mist forms around this location (null = don't change)
     * @param subRegionId       the sub-region to move into (null = don't change)
     * @param elevationMetres   viewpoint height (null = don't change)
     * @param valleyFloorMetres valley-floor height (null = don't change)
     * @param valleyFloorLat    valley-floor latitude (null = don't change)
     * @param valleyFloorLng    valley-floor longitude (null = don't change)
     * @param clearValleyFloor  true to clear the valley floor
     * @param tideLat           tide point latitude (null = don't change)
     * @param tideLng           tide point longitude (null = don't change)
     * @param clearTidePoint    true to clear the tide point
     * @param drivePointName    drive point name (null = don't change)
     * @param drivePointLat     drive point latitude (null = don't change)
     * @param drivePointLon     drive point longitude (null = don't change)
     * @param clearDrivePoint   true to clear the drive point
     */
    public UpdateLocationRequest(String name, Double lat, Double lon,
            Set<SolarEventType> solarEventTypes, Set<LocationType> locationTypes,
            Set<TideType> tideTypes, Long regionId, Boolean mistProne, Long subRegionId,
            Integer elevationMetres, Integer valleyFloorMetres, Double valleyFloorLat,
            Double valleyFloorLng, Boolean clearValleyFloor, Double tideLat, Double tideLng,
            Boolean clearTidePoint, String drivePointName, Double drivePointLat, Double drivePointLon,
            Boolean clearDrivePoint) {
        this(name, lat, lon, solarEventTypes, locationTypes, tideTypes, regionId, mistProne, subRegionId,
                elevationMetres, valleyFloorMetres, valleyFloorLat, valleyFloorLng, clearValleyFloor,
                tideLat, tideLng, clearTidePoint, drivePointName, drivePointLat, drivePointLon, clearDrivePoint,
                null, null, null, null, null);
    }

    /**
     * Constructor for callers that predate the drive point: all four drive-point fields read as "don't change".
     *
     * @param name              optional new name
     * @param lat               optional new latitude
     * @param lon               optional new longitude
     * @param solarEventTypes   which solar events to evaluate (null = don't change)
     * @param locationTypes     photography types (null = don't change)
     * @param tideTypes         tide preferences (null = don't change)
     * @param regionId          optional region ID
     * @param mistProne         whether mist forms around this location (null = don't change)
     * @param subRegionId       the sub-region to move into (null = don't change)
     * @param elevationMetres   viewpoint height (null = don't change)
     * @param valleyFloorMetres valley-floor height (null = don't change)
     * @param valleyFloorLat    valley-floor latitude (null = don't change)
     * @param valleyFloorLng    valley-floor longitude (null = don't change)
     * @param clearValleyFloor  true to clear the valley floor
     * @param tideLat           tide point latitude (null = don't change)
     * @param tideLng           tide point longitude (null = don't change)
     * @param clearTidePoint    true to clear the tide point
     */
    public UpdateLocationRequest(String name, Double lat, Double lon,
            Set<SolarEventType> solarEventTypes, Set<LocationType> locationTypes,
            Set<TideType> tideTypes, Long regionId, Boolean mistProne, Long subRegionId,
            Integer elevationMetres, Integer valleyFloorMetres, Double valleyFloorLat,
            Double valleyFloorLng, Boolean clearValleyFloor, Double tideLat, Double tideLng,
            Boolean clearTidePoint) {
        this(name, lat, lon, solarEventTypes, locationTypes, tideTypes, regionId, mistProne, subRegionId,
                elevationMetres, valleyFloorMetres, valleyFloorLat, valleyFloorLng, clearValleyFloor,
                tideLat, tideLng, clearTidePoint, null, null, null, null, null, null, null, null, null);
    }

    /**
     * Constructor for callers that predate the tide point: all three tide-point fields read as
     * "don't change".
     *
     * @param name              optional new name
     * @param lat               optional new latitude
     * @param lon               optional new longitude
     * @param solarEventTypes   which solar events to evaluate (null = don't change)
     * @param locationTypes     photography types (null = don't change)
     * @param tideTypes         tide preferences (null = don't change)
     * @param regionId          optional region ID
     * @param mistProne         whether mist forms around this location (null = don't change)
     * @param subRegionId       the sub-region to move into (null = don't change)
     * @param elevationMetres   viewpoint height (null = don't change)
     * @param valleyFloorMetres valley-floor height (null = don't change)
     * @param valleyFloorLat    valley-floor latitude (null = don't change)
     * @param valleyFloorLng    valley-floor longitude (null = don't change)
     * @param clearValleyFloor  true to clear the valley floor
     */
    public UpdateLocationRequest(String name, Double lat, Double lon,
            Set<SolarEventType> solarEventTypes, Set<LocationType> locationTypes,
            Set<TideType> tideTypes, Long regionId, Boolean mistProne, Long subRegionId,
            Integer elevationMetres, Integer valleyFloorMetres, Double valleyFloorLat,
            Double valleyFloorLng, Boolean clearValleyFloor) {
        this(name, lat, lon, solarEventTypes, locationTypes, tideTypes, regionId, mistProne, subRegionId,
                elevationMetres, valleyFloorMetres, valleyFloorLat, valleyFloorLng, clearValleyFloor,
                null, null, null, null, null, null, null, null, null, null, null, null);
    }

    /**
     * Constructor for callers that predate the height fields: all five read as "don't change".
     *
     * @param name            optional new name
     * @param lat             optional new latitude
     * @param lon             optional new longitude
     * @param solarEventTypes which solar events to evaluate (null = don't change)
     * @param locationTypes   photography types (null = don't change)
     * @param tideTypes       tide preferences (null = don't change)
     * @param regionId        optional region ID
     * @param mistProne       whether mist forms around this location (null = don't change)
     * @param subRegionId     the sub-region to move into (null = don't change)
     */
    public UpdateLocationRequest(String name, Double lat, Double lon,
            Set<SolarEventType> solarEventTypes, Set<LocationType> locationTypes,
            Set<TideType> tideTypes, Long regionId, Boolean mistProne, Long subRegionId) {
        this(name, lat, lon, solarEventTypes, locationTypes, tideTypes, regionId, mistProne, subRegionId,
                null, null, null, null, null);
    }

    /**
     * Constructor for callers that predate the sub-region field: {@code subRegionId} reads as
     * "don't change".
     *
     * @param name            optional new name
     * @param lat             optional new latitude
     * @param lon             optional new longitude
     * @param solarEventTypes which solar events to evaluate (null = don't change)
     * @param locationTypes   photography types (null = don't change)
     * @param tideTypes       tide preferences (null = don't change)
     * @param regionId        optional region ID
     * @param mistProne       whether mist forms around this location (null = don't change)
     */
    public UpdateLocationRequest(String name, Double lat, Double lon,
            Set<SolarEventType> solarEventTypes, Set<LocationType> locationTypes,
            Set<TideType> tideTypes, Long regionId, Boolean mistProne) {
        this(name, lat, lon, solarEventTypes, locationTypes, tideTypes, regionId, mistProne, null,
                null, null, null, null, null);
    }

    /**
     * Constructor for callers that predate the valley-mist flag: {@code mistProne} reads as
     * "don't change".
     *
     * @param name            optional new name
     * @param lat             optional new latitude
     * @param lon             optional new longitude
     * @param solarEventTypes which solar events to evaluate (null = don't change)
     * @param locationTypes   photography types (null = don't change)
     * @param tideTypes       tide preferences (null = don't change)
     * @param regionId        optional region ID
     */
    public UpdateLocationRequest(String name, Double lat, Double lon,
            Set<SolarEventType> solarEventTypes, Set<LocationType> locationTypes,
            Set<TideType> tideTypes, Long regionId) {
        this(name, lat, lon, solarEventTypes, locationTypes, tideTypes, regionId, null, null,
                null, null, null, null, null);
    }

    /**
     * Compact canonical constructor — defensive copy of mutable sets.
     *
     * <p>Null is preserved rather than coerced to an empty set, because on this record null is
     * meaningful: it is how a partial update says "leave this alone". {@code tideTypes} used to be
     * coerced to {@code Set.of()} here, which made {@code request.tideTypes() != null} in
     * {@code LocationService} permanently true — so a caller that simply omitted the field had the
     * tide preferences of a coastal location wiped rather than left untouched.
     */
    public UpdateLocationRequest {
        solarEventTypes = solarEventTypes == null ? null : Set.copyOf(solarEventTypes);
        locationTypes = locationTypes == null ? null : Set.copyOf(locationTypes);
        tideTypes = tideTypes == null ? null : Set.copyOf(tideTypes);
        // Not List.copyOf: a null entry is the client's error, to be answered (400) by ParkingSpot.parseList.
        parkingSpots = parkingSpots == null ? null : Collections.unmodifiableList(new ArrayList<>(parkingSpots));
        seasons = seasons == null ? null : Collections.unmodifiableList(new ArrayList<>(seasons));
    }
}
