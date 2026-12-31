package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.BluebellExposure;
import com.gregochr.goldenhour.entity.CoastalStructure;
import com.gregochr.goldenhour.entity.LocationAccessNoteEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.LocationSubRegionRow;
import com.gregochr.goldenhour.model.ParkingSpot;
import com.gregochr.goldenhour.model.PlaceSeason;
import com.gregochr.goldenhour.repository.LocationAccessNoteRepository;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Pins the exact JSON contract of {@code GET /api/locations} through the real Spring context.
 *
 * <p>Written and captured against the unmodified {@code List<LocationEntity>} controller response
 * <em>before</em> the DTO refactor lands, so it proves the refactor changed nothing about the wire
 * format — same field names, same order, same null handling, same values, including the
 * {@code woodlandOnly} property computed by {@code LocationEntity.isWoodlandOnly()}. Extends
 * {@link AbstractControllerTest} rather than building a hand-rolled {@code ObjectMapper}: this app's
 * {@code @RestController} responses are serialised by an auto-configured Jackson 3
 * {@code JsonMapper}, not the Jackson 2 bean in {@code AppConfig} (see
 * {@link JsonDateFormatContractTest}), so only the real converter chain proves the wire format.
 */
class LocationJsonContractTest extends AbstractControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private LocationAccessNoteRepository accessNoteRepository;

    @Test
    @Transactional
    @WithMockUser(roles = "ADMIN")
    @DisplayName("A place with an admin access note and other places to park serves the spots and none of the note")
    void getLocations_servesParkingSpotsAndNothingOfTheAccessNote() throws Exception {
        accessNoteRepository.saveAndFlush(new LocationAccessNoteEntity(41L, "Note-before-text", "Note-parking-text",
                "Note-other-hours-text", "Note-tide-text", "Note-source-text", LocalDate.of(2001, 2, 3),
                Instant.parse("2001-02-03T04:05:06Z")));
        LocationEntity place = LocationEntity.builder()
                .id(41L).name("Example Point").lat(55.0).lon(-1.5)
                .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0))
                .build();
        when(locationService.findAll()).thenReturn(List.of(place));
        when(parkingSpotService.byLocation()).thenReturn(Map.of(41L,
                List.of(new ParkingSpot("Example Bay", 55.001, -1.501, "At low water", 8))));

        String json = mockMvc.perform(get("/api/locations"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();

        assertThat(accessNoteRepository.findById(41L)).isPresent();
        assertThat(json).contains("Example Bay", "At low water")
                .doesNotContain("Note-before-text", "Note-parking-text", "Note-other-hours-text", "Note-tide-text",
                        "Note-source-text", "2001-02-03");
    }

    @Test
    @WithMockUser
    @DisplayName("GET /api/locations renders the exact pinned JSON contract")
    void getLocations_rendersExactJsonContract() throws Exception {
        RegionEntity region = RegionEntity.builder()
                .id(9L).name("Lake District").enabled(true)
                .baseName("Keswick").baseLat(54.6).baseLon(-3.13)
                .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0))
                .build();
        LocationEntity full = LocationEntity.builder()
                .id(1L).name("Bamburgh Castle").lat(55.609).lon(-1.7099)
                .solarEventType(Set.of(SolarEventType.SUNSET))
                .tideType(Set.of(TideType.HIGH))
                // LinkedHashSet, not Set.of(): a multi-element Set.of() iterates in an order derived
                // from enum identity hashcodes, which varies between JVM runs and made this
                // assertion flaky. The mapper passes this exact Set reference straight through, so
                // pinning insertion order here pins the serialized order deterministically.
                .locationType(new LinkedHashSet<>(List.of(LocationType.SEASCAPE, LocationType.WOODLAND)))
                .region(region)
                .enabled(true)
                .createdAt(LocalDateTime.of(2026, 2, 1, 12, 0))
                .driveTargetChangedAt(LocalDateTime.of(2026, 3, 1, 9, 30))
                .consecutiveFailures(2)
                .lastFailureAt(LocalDateTime.of(2026, 2, 2, 8, 0))
                .disabledReason("test reason")
                .bortleClass(4)
                .skyBrightnessSqm(21.1)
                .shoreNormalBearingDegrees(90.0)
                .effectiveFetchMetres(5000.0)
                .avgShelfDepthMetres(12.0)
                .coastalTidal(true)
                .elevationMetres(30)
                .overlooksWater(true)
                .mistProne(true)
                .gridLat(55.61)
                .gridLng(-1.71)
                .bluebellExposure(BluebellExposure.WOODLAND)
                .coastalStructure(CoastalStructure.PIER)
                .structureFacesDeg(45)
                .structureLabel("Bamburgh Pier")
                .valleyFloorMetres(120)
                .valleyFloorLat(55.6)
                .valleyFloorLng(-1.72)
                .tideLat(55.39)
                .tideLng(-1.6)
                .drivePointName("Seahouses")
                .drivePointLat(55.5834)
                .drivePointLon(-1.6537)
                .drivePointWalkMinutes(25)
                .knownFor("An old wreck on the sand")
                .build();
        LocationEntity minimal = LocationEntity.builder()
                .id(2L).name("Minimal Spot").lat(1.0).lon(2.0)
                .createdAt(LocalDateTime.of(2026, 1, 1, 0, 0))
                .build();

        when(locationService.findAll()).thenReturn(List.of(full, minimal));
        // Bamburgh is in a sub-region; the minimal spot is in none.
        when(subRegionMembershipService.subRegionsByLocation())
                .thenReturn(Map.of(1L, new LocationSubRegionRow(1L, 71L, "Northumberland Coast")));

        when(parkingSpotService.byLocation()).thenReturn(Map.of(1L,
                List.of(new ParkingSpot("Example Bay", 55.59, -1.66, "At low water", 8))));
        when(seasonCalendar.byLocation()).thenReturn(Map.of(1L,
                List.of(new PlaceSeason("example-bloom", "Above Example Farm"), new PlaceSeason("other", null))));

        String expectedJson = "["
                + "{\"id\":1,\"name\":\"Bamburgh Castle\",\"lat\":55.609,\"lon\":-1.7099,"
                + "\"solarEventType\":[\"SUNSET\"],\"tideType\":[\"HIGH\"],"
                + "\"locationType\":[\"SEASCAPE\",\"WOODLAND\"],"
                + "\"region\":{\"id\":9,\"name\":\"Lake District\",\"enabled\":true,"
                + "\"baseName\":\"Keswick\",\"baseLat\":54.6,\"baseLon\":-3.13,"
                + "\"createdAt\":\"2026-01-01T00:00:00\"},"
                + "\"enabled\":true,\"createdAt\":\"2026-02-01T12:00:00\","
                + "\"driveTargetChangedAt\":\"2026-03-01T09:30:00\","
                + "\"consecutiveFailures\":2,\"lastFailureAt\":\"2026-02-02T08:00:00\","
                + "\"disabledReason\":\"test reason\",\"bortleClass\":4,"
                + "\"skyBrightnessSqm\":21.1,\"shoreNormalBearingDegrees\":90.0,"
                + "\"effectiveFetchMetres\":5000.0,\"avgShelfDepthMetres\":12.0,"
                + "\"coastalTidal\":true,\"elevationMetres\":30,\"overlooksWater\":true,\"mistProne\":true,"
                + "\"gridLat\":55.61,\"gridLng\":-1.71,\"bluebellExposure\":\"WOODLAND\","
                + "\"coastalStructure\":\"PIER\",\"structureFacesDeg\":45,\"structureLabel\":\"Bamburgh Pier\","
                + "\"woodlandOnly\":false,\"subRegionId\":71,\"subRegionName\":\"Northumberland Coast\","
                + "\"valleyFloorMetres\":120,\"valleyFloorLat\":55.6,\"valleyFloorLng\":-1.72,"
                + "\"tideLat\":55.39,\"tideLng\":-1.6,\"drivePointName\":\"Seahouses\","
                + "\"drivePointLat\":55.5834,\"drivePointLon\":-1.6537,\"drivePointWalkMinutes\":25,"
                + "\"parkingSpots\":[{\"name\":\"Example Bay\",\"lat\":55.59,\"lon\":-1.66,"
                + "\"whenToUse\":\"At low water\",\"walkMinutes\":8}],"
                + "\"seasons\":[{\"code\":\"example-bloom\",\"note\":\"Above Example Farm\"},"
                + "{\"code\":\"other\",\"note\":null}],"
                + "\"knownFor\":\"An old wreck on the sand\"},"
                + "{\"id\":2,\"name\":\"Minimal Spot\",\"lat\":1.0,\"lon\":2.0,"
                + "\"solarEventType\":[],\"tideType\":[],\"locationType\":[],\"region\":null,"
                + "\"enabled\":true,\"createdAt\":\"2026-01-01T00:00:00\","
                + "\"driveTargetChangedAt\":null,"
                + "\"consecutiveFailures\":0,\"lastFailureAt\":null,\"disabledReason\":null,"
                + "\"bortleClass\":null,\"skyBrightnessSqm\":null,"
                + "\"shoreNormalBearingDegrees\":null,\"effectiveFetchMetres\":null,"
                + "\"avgShelfDepthMetres\":null,\"coastalTidal\":false,\"elevationMetres\":null,"
                + "\"overlooksWater\":false,\"mistProne\":false,\"gridLat\":null,\"gridLng\":null,"
                + "\"bluebellExposure\":null,\"coastalStructure\":null,\"structureFacesDeg\":null,"
                + "\"structureLabel\":null,\"woodlandOnly\":false,\"subRegionId\":null,"
                + "\"subRegionName\":null,\"valleyFloorMetres\":null,\"valleyFloorLat\":null,"
                + "\"valleyFloorLng\":null,\"tideLat\":null,\"tideLng\":null,\"drivePointName\":null,"
                + "\"drivePointLat\":null,\"drivePointLon\":null,\"drivePointWalkMinutes\":null,"
                + "\"parkingSpots\":[],\"seasons\":[],\"knownFor\":null}"
                + "]";

        mockMvc.perform(get("/api/locations"))
                .andExpect(status().isOk())
                .andExpect(content().json(expectedJson, true));
    }
}
