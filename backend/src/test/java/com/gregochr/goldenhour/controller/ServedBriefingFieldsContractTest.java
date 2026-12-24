package com.gregochr.goldenhour.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.LocationTideFact;
import com.gregochr.goldenhour.model.SkyCondition;
import com.gregochr.goldenhour.model.Verdict;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The served briefing drops the figures only the server reads, and the stored briefing keeps them
 * ({@code ServedBriefingJsonConfig}). Served means the HTTP mapper (Jackson 3); stored means the
 * {@code AppConfig} bean (Jackson 2) that writes {@code daily_briefing_cache}.
 */
class ServedBriefingFieldsContractTest extends AbstractControllerTest {

    private static final List<String> NOT_SERVED = List.of(
            "weatherCode", "visibilityMetres", "humidityPercent",
            "lowCloudPercent", "midCloudPercent", "highCloudPercent",
            "sunSideLowCloudPercent", "sunSideMidCloudPercent", "sunSideHighCloudPercent",
            "antiSunSideMidCloudPercent", "antiSunSideHighCloudPercent", "tideHeight");

    /** Rain only by its weather code, so a lost code would change the derived sky. */
    private static final BriefingSlot.WeatherConditions WEATHER = new BriefingSlot.WeatherConditions(
            90, BigDecimal.ZERO, 20000, 60, 12.0, 10.0, 61, new BigDecimal("4.10"), 40, 30,
            11, 22, 33, 44, 55, 225, 70);

    private static final BriefingSlot.TideInfo TIDE = new BriefingSlot.TideInfo(
            "MID", false, null, null, false, false, null, null, null, null, null, null, null,
            0.5, "RISING", "-1.1 m", null, "wants low water \u00b7 mid tide, rising at 05:42", null);

    private static final BriefingSlot SLOT = new BriefingSlot("Dunstanburgh",
            LocalDateTime.of(2026, 8, 28, 5, 50), Verdict.GO, WEATHER, TIDE, List.of());

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper storageMapper;

    @Autowired
    private JsonMapper httpMapper;

    @Test
    @WithMockUser(roles = "PRO_USER")
    @DisplayName("GET /api/briefing serves a slot's sky and read figures, and none of the server-only ones")
    void servedSlotCarriesOnlyWhatTheClientReads() throws Exception {
        BriefingEventSummary summary = new BriefingEventSummary(TargetType.SUNRISE, List.of(), List.of(SLOT));
        when(briefingService.getCachedBriefingForApi()).thenReturn(new DailyBriefingResponse(
                LocalDateTime.of(2026, 8, 28, 0, 0), "Served",
                List.of(new BriefingDay(LocalDate.of(2026, 8, 28), List.of(summary))),
                null, null, false, List.of(), List.of()));

        String path = "$.days[0].eventSummaries[0].unregioned[0].";
        var result = mockMvc.perform(get("/api/briefing"))
                .andExpect(status().isOk())
                .andExpect(jsonPath(path + "sky").value("RAIN"))
                .andExpect(jsonPath(path + "temperatureCelsius").value(12.0))
                .andExpect(jsonPath(path + "apparentTemperatureCelsius").value(10.0))
                .andExpect(jsonPath(path + "windSpeedMs").value(4.1))
                .andExpect(jsonPath(path + "windDirectionDegrees").value(225))
                .andExpect(jsonPath(path + "precipitationMm").value(0))
                .andExpect(jsonPath(path + "precipitationProbabilityPercent").value(70))
                .andExpect(jsonPath(path + "tideFitPhrase").exists());
        for (String name : NOT_SERVED) {
            result.andExpect(jsonPath(path + name).doesNotExist());
        }
    }

    @Test
    @DisplayName("the window's tide facts are served without the height")
    void servedTideFactCarriesNoHeight() {
        String json = httpMapper.writeValueAsString(LocationTideFact.from(SLOT));

        assertThat(json).contains("tideFitPhrase").doesNotContain("tideHeight");
    }

    @Test
    @DisplayName("the stored briefing JSON keeps every figure, and reads back to the same sky")
    void storedSlotKeepsEveryFigure() throws Exception {
        String json = storageMapper.writeValueAsString(SLOT);

        assertThat(json).contains(NOT_SERVED.stream().map(name -> "\"" + name + "\":").toList());
        BriefingSlot read = storageMapper.readValue(json, BriefingSlot.class);
        assertThat(read.weather()).isEqualTo(WEATHER);
        assertThat(read.weather().sky()).isEqualTo(SkyCondition.RAIN);
        assertThat(read.tide().tideHeight()).isEqualTo("-1.1 m");
    }
}
