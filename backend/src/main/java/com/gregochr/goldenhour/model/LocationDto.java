package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.CoastalStructure;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Builder;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;

/**
 * API projection of a persisted location, served by {@code GET /api/locations}.
 *
 * <p>Field-for-field mirror of what {@code LocationEntity} itself used to serialise as, including
 * the computed {@code woodlandOnly} property — this DTO is a pure decoupling of the wire format
 * from the JPA entity, not a payload change. Adding a persistence column no longer silently adds an
 * API field; a field must be added here deliberately.
 *
 * @param id                         database primary key
 * @param name                       human-readable location name
 * @param lat                        latitude in decimal degrees
 * @param lon                        longitude in decimal degrees
 * @param solarEventType             which solar events are worth photographing here
 * @param tideType                   the photographer's tide preferences for this location
 * @param locationType               photography type tags (e.g. SEASCAPE, LANDSCAPE)
 * @param region                     the geographic region this location belongs to, or {@code null}
 * @param enabled                    whether this location is enabled for forecast runs
 * @param createdAt                  UTC timestamp when this location was created
 * @param driveTargetChangedAt       UTC timestamp the point drive times are routed to last changed (creation, or a
 *                                   coordinate move); with a region's {@code drivesMeasuredAt} it lets the Plan
 *                                   tab tell an unroutable place from one not measured yet. A role-free fact
 *                                   (ETag-safe)
 * @param consecutiveFailures        number of consecutive forecast failures
 * @param lastFailureAt              UTC timestamp of the most recent forecast failure, or {@code null}
 * @param disabledReason             reason this location was disabled, or {@code null}
 * @param bortleClass                Bortle dark-sky class (1 = darkest, 8 = city sky), or {@code null}
 * @param skyBrightnessSqm           Sky Quality Meter value, or {@code null}
 * @param shoreNormalBearingDegrees  compass bearing of the outward shore-normal, or {@code null}
 * @param effectiveFetchMetres       open-water fetch distance for dominant storm winds, or {@code null}
 * @param avgShelfDepthMetres        representative water depth over the fetch, or {@code null}
 * @param coastalTidal               whether this location has meaningful tidal surge exposure
 * @param elevationMetres            elevation above sea level in metres, or {@code null}
 * @param overlooksWater             whether this location overlooks water from elevation
 * @param mistProne                  whether mist forms around this location (valley floor,
 *                                   riverside, lake shore); an admin-entered fact
 * @param gridLat                    snapped Open-Meteo grid latitude, or {@code null}
 * @param gridLng                    snapped Open-Meteo grid longitude, or {@code null}
 * @param coastalStructure           the kind of wave-breaking structure (big seas), or {@code null}
 * @param structureFacesDeg          compass bearing the structure faces (0-359), or {@code null}
 * @param structureLabel             the big-seas chip's short name, or {@code null}
 * @param woodlandOnly              true when this location's only photographic subject is under canopy
 * @param subRegionId               the area id of the sub-region this location belongs to, or {@code null}
 *                                  when it has none; a role-free fact (ETag-safe), read from
 *                                  {@code location_sub_region}
 * @param subRegionName             that sub-region's name, or {@code null}
 * @param valleyFloorMetres         height of the valley floor below the viewpoint in metres, or {@code null};
 *                                  a role-free terrain fact (ETag-safe)
 * @param valleyFloorLat            latitude of the chosen valley-floor point, or {@code null}
 * @param valleyFloorLng            longitude of the chosen valley-floor point, or {@code null}
 * @param tideLat                   latitude WorldTides is asked about in place of the pin, or {@code null}
 * @param tideLng                   longitude WorldTides is asked about in place of the pin, or {@code null}
 * @param drivePointName            name of the drive point drive times are routed to in place of the pin (e.g.
 *                                  "Glenridding"), or {@code null}; a role-free fact (ETag-safe), also served per
 *                                  reader as {@code driveTo} on the reach payload
 * @param drivePointLat             latitude of the drive point, or {@code null}
 * @param drivePointLon             longitude of the drive point, or {@code null}
 * @param drivePointWalkMinutes      walk from the drive point in minutes, or {@code null} when not recorded
 * @param parkingSpots               other places to park, in order; empty, never {@code null}. Role-free facts
 *                                   (ETag-safe)
 * @param seasons                    the seasons this place has, never null; Pro and Admin only, so empty for any
 *                                   other reader ({@link #withoutHighlights()})
 * @param knownFor                   what the place is known for, in words, or {@code null}; Pro and Admin only
 * @param highlightsLocked           {@code true} only when {@code seasons} or {@code knownFor} were withheld from this
 *                                   reader; otherwise absent from the body
 */
@Builder(toBuilder = true)
public record LocationDto(
        Long id,
        String name,
        double lat,
        double lon,
        Set<SolarEventType> solarEventType,
        Set<TideType> tideType,
        Set<LocationType> locationType,
        LocationRegionDto region,
        boolean enabled,
        LocalDateTime createdAt,
        LocalDateTime driveTargetChangedAt,
        Integer consecutiveFailures,
        LocalDateTime lastFailureAt,
        String disabledReason,
        Integer bortleClass,
        Double skyBrightnessSqm,
        Double shoreNormalBearingDegrees,
        Double effectiveFetchMetres,
        Double avgShelfDepthMetres,
        boolean coastalTidal,
        Integer elevationMetres,
        boolean overlooksWater,
        boolean mistProne,
        Double gridLat,
        Double gridLng,
        CoastalStructure coastalStructure,
        Integer structureFacesDeg,
        String structureLabel,
        boolean woodlandOnly,
        Long subRegionId,
        String subRegionName,
        Integer valleyFloorMetres,
        Double valleyFloorLat,
        Double valleyFloorLng,
        Double tideLat,
        Double tideLng,
        String drivePointName,
        Double drivePointLat,
        Double drivePointLon,
        Integer drivePointWalkMinutes,
        List<ParkingSpot> parkingSpots,
        List<PlaceSeason> seasons,
        String knownFor,
        @JsonInclude(JsonInclude.Include.NON_NULL) Boolean highlightsLocked) {

    /**
     * This place as a reader without Pro gets it: what it is known for and its seasons (with the admin's notes)
     * removed. {@code highlightsLocked} is set only when there was something to remove, so the card draws its Pro
     * door on those places alone.
     *
     * @return this record when it holds neither, otherwise a copy without them
     */
    public LocationDto withoutHighlights() {
        boolean hasWords = knownFor != null && !knownFor.isBlank();
        boolean hasSeasons = seasons != null && !seasons.isEmpty();
        if (!hasWords && !hasSeasons) {
            return this;
        }
        return toBuilder().knownFor(null).seasons(List.of()).highlightsLocked(Boolean.TRUE).build();
    }
}
