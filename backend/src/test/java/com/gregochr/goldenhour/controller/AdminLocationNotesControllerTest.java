package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.model.AccessNoteDto;
import com.gregochr.goldenhour.model.AccessNoteRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;
import java.time.LocalDate;
import java.util.NoSuchElementException;
import java.util.Optional;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Integration tests for {@link AdminLocationNotesController}: admin only, never cacheable, and the status codes.
 */
class AdminLocationNotesControllerTest extends AbstractControllerTest {

    private static final String PATH = "/api/admin/location-notes/7";

    private static final String BODY = "{\"beforeText\":\"The gate is locked overnight.\","
            + "\"parkingText\":\"Park at Example Farm.\",\"source\":\"A visit\",\"checkedOn\":\"2027-03-14\"}";

    private static final AccessNoteRequest REQUEST = new AccessNoteRequest("The gate is locked overnight.",
            "Park at Example Farm.", null, null, "A visit", LocalDate.of(2027, 3, 14));

    private static final AccessNoteDto NOTE = new AccessNoteDto(7L, "The gate is locked overnight.",
            "Park at Example Farm.", null, null, "A visit", LocalDate.of(2027, 3, 14),
            "Checked by PhotoCast, 14 March 2027", Instant.parse("2027-03-15T09:00:00Z"));

    @Autowired
    private MockMvc mockMvc;

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("ADMIN reads a note with its status line, uncached")
    void get_asAdmin_returnsNoteUncached() throws Exception {
        when(locationAccessNoteService.find(7L)).thenReturn(Optional.of(NOTE));

        mockMvc.perform(get(PATH))
                .andExpect(status().isOk())
                .andExpect(header().doesNotExist("ETag"))
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.locationId").value(7))
                .andExpect(jsonPath("$.beforeText").value("The gate is locked overnight."))
                .andExpect(jsonPath("$.parkingText").value("Park at Example Farm."))
                .andExpect(jsonPath("$.source").value("A visit"))
                .andExpect(jsonPath("$.checkedOn").value("2027-03-14"))
                .andExpect(jsonPath("$.statusLine").value("Checked by PhotoCast, 14 March 2027"))
                .andExpect(jsonPath("$.updatedAt").value("2027-03-15T09:00:00Z"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("a location with no note is 204 with no body")
    void get_noNote_is204() throws Exception {
        when(locationAccessNoteService.find(7L)).thenReturn(Optional.empty());

        mockMvc.perform(get(PATH))
                .andExpect(status().isNoContent())
                .andExpect(content().string(""));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("an unknown location is 404 on GET, PUT and DELETE")
    void unknownLocation_is404() throws Exception {
        NoSuchElementException missing = new NoSuchElementException("No location with id 7");
        when(locationAccessNoteService.find(7L)).thenThrow(missing);
        when(locationAccessNoteService.save(7L, REQUEST)).thenThrow(missing);
        doThrow(missing).when(locationAccessNoteService).delete(7L);

        mockMvc.perform(get(PATH)).andExpect(status().isNotFound());
        mockMvc.perform(put(PATH).contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete(PATH)).andExpect(status().isNotFound());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("PUT passes the whole note to the service and returns it as stored")
    void put_asAdmin_savesAndReturns() throws Exception {
        when(locationAccessNoteService.save(7L, REQUEST)).thenReturn(NOTE);

        mockMvc.perform(put(PATH).contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.parkingText").value("Park at Example Farm."))
                .andExpect(jsonPath("$.statusLine").value("Checked by PhotoCast, 14 March 2027"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("a refused note is 400 with the service's sentence")
    void put_refused_is400() throws Exception {
        when(locationAccessNoteService.save(7L, REQUEST))
                .thenThrow(new IllegalArgumentException("Parking must be 600 characters or fewer"));

        mockMvc.perform(put(PATH).contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Parking must be 600 characters or fewer"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("DELETE removes and returns 204")
    void delete_asAdmin_is204() throws Exception {
        mockMvc.perform(delete(PATH)).andExpect(status().isNoContent());

        verify(locationAccessNoteService).delete(7L);
    }

    @Test
    @WithMockUser(roles = "PRO_USER")
    @DisplayName("PRO_USER is 403 on all three methods and the service is never touched")
    void pro_isForbidden() throws Exception {
        assertForbiddenOnAll();
    }

    @Test
    @WithMockUser(roles = "LITE_USER")
    @DisplayName("LITE_USER is 403 on all three methods and the service is never touched")
    void lite_isForbidden() throws Exception {
        assertForbiddenOnAll();
    }

    @Test
    @DisplayName("an anonymous request is 401 on all three methods")
    void anonymous_isUnauthorized() throws Exception {
        mockMvc.perform(get(PATH)).andExpect(status().isUnauthorized());
        mockMvc.perform(put(PATH).contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isUnauthorized());
        mockMvc.perform(delete(PATH)).andExpect(status().isUnauthorized());

        verifyNoInteractions(locationAccessNoteService);
    }

    private void assertForbiddenOnAll() throws Exception {
        mockMvc.perform(get(PATH)).andExpect(status().isForbidden());
        mockMvc.perform(put(PATH).contentType(MediaType.APPLICATION_JSON).content(BODY))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete(PATH)).andExpect(status().isForbidden());

        verifyNoInteractions(locationAccessNoteService);
    }
}
