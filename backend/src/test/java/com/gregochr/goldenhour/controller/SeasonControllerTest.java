package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.exception.SeasonConflictException;
import com.gregochr.goldenhour.model.AdminSeasonDto;
import com.gregochr.goldenhour.model.SeasonDto;
import com.gregochr.goldenhour.model.SeasonRequest;
import com.gregochr.goldenhour.model.SeasonWindow;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.time.LocalDate;
import java.util.List;
import java.util.NoSuchElementException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The wire contract and role gates of {@code /api/seasons} and {@code /api/admin/seasons}.
 */
class SeasonControllerTest extends AbstractControllerTest {

    private static final String BODY = "{\"label\":\"Example Bloom\",\"icon\":\"flower\","
            + "\"startDay\":\"08-10\",\"endDay\":\"09-15\",\"outOn\":\"2026-08-04\"}";

    private static final List<SeasonWindow> WINDOWS = List.of(
            new SeasonWindow(LocalDate.of(2026, 8, 4), LocalDate.of(2026, 9, 15), true),
            new SeasonWindow(LocalDate.of(2027, 8, 10), LocalDate.of(2027, 9, 15), false));

    private static final String PUBLIC_FIELDS = "\"code\":\"example-bloom\",\"label\":\"Example Bloom\","
            + "\"icon\":\"flower\",\"when\":\"Mid-August to mid-September\","
            + "\"reported\":\"Began on 4 August this year\",\"windows\":["
            + "{\"start\":\"2026-08-04\",\"end\":\"2026-09-15\",\"reported\":true},"
            + "{\"start\":\"2027-08-10\",\"end\":\"2027-09-15\",\"reported\":false}]";

    @Autowired
    private MockMvc mockMvc;

    private static AdminSeasonDto row() {
        return new AdminSeasonDto("example-bloom", "Example Bloom", "flower", "Mid-August to mid-September",
                "Began on 4 August this year", WINDOWS, "08-10", "09-15", LocalDate.of(2026, 8, 4), null,
                LocalDate.of(2026, 8, 4), null, true, 3);
    }

    @Test
    @WithMockUser(roles = "LITE_USER")
    @DisplayName("GET /api/seasons renders the exact pinned contract for a LITE reader")
    void seasonsContract() throws Exception {
        when(seasonCalendar.served()).thenReturn(List.of(new SeasonDto("example-bloom", "Example Bloom", "flower",
                "Mid-August to mid-September", "Began on 4 August this year", WINDOWS)));

        mockMvc.perform(get("/api/seasons"))
                .andExpect(status().isOk())
                .andExpect(content().json("[{" + PUBLIC_FIELDS + "}]", true));
    }

    @Test
    @DisplayName("GET /api/seasons refuses an anonymous caller")
    void seasonsNeedSignIn() throws Exception {
        mockMvc.perform(get("/api/seasons")).andExpect(status().isUnauthorized());
        verifyNoInteractions(seasonCalendar);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("the admin list renders the exact pinned row")
    void adminContract() throws Exception {
        when(seasonService.list()).thenReturn(List.of(row()));

        mockMvc.perform(get("/api/admin/seasons"))
                .andExpect(status().isOk())
                .andExpect(content().json("[{" + PUBLIC_FIELDS + ",\"startDay\":\"08-10\",\"endDay\":\"09-15\","
                        + "\"outOn\":\"2026-08-04\",\"overOn\":null,"
                        + "\"currentOutOn\":\"2026-08-04\","
                        + "\"currentOverOn\":null,\"enabled\":true,\"placeCount\":3}]", true));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("POST returns 201 and passes every field through")
    void createPassesTheBody() throws Exception {
        ArgumentCaptor<SeasonRequest> captor = ArgumentCaptor.forClass(SeasonRequest.class);
        when(seasonService.create(captor.capture())).thenReturn(row());

        mockMvc.perform(post("/api/admin/seasons").contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.code").value("example-bloom"));

        assertThat(captor.getValue()).isEqualTo(new SeasonRequest("Example Bloom", "flower", "08-10", "09-15",
                LocalDate.of(2026, 8, 4), null, null));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT updates by code, and an unknown code is a 404")
    void updateByCode() throws Exception {
        SeasonRequest request = new SeasonRequest("Example Bloom", "flower", "08-10", "09-15",
                LocalDate.of(2026, 8, 4), null, null);
        when(seasonService.update("example-bloom", request)).thenReturn(row());
        when(seasonService.update("none", request)).thenThrow(new NoSuchElementException("No season 'none'"));

        mockMvc.perform(put("/api/admin/seasons/example-bloom").contentType(MediaType.APPLICATION_JSON)
                        .content(BODY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.placeCount").value(3));
        mockMvc.perform(put("/api/admin/seasons/none").contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isNotFound());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("DELETE returns 204, or 409 with the reason while places have the season")
    void deleteAndConflict() throws Exception {
        doThrow(new SeasonConflictException("'Heather' has 1 place")).when(seasonService).delete("heather");

        mockMvc.perform(delete("/api/admin/seasons/example-bloom")).andExpect(status().isNoContent());
        verify(seasonService).delete("example-bloom");
        mockMvc.perform(delete("/api/admin/seasons/heather"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("'Heather' has 1 place"));
    }

    private static List<MockHttpServletRequestBuilder> adminRequests() {
        return List.of(get("/api/admin/seasons"),
                post("/api/admin/seasons").contentType(MediaType.APPLICATION_JSON).content(BODY),
                put("/api/admin/seasons/x").contentType(MediaType.APPLICATION_JSON).content(BODY),
                delete("/api/admin/seasons/x"));
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2, 3})
    @WithMockUser(roles = "PRO_USER")
    @DisplayName("every admin season endpoint refuses a PRO reader")
    void proRefused(int index) throws Exception {
        mockMvc.perform(adminRequests().get(index)).andExpect(status().isForbidden());
        verifyNoInteractions(seasonService);
    }

    @ParameterizedTest
    @ValueSource(ints = {0, 1, 2, 3})
    @WithMockUser(roles = "LITE_USER")
    @DisplayName("every admin season endpoint refuses a LITE reader")
    void liteRefused(int index) throws Exception {
        mockMvc.perform(adminRequests().get(index)).andExpect(status().isForbidden());
        verifyNoInteractions(seasonService);
    }
}
