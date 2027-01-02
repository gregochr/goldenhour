package com.gregochr.goldenhour.model;

import com.gregochr.goldenhour.entity.CoastalStructure;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.lang.reflect.RecordComponent;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Every value {@link LocationDtoMapper} copies lands in its own component of {@link LocationDto}.
 *
 * <p>The values are all different, so a swap of two neighbouring same-typed fields cannot pass. The
 * five booleans cannot all differ, so each is switched on alone in a second test.
 */
class LocationDtoMapperFieldTest {

    private static final LocalDateTime CREATED = LocalDateTime.of(2001, 1, 2, 3, 4);
    private static final LocalDateTime DRIVE_CHANGED = LocalDateTime.of(2002, 2, 3, 4, 5);
    private static final LocalDateTime FAILED = LocalDateTime.of(2003, 3, 4, 5, 6);
    private static final LocalDateTime REGION_CREATED = LocalDateTime.of(2004, 4, 5, 6, 7);
    private static final List<String> FLAGS = List.of(
            "enabled", "coastalTidal", "overlooksWater", "mistProne", "woodlandOnly");

    private final LocationDtoMapper mapper = new LocationDtoMapper();

    @Test
    @DisplayName("each distinct value arrives in its own component, and no component is left unchecked")
    void eachValueArrivesInItsOwnComponent() {
        RegionEntity region = RegionEntity.builder()
                .id(11L).name("region-name").enabled(true).baseName("base-name")
                .baseLat(12.5).baseLon(13.5).createdAt(REGION_CREATED).build();
        Set<SolarEventType> solar = Set.of(SolarEventType.SUNSET);
        Set<TideType> tides = Set.of(TideType.HIGH);
        Set<LocationType> types = Set.of(LocationType.SEASCAPE);
        LocationEntity entity = LocationEntity.builder()
                .id(1L).name("name").lat(2.5).lon(3.5)
                .solarEventType(solar).tideType(tides).locationType(types).region(region)
                .enabled(false)
                .createdAt(CREATED).driveTargetChangedAt(DRIVE_CHANGED)
                .consecutiveFailures(4).lastFailureAt(FAILED).disabledReason("disabled-reason")
                .bortleClass(5).skyBrightnessSqm(6.5).shoreNormalBearingDegrees(7.5)
                .effectiveFetchMetres(8.5).avgShelfDepthMetres(9.5)
                .elevationMetres(10)
                .gridLat(14.5).gridLng(15.5)
                .coastalStructure(CoastalStructure.PIER).structureFacesDeg(16).structureLabel("structure-label")
                .valleyFloorMetres(17).valleyFloorLat(18.5).valleyFloorLng(19.5)
                .tideLat(20.5).tideLng(21.5)
                .drivePointName("drive-point").drivePointLat(22.5).drivePointLon(23.5).drivePointWalkMinutes(24)
                .knownFor("known-for")
                .build();
        List<ParkingSpot> spots = List.of(new ParkingSpot("spot", 25.5, 26.5, "when", 27));
        List<PlaceSeason> seasons = List.of(new PlaceSeason("season-code", "season-note"));

        LocationDto dto = mapper.toDtoList(List.of(entity),
                Map.of(1L, new LocationSubRegionRow(1L, 28L, "sub-region-name")),
                Map.of(1L, spots), Map.of(1L, seasons)).getFirst();

        Map<String, Object> expected = new LinkedHashMap<>();
        expected.put("id", 1L);
        expected.put("name", "name");
        expected.put("lat", 2.5);
        expected.put("lon", 3.5);
        expected.put("solarEventType", solar);
        expected.put("tideType", tides);
        expected.put("locationType", types);
        expected.put("region", new LocationRegionDto(
                11L, "region-name", true, "base-name", 12.5, 13.5, REGION_CREATED));
        expected.put("enabled", false);
        expected.put("createdAt", CREATED);
        expected.put("driveTargetChangedAt", DRIVE_CHANGED);
        expected.put("consecutiveFailures", 4);
        expected.put("lastFailureAt", FAILED);
        expected.put("disabledReason", "disabled-reason");
        expected.put("bortleClass", 5);
        expected.put("skyBrightnessSqm", 6.5);
        expected.put("shoreNormalBearingDegrees", 7.5);
        expected.put("effectiveFetchMetres", 8.5);
        expected.put("avgShelfDepthMetres", 9.5);
        expected.put("coastalTidal", false);
        expected.put("elevationMetres", 10);
        expected.put("overlooksWater", false);
        expected.put("mistProne", false);
        expected.put("gridLat", 14.5);
        expected.put("gridLng", 15.5);
        expected.put("coastalStructure", CoastalStructure.PIER);
        expected.put("structureFacesDeg", 16);
        expected.put("structureLabel", "structure-label");
        expected.put("woodlandOnly", false);
        expected.put("subRegionId", 28L);
        expected.put("subRegionName", "sub-region-name");
        expected.put("valleyFloorMetres", 17);
        expected.put("valleyFloorLat", 18.5);
        expected.put("valleyFloorLng", 19.5);
        expected.put("tideLat", 20.5);
        expected.put("tideLng", 21.5);
        expected.put("drivePointName", "drive-point");
        expected.put("drivePointLat", 22.5);
        expected.put("drivePointLon", 23.5);
        expected.put("drivePointWalkMinutes", 24);
        expected.put("parkingSpots", spots);
        expected.put("seasons", seasons);
        expected.put("knownFor", "known-for");
        // Set only by LocationDto.withoutHighlights, never by the mapper.
        expected.put("highlightsLocked", null);

        assertThat(components(dto)).containsExactlyEntriesOf(expected);
    }

    @ParameterizedTest
    @ValueSource(strings = {"enabled", "coastalTidal", "overlooksWater", "mistProne", "woodlandOnly"})
    @DisplayName("each boolean switched on alone turns on its own component only")
    void eachFlagArrivesInItsOwnComponent(String flag) {
        Map<String, Consumer<LocationEntity>> switchOn = Map.of(
                "enabled", e -> e.setEnabled(true),
                "coastalTidal", e -> e.setCoastalTidal(true),
                "overlooksWater", e -> e.setOverlooksWater(true),
                "mistProne", e -> e.setMistProne(true),
                // woodlandOnly is computed from the location types, not stored.
                "woodlandOnly", e -> e.setLocationType(Set.of(LocationType.WOODLAND)));
        LocationEntity entity = LocationEntity.builder().id(1L).name("name").enabled(false).build();
        switchOn.get(flag).accept(entity);

        Map<String, Object> actual = components(mapper.toDto(entity));

        for (String name : FLAGS) {
            assertThat(actual.get(name)).as(name).isEqualTo(name.equals(flag));
        }
    }

    private static Map<String, Object> components(LocationDto dto) {
        Map<String, Object> values = new LinkedHashMap<>();
        for (RecordComponent component : LocationDto.class.getRecordComponents()) {
            try {
                values.put(component.getName(), component.getAccessor().invoke(dto));
            } catch (ReflectiveOperationException e) {
                throw new AssertionError("Cannot read " + component.getName(), e);
            }
        }
        return values;
    }
}
