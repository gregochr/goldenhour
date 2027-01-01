package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.SolarEventType;
import com.gregochr.goldenhour.entity.TideType;
import com.gregochr.goldenhour.model.AddLocationRequest;
import com.gregochr.goldenhour.model.LocationDto;
import com.gregochr.goldenhour.model.PlaceSeason;
import com.gregochr.goldenhour.model.LocationEnrichmentResult;
import com.gregochr.goldenhour.exception.UpstreamLookupException;
import com.gregochr.goldenhour.model.UpdateLocationRequest;
import com.gregochr.goldenhour.model.ValleyFloorCandidate;
import com.gregochr.goldenhour.model.ValleyFloorCandidates;
import com.gregochr.goldenhour.model.ValleyFloorCell;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import java.util.NoSuchElementException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Integration tests for {@link LocationController}.
 *
 * <p>Loads the full application context and mocks only {@link LocationService}.
 */
class LocationControllerTest extends AbstractControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private LocationController locationController;

    /** An invented place of each kind: both highlights, words only, seasons only, neither, and blank words. */
    private void stubHighlightedRoster() {
        when(locationService.findAll()).thenReturn(List.of(
                highlighted(1L, "Example Castle", "Still water at dawn"),
                highlighted(2L, "Example Wood", "Old oaks"),
                highlighted(3L, "Example Fell", null),
                highlighted(4L, "Example Quay", null),
                highlighted(5L, "Example Ford", "   ")));
        when(seasonCalendar.byLocation()).thenReturn(Map.of(
                1L, List.of(new PlaceSeason("MOSSFORTNIGHT", "Best by the north gate")),
                3L, List.of(new PlaceSeason("MOSSFORTNIGHT", null))));
    }

    private LocationEntity highlighted(Long id, String name, String knownFor) {
        LocationEntity entity = buildEntity(id, name, 54.43, -2.96);
        entity.setKnownFor(knownFor);
        return entity;
    }

    @ParameterizedTest
    @ValueSource(strings = {"LITE_USER", "SOMETHING_ELSE"})
    @DisplayName("a caller without Pro gets no highlights, and a door flag only where there were some")
    void getLocations_notPro_withholdsHighlights(String role) throws Exception {
        stubHighlightedRoster();

        String body = mockMvc.perform(get("/api/locations").with(user("reader").roles(role)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].knownFor").value(nullValue()))
                .andExpect(jsonPath("$[0].seasons").isEmpty())
                .andExpect(jsonPath("$[0].highlightsLocked").value(true))
                .andExpect(jsonPath("$[1].knownFor").value(nullValue()))
                .andExpect(jsonPath("$[1].highlightsLocked").value(true))
                .andExpect(jsonPath("$[2].seasons").isEmpty())
                .andExpect(jsonPath("$[2].highlightsLocked").value(true))
                .andExpect(jsonPath("$[3].highlightsLocked").doesNotExist())
                .andExpect(jsonPath("$[4].highlightsLocked").doesNotExist())
                .andReturn().getResponse().getContentAsString();

        assertThat(body).doesNotContain("Still water at dawn", "Old oaks", "MOSSFORTNIGHT", "north gate");
    }

    @ParameterizedTest
    @ValueSource(strings = {"PRO_USER", "ADMIN"})
    @DisplayName("Pro and Admin get the highlights as stored, with no door flag anywhere")
    void getLocations_pro_keepsHighlights(String role) throws Exception {
        stubHighlightedRoster();

        String body = mockMvc.perform(get("/api/locations").with(user("reader").roles(role)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].knownFor").value("Still water at dawn"))
                .andExpect(jsonPath("$[0].seasons[0].code").value("MOSSFORTNIGHT"))
                .andExpect(jsonPath("$[0].seasons[0].note").value("Best by the north gate"))
                .andExpect(jsonPath("$[1].knownFor").value("Old oaks"))
                .andExpect(jsonPath("$[2].seasons[0].code").value("MOSSFORTNIGHT"))
                .andReturn().getResponse().getContentAsString();

        assertThat(body).doesNotContain("highlightsLocked");
    }

    @Test
    @DisplayName("no authentication at all is treated as Lite")
    void getLocations_nullAuthentication_withholdsHighlights() {
        stubHighlightedRoster();

        List<LocationDto> served = locationController.getLocations(null);

        assertThat(served).extracting(LocationDto::knownFor).containsExactly(null, null, null, null, "   ");
        assertThat(served).allSatisfy(location -> assertThat(location.seasons()).isEmpty());
        assertThat(served).extracting(LocationDto::highlightsLocked)
                .containsExactly(true, true, true, null, null);
    }

    @Test
    @DisplayName("the Pro and Lite bodies carry different ETags, so a Lite request never revalidates a Pro body")
    void getLocations_etagDiffersByRole() throws Exception {
        stubHighlightedRoster();

        String proEtag = mockMvc.perform(get("/api/locations").with(user("reader").roles("PRO_USER")))
                .andReturn().getResponse().getHeader(HttpHeaders.ETAG);
        String liteEtag = mockMvc.perform(get("/api/locations").with(user("reader").roles("LITE_USER"))
                        .header(HttpHeaders.IF_NONE_MATCH, proEtag))
                .andExpect(status().isOk())
                .andReturn().getResponse().getHeader(HttpHeaders.ETAG);

        assertThat(proEtag).isNotBlank();
        assertThat(liteEtag).isNotBlank().isNotEqualTo(proEtag);
    }

    @Test
    @WithMockUser
    @DisplayName("GET /api/locations returns 200 with all locations")
    void getLocations_returnsAllLocations() throws Exception {
        when(locationService.findAll()).thenReturn(List.of(
                buildEntity(1L, "Ambleside", 54.43, -2.96),
                buildEntity(2L, "Durham UK", 54.7753, -1.5849)));

        mockMvc.perform(get("/api/locations"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].name").value("Ambleside"))
                .andExpect(jsonPath("$[1].name").value("Durham UK"))
                // No memberships (the mocked service answers an empty map): both fields are served, as null.
                .andExpect(jsonPath("$[0].subRegionId").value(nullValue()))
                .andExpect(jsonPath("$[0].subRegionName").value(nullValue()));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("the stored surface height is in neither the roster nor a saved-location response")
    void surfaceHeightIsNeverServed() throws Exception {
        LocationEntity entity = buildEntity(1L, "Ambleside", 54.43, -2.96);
        entity.setSurfaceHeightMetres(94.6);
        entity.setSurfaceHeightLat(54.43);
        entity.setSurfaceHeightLon(-2.96);
        when(locationService.findAll()).thenReturn(List.of(entity));
        when(locationService.add(argThat(request -> request != null && "Ambleside".equals(request.name())
                && request.lat() == 54.43 && request.lon() == -2.96))).thenReturn(entity);

        mockMvc.perform(get("/api/locations"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].name").value("Ambleside"))
                .andExpect(jsonPath("$[0].surfaceHeightMetres").doesNotExist())
                .andExpect(jsonPath("$[0].surfaceHeightLat").doesNotExist())
                .andExpect(jsonPath("$[0].surfaceHeightLon").doesNotExist());
        mockMvc.perform(post("/api/locations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Ambleside\",\"lat\":54.43,\"lon\":-2.96}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Ambleside"))
                .andExpect(jsonPath("$.surfaceHeightMetres").doesNotExist())
                .andExpect(jsonPath("$.surfaceHeightLat").doesNotExist())
                .andExpect(jsonPath("$.surfaceHeightLon").doesNotExist());
    }

    @Test
    @WithMockUser
    @DisplayName("GET /api/locations returns 200 with empty list when no locations exist")
    void getLocations_noLocations_returnsEmptyList() throws Exception {
        when(locationService.findAll()).thenReturn(List.of());

        mockMvc.perform(get("/api/locations"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("POST /api/locations returns 200 with the saved entity for valid input")
    void addLocation_validRequest_returnsSavedEntity() throws Exception {
        LocationEntity saved = buildEntity(3L, "Bamburgh Castle", 55.6090, -1.7099);
        when(locationService.add(any(AddLocationRequest.class))).thenReturn(saved);

        mockMvc.perform(post("/api/locations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Bamburgh Castle\",\"lat\":55.609,\"lon\":-1.7099}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Bamburgh Castle"))
                .andExpect(jsonPath("$.lat").value(55.6090))
                .andExpect(jsonPath("$.lon").value(-1.7099));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("POST /api/locations with metadata returns 200")
    void addLocation_withMetadata_returnsSavedEntity() throws Exception {
        LocationEntity saved = LocationEntity.builder()
                .id(3L).name("Bamburgh").lat(55.6).lon(-1.7)
                .solarEventType(new HashSet<>(Set.of(SolarEventType.SUNSET)))
                .locationType(Set.of(LocationType.SEASCAPE))
                .tideType(Set.of(TideType.HIGH, TideType.MID, TideType.LOW))
                .createdAt(LocalDateTime.of(2026, 2, 28, 12, 0))
                .build();
        when(locationService.add(any(AddLocationRequest.class))).thenReturn(saved);

        mockMvc.perform(post("/api/locations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Bamburgh\",\"lat\":55.6,\"lon\":-1.7,"
                                + "\"solarEventTypes\":[\"SUNSET\"],"
                                + "\"locationType\":\"SEASCAPE\","
                                + "\"tideTypes\":[\"HIGH\",\"MID\",\"LOW\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Bamburgh"))
                .andExpect(jsonPath("$.solarEventType").isArray())
                .andExpect(jsonPath("$.solarEventType[0]").value("SUNSET"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("POST /api/locations returns 400 when the service rejects a duplicate name")
    void addLocation_duplicateName_returns400() throws Exception {
        when(locationService.add(any(AddLocationRequest.class)))
                .thenThrow(new IllegalArgumentException("A location named 'Durham UK' already exists"));

        mockMvc.perform(post("/api/locations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Durham UK\",\"lat\":54.7753,\"lon\":-1.5849}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("A location named 'Durham UK' already exists"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("POST /api/locations returns 400 when the service rejects an invalid latitude")
    void addLocation_invalidLatitude_returns400() throws Exception {
        when(locationService.add(any(AddLocationRequest.class)))
                .thenThrow(new IllegalArgumentException("Latitude must be between -90 and 90"));

        mockMvc.perform(post("/api/locations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Test\",\"lat\":999,\"lon\":0}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Latitude must be between -90 and 90"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} updates location metadata")
    void updateLocation_validRequest_returnsUpdatedEntity() throws Exception {
        LocationEntity updated = buildEntity(1L, "Durham UK", 54.7753, -1.5849);
        updated.setSolarEventType(new HashSet<>(Set.of(SolarEventType.SUNSET)));
        when(locationService.update(eq(1L), any(UpdateLocationRequest.class))).thenReturn(updated);

        mockMvc.perform(put("/api/locations/1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"solarEventTypes\":[\"SUNSET\"]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.solarEventType").isArray())
                .andExpect(jsonPath("$.solarEventType[0]").value("SUNSET"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("POST /api/locations carries mistProne:true through to the AddLocationRequest")
    void addLocation_mistProneTrue_reachesTheService() throws Exception {
        when(locationService.add(any(AddLocationRequest.class)))
                .thenReturn(buildEntity(4L, "Brathay", 54.43, -3.03));

        mockMvc.perform(post("/api/locations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Brathay\",\"lat\":54.43,\"lon\":-3.03,"
                                + "\"mistProne\":true}"))
                .andExpect(status().isOk());

        ArgumentCaptor<AddLocationRequest> captor = ArgumentCaptor.forClass(AddLocationRequest.class);
        verify(locationService).add(captor.capture());
        assertThat(captor.getValue().mistProne()).isEqualTo(Boolean.TRUE);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} carries mistProne:false through to the UpdateLocationRequest")
    void updateLocation_mistProneFalse_reachesTheService() throws Exception {
        when(locationService.update(eq(1L), any(UpdateLocationRequest.class)))
                .thenReturn(buildEntity(1L, "Durham UK", 54.7753, -1.5849));

        mockMvc.perform(put("/api/locations/1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"mistProne\":false}"))
                .andExpect(status().isOk());

        ArgumentCaptor<UpdateLocationRequest> captor = ArgumentCaptor.forClass(UpdateLocationRequest.class);
        verify(locationService).update(eq(1L), captor.capture());
        assertThat(captor.getValue().mistProne()).isEqualTo(Boolean.FALSE);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} with no mistProne key leaves it null: the don't-change contract")
    void updateLocation_noMistProneKey_isNull() throws Exception {
        when(locationService.update(eq(1L), any(UpdateLocationRequest.class)))
                .thenReturn(buildEntity(1L, "Durham UK", 54.7753, -1.5849));

        mockMvc.perform(put("/api/locations/1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"solarEventTypes\":[\"SUNSET\"]}"))
                .andExpect(status().isOk());

        ArgumentCaptor<UpdateLocationRequest> captor = ArgumentCaptor.forClass(UpdateLocationRequest.class);
        verify(locationService).update(eq(1L), captor.capture());
        assertThat(captor.getValue().mistProne()).isNull();
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id}/enabled toggles enabled state")
    void setLocationEnabled_validRequest_returnsUpdatedEntity() throws Exception {
        LocationEntity entity = buildEntity(1L, "Durham UK", 54.7753, -1.5849);
        entity.setEnabled(false);
        when(locationService.setEnabled(1L, false)).thenReturn(entity);

        mockMvc.perform(put("/api/locations/1/enabled")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"enabled\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.enabled").value(false));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id}/enabled returns 409 with the server's sentence in a switched-off region")
    void setLocationEnabled_regionOff_returns409() throws Exception {
        when(locationService.setEnabled(1L, true))
                .thenThrow(new com.gregochr.goldenhour.exception.RegionStateConflictException(
                        "Turn Northumberland on first."));

        mockMvc.perform(put("/api/locations/1/enabled")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"enabled\":true}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("Turn Northumberland on first."));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("POST /api/locations returns 409 when the region is switched off")
    void addLocation_regionOff_returns409() throws Exception {
        // Stubbed on the exact request, so the test fails if the controller drops or changes regionId.
        when(locationService.add(argThat((AddLocationRequest r) -> r != null
                && "Rogue Bay".equals(r.name()) && Long.valueOf(1L).equals(r.regionId())
                && r.lat() == 55.6 && r.lon() == -1.7)))
                .thenThrow(new com.gregochr.goldenhour.exception.RegionStateConflictException(
                        "Turn Northumberland on first."));

        mockMvc.perform(post("/api/locations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Rogue Bay\",\"lat\":55.6,\"lon\":-1.7,\"regionId\":1}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("Turn Northumberland on first."));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("POST /api/locations returns 422 NO_ROAD_ROUTE when the guard refuses, and never reaches the service")
    void addLocation_noRoadRoute_returns422() throws Exception {
        org.mockito.Mockito.doThrow(new com.gregochr.goldenhour.exception.NoRoadRouteException(
                        "No road route reaches this point. Add a drive point, e.g. the nearest village or car park."))
                .when(routabilityGuard).requireRoutableOnAdd(
                        argThat((AddLocationRequest r) -> r != null && "Helvellyn".equals(r.name())));

        mockMvc.perform(post("/api/locations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Helvellyn\",\"lat\":54.5275,\"lon\":-3.0162}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("NO_ROAD_ROUTE"))
                .andExpect(jsonPath("$.field").value("drivePoint"))
                .andExpect(jsonPath("$.error").value(
                        "No road route reaches this point. Add a drive point, e.g. the nearest village or car park."));

        verifyNoInteractions(locationService);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("POST /api/locations carries the drive point to the guard and the service")
    void addLocation_drivePoint_reachesTheGuardAndService() throws Exception {
        when(locationService.add(argThat((AddLocationRequest r) -> r != null
                && "Glenridding".equals(r.drivePointName()) && Double.valueOf(54.5442).equals(r.drivePointLat())
                && Double.valueOf(-2.9505).equals(r.drivePointLon()))))
                .thenReturn(buildEntity(5L, "Helvellyn", 54.5275, -3.0162));

        mockMvc.perform(post("/api/locations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Helvellyn\",\"lat\":54.5275,\"lon\":-3.0162,"
                                + "\"drivePointName\":\"Glenridding\",\"drivePointLat\":54.5442,"
                                + "\"drivePointLon\":-2.9505}"))
                .andExpect(status().isOk());

        verify(routabilityGuard).requireRoutableOnAdd(argThat((AddLocationRequest r) -> r != null
                && "Glenridding".equals(r.drivePointName())));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} returns 422 when the guard refuses a move or a clear, and saves nothing")
    void updateLocation_noRoadRoute_returns422() throws Exception {
        org.mockito.Mockito.doThrow(new com.gregochr.goldenhour.exception.NoRoadRouteException("No route."))
                .when(routabilityGuard).requireRoutableOnUpdate(eq(1L),
                        argThat((UpdateLocationRequest r) -> r != null && Boolean.TRUE.equals(r.clearDrivePoint())));

        mockMvc.perform(put("/api/locations/1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"clearDrivePoint\":true}"))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("NO_ROAD_ROUTE"))
                .andExpect(jsonPath("$.error").value("No route."));

        verifyNoInteractions(locationService);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} runs the guard before the service, with the drive point fields")
    void updateLocation_drivePoint_reachesTheGuardAndService() throws Exception {
        when(locationService.update(eq(1L), argThat((UpdateLocationRequest r) -> r != null
                && "Glenridding".equals(r.drivePointName()))))
                .thenReturn(buildEntity(1L, "Helvellyn", 54.5275, -3.0162));

        mockMvc.perform(put("/api/locations/1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"drivePointName\":\"Glenridding\",\"drivePointLat\":54.5442,"
                                + "\"drivePointLon\":-2.9505}"))
                .andExpect(status().isOk());

        org.mockito.InOrder order = org.mockito.Mockito.inOrder(routabilityGuard, locationService);
        order.verify(routabilityGuard).requireRoutableOnUpdate(eq(1L),
                argThat((UpdateLocationRequest r) -> r != null && Double.valueOf(54.5442).equals(r.drivePointLat())));
        order.verify(locationService).update(eq(1L),
                argThat((UpdateLocationRequest r) -> r != null && "Glenridding".equals(r.drivePointName())));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} returns 409 when moving a switched-on location into a switched-off region")
    void updateLocation_moveIntoRegionOff_returns409() throws Exception {
        when(locationService.update(eq(1L), argThat((UpdateLocationRequest r) -> r != null
                && Long.valueOf(2L).equals(r.regionId()) && r.name() == null && r.lat() == null)))
                .thenThrow(new com.gregochr.goldenhour.exception.RegionStateConflictException(
                        "Turn Northumberland on first."));

        mockMvc.perform(put("/api/locations/1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"regionId\":2}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("Turn Northumberland on first."));
    }

    @Test
    @WithMockUser
    @DisplayName("PUT /api/locations/{id} returns 403 for non-ADMIN")
    void updateLocation_nonAdmin_returns403() throws Exception {
        mockMvc.perform(put("/api/locations/1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"solarEventTypes\":[\"SUNSET\"]}"))
                .andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser
    @DisplayName("POST /api/locations returns 403 for non-ADMIN and never reaches the service")
    void addLocation_nonAdmin_returns403AndDoesNotCreate() throws Exception {
        // The status alone is the weaker half of this assertion. Creation defaults the row to
        // enabled and, for a coastal location, spends a billable WorldTides request from inside
        // LocationService.add — so what matters is that the service is never entered at all.
        mockMvc.perform(post("/api/locations")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Rogue Bay\",\"lat\":55.6,\"lon\":-1.7,"
                                + "\"locationType\":\"SEASCAPE\"}"))
                .andExpect(status().isForbidden());

        verifyNoInteractions(locationService);
    }

    // --- resetLocationFailures endpoint ---

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/reset-failures returns 200 with the reset entity")
    void resetFailures_asAdmin_returnsResetEntity() throws Exception {
        LocationEntity entity = buildEntity(1L, "Durham UK", 54.7753, -1.5849);
        when(locationService.resetFailures("Durham UK")).thenReturn(entity);

        mockMvc.perform(put("/api/locations/reset-failures?name=Durham UK"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.name").value("Durham UK"));
    }

    @Test
    @WithMockUser
    @DisplayName("PUT /api/locations/reset-failures returns 403 for non-ADMIN")
    void resetFailures_nonAdmin_returns403() throws Exception {
        mockMvc.perform(put("/api/locations/reset-failures?name=Durham UK"))
                .andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/reset-failures returns 404 when location not found")
    void resetFailures_unknownLocation_returns404() throws Exception {
        when(locationService.resetFailures("Unknown"))
                .thenThrow(new NoSuchElementException("Location not found: Unknown"));

        mockMvc.perform(put("/api/locations/reset-failures?name=Unknown"))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("PUT /api/locations/reset-failures returns 401 when unauthenticated")
    void resetFailures_unauthenticated_returns401() throws Exception {
        mockMvc.perform(put("/api/locations/reset-failures?name=Test"))
                .andExpect(status().isUnauthorized());
    }

    // --- 404 edge cases for existing endpoints ---

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} returns 404 when location does not exist")
    void updateLocation_notFound_returns404() throws Exception {
        when(locationService.update(eq(999L), any(UpdateLocationRequest.class)))
                .thenThrow(new NoSuchElementException("Location not found: 999"));

        mockMvc.perform(put("/api/locations/999")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"solarEventTypes\":[\"SUNSET\"]}"))
                .andExpect(status().isNotFound());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id}/enabled returns 404 when location does not exist")
    void setLocationEnabled_notFound_returns404() throws Exception {
        when(locationService.setEnabled(999L, false))
                .thenThrow(new NoSuchElementException("Location not found: 999"));

        mockMvc.perform(put("/api/locations/999/enabled")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"enabled\":false}"))
                .andExpect(status().isNotFound());
    }

    @Test
    @DisplayName("GET /api/locations returns 401 when unauthenticated")
    void getLocations_unauthenticated_returns401() throws Exception {
        mockMvc.perform(get("/api/locations"))
                .andExpect(status().isUnauthorized());
    }

    // --- enrichLocation endpoint ---

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/locations/enrich returns 200 with all enrichment fields")
    void enrichLocation_admin_returns200WithAllFields() throws Exception {
        when(locationEnrichmentService.enrich(54.6124, -3.1179))
                .thenReturn(new LocationEnrichmentResult(3, 21.72, 368, 54.611, -3.121));

        mockMvc.perform(get("/api/locations/enrich")
                        .param("lat", "54.6124")
                        .param("lon", "-3.1179"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bortleClass").value(3))
                .andExpect(jsonPath("$.skyBrightnessSqm").value(21.72))
                .andExpect(jsonPath("$.elevationMetres").value(368))
                .andExpect(jsonPath("$.gridLat").value(54.611))
                .andExpect(jsonPath("$.gridLng").value(-3.121));

        verify(locationEnrichmentService).enrich(eq(54.6124), eq(-3.1179));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/locations/enrich returns 200 with nulls for failed API sources")
    void enrichLocation_partialFailure_returnsNulls() throws Exception {
        when(locationEnrichmentService.enrich(54.0, -2.0))
                .thenReturn(new LocationEnrichmentResult(null, null, 50, null, null));

        mockMvc.perform(get("/api/locations/enrich")
                        .param("lat", "54.0")
                        .param("lon", "-2.0"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bortleClass").doesNotExist())
                .andExpect(jsonPath("$.skyBrightnessSqm").doesNotExist())
                .andExpect(jsonPath("$.elevationMetres").value(50))
                .andExpect(jsonPath("$.gridLat").doesNotExist())
                .andExpect(jsonPath("$.gridLng").doesNotExist());

        verify(locationEnrichmentService).enrich(eq(54.0), eq(-2.0));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/locations/enrich returns all nulls when every source fails")
    void enrichLocation_allFail_returnsAllNulls() throws Exception {
        when(locationEnrichmentService.enrich(55.0, -1.5))
                .thenReturn(new LocationEnrichmentResult(null, null, null, null, null));

        mockMvc.perform(get("/api/locations/enrich")
                        .param("lat", "55.0")
                        .param("lon", "-1.5"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bortleClass").doesNotExist())
                .andExpect(jsonPath("$.skyBrightnessSqm").doesNotExist())
                .andExpect(jsonPath("$.elevationMetres").doesNotExist())
                .andExpect(jsonPath("$.gridLat").doesNotExist())
                .andExpect(jsonPath("$.gridLng").doesNotExist());
    }

    @Test
    @WithMockUser
    @DisplayName("GET /api/locations/enrich returns 403 for non-ADMIN user")
    void enrichLocation_nonAdmin_returns403() throws Exception {
        mockMvc.perform(get("/api/locations/enrich")
                        .param("lat", "54.0")
                        .param("lon", "-2.0"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("GET /api/locations/enrich returns 401 when unauthenticated")
    void enrichLocation_unauthenticated_returns401() throws Exception {
        mockMvc.perform(get("/api/locations/enrich")
                        .param("lat", "54.0")
                        .param("lon", "-2.0"))
                .andExpect(status().isUnauthorized());
    }

    // --- valley-floor endpoints and the height fields on PUT ---

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} carries the height fields through to the UpdateLocationRequest")
    void updateLocation_heightFields_reachTheService() throws Exception {
        UpdateLocationRequest expected = new UpdateLocationRequest(null, null, null, null, null, null, null,
                null, null, 368, 80, 54.575, -3.152, Boolean.FALSE);
        when(locationService.update(7L, expected))
                .thenReturn(buildEntity(7L, "Latrigg", 54.6, -3.1));

        mockMvc.perform(put("/api/locations/7")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"elevationMetres\":368,\"valleyFloorMetres\":80,"
                                + "\"valleyFloorLat\":54.575,\"valleyFloorLng\":-3.152,"
                                + "\"clearValleyFloor\":false}"))
                .andExpect(status().isOk());

        verify(locationService).update(7L, expected);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} carries the tide-point fields through to the UpdateLocationRequest")
    void updateLocation_tidePointFields_reachTheService() throws Exception {
        UpdateLocationRequest expected = new UpdateLocationRequest(null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, 55.0, -1.4, Boolean.FALSE);
        when(locationService.update(7L, expected))
                .thenReturn(buildEntity(7L, "Cullercoats", 55.03, -1.43));

        mockMvc.perform(put("/api/locations/7")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tideLat\":55.0,\"tideLng\":-1.4,\"clearTidePoint\":false}"))
                .andExpect(status().isOk());

        verify(locationService).update(7L, expected);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} with a tide point the service rejects returns 400")
    void updateLocation_tidePointRejected_returns400() throws Exception {
        UpdateLocationRequest expected = new UpdateLocationRequest(null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, 56.0, -1.4, null);
        when(locationService.update(7L, expected))
                .thenThrow(new IllegalArgumentException("The tide point must be within 25 km of the location"));

        mockMvc.perform(put("/api/locations/7")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tideLat\":56.0,\"tideLng\":-1.4}"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} with none of the height keys leaves them all null")
    void updateLocation_noHeightKeys_allNull() throws Exception {
        UpdateLocationRequest expected = new UpdateLocationRequest("Latrigg", null, null, null, null, null, null,
                null, null, null, null, null, null, null);
        when(locationService.update(7L, expected))
                .thenReturn(buildEntity(7L, "Latrigg", 54.6, -3.1));

        mockMvc.perform(put("/api/locations/7")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Latrigg\"}"))
                .andExpect(status().isOk());

        verify(locationService).update(7L, expected);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/locations/valley-floor-candidates returns the always-present shape for an admin")
    void valleyFloorCandidates_admin_returnsShape() throws Exception {
        when(locationEnrichmentService.valleyFloorCandidates(54.6, -3.1)).thenReturn(
                new ValleyFloorCandidates(300, List.of(new ValleyFloorCandidate(120, 54.58, -3.15, 2.4, "SW"))));

        mockMvc.perform(get("/api/locations/valley-floor-candidates")
                        .param("lat", "54.6").param("lon", "-3.1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.siteSampleMetres").value(300))
                .andExpect(jsonPath("$.candidates.length()").value(1))
                .andExpect(jsonPath("$.candidates[0].metres").value(120))
                .andExpect(jsonPath("$.candidates[0].lat").value(54.58))
                .andExpect(jsonPath("$.candidates[0].lng").value(-3.15))
                .andExpect(jsonPath("$.candidates[0].distanceKm").value(2.4))
                .andExpect(jsonPath("$.candidates[0].bearing").value("SW"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/locations/valley-floor-candidates serves an empty list as an empty list")
    void valleyFloorCandidates_none_emptyList() throws Exception {
        when(locationEnrichmentService.valleyFloorCandidates(54.6, -3.1))
                .thenReturn(new ValleyFloorCandidates(300, List.of()));

        mockMvc.perform(get("/api/locations/valley-floor-candidates")
                        .param("lat", "54.6").param("lon", "-3.1"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.candidates.length()").value(0));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/locations/valley-floor-candidates is a 502 with a message when the lookup fails")
    void valleyFloorCandidates_upstreamFailure_502() throws Exception {
        when(locationEnrichmentService.valleyFloorCandidates(54.6, -3.1))
                .thenThrow(new UpstreamLookupException("Could not look up the surrounding heights"));

        mockMvc.perform(get("/api/locations/valley-floor-candidates")
                        .param("lat", "54.6").param("lon", "-3.1"))
                .andExpect(status().isBadGateway())
                .andExpect(jsonPath("$.error").value("Could not look up the surrounding heights"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/locations/valley-floor-candidates is a 400 for out-of-range coordinates")
    void valleyFloorCandidates_badCoordinates_400() throws Exception {
        when(locationEnrichmentService.valleyFloorCandidates(95.0, 0.0))
                .thenThrow(new IllegalArgumentException("Latitude must be between -90 and 90"));

        mockMvc.perform(get("/api/locations/valley-floor-candidates")
                        .param("lat", "95").param("lon", "0"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @WithMockUser(roles = {"PRO_USER"})
    @DisplayName("GET /api/locations/valley-floor-candidates is 403 for PRO_USER")
    void valleyFloorCandidates_pro_403() throws Exception {
        mockMvc.perform(get("/api/locations/valley-floor-candidates")
                        .param("lat", "54.6").param("lon", "-3.1"))
                .andExpect(status().isForbidden());
        verifyNoInteractions(locationEnrichmentService);
    }

    @Test
    @WithMockUser(roles = {"LITE_USER"})
    @DisplayName("GET /api/locations/valley-floor-candidates is 403 for LITE_USER")
    void valleyFloorCandidates_lite_403() throws Exception {
        mockMvc.perform(get("/api/locations/valley-floor-candidates")
                        .param("lat", "54.6").param("lon", "-3.1"))
                .andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/locations/valley-floor-cell returns the cell for an admin")
    void valleyFloorCell_admin_returnsCell() throws Exception {
        when(locationEnrichmentService.valleyFloorCell(54.58, -3.15, 80.0))
                .thenReturn(new ValleyFloorCell(54.575, -3.152, 80.0, 0.4));

        mockMvc.perform(get("/api/locations/valley-floor-cell")
                        .param("lat", "54.58").param("lon", "-3.15").param("elevation", "80"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cellLat").value(54.575))
                .andExpect(jsonPath("$.cellLng").value(-3.152))
                .andExpect(jsonPath("$.cellElevationMetres").value(80.0))
                .andExpect(jsonPath("$.cellDistanceKm").value(0.4));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/locations/valley-floor-cell is a 502 when the lookup fails")
    void valleyFloorCell_upstreamFailure_502() throws Exception {
        when(locationEnrichmentService.valleyFloorCell(54.58, -3.15, 80.0))
                .thenThrow(new UpstreamLookupException("no cell"));

        mockMvc.perform(get("/api/locations/valley-floor-cell")
                        .param("lat", "54.58").param("lon", "-3.15").param("elevation", "80"))
                .andExpect(status().isBadGateway());
    }

    @Test
    @WithMockUser(roles = {"PRO_USER"})
    @DisplayName("GET /api/locations/valley-floor-cell is 403 for PRO_USER")
    void valleyFloorCell_pro_403() throws Exception {
        mockMvc.perform(get("/api/locations/valley-floor-cell")
                        .param("lat", "54.58").param("lon", "-3.15").param("elevation", "80"))
                .andExpect(status().isForbidden());
    }

    @Test
    @WithMockUser(roles = {"LITE_USER"})
    @DisplayName("GET /api/locations/valley-floor-cell is 403 for LITE_USER")
    void valleyFloorCell_lite_403() throws Exception {
        mockMvc.perform(get("/api/locations/valley-floor-cell")
                        .param("lat", "54.58").param("lon", "-3.15").param("elevation", "80"))
                .andExpect(status().isForbidden());
    }

    private LocationEntity buildEntity(Long id, String name, double lat, double lon) {
        return LocationEntity.builder()
                .id(id)
                .name(name)
                .lat(lat)
                .lon(lon)
                .createdAt(LocalDateTime.of(2026, 2, 22, 12, 0))
                .build();
    }

    @Test
    @WithMockUser
    @DisplayName("GET /api/locations serves each place's walk and other parking spots, and an empty list without any")
    void getLocations_servesParkingSpots() throws Exception {
        LocationEntity head = buildEntity(1L, "Example Head", 55.0, -1.5);
        head.setDrivePointWalkMinutes(30);
        when(locationService.findAll()).thenReturn(List.of(head, buildEntity(2L, "Example Sands", 55.1, -1.5)));
        when(parkingSpotService.byLocation()).thenReturn(java.util.Map.of(1L, List.of(
                new com.gregochr.goldenhour.model.ParkingSpot("Example Bay", 55.01, -1.5, "When full", 8))));

        mockMvc.perform(get("/api/locations"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].drivePointWalkMinutes").value(30))
                .andExpect(jsonPath("$[0].parkingSpots[0].name").value("Example Bay"))
                .andExpect(jsonPath("$[0].parkingSpots[0].lat").value(55.01))
                .andExpect(jsonPath("$[0].parkingSpots[0].whenToUse").value("When full"))
                .andExpect(jsonPath("$[0].parkingSpots[0].walkMinutes").value(8))
                .andExpect(jsonPath("$[1].drivePointWalkMinutes").value(nullValue()))
                .andExpect(jsonPath("$[1].parkingSpots.length()").value(0));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} answers a refused spot with its row, for a road (422) or a rule (400)")
    void updateLocation_refusedSpot_carriesItsRow() throws Exception {
        org.mockito.Mockito.doThrow(new com.gregochr.goldenhour.exception.NoRoadRouteException("No route.", 1))
                .when(routabilityGuard).requireRoutableOnUpdate(eq(1L),
                        argThat((UpdateLocationRequest r) -> r != null && r.parkingSpots() != null));
        when(locationService.update(eq(2L), argThat((UpdateLocationRequest r) -> r != null)))
                .thenThrow(new com.gregochr.goldenhour.exception.InvalidParkingSpotException("Too far.", 0));
        String body = "{\"parkingSpots\":[{\"name\":\"Example Bay\",\"lat\":55.0,\"lon\":-1.5}]}";

        mockMvc.perform(put("/api/locations/1").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isUnprocessableEntity())
                .andExpect(jsonPath("$.code").value("NO_ROAD_ROUTE"))
                .andExpect(jsonPath("$.field").value("parkingSpot"))
                .andExpect(jsonPath("$.spotIndex").value(1));
        mockMvc.perform(put("/api/locations/2").contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Too far."))
                .andExpect(jsonPath("$.field").value("parkingSpot"))
                .andExpect(jsonPath("$.spotIndex").value(0));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT /api/locations/{id} says a drive point too far from the pin belongs to the drive point (400)")
    void updateLocation_farDrivePoint_namesTheDrivePoint() throws Exception {
        org.mockito.Mockito.doAnswer(call -> {
            new com.gregochr.goldenhour.model.DrivePoint("Example village", 57.0, -1.5)
                    .requireWithinRangeOf(55.0, -1.5);
            return null;
        }).when(routabilityGuard).requireRoutableOnUpdate(eq(3L), argThat((UpdateLocationRequest r) -> r != null));

        mockMvc.perform(put("/api/locations/3").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("The drive point must be within 25 km of the location"))
                .andExpect(jsonPath("$.field").value("drivePoint"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("The service's own refusals: a far drive point names its field, on POST too; any other does not")
    void addLocation_serviceRefusals_onlyTheFarDrivePointNamesAField() throws Exception {
        when(locationService.add(argThat((AddLocationRequest r) -> r != null && "Far".equals(r.name()))))
                .thenThrow(new com.gregochr.goldenhour.exception.DrivePointTooFarException(
                        "The drive point must be within 25 km of the location"));
        when(locationService.add(argThat((AddLocationRequest r) -> r != null && "Taken".equals(r.name()))))
                .thenThrow(new IllegalArgumentException("Taken already."));
        when(locationService.update(eq(4L), argThat((UpdateLocationRequest r) -> r != null)))
                .thenThrow(new IllegalArgumentException("Taken already."));

        mockMvc.perform(post("/api/locations").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Far\",\"lat\":55.0,\"lon\":-1.5}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.field").value("drivePoint"));
        mockMvc.perform(post("/api/locations").contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Taken\",\"lat\":55.0,\"lon\":-1.5}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Taken already."))
                .andExpect(jsonPath("$.field").doesNotExist());
        mockMvc.perform(put("/api/locations/4").contentType(MediaType.APPLICATION_JSON).content("{}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.field").doesNotExist());
    }
}
