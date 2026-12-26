package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.RunType;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import static org.hamcrest.Matchers.startsWith;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.times;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.AlertLevel;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.service.aurora.AuroraPollOutcome;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.service.aurora.TriggerType;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Optional;

import org.mockito.ArgumentCaptor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Integration tests for {@link AuroraAdminController} access control and endpoint behaviour.
 */
class AuroraAdminControllerTest extends AbstractControllerTest {

    @Autowired
    private MockMvc mockMvc;

    private JobRunEntity stubJobRun;

    @BeforeEach
    void setUp() {
        stubJobRun = new JobRunEntity();
        stubJobRun.setId(42L);
        when(jobRunService.startRun(any(), any(boolean.class), any(), any()))
                .thenReturn(stubJobRun);
    }

    // -------------------------------------------------------------------------
    // Role-based access
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("POST /api/aurora/admin/enrich-bortle returns 403 for PRO_USER")
    @WithMockUser(roles = {"PRO_USER"})
    void enrichBortle_proUser_returns403() throws Exception {
        mockMvc.perform(post("/api/aurora/admin/enrich-bortle"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("POST /api/aurora/admin/enrich-bortle returns 403 for LITE_USER")
    @WithMockUser(roles = {"LITE_USER"})
    void enrichBortle_liteUser_returns403() throws Exception {
        mockMvc.perform(post("/api/aurora/admin/enrich-bortle"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("POST /api/aurora/admin/reset returns 403 for PRO_USER")
    @WithMockUser(roles = {"PRO_USER"})
    void reset_proUser_returns403() throws Exception {
        mockMvc.perform(post("/api/aurora/admin/reset"))
                .andExpect(status().isForbidden());
    }

    // -------------------------------------------------------------------------
    // enrich-bortle endpoint
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("POST /api/aurora/admin/enrich-bortle returns 400 when API key is not configured")
    @WithMockUser(roles = {"ADMIN"})
    void enrichBortle_noApiKey_returns400() throws Exception {
        when(auroraProperties.getLightPollutionApiKey()).thenReturn(null);

        mockMvc.perform(post("/api/aurora/admin/enrich-bortle"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").exists());
    }

    @Test
    @DisplayName("POST /api/aurora/admin/enrich-bortle returns 400 when API key is blank")
    @WithMockUser(roles = {"ADMIN"})
    void enrichBortle_blankApiKey_returns400() throws Exception {
        when(auroraProperties.getLightPollutionApiKey()).thenReturn("  ");

        mockMvc.perform(post("/api/aurora/admin/enrich-bortle"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @DisplayName("POST /api/aurora/admin/enrich-bortle returns 202 Accepted with jobRunId")
    @WithMockUser(roles = {"ADMIN"})
    void enrichBortle_validApiKey_returns202() throws Exception {
        when(auroraProperties.getLightPollutionApiKey()).thenReturn("valid-key");

        mockMvc.perform(post("/api/aurora/admin/enrich-bortle"))
                .andExpect(status().isAccepted())
                .andExpect(jsonPath("$.status").value("Light pollution enrichment started"))
                .andExpect(jsonPath("$.runType").value("LIGHT_POLLUTION"))
                .andExpect(jsonPath("$.jobRunId").value(42));
    }

    @Test
    @DisplayName("POST /api/aurora/admin/enrich-bortle calls jobRunService.startRun with LIGHT_POLLUTION")
    @WithMockUser(roles = {"ADMIN"})
    void enrichBortle_validApiKey_startsJobRun() throws Exception {
        when(auroraProperties.getLightPollutionApiKey()).thenReturn("valid-key");

        mockMvc.perform(post("/api/aurora/admin/enrich-bortle"))
                .andExpect(status().isAccepted());

        verify(jobRunService).startRun(
                eq(com.gregochr.goldenhour.entity.RunType.LIGHT_POLLUTION),
                eq(true), isNull(), isNull());
    }

    @Test
    @DisplayName("POST /api/aurora/admin/enrich-bortle passes API key and jobRun to enrichmentService")
    @WithMockUser(roles = {"ADMIN"})
    void enrichBortle_validApiKey_passesKeyAndJobRunToService() throws Exception {
        when(auroraProperties.getLightPollutionApiKey()).thenReturn("valid-key");

        mockMvc.perform(post("/api/aurora/admin/enrich-bortle"))
                .andExpect(status().isAccepted());

        ArgumentCaptor<JobRunEntity> jobRunCaptor = ArgumentCaptor.forClass(JobRunEntity.class);
        verify(enrichmentService, org.mockito.Mockito.timeout(2000))
                .enrichAll(eq("valid-key"), jobRunCaptor.capture());
        assertThat(jobRunCaptor.getValue().getId()).isEqualTo(42L);
    }

    @Test
    @DisplayName("POST /enrich-bortle while one is running is refused with 409 and opens no second job run")
    @WithMockUser(roles = {"ADMIN"})
    void enrichBortle_whileRunning_returns409() throws Exception {
        when(auroraProperties.getLightPollutionApiKey()).thenReturn("valid-key");
        CountDownLatch release = new CountDownLatch(1);
        CountDownLatch running = new CountDownLatch(1);
        doAnswer(invocation -> {
            running.countDown();
            assertThat(release.await(10, TimeUnit.SECONDS)).isTrue();
            return null;
        }).when(enrichmentService).enrichAll("valid-key", stubJobRun);
        mockMvc.perform(post("/api/aurora/admin/enrich-bortle")).andExpect(status().isAccepted());
        assertThat(running.await(10, TimeUnit.SECONDS)).isTrue();

        try {
            mockMvc.perform(post("/api/aurora/admin/enrich-bortle"))
                    .andExpect(status().isConflict())
                    .andExpect(jsonPath("$.error", startsWith("A light pollution run started at ")));
        } finally {
            release.countDown();
        }

        verify(jobRunService, times(1)).startRun(RunType.LIGHT_POLLUTION, true, null, null);
    }

    @Test
    @DisplayName("POST /api/aurora/admin/simulate passes STRONG alert level for Kp 7")
    @WithMockUser(roles = {"ADMIN"})
    void simulate_admin_passesCorrectAlertLevel() throws Exception {
        AuroraProperties.BortleThreshold bortleThreshold = new AuroraProperties.BortleThreshold();
        bortleThreshold.setModerate(4);
        bortleThreshold.setStrong(5);
        when(auroraProperties.getBortleThreshold()).thenReturn(bortleThreshold);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of(new LocationEntity()));

        mockMvc.perform(post("/api/aurora/admin/simulate")
                        .contentType(APPLICATION_JSON)
                        .content("{\"kp\":7.0,\"ovationProbability\":45.0,\"bzNanoTesla\":-12.0,\"gScale\":\"G3\"}"))
                .andExpect(status().isOk());

        verify(stateCache).activateSimulation(
                eq(AlertLevel.STRONG),
                eq(new AuroraStateCache.SimulatedNoaaData(7.0, 45.0, -12.0, "G3")));
        verify(auroraAlertSnapshotStore).clear();
    }

    // -------------------------------------------------------------------------
    // run endpoint — the scheduled cycle itself, through the job's guard
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("POST /api/aurora/admin/run after dark runs the job's cycle and reports what it did")
    @WithMockUser(roles = {"ADMIN"})
    void run_admin_night_reportsTheCycle() throws Exception {
        when(pollingJob.runCycleIfIdle()).thenReturn(Optional.of(new AuroraPollOutcome(true,
                AlertLevel.STRONG, AuroraStateCache.Action.NOTIFY, TriggerType.REALTIME)));

        mockMvc.perform(post("/api/aurora/admin/run"))
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        {"status": "Aurora cycle complete", "dark": true, "level": "STRONG",
                         "action": "NOTIFY", "trigger": "REALTIME", "held": false}
                        """, JsonCompareMode.STRICT));

        verify(pollingJob).runCycleIfIdle();
        verify(pollingJob, never()).poll();
    }

    @Test
    @DisplayName("POST /api/aurora/admin/run in daylight reports the forecast level it read")
    @WithMockUser(roles = {"ADMIN"})
    void run_admin_daylight_reportsTheForecastLevel() throws Exception {
        when(pollingJob.runCycleIfIdle()).thenReturn(Optional.of(new AuroraPollOutcome(false,
                AlertLevel.MINOR, AuroraStateCache.Action.NONE, TriggerType.FORECAST_LOOKAHEAD)));

        mockMvc.perform(post("/api/aurora/admin/run"))
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        {"status": "Aurora cycle complete", "dark": false, "level": "MINOR",
                         "action": "NONE", "trigger": "FORECAST_LOOKAHEAD", "held": false}
                        """, JsonCompareMode.STRICT));
    }

    @Test
    @DisplayName("POST /api/aurora/admin/run reports a NOAA read that threw as no level, not a quiet night")
    @WithMockUser(roles = {"ADMIN"})
    void run_admin_noaaReadFailed_reportsNoLevel() throws Exception {
        when(pollingJob.runCycleIfIdle()).thenReturn(Optional.of(AuroraPollOutcome.noaaReadFailed(true)));

        mockMvc.perform(post("/api/aurora/admin/run"))
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        {"status": "Aurora cycle complete", "dark": true, "level": null,
                         "action": "NONE", "trigger": null, "held": false}
                        """, JsonCompareMode.STRICT));
    }

    @Test
    @DisplayName("POST /api/aurora/admin/run reports a held alert as held, not as a quiet night")
    @WithMockUser(roles = {"ADMIN"})
    void run_admin_held_reportsTheHold() throws Exception {
        when(pollingJob.runCycleIfIdle()).thenReturn(Optional.of(
                AuroraPollOutcome.held(AlertLevel.MINOR, TriggerType.REALTIME)));

        mockMvc.perform(post("/api/aurora/admin/run"))
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        {"status": "Aurora cycle complete", "dark": true, "level": "MINOR",
                         "action": "NONE", "trigger": "REALTIME", "held": true}
                        """, JsonCompareMode.STRICT));
    }

    @Test
    @DisplayName("POST /api/aurora/admin/run returns 409 while a cycle is already running")
    @WithMockUser(roles = {"ADMIN"})
    void run_admin_cycleAlreadyRunning_returns409() throws Exception {
        when(pollingJob.runCycleIfIdle()).thenReturn(Optional.empty());

        mockMvc.perform(post("/api/aurora/admin/run"))
                .andExpect(status().isConflict())
                .andExpect(content().json("""
                        {"status": "An aurora cycle is already running"}
                        """, JsonCompareMode.STRICT));
    }

    @Test
    @DisplayName("POST /api/aurora/admin/run returns 403 for PRO_USER and runs nothing")
    @WithMockUser(roles = {"PRO_USER"})
    void run_proUser_returns403() throws Exception {
        mockMvc.perform(post("/api/aurora/admin/run"))
                .andExpect(status().isForbidden());

        verifyNoInteractions(pollingJob);
    }

    @Test
    @DisplayName("POST /api/aurora/admin/run returns 403 for LITE_USER and runs nothing")
    @WithMockUser(roles = {"LITE_USER"})
    void run_liteUser_returns403() throws Exception {
        mockMvc.perform(post("/api/aurora/admin/run"))
                .andExpect(status().isForbidden());

        verifyNoInteractions(pollingJob);
    }

    // -------------------------------------------------------------------------
    // reset endpoint
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("POST /api/aurora/admin/reset returns 200 for ADMIN")
    @WithMockUser(roles = {"ADMIN"})
    void reset_admin_returns200() throws Exception {
        mockMvc.perform(post("/api/aurora/admin/reset"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("Aurora state machine reset to IDLE"));
    }

    @Test
    @DisplayName("POST /api/aurora/admin/reset calls stateCache.reset()")
    @WithMockUser(roles = {"ADMIN"})
    void reset_admin_callsStateCacheReset() throws Exception {
        mockMvc.perform(post("/api/aurora/admin/reset"))
                .andExpect(status().isOk());

        verify(stateCache).reset();
        verify(auroraAlertSnapshotStore).clear();
    }

    // -------------------------------------------------------------------------
    // simulate endpoint
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("POST /api/aurora/admin/simulate returns 403 for PRO_USER")
    @WithMockUser(roles = {"PRO_USER"})
    void simulate_proUser_returns403() throws Exception {
        mockMvc.perform(post("/api/aurora/admin/simulate")
                        .contentType(APPLICATION_JSON)
                        .content("{\"kp\":7.0,\"ovationProbability\":45.0,\"bzNanoTesla\":-12.0,\"gScale\":\"G3\"}"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("POST /api/aurora/admin/simulate activates simulation and returns 200 for ADMIN")
    @WithMockUser(roles = {"ADMIN"})
    void simulate_admin_returns200() throws Exception {
        AuroraProperties.BortleThreshold bortleThreshold = new AuroraProperties.BortleThreshold();
        bortleThreshold.setModerate(4);
        bortleThreshold.setStrong(5);
        when(auroraProperties.getBortleThreshold()).thenReturn(bortleThreshold);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(anyInt()))
                .thenReturn(List.of(new LocationEntity()));

        mockMvc.perform(post("/api/aurora/admin/simulate")
                        .contentType(APPLICATION_JSON)
                        .content("{\"kp\":7.0,\"ovationProbability\":45.0,\"bzNanoTesla\":-12.0,\"gScale\":\"G3\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.level").value("STRONG"))
                .andExpect(jsonPath("$.eligibleLocations").value(1));

        verify(stateCache).activateSimulation(
                eq(AlertLevel.STRONG),
                eq(new AuroraStateCache.SimulatedNoaaData(7.0, 45.0, -12.0, "G3")));
    }

    @Test
    @DisplayName("POST /api/aurora/admin/simulate at a moderate Kp counts locations against the moderate Bortle "
            + "limit, and a missing G-scale is left out of the message")
    @WithMockUser(roles = {"ADMIN"})
    void simulate_moderateWithoutGScale_usesModerateThreshold() throws Exception {
        AuroraProperties.BortleThreshold bortleThreshold = new AuroraProperties.BortleThreshold();
        bortleThreshold.setModerate(4);
        bortleThreshold.setStrong(5);
        when(auroraProperties.getBortleThreshold()).thenReturn(bortleThreshold);
        when(locationRepository.findByBortleClassLessThanEqualAndEnabledTrue(4))
                .thenReturn(List.of(new LocationEntity(), new LocationEntity()));

        mockMvc.perform(post("/api/aurora/admin/simulate")
                        .contentType(APPLICATION_JSON)
                        .content("{\"kp\":6.0,\"ovationProbability\":30.0,\"bzNanoTesla\":-5.0}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.level").value("MODERATE"))
                .andExpect(jsonPath("$.eligibleLocations").value(2))
                .andExpect(jsonPath("$.message")
                        .value("Simulation active \u2014 Kp 6. Use Forecast Runs \u2192 Aurora to generate scores."));

        verify(stateCache).activateSimulation(
                eq(AlertLevel.MODERATE),
                eq(new AuroraStateCache.SimulatedNoaaData(6.0, 30.0, -5.0, null)));
    }

    // -------------------------------------------------------------------------
    // simulate/clear endpoint
    // -------------------------------------------------------------------------

    @Test
    @DisplayName("POST /api/aurora/admin/simulate/clear returns 403 for PRO_USER")
    @WithMockUser(roles = {"PRO_USER"})
    void simulateClear_proUser_returns403() throws Exception {
        mockMvc.perform(post("/api/aurora/admin/simulate/clear"))
                .andExpect(status().isForbidden());
    }

    @Test
    @DisplayName("POST /api/aurora/admin/simulate/clear ends a running simulation for ADMIN")
    @WithMockUser(roles = {"ADMIN"})
    void simulateClear_admin_endsTheSimulation() throws Exception {
        when(stateCache.endSimulation()).thenReturn(true);

        mockMvc.perform(post("/api/aurora/admin/simulate/clear"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("Aurora simulation cleared"));

        verify(stateCache).endSimulation();
        verify(stateCache, never()).reset();
        verify(auroraAlertSnapshotStore, never()).clear();
    }

    /**
     * The admin's screen can show a simulation that a real reading has already ended — with a real
     * alert, if the reading was one. Clear must then leave the machine alone: a reset here would wipe
     * that real alert for every Pro user.
     */
    @Test
    @DisplayName("POST /api/aurora/admin/simulate/clear with no simulation running clears nothing")
    @WithMockUser(roles = {"ADMIN"})
    void simulateClear_noSimulationRunning_clearsNothing() throws Exception {
        when(stateCache.endSimulation()).thenReturn(false);

        mockMvc.perform(post("/api/aurora/admin/simulate/clear"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("No aurora simulation was running — nothing cleared"));

        verify(stateCache, never()).reset();
    }
}
