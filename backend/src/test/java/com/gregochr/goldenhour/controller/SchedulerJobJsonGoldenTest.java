package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;

import java.time.Instant;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * The whole JSON of one scheduler job, through the application's own mapper: every key, its value and its type.
 * Compared strictly (no key missing or extra); key order is not stable, as the job is built with
 * {@code Map.ofEntries}.
 */
class SchedulerJobJsonGoldenTest extends AbstractControllerTest {

    @Autowired
    private MockMvc mockMvc;

    private void assertJob(SchedulerJobConfigEntity config, Instant next, String json) throws Exception {
        when(schedulerService.pause(config.getJobKey())).thenReturn(config);
        when(schedulerService.calculateNextFireTime(config)).thenReturn(next);

        mockMvc.perform(post("/api/admin/scheduler/jobs/" + config.getJobKey() + "/pause"))
                .andExpect(status().isOk())
                .andExpect(content().json(json, JsonCompareMode.STRICT));

        verify(schedulerService).calculateNextFireTime(config);
    }

    @Test
    @WithMockUser(roles = {"ADMIN"})
    @DisplayName("a fully filled job is served as stored")
    void fullJob() throws Exception {
        SchedulerJobConfigEntity config = SchedulerJobConfigEntity.builder()
                .id(9L).jobKey("tide_refresh").displayName("Tides").description("Fetches tides")
                .scheduleTypeRaw("SOLAR_OFFSET").timeZone("Europe/London").cronExpression("0 0 5 * * *")
                .solarEventRaw("SUNSET").solarOffsetMinutes(-30).fixedDelayMs(60_000L).initialDelayMs(5_000L)
                .status(SchedulerJobStatus.PAUSED).lastFireTime(Instant.parse("2026-11-05T05:00:00Z"))
                .lastCompletionTime(Instant.parse("2026-11-05T05:00:30.5Z")).configSource("ADMIN")
                .updatedAt(Instant.parse("2026-11-04T12:00:00Z")).build();

        assertJob(config, Instant.parse("2026-11-06T05:00:00Z"), """
                {"id":9,"jobKey":"tide_refresh","displayName":"Tides","description":"Fetches tides",
                 "scheduleType":"SOLAR_OFFSET","timeZone":"Europe/London","cronExpression":"0 0 5 * * *",
                 "solarEvent":"SUNSET","solarOffsetMinutes":-30,"fixedDelayMs":60000,"initialDelayMs":5000,
                 "status":"PAUSED","lastFireTime":"2026-11-05T05:00:00Z",
                 "lastCompletionTime":"2026-11-05T05:00:30.500Z","nextFireTime":"2026-11-06T05:00:00Z",
                 "configSource":"ADMIN","updatedAt":"2026-11-04T12:00:00Z","runGroup":"TIDE"}
                """);
    }

    @Test
    @WithMockUser(roles = {"ADMIN"})
    @DisplayName("a bare job is served with empty strings, zeros, UTC and a null run group")
    void bareJob() throws Exception {
        SchedulerJobConfigEntity config = SchedulerJobConfigEntity.builder()
                .id(1L).jobKey("bare_job").displayName("Bare").scheduleTypeRaw(null).timeZone("  ")
                .status(SchedulerJobStatus.ACTIVE).updatedAt(Instant.parse("2026-11-04T12:00:00Z")).build();

        assertJob(config, null, """
                {"id":1,"jobKey":"bare_job","displayName":"Bare","description":"","scheduleType":"",
                 "timeZone":"UTC","cronExpression":"","solarEvent":"","solarOffsetMinutes":0,"fixedDelayMs":0,
                 "initialDelayMs":0,"status":"ACTIVE","lastFireTime":"","lastCompletionTime":"",
                 "nextFireTime":"","configSource":"","updatedAt":"2026-11-04T12:00:00Z","runGroup":null}
                """);
    }
}
