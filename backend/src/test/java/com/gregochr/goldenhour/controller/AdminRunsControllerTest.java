package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.model.JobRunDto;
import com.gregochr.goldenhour.model.runs.NoteTone;
import com.gregochr.goldenhour.model.runs.RunCalendarResponse;
import com.gregochr.goldenhour.model.runs.RunCalendarResponse.CalendarDay;
import com.gregochr.goldenhour.model.runs.RunCallsResponse;
import com.gregochr.goldenhour.model.runs.RunCallsResponse.CallService;
import com.gregochr.goldenhour.model.runs.RunCallsResponse.CallStatus;
import com.gregochr.goldenhour.model.runs.RunCostResponse;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostTotals;
import com.gregochr.goldenhour.model.runs.RunCostResponse.CostVerdict;
import com.gregochr.goldenhour.model.runs.RunCostResponse.Direction;
import com.gregochr.goldenhour.model.runs.RunDayResponse;
import com.gregochr.goldenhour.model.runs.RunDaySummary;
import com.gregochr.goldenhour.model.runs.RunGroup;
import com.gregochr.goldenhour.model.runs.RunJobDetail;
import com.gregochr.goldenhour.model.runs.RunKind;
import com.gregochr.goldenhour.model.runs.RunListResponse;
import com.gregochr.goldenhour.model.runs.RunListStatus;
import com.gregochr.goldenhour.model.runs.RunListSummary;
import com.gregochr.goldenhour.model.runs.RunDeepType;
import com.gregochr.goldenhour.model.runs.RunRange;
import com.gregochr.goldenhour.model.runs.RunTimingResponse;
import com.gregochr.goldenhour.model.runs.RunTimingResponse.TimingStats;
import com.gregochr.goldenhour.model.runs.RunWeatherCallsResponse;
import com.gregochr.goldenhour.service.runs.RunCursor;
import com.gregochr.goldenhour.service.runs.RunsRequestException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * MockMvc tests for the admin Runs endpoints: the role gate, request validation and 404.
 */
class AdminRunsControllerTest extends AbstractControllerTest {

    @Autowired
    private MockMvc mockMvc;

    private static RunListResponse emptyResponse() {
        return new RunListResponse(List.of(), null, 0,
                new RunListSummary(0, 0, 0, 0, 0, 0, 0, 0L, null, null, 0),
                Map.of("ALL", 0), 0, 0, null, null, false);
    }

    @Test
    @WithMockUser(roles = "PRO_USER")
    @DisplayName("GET /api/admin/runs is 403 for a non-admin")
    void list_forbiddenForNonAdmin() throws Exception {
        mockMvc.perform(get("/api/admin/runs")).andExpect(status().isForbidden());

        verifyNoInteractions(adminRunsService);
    }

