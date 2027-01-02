package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Map;

/**
 * Maps {@link LocationEntity} to {@link LocationDto} for {@code GET /api/locations}.
 *
 * <p>A pure field-for-field projection — see {@link LocationDto} for why this exists.
 */
@Component
public class LocationDtoMapper {

    /**
     * Maps a list of location entities to DTOs.
     *
     * @param entities the location entities
     * @return the mapped DTOs in the same order
     */
    public List<LocationDto> toDtoList(List<LocationEntity> entities) {
        return toDtoList(entities, Map.of());
    }

    /**
     * Maps a list of location entities to DTOs, labelling each with its sub-region.
     *
     * @param entities   the location entities
     * @param subRegions each member location's sub-region, keyed by location id (one batched read)
     * @return the mapped DTOs in the same order; a location absent from the map carries no sub-region
     */
    public List<LocationDto> toDtoList(List<LocationEntity> entities,
            Map<Long, LocationSubRegionRow> subRegions) {
        return toDtoList(entities, subRegions, Map.of());
    }

    /**
     * Maps a list of location entities to DTOs, with each one's sub-region and other parking spots.
     *
     * @param entities     the location entities
     * @param subRegions   each member location's sub-region, keyed by location id (one batched read)
     * @param parkingSpots each location's other parking spots, keyed by location id (one batched read)
     * @return the mapped DTOs in the same order
     */
    public List<LocationDto> toDtoList(List<LocationEntity> entities,
            Map<Long, LocationSubRegionRow> subRegions, Map<Long, List<ParkingSpot>> parkingSpots) {
        return toDtoList(entities, subRegions, parkingSpots, Map.of());
    }

    /**
     * Maps a list of location entities to DTOs, with everything the roster carries.
     *
     * @param entities     the location entities
     * @param subRegions   each member location's sub-region, keyed by location id (one batched read)
     * @param parkingSpots each location's other parking spots, keyed by location id (one batched read)
     * @param seasons      each location's seasons, keyed by location id (one batched read)
     * @return the mapped DTOs in the same order
     */
    public List<LocationDto> toDtoList(List<LocationEntity> entities,
            Map<Long, LocationSubRegionRow> subRegions, Map<Long, List<ParkingSpot>> parkingSpots,
            Map<Long, List<PlaceSeason>> seasons) {
        return entities.stream()
                .map(entity -> toDto(entity, subRegions.get(entity.getId()),
                        parkingSpots.getOrDefault(entity.getId(), List.of()),
                        seasons.getOrDefault(entity.getId(), List.of())))
                .toList();
    }

    /**
     * Maps a single location entity to a DTO.
     *
     * @param entity the location entity
     * @return the mapped DTO
     */
    public LocationDto toDto(LocationEntity entity) {
        return toDto(entity, null);
    }

    /**
     * Maps a single location entity to a DTO carrying its sub-region.
     *
     * @param entity    the location entity
     * @param subRegion the location's sub-region, or null when it has none
     * @return the mapped DTO
     */
    public LocationDto toDto(LocationEntity entity, LocationSubRegionRow subRegion) {
        return toDto(entity, subRegion, List.of(), List.of());
    }

    private LocationDto toDto(LocationEntity entity, LocationSubRegionRow subRegion,
            List<ParkingSpot> parkingSpots, List<PlaceSeason> seasons) {
        return LocationDto.builder()
                .id(entity.getId())
                .name(entity.getName())
                .lat(entity.getLat())
                .lon(entity.getLon())
                .solarEventType(entity.getSolarEventType())
                .tideType(entity.getTideType())
                .locationType(entity.getLocationType())
                .region(toRegionDto(entity.getRegion()))
                .enabled(entity.isEnabled())
                .createdAt(entity.getCreatedAt())
                .driveTargetChangedAt(entity.getDriveTargetChangedAt())
                .consecutiveFailures(entity.getConsecutiveFailures())
                .lastFailureAt(entity.getLastFailureAt())
                .disabledReason(entity.getDisabledReason())
                .bortleClass(entity.getBortleClass())
                .skyBrightnessSqm(entity.getSkyBrightnessSqm())
                .shoreNormalBearingDegrees(entity.getShoreNormalBearingDegrees())
                .effectiveFetchMetres(entity.getEffectiveFetchMetres())
                .avgShelfDepthMetres(entity.getAvgShelfDepthMetres())
                .coastalTidal(entity.isCoastalTidal())
                .elevationMetres(entity.getElevationMetres())
                .overlooksWater(entity.isOverlooksWater())
                .mistProne(entity.isMistProne())
                .gridLat(entity.getGridLat())
                .gridLng(entity.getGridLng())
                .coastalStructure(entity.getCoastalStructure())
                .structureFacesDeg(entity.getStructureFacesDeg())
                .structureLabel(entity.getStructureLabel())
                .woodlandOnly(entity.isWoodlandOnly())
                .subRegionId(subRegion == null ? null : subRegion.areaId())
                .subRegionName(subRegion == null ? null : subRegion.areaName())
                .valleyFloorMetres(entity.getValleyFloorMetres())
                .valleyFloorLat(entity.getValleyFloorLat())
                .valleyFloorLng(entity.getValleyFloorLng())
                .tideLat(entity.getTideLat())
                .tideLng(entity.getTideLng())
                .drivePointName(entity.getDrivePointName())
                .drivePointLat(entity.getDrivePointLat())
                .drivePointLon(entity.getDrivePointLon())
                .drivePointWalkMinutes(entity.getDrivePointWalkMinutes())
                .parkingSpots(parkingSpots)
                .seasons(seasons)
                .knownFor(entity.getKnownFor())
                .build();
    }

    private LocationRegionDto toRegionDto(RegionEntity region) {
        if (region == null) {
            return null;
        }
        return new LocationRegionDto(
                region.getId(),
                region.getName(),
                region.isEnabled(),
                region.getBaseName(),
                region.getBaseLat(),
                region.getBaseLon(),
                region.getCreatedAt());
    }
}
