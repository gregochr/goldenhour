package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AstroConditionsEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.model.CurrentNight;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.DriveStatus;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.ReachEntry;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.NoSuchElementException;

import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Role access, wire format and caching of {@link NightsController}. */
class NightsControllerTest extends AbstractControllerTest {

    private static final LocalDate TODAY = LocalDate.now(java.time.ZoneId.of("Europe/London"));

    @Autowired
    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        RegionEntity dales = RegionEntity.builder().id(1L).name("Dales").enabled(true).build();
        LocationEntity copt = LocationEntity.builder().id(1L).name("Copt Hill").region(dales)
                .bortleClass(3).skyBrightnessSqm(21.4).build();
        when(locationRepository.findByBortleClassIsNotNullAndEnabledTrue()).thenReturn(List.of(copt));
        when(astroConditionsRepository.findByForecastDateFetchingLocation(TODAY)).thenReturn(List.of(
                AstroConditionsEntity.builder().location(copt).forecastDate(TODAY).stars(5)
                        .runTimestamp(Instant.parse("2026-12-30T15:00:00Z"))
                        .nauticalDuskUtc(TODAY.atTime(17, 0)).nauticalDawnUtc(TODAY.plusDays(1).atTime(6, 30))
                        .build()));
        when(forecastRunService.currentNight()).thenReturn(
                new CurrentNight(TODAY, Instant.parse("2027-01-01T07:10:10Z")));
        when(forecastRunService.getAvailableDates()).thenReturn(List.of());
        when(auroraProperties.getBortleThreshold()).thenReturn(new AuroraProperties.BortleThreshold());
        when(reachService.getReach(argThat(auth -> auth != null && "user".equals(auth.getName())))).thenReturn(List.of(
                new ReachEntry(1L, 50, 30, DriveStatus.MEASURED, null, null)));
        DailyBriefingResponse briefing = mock(DailyBriefingResponse.class);
        when(briefing.hotTopics()).thenReturn(List.of(
                new HotTopic("METEOR", "Meteor shower", "x", TODAY, 7, null, List.of(), null, null)));
        when(briefingService.getCachedBriefingForApi()).thenReturn(briefing);
    }

    private String body(String role) {
        String day = TODAY.toString();
        String byTier = "PRO".equals(role)
                ? "{\"45\":{\"verdict\":null,\"best\":null},"
                        + "\"90\":{\"verdict\":\"UNRATED\",\"best\":{\"locationId\":1,\"name\":\"Copt Hill\","
                        + "\"rating\":5}},\"150\":{\"verdict\":\"UNRATED\",\"best\":{\"locationId\":1,"
                        + "\"name\":\"Copt Hill\",\"rating\":5}}}"
                : "{}";
        return "{\"currentNightEndsAt\":\"2027-01-01T07:10:10Z\",\"nights\":[{\"date\":\"" + day + "\","
                + "\"nightStart\":\"" + day + "T17:00:00\",\"nightEnd\":\"" + TODAY.plusDays(1) + "T06:30:00\","
                + "\"nightEvent\":{\"kind\":\"METEOR\",\"label\":\"Meteors\",\"topicId\":\"METEOR:" + day + "\"},"
                + "\"darkSky\":{\"scored\":true,\"verdict\":\"UNRATED\",\"best\":{\"locationId\":1,"
                + "\"name\":\"Copt Hill\",\"rating\":5},\"byTier\":" + byTier + ",\"order\":[1]},"
                + "\"aurora\":null}," + unscored(1) + "," + unscored(2) + "," + unscored(3) + "]}";
    }

    private static String unscored(int offset) {
        return "{\"date\":\"" + TODAY.plusDays(offset) + "\",\"nightStart\":null,\"nightEnd\":null,"
                + "\"nightEvent\":null,\"darkSky\":{\"scored\":false,\"verdict\":null,\"best\":null,"
                + "\"byTier\":{},\"order\":[]},\"aurora\":null}";
    }

    @Test
    @DisplayName("PRO: the whole wire body, field by field, sent no-store")
    @WithMockUser(roles = {"PRO_USER"})
    void getNights_pro_wireShape() throws Exception {
        mockMvc.perform(get("/api/nights"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", "no-store"))
                .andExpect(content().json(body("PRO"), org.springframework.test.json.JsonCompareMode.STRICT));
    }

    @Test
    @DisplayName("LITE: 200, with no drive tiers and no aurora")
    @WithMockUser(roles = {"LITE_USER"})
    void getNights_lite_noTiers() throws Exception {
        mockMvc.perform(get("/api/nights"))
                .andExpect(status().isOk())
                .andExpect(content().json(body("LITE"), org.springframework.test.json.JsonCompareMode.STRICT));
    }

    @Test
    @DisplayName("ADMIN may read it")
    @WithMockUser(roles = {"ADMIN"})
    void getNights_admin_200() throws Exception {
        mockMvc.perform(get("/api/nights")).andExpect(status().isOk());
    }

    @Test
    @DisplayName("401 without a token")
    void getNights_anonymous_401() throws Exception {
        mockMvc.perform(get("/api/nights")).andExpect(status().isUnauthorized());
    }

    @Test
    @DisplayName("an unknown origin is 404 and a region with no base 400, as reach-verdicts answers")
    @WithMockUser(roles = {"PRO_USER"})
    void getNights_badOrigin() throws Exception {
        when(regionService.findById(9L)).thenThrow(new NoSuchElementException("No region with id 9"));
        when(regionService.findById(2L)).thenReturn(
                RegionEntity.builder().id(2L).name("Coast").enabled(true).build());

        mockMvc.perform(get("/api/nights").param("origin", "9")).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/nights").param("origin", "2")).andExpect(status().isBadRequest());
    }
}