    @Test
    @WithMockUser(roles = "LITE_USER")
    @DisplayName("GET /api/admin/runs/job/{id} is 403 for a non-admin")
    void job_forbiddenForNonAdmin() throws Exception {
        mockMvc.perform(get("/api/admin/runs/job/1")).andExpect(status().isForbidden());

        verifyNoInteractions(adminRunsService);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("defaults: WEEK, no kind filter, no attention, first page of 20")
    void list_defaults() throws Exception {
        when(adminRunsService.list(RunRange.WEEK, null, false, null, 20)).thenReturn(emptyResponse());

        mockMvc.perform(get("/api/admin/runs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.total").value(0))
                .andExpect(jsonPath("$.truncated").value(false));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("params reach the service parsed; the cursor is decoded; an oversized page is clamped to 100")
    void list_paramsParsed() throws Exception {
        RunCursor cursor = new RunCursor(Instant.parse("2026-10-31T01:00:00Z"),
                RunKind.JOB, 9L);
        ArgumentCaptor<RunCursor> captor = ArgumentCaptor.forClass(RunCursor.class);
        when(adminRunsService.list(eq(RunRange.MONTH), eq(RunGroup.AURORA), eq(true), captor.capture(), eq(100)))
                .thenReturn(emptyResponse());

        mockMvc.perform(get("/api/admin/runs").param("range", "month").param("kind", "aurora")
                        .param("attention", "true").param("before", cursor.encode()).param("size", "500"))
                .andExpect(status().isOk());

        assertThat(captor.getValue()).isEqualTo(cursor);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("a bad range, kind, cursor or size is 400 and never reaches the service")
    void list_badParams() throws Exception {
        mockMvc.perform(get("/api/admin/runs").param("range", "YEAR")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Invalid range, kind or cursor"));
        mockMvc.perform(get("/api/admin/runs").param("kind", "NOPE")).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/admin/runs").param("before", "not-a-cursor")).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/admin/runs").param("size", "0")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("size must be >= 1"));
        mockMvc.perform(get("/api/admin/runs").param("size", "abc")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").exists());
        mockMvc.perform(get("/api/admin/runs").param("attention", "maybe")).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/admin/runs/job/abc")).andExpect(status().isBadRequest());

        verifyNoInteractions(adminRunsService);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/job/{id} is 404 for a missing job run")
    void job_missing() throws Exception {
        when(adminRunsService.jobDetail(404L)).thenReturn(Optional.empty());

        mockMvc.perform(get("/api/admin/runs/job/404")).andExpect(status().isNotFound());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/job/{id} serves the run with its status, group, name and note")
    void job_found() throws Exception {
        JobRunDto run = new JobRunDto(7L, RunType.TIDE, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null);
        when(adminRunsService.jobDetail(7L)).thenReturn(Optional.of(new RunJobDetail(run, RunListStatus.PARTIAL,
                RunGroup.TIDE, "Tide data", "2 requests errored", NoteTone.WARN, true, null)));

        mockMvc.perform(get("/api/admin/runs/job/7"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.run.id").value(7))
                .andExpect(jsonPath("$.status").value("PARTIAL"))
                .andExpect(jsonPath("$.group").value("TIDE"))
                .andExpect(jsonPath("$.name").value("Tide data"))
                .andExpect(jsonPath("$.note").value("2 requests errored"))
                .andExpect(jsonPath("$.noteTone").value("WARN"))
                .andExpect(jsonPath("$.triggeredManually").value(true))
                .andExpect(jsonPath("$.batch").isEmpty());
    }

    // ── Day, calendar and calls ───────────────────────────────────────────────

    private static RunDayResponse emptyDay(LocalDate date) {
        return new RunDayResponse(date, false, LocalDate.parse("2026-10-10"), "07:12", "16:49",
                Instant.parse("2026-11-01T07:12:00Z"), Instant.parse("2026-11-01T16:49:00Z"),
                Instant.parse("2026-11-01T00:00:00Z"), Instant.parse("2026-11-02T00:00:00Z"), null, List.of(),
                new RunDaySummary(null, null, null, 0, 0, 0, 0, 0, 0, null, new BigDecimal("0.00"), true, null,
                        null, null, null, null),
                Map.of("ALL", 0));
    }

    @Test
    @WithMockUser(roles = "PRO_USER")
    @DisplayName("the day, calendar and calls endpoints are 403 for a non-admin")
    void deepEndpointsForbiddenForNonAdmin() throws Exception {
        mockMvc.perform(get("/api/admin/runs/day")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/admin/runs/calendar").param("month", "2026-11")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/admin/runs/calls").param("runId", "job-1")).andExpect(status().isForbidden());

        mockMvc.perform(get("/api/admin/runs/cost")).andExpect(status().isForbidden());
        mockMvc.perform(get("/api/admin/runs/timing").param("type", "AFTERNOON"))
                .andExpect(status().isForbidden());

        verifyNoInteractions(runsDayService, runsCalendarService, runsCallsService, runsCostService,
                runsTimingService);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/day serves the day, or today when no date is given")
    void day_served() throws Exception {
        when(runsDayService.day(LocalDate.parse("2026-11-01"))).thenReturn(emptyDay(LocalDate.parse("2026-11-01")));
        when(runsDayService.day(null)).thenReturn(emptyDay(LocalDate.parse("2026-11-02")));

        mockMvc.perform(get("/api/admin/runs/day").param("date", "2026-11-01"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.date").value("2026-11-01"))
                .andExpect(jsonPath("$.isToday").value(false))
                .andExpect(jsonPath("$.earliestDay").value("2026-10-10"))
                .andExpect(jsonPath("$.sunrise").value("07:12"))
                .andExpect(jsonPath("$.dayStartUtc").value("2026-11-01T00:00:00Z"))
                .andExpect(jsonPath("$.summary.spendGbp").value(0.0))
                .andExpect(jsonPath("$.filterCounts.ALL").value(0));
        mockMvc.perform(get("/api/admin/runs/day")).andExpect(status().isOk())
                .andExpect(jsonPath("$.date").value("2026-11-02"));
        mockMvc.perform(get("/api/admin/runs/day").param("date", " ")).andExpect(status().isOk());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("a malformed, future or too-early day is 400 with the reason")
    void day_badRequests() throws Exception {
        when(runsDayService.day(LocalDate.parse("2026-12-25")))
                .thenThrow(new RunsRequestException("date is in the future"));

        mockMvc.perform(get("/api/admin/runs/day").param("date", "yesterday")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("date must be YYYY-MM-DD"));
        mockMvc.perform(get("/api/admin/runs/day").param("date", "2026-13-40")).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/admin/runs/day").param("date", "2026-12-25")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("date is in the future"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/calendar serves the month; a bad, missing or out-of-range month is 400")
    void calendar() throws Exception {
        when(runsCalendarService.month(YearMonth.of(2026, 11))).thenReturn(new RunCalendarResponse("2026-11",
                List.of(new CalendarDay(LocalDate.parse("2026-11-01"), 3, new BigDecimal("1.25"), true, 1)),
                new BigDecimal("1.25"), LocalDate.parse("2026-10-10")));
        when(runsCalendarService.month(YearMonth.of(2027, 1)))
                .thenThrow(new RunsRequestException("month is in the future"));

        mockMvc.perform(get("/api/admin/runs/calendar").param("month", "2026-11"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.month").value("2026-11"))
                .andExpect(jsonPath("$.days[0].date").value("2026-11-01"))
                .andExpect(jsonPath("$.days[0].runs").value(3))
                .andExpect(jsonPath("$.days[0].attention").value(1))
                .andExpect(jsonPath("$.maxSpendGbp").value(1.25));
        mockMvc.perform(get("/api/admin/runs/calendar").param("month", "November")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("month must be YYYY-MM"));
        mockMvc.perform(get("/api/admin/runs/calendar")).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/admin/runs/calendar").param("month", "2027-01")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("month is in the future"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/cost serves the trends; 90 and all pass through; any other value is 400")
    void cost() throws Exception {
        when(runsCostService.cost("14")).thenReturn(new RunCostResponse(14, LocalDate.parse("2026-10-05"),
                LocalDate.parse("2026-11-01"), false, List.of(), List.of(),
                new CostTotals(new BigDecimal("10.00"), new BigDecimal("8.00"), new BigDecimal("2.00"), 25,
                        new BigDecimal("12.66"), new BigDecimal("0.7900"), new BigDecimal("0.71"),
                        new BigDecimal("0.57"), true),
                new CostVerdict(Direction.UP, 25, RunDeepType.ASK_READY, "Ask ready answers",
                        new BigDecimal("1.50"), new BigDecimal("2.00"), true, new BigDecimal("1.3"), null, null)));
        RunCostResponse ranged = new RunCostResponse(90, LocalDate.parse("2026-05-07"), LocalDate.parse("2026-11-01"),
                false, List.of(), List.of(), costTotals(), null);
        RunCostResponse everything = new RunCostResponse(120, LocalDate.parse("2026-07-05"),
                LocalDate.parse("2026-11-01"), true, List.of(), List.of(), costTotals(), null);
        when(runsCostService.cost("90")).thenReturn(ranged);
        when(runsCostService.cost("all")).thenReturn(everything);
        when(runsCostService.cost("8")).thenThrow(
                new RunsRequestException("days must be one of [7, 14, 30, 60, 90] or all"));

        mockMvc.perform(get("/api/admin/runs/cost").param("days", "14"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.rangeDays").value(14))
                .andExpect(jsonPath("$.totals.deltaPercent").value(25))
                .andExpect(jsonPath("$.totals.fxRate").value(0.79))
                .andExpect(jsonPath("$.verdict.direction").value("UP"))
                .andExpect(jsonPath("$.verdict.topType").value("ASK_READY"))
                .andExpect(jsonPath("$.verdict.runsAsOften").value(true));
        mockMvc.perform(get("/api/admin/runs/cost").param("days", "90"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.allTime").value(false));
        mockMvc.perform(get("/api/admin/runs/cost").param("days", "all"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.allTime").value(true))
                .andExpect(jsonPath("$.rangeDays").value(120));
        mockMvc.perform(get("/api/admin/runs/cost").param("days", "8")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("days must be one of [7, 14, 30, 60, 90] or all"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/cost asks for testing with the app response's own bounds and attaches it")
    void costComposesTesting() throws Exception {
        RunCostResponse everything = new RunCostResponse(120, LocalDate.parse("2026-07-05"),
                LocalDate.parse("2026-11-01"), true, List.of(), List.of(), costTotals(), null);
        RunCostResponse sevenDay = new RunCostResponse(7, LocalDate.parse("2026-10-19"),
                LocalDate.parse("2026-11-01"), false, List.of(), List.of(), costTotals(), null);
        when(runsCostService.cost("7")).thenReturn(sevenDay);
        when(runsCostService.cost("all")).thenReturn(everything);
        RunCostResponse.CostTesting testing = new RunCostResponse.CostTesting(List.of(), List.of(),
                new RunCostResponse.CostTestingTotals(new BigDecimal("3.40"), new BigDecimal("1.62"),
                        new BigDecimal("1.78"), 110, 14, 7, 1, new BigDecimal("4.30"), null));
        when(ciSpendCostService.testing(LocalDate.parse("2026-10-19"), LocalDate.parse("2026-10-26"),
                LocalDate.parse("2026-11-01"), false, sevenDay)).thenReturn(testing);
        when(ciSpendCostService.testing(LocalDate.parse("2026-07-05"), LocalDate.parse("2026-07-05"),
                LocalDate.parse("2026-11-01"), true, everything)).thenReturn(null);

        mockMvc.perform(get("/api/admin/runs/cost").param("days", "7"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.testing.totals.lastGbp").value(3.40))
                .andExpect(jsonPath("$.testing.totals.unknownRuns").value(1));
        mockMvc.perform(get("/api/admin/runs/cost").param("days", "all"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.testing").isEmpty());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("the unrounded appExact never reaches the wire: no key and none of its figures in the response")
    void appExactIsNotSerialised() throws Exception {
        RunCostResponse.AppExact exact = new RunCostResponse.AppExact(123.456789, 98.7654321, 424242L,
                Map.of(LocalDate.parse("2026-11-01"), 7.777777));
        when(runsCostService.cost("7")).thenReturn(new RunCostResponse(7, LocalDate.parse("2026-10-26"),
                LocalDate.parse("2026-11-01"), false, List.of(), List.of(), costTotals(), null, null, exact));

        String body = mockMvc.perform(get("/api/admin/runs/cost").param("days", "7"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.appExact").doesNotExist())
                .andExpect(jsonPath("$.rangeDays").value(7))
                .andReturn().getResponse().getContentAsString();

        assertThat(body).doesNotContain("appExact").doesNotContain("dayGbp").doesNotContain("7.777777")
                .doesNotContain("123.456789").doesNotContain("424242");
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/day attaches the prompt test runs of the day's own UTC bounds")
    void dayComposesPromptTestRuns() throws Exception {
        RunDayResponse day = emptyDay(LocalDate.parse("2026-11-01"));
        when(runsDayService.day(LocalDate.parse("2026-11-01"))).thenReturn(day);
        when(ciSpendCostService.promptTestRuns(day.dayStartUtc(), day.dayEndUtc())).thenReturn(List.of(
                new com.gregochr.goldenhour.model.runs.PromptTestRunRow(1912, "fix: x",
                        com.gregochr.goldenhour.model.runs.CiSuite.SKY, 1, "success",
                        "https://github.com/o/r/actions/runs/1", Instant.parse("2026-11-01T10:00:00Z"), 42, 0,
                        612000L, 38000L, 434000L, new BigDecimal("0.41"), new BigDecimal("0.52"), "KNOWN",
                        1046000L, 42, "schedule")));

        mockMvc.perform(get("/api/admin/runs/day").param("date", "2026-11-01"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.promptTestRuns[0].prNumber").value(1912))
                .andExpect(jsonPath("$.promptTestRuns[0].suite").value("SKY"))
                .andExpect(jsonPath("$.promptTestRuns[0].event").value("schedule"))
                .andExpect(jsonPath("$.runs").isEmpty());
    }

    private static CostTotals costTotals() {
        return new CostTotals(new BigDecimal("10.00"), BigDecimal.ZERO, new BigDecimal("10.00"), null,
                new BigDecimal("12.66"), new BigDecimal("0.7900"), new BigDecimal("0.71"), BigDecimal.ZERO, true);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/timing serves the timing; a bad type, range or measure is 400")
    void timing() throws Exception {
        when(runsTimingService.timing("AFTERNOON", 60, "ready")).thenReturn(new RunTimingResponse(
                RunDeepType.AFTERNOON, "Afternoon refresh", 60, "ready", List.of(),
                new TimingStats(0, null, null, null, null, null, null, null, false, false), Map.of(), 2, null,
                null, null, null, null, null, null, null, null));
        when(runsTimingService.timing("OTHER", null, null))
                .thenThrow(new RunsRequestException("OTHER is not a timing type"));
        when(runsTimingService.timing("BRIEFING", null, "ready"))
                .thenThrow(new RunsRequestException("measure=ready applies only to the cycle types"));

        mockMvc.perform(get("/api/admin/runs/timing").param("type", "AFTERNOON").param("days", "60")
                        .param("measure", "ready"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.type").value("AFTERNOON"))
                .andExpect(jsonPath("$.measure").value("ready"))
                .andExpect(jsonPath("$.withoutAnswersLink").value(2))
                .andExpect(jsonPath("$.stats.count").value(0))
                .andExpect(jsonPath("$.trigger").doesNotExist());
        mockMvc.perform(get("/api/admin/runs/timing").param("type", "OTHER")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("OTHER is not a timing type"));
        mockMvc.perform(get("/api/admin/runs/timing").param("type", "BRIEFING").param("measure", "ready"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/admin/runs/timing").param("type", "AFTERNOON").param("days", "x"))
                .andExpect(status().isBadRequest());
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/calls serves the services; 404 for an unknown run, 400 for a bad id")
    void calls() throws Exception {
        when(runsCallsService.calls("job-5")).thenReturn(Optional.of(new RunCallsResponse("job-5", true,
                List.of(new CallService("ANTHROPIC", "Anthropic Messages", "Messages · ready answers", 8L, 6500L,
                        null, null, 1_000_000L, new BigDecimal("0.80"), new BigDecimal("1.00"), 3L,
                        CallStatus.ERRORS, "529 overloaded after retries")))));
        when(runsCallsService.calls("job-404")).thenReturn(Optional.empty());
        when(runsCallsService.calls("nonsense"))
                .thenThrow(new RunsRequestException("runId must be cycle-N, job-N or eval-N"));
        when(runsCallsService.calls(null))
                .thenThrow(new RunsRequestException("runId must be cycle-N, job-N or eval-N"));

        mockMvc.perform(get("/api/admin/runs/calls").param("runId", " job-5 "))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.runId").value("job-5"))
                .andExpect(jsonPath("$.logged").value(true))
                .andExpect(jsonPath("$.services[0].label").value("Anthropic Messages"))
                .andExpect(jsonPath("$.services[0].status").value("ERRORS"))
                .andExpect(jsonPath("$.services[0].costGbp").value(0.8))
                .andExpect(jsonPath("$.services[0].errorSummary").value("529 overloaded after retries"));
        mockMvc.perform(get("/api/admin/runs/calls").param("runId", "job-404")).andExpect(status().isNotFound());
        mockMvc.perform(get("/api/admin/runs/calls").param("runId", "nonsense")).andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/admin/runs/calls")).andExpect(status().isBadRequest());
    }

    @Test
    @WithMockUser(roles = "PRO_USER")
    @DisplayName("GET /api/admin/runs/weather-calls is 403 for a non-admin")
    void weatherCalls_forbiddenForNonAdmin() throws Exception {
        mockMvc.perform(get("/api/admin/runs/weather-calls")).andExpect(status().isForbidden());

        verifyNoInteractions(runsWeatherCallsService);
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/weather-calls serves the figures with ISO dates and times")
    void weatherCalls_ok() throws Exception {
        when(runsWeatherCallsService.weatherCalls("14")).thenReturn(new RunWeatherCallsResponse(14,
                Instant.parse("2025-12-29T14:00:00Z"), 10_000, 12.5, null, null, null, null,
                List.of(new RunWeatherCallsResponse.Day(LocalDate.of(2025, 12, 29), null, true, null, null, null)),
                List.of()));

        mockMvc.perform(get("/api/admin/runs/weather-calls").param("days", "14"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.asOf").value("2025-12-29T14:00:00Z"))
                .andExpect(jsonPath("$.usedToday").value(12.5))
                .andExpect(jsonPath("$.expectedByMidnight").value(org.hamcrest.Matchers.nullValue()))
                .andExpect(jsonPath("$.daily[0].date").value("2025-12-29"))
                .andExpect(jsonPath("$.daily[0].total").value(org.hamcrest.Matchers.nullValue()));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs/weather-calls answers a refused range with 400")
    void weatherCalls_badRange() throws Exception {
        when(runsWeatherCallsService.weatherCalls("7"))
                .thenThrow(new RunsRequestException("days must be one of 14, 30 or 60"));

        mockMvc.perform(get("/api/admin/runs/weather-calls").param("days", "7"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("days must be one of 14, 30 or 60"));
    }
}
