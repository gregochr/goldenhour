package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.ForecastHistory;
import com.gregochr.goldenhour.model.ForecastHistory.Move;
import com.gregochr.goldenhour.model.ForecastHistory.Point;
import com.gregochr.goldenhour.model.ForecastHistory.State;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.NoSuchElementException;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Tests for {@code GET /api/forecast/history}: the role gate, the refusals and the wire shape.
 */
class ForecastHistoryControllerTest extends AbstractControllerTest {

    private static final String URL = "/api/forecast/history?locationId=7&date=2026-12-28&type=SUNRISE";
    private static final LocalDate DATE = LocalDate.of(2026, 12, 28);

    @Autowired
    private MockMvc mockMvc;

    @Test
    @WithMockUser(roles = "LITE_USER")
    @DisplayName("Lite is refused and nothing is read")
    void liteRefused() throws Exception {
        mockMvc.perform(get(URL)).andExpect(status().isForbidden());

        verifyNoInteractions(forecastHistoryService);
    }

    @Test
    @DisplayName("a signed-out caller is refused")
    void anonymousRefused() throws Exception {
        mockMvc.perform(get(URL)).andExpect(status().isUnauthorized());
    }

    @ParameterizedTest
    @ValueSource(strings = {"PRO_USER", "ADMIN"})
    @DisplayName("Pro and Admin get the history, uncached and with no ETag")
    void proAndAdmin(String role) throws Exception {
        Instant at = Instant.parse("2026-12-27T02:00:00Z");
        when(forecastHistoryService.history(7L, DATE, TargetType.SUNRISE)).thenReturn(new ForecastHistory(
                List.of(new Point(at, State.RATED, 3, false)), new Move(4, 3, at, false), "why"));

        mockMvc.perform(get(URL).with(org.springframework.security.test.web.servlet.request
                        .SecurityMockMvcRequestPostProcessors.user("u").roles(role)))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(header().doesNotExist("ETag"))
                .andExpect(content().json("""
                        {"points":[{"at":"2026-12-27T02:00:00Z","state":"RATED","stars":3,
                        "tooChangeable":false}],
                        "move":{"from":4,"to":3,"at":"2026-12-27T02:00:00Z","acrossGap":false},
                        "reason":"why",
                        "tooChangeable":false}""", org.springframework.test.json.JsonCompareMode.STRICT));
    }

    @Test
    @WithMockUser(roles = "PRO_USER")
    @DisplayName("null fields are present, not omitted")
    void nullsArePresent() throws Exception {
        when(forecastHistoryService.history(7L, DATE, TargetType.SUNRISE)).thenReturn(new ForecastHistory(
                List.of(new Point(Instant.parse("2026-12-27T02:00:00Z"), State.STOOD_DOWN, null, false)),
                null, null));

        mockMvc.perform(get(URL))
                .andExpect(jsonPath("$.points[0].stars").value(nullValue()))
                .andExpect(content().string(containsString("\"stars\":null")))
                .andExpect(content().string(containsString("\"move\":null")))
                .andExpect(content().string(containsString("\"reason\":null")));
    }

    @ParameterizedTest
    @CsvSource({
        "locationId=7&date=2026-12-28&type=HOURLY",
        "locationId=7&date=2026-12-28&type=sunrise",
        "locationId=7&date=28-12-2026&type=SUNRISE",
        "locationId=seven&date=2026-12-28&type=SUNRISE",
        "locationId=7&date=2026-12-28",
    })
    @WithMockUser(roles = "PRO_USER")
    @DisplayName("a bad or missing parameter is 400")
    void badRequest(String query) throws Exception {
        mockMvc.perform(get("/api/forecast/history?" + query)).andExpect(status().isBadRequest());

        verifyNoInteractions(forecastHistoryService);
    }

    @Test
    @WithMockUser(roles = "PRO_USER")
    @DisplayName("an unknown place is 404")
    void unknownPlace() throws Exception {
        when(forecastHistoryService.history(7L, DATE, TargetType.SUNRISE))
                .thenThrow(new NoSuchElementException("Location not found"));

        mockMvc.perform(get(URL)).andExpect(status().isNotFound());
    }
}
