package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.repository.LowCloudBlendChangeRepository;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.matchesPattern;
import static org.hamcrest.Matchers.nullValue;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * {@code /api/models/low-cloud-blend}: who may use it, what it refuses and the shape it answers.
 */
class LowCloudBlendControllerTest extends AbstractControllerTest {

    private static final String PATH = "/api/models/low-cloud-blend";

    /** An ISO instant, as the screen parses it. */
    private static final String INSTANT = "\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(\\.\\d+)?Z";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private LowCloudBlendChangeRepository repository;

    @AfterEach
    void empty() {
        repository.deleteAll();
    }

    private org.springframework.test.web.servlet.ResultActions change(String body) throws Exception {
        return mockMvc.perform(put(PATH).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    @Test
    @DisplayName("401 without a signed-in user, and nothing is written")
    void anonymous() throws Exception {
        mockMvc.perform(get(PATH)).andExpect(status().isUnauthorized());
        change("{\"scope\":\"NEAR\",\"setting\":\"RECORD\"}").andExpect(status().isUnauthorized());

        assertThat(repository.count()).isZero();
    }

    @ParameterizedTest
    @ValueSource(strings = {"PRO_USER", "LITE_USER"})
    @DisplayName("403 for a reader who is not an admin, and nothing is written")
    void notAdmin(String role) throws Exception {
        var user = org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors
                .user("reader").roles(role);

        mockMvc.perform(get(PATH).with(user)).andExpect(status().isForbidden());
        mockMvc.perform(put(PATH).with(user).contentType(MediaType.APPLICATION_JSON)
                .content("{\"scope\":\"NEAR\",\"setting\":\"RECORD\"}")).andExpect(status().isForbidden());

        assertThat(repository.count()).isZero();
    }

    @Test
    @WithMockUser(username = "greg", roles = "ADMIN")
    @DisplayName("a save answers both scopes with their last change, and is never cached")
    void saveAndRead() throws Exception {
        change("{\"scope\":\"FURTHER\",\"setting\":\"TWO_DAYS\"}")
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.further.setting").value("TWO_DAYS"));

        mockMvc.perform(get(PATH))
                .andExpect(status().isOk())
                .andExpect(header().doesNotExist("ETag"))
                .andExpect(jsonPath("$.near.setting").value("OFF"))
                .andExpect(jsonPath("$.near.changedAt").value(nullValue()))
                .andExpect(jsonPath("$.further.setting").value("TWO_DAYS"))
                .andExpect(jsonPath("$.further.changedBy").value("greg"))
                .andExpect(jsonPath("$.further.changedAt").value(matchesPattern(INSTANT)))
                .andExpect(jsonPath("$.firstRatingChangeAt").value(matchesPattern(INSTANT)));
    }

    @ParameterizedTest
    @ValueSource(strings = {
        "{\"scope\":\"ELSEWHERE\",\"setting\":\"RECORD\"}",
        "{\"scope\":\"NEAR\",\"setting\":\"FULL\"}",
        "{\"scope\":\"NEAR\",\"setting\":\"TWO_DAYS\"}",
        "{\"scope\":\"FURTHER\",\"setting\":\"RESCUE\"}",
        "{\"setting\":\"RECORD\"}",
        "{\"scope\":\"NEAR\"}",
        "not json"})
    @WithMockUser(roles = "ADMIN")
    @DisplayName("400 for an unknown, wrong-scope or missing name, and nothing is written")
    void badRequest(String body) throws Exception {
        change(body).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").exists());

        assertThat(repository.count()).isZero();
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("409 with a sentence while a run is submitting, and nothing is written")
    void conflictWhileSubmitting() throws Exception {
        when(scheduledBatchEvaluationService.isForecastSubmissionRunning()).thenReturn(true);

        change("{\"scope\":\"NEAR\",\"setting\":\"RECORD\"}")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("A forecast run is sending its requests, so the low-cloud "
                        + "setting was not changed. Try again when it has finished."));

        assertThat(repository.count()).isZero();
    }
}
