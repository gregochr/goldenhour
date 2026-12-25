package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.repository.SchedulerFireLogRepository;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.SchedulePreviewService;
import com.gregochr.goldenhour.service.SchedulerDayService;
import com.gregochr.goldenhour.service.SchedulerJobDetailService;
import com.gregochr.goldenhour.service.SchedulerJobOverviewService;
import com.gregochr.goldenhour.service.SolarCatchUpPolicy;
import com.gregochr.goldenhour.service.SolarSchedulePreviewService;
import com.gregochr.goldenhour.service.SolarTriggerFactory;
import com.gregochr.goldenhour.service.runs.SchedulerRunsService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.converter.json.JacksonJsonHttpMessageConverter;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.json.JsonMapper;

import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * What {@code PUT /api/admin/scheduler/jobs/{key}/schedule} accepts as a delay and as a cron expression.
 *
 * <p>The real controller over the real scheduler service, read by the app's own JSON mapper.
 */
class SchedulerScheduleRefusalTest extends AbstractControllerTest {

    private static final long SEVEN_DAYS_MS = 604_800_000L;
    private static final String KEY = "aurora_polling";

    @Autowired
    private JsonMapper jsonMapper;

    private final SchedulerJobConfigRepository jobs = mock(SchedulerJobConfigRepository.class);
    private final TaskScheduler taskScheduler = mock(TaskScheduler.class);

    private DynamicSchedulerService scheduler;
    private SchedulerJobConfigEntity job;
    private MockMvc mvc;

    @BeforeEach
    void buildScheduler() {
        scheduler = new DynamicSchedulerService(jobs, mock(SchedulerFireLogRepository.class), taskScheduler,
                new AuroraProperties(), mock(SolarTriggerFactory.class), mock(SolarCatchUpPolicy.class),
                Clock.systemUTC());
        job = SchedulerJobConfigEntity.builder()
                .id(1L).jobKey(KEY).displayName("Aurora Polling").scheduleType(ScheduleType.FIXED_DELAY)
                .fixedDelayMs(300_000L).initialDelayMs(0L).status(SchedulerJobStatus.PAUSED)
                .build();
        when(jobs.findByJobKey(KEY)).thenReturn(Optional.of(job));
        mvc = MockMvcBuilders.standaloneSetup(new SchedulerController(scheduler,
                        mock(SolarSchedulePreviewService.class), mock(SchedulerRunsService.class),
                        mock(SchedulerJobOverviewService.class), mock(SchedulerJobDetailService.class),
                        mock(SchedulerDayService.class), mock(SchedulePreviewService.class)))
                .setControllerAdvice(new GlobalExceptionHandler())
                .setMessageConverters(new JacksonJsonHttpMessageConverter(jsonMapper))
                .build();
    }

    private ResultActions send(String body) throws Exception {
        return mvc.perform(put("/api/admin/scheduler/jobs/" + KEY + "/schedule")
                .contentType(MediaType.APPLICATION_JSON).content(body));
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', textBlock = """
            {"fixedDelayMs":"NaN"}              |Fixed delay must be a whole number of milliseconds
            {"fixedDelayMs":"Infinity"}         |Fixed delay must be a whole number of milliseconds
            {"fixedDelayMs":"300000"}           |Fixed delay must be a whole number of milliseconds
            {"fixedDelayMs":true}               |Fixed delay must be a whole number of milliseconds
            {"fixedDelayMs":1e400}              |Fixed delay must be a whole number of milliseconds
            {"fixedDelayMs":300000.9}           |Fixed delay must be a whole number of milliseconds
            {"fixedDelayMs":18446744073709851616}|Fixed delay must be a whole number of milliseconds
            {"fixedDelayMs":9223372036854775807}|Fixed delay must be at most 604800000ms, got: 9223372036854775807
            {"fixedDelayMs":604800001}          |Fixed delay must be at most 604800000ms, got: 604800001
            {"fixedDelayMs":9999}               |Fixed delay must be at least 10000ms, got: 9999
            {"cronExpression":5}                |cronExpression must be a string
            {"cronExpression":true}             |cronExpression must be a string
            """)
    @DisplayName("a delay or cron expression of the wrong kind or size is a 400 and the job keeps its schedule")
    void badScheduleIsRefused(String body, String message) throws Exception {
        send(body).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value(message));

        assertThat(job.getFixedDelayMs()).isEqualTo(300_000L);
    }

    @ParameterizedTest(name = "{0}")
    @CsvSource(delimiter = '|', textBlock = """
            {"fixedDelayMs":10000}                     |10000
            {"fixedDelayMs":604800000}                 |604800000
            {"fixedDelayMs":600000.0}                  |600000
            {"fixedDelayMs":null,"cronExpression":null}|300000
            {}                                         |300000
            """)
    @DisplayName("the limits, a whole decimal, and absent or null fields are accepted as before")
    void goodScheduleIsAccepted(String body, long stored) throws Exception {
        send(body).andExpect(status().isOk());

        assertThat(job.getFixedDelayMs()).isEqualTo(stored);
    }

    @Test
    @DisplayName("the preview's validation refuses a delay over seven days too")
    void previewRefusesOverSevenDays() {
        assertThatThrownBy(() -> scheduler.validateSchedule(KEY, ScheduleType.FIXED_DELAY, null,
                SEVEN_DAYS_MS + 1, null, null, null))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Fixed delay must be at most 604800000ms, got: 604800001");
    }

    @Test
    @DisplayName("a longer delay already stored is still scheduled at startup: only new values are refused")
    void storedLongerDelayStillStarts() {
        job.setFixedDelayMs(SEVEN_DAYS_MS * 2);
        job.setStatus(SchedulerJobStatus.ACTIVE);
        when(jobs.findAllByOrderByIdAsc()).thenReturn(List.of(job));
        Runnable work = () -> { };
        scheduler.registerJobTarget(KEY, work);

        scheduler.initSchedules();

        ArgumentCaptor<Duration> delay = ArgumentCaptor.forClass(Duration.class);
        ArgumentCaptor<Runnable> task = ArgumentCaptor.forClass(Runnable.class);
        verify(taskScheduler).scheduleWithFixedDelay(task.capture(), delay.capture());
        assertThat(delay.getValue()).isEqualTo(Duration.ofMillis(SEVEN_DAYS_MS * 2));
    }
}
