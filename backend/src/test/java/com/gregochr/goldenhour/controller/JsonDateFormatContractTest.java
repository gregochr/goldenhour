package com.gregochr.goldenhour.controller;

import com.gregochr.goldenhour.entity.CoastalStructure;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BigSeasDay;
import com.gregochr.goldenhour.model.BigSeasStructure;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.ForecastListDto;
import com.gregochr.goldenhour.model.UserSettingsResponse;
import com.gregochr.goldenhour.model.runs.RunGroup;
import com.gregochr.goldenhour.model.runs.RunKind;
import com.gregochr.goldenhour.model.runs.RunListItem;
import com.gregochr.goldenhour.model.runs.RunListResponse;
import com.gregochr.goldenhour.model.runs.RunListStatus;
import com.gregochr.goldenhour.model.runs.RunListSummary;
import com.gregochr.goldenhour.model.runs.RunRange;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.model.WarningDto;
import com.gregochr.goldenhour.model.WarningsResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.security.test.context.support.WithMockUser;
import org.springframework.test.web.servlet.MockMvc;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Pins the exact wire format {@code java.time} types render in on real HTTP responses.
 *
 * <p>{@link com.gregochr.goldenhour.config.AppConfig#objectMapper()} defines a hand-built
 * {@code com.fasterxml.jackson.databind.ObjectMapper} (Jackson 2) bean that registers only
 * {@code JavaTimeModule}, with {@code WRITE_DATES_AS_TIMESTAMPS} never explicitly disabled — so
 * that bean, in isolation, serialises {@code LocalDate}/{@code LocalDateTime}/{@code Instant} as
 * numeric arrays, not ISO-8601 strings (confirmed by hand against the bare Jackson 2 stack this
 * project pins). But this app runs on Spring Boot 4 / Spring Framework 7, which default the MVC
 * JSON message converter to the newer <b>Jackson 3</b> stack ({@code tools.jackson}) — a completely
 * separate object graph from the Jackson 2 {@code com.fasterxml.jackson.databind.ObjectMapper}
 * bean AppConfig defines. Confirmed directly against this application context: the
 * {@code RequestMappingHandlerAdapter}'s converter list carries a
 * {@code JacksonJsonHttpMessageConverter} backed by an auto-configured {@code jacksonJsonMapper}
 * (Jackson 3 {@code JsonMapper}) bean — there is no {@code MappingJackson2HttpMessageConverter} in
 * the chain at all, so AppConfig's Jackson 2 bean is <em>never in the HTTP response path</em>. Its
 * {@code WRITE_DATES_AS_TIMESTAMPS} gap is real but moot for the wire format: Boot's Jackson 3
 * auto-configuration supplies its own (ISO-8601) date serialisation independent of it.
 *
 * <p>None of this is visible from a hand-built {@code new ObjectMapper()} in a plain unit test —
 * that only proves what a Jackson 2 mapper does in isolation, which (a) is not what AppConfig's
 * bean alone would do without Boot's Jackson 3 layer masking the gap, and (b) is not the object
 * actually wired into Spring MVC's response pipeline regardless. Six other test classes in this
 * codebase (e.g. {@code model.DailyBriefingResponseJsonTest}, {@code model.HotTopicJsonTest})
 * build their own {@code new ObjectMapper()} for exactly this reason: they can only prove internal
 * round-tripping of a mapper nobody serves traffic through. This class extends
 * {@link AbstractControllerTest} ({@code @SpringBootTest} + {@code @AutoConfigureMockMvc}) instead
 * of {@code @WebMvcTest} or a hand-built mapper, so its assertions run against the exact converter
 * chain a real request hits.
 */
class JsonDateFormatContractTest extends AbstractControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private JsonMapper jsonMapper;

    @Test
    @DisplayName("the mapper that serves GET /api/warnings writes an attribution line on each warning")
    void warnings_carryAttributionPerWarning() {
        WarningDto warning = new WarningDto("W1", "1.0", "AMBER", List.of("SNOW"), 3, 2, null, null,
                Instant.parse("2027-01-01T00:00:00Z"), null, "H", List.of(), null, null, null, false, List.of(),
                null, null, null, java.util.Set.of(7L), false, null, null,
                "Met Office Weather Warnings © Crown Copyright 2027");

        JsonNode served = jsonMapper.valueToTree(new WarningsResponse(true, null, false, List.of(warning),
                "https://example.test/", "Met Office Weather Warnings © Crown Copyright 2027"));

        assertThat(served.get("warnings").get(0).get("attribution").asString())
                .isEqualTo("Met Office Weather Warnings © Crown Copyright 2027");
    }

    @Test
    @WithMockUser
    @DisplayName("GET /api/forecast renders LocalDate and LocalDateTime fields in the pinned wire format")
    void getForecasts_pinsLocalDateAndLocalDateTimeFormat() throws Exception {
        ForecastListDto dto = new ForecastListDto(
                1L, "Durham UK", null, null,
                LocalDate.of(2026, 4, 16), TargetType.SUNSET,
                LocalDateTime.of(2026, 4, 16, 12, 0, 0),
                LocalDateTime.of(2026, 4, 16, 19, 45, 30),
                null, 4, 72, 80, null, null, null,
                null, null, null, null, null, null);
        when(dtoMapper.toListDtoList(any(), anyBoolean())).thenReturn(List.of(dto));

        mockMvc.perform(get("/api/forecast"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$[0].targetDate").value("2026-04-16"))
                .andExpect(jsonPath("$[0].forecastRunAt").value("2026-04-16T12:00:00"))
                .andExpect(jsonPath("$[0].solarEventTime").value("2026-04-16T19:45:30"));
    }

    @Test
    @WithMockUser(roles = "ADMIN")
    @DisplayName("GET /api/admin/runs renders its Instant fields as ISO-8601 strings")
    void getAdminRuns_pinsInstantFormat() throws Exception {
        RunListItem item = new RunListItem(RunKind.CYCLE, 412L, RunGroup.CYCLES, "Overnight cycle",
                Instant.parse("2026-10-31T01:00:00Z"), Instant.parse("2026-10-31T02:30:00Z"), 5400L,
                RunListStatus.DONE, null, null, 100L, 0.79, 2, 2, null, null, null, null, 2, null, null, null);
        RunListResponse response = new RunListResponse(List.of(item), null, 1,
                new RunListSummary(1, 1, 0, 0, 0, 0, 0, 100L, 0.79, 5400L, 1), Map.of("ALL", 1), 0, 0, null,
                Instant.parse("2026-11-01T02:30:00Z"), false);
        when(adminRunsService.list(RunRange.WEEK, null, false, null, 20)).thenReturn(response);

        mockMvc.perform(get("/api/admin/runs"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].startedAt").value("2026-10-31T01:00:00Z"))
                .andExpect(jsonPath("$.items[0].endedAt").value("2026-10-31T02:30:00Z"))
                .andExpect(jsonPath("$.nextOvernightAt").value("2026-11-01T02:30:00Z"));
    }

    @Test
    @WithMockUser
    @DisplayName("GET /api/user/settings renders an Instant field in the pinned wire format")
    void getSettings_pinsInstantFormat() throws Exception {
        when(settingsService.getSettings(any())).thenReturn(new UserSettingsResponse(
                "testuser", "test@example.com", "PRO_USER",
                "DH1 3LE", 54.7761, -1.5733, "Durham, County Durham",
                null, Instant.parse("2026-04-16T10:15:30Z"), null, null, false, true, false, true, false, false));

        mockMvc.perform(get("/api/user/settings"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.driveTimesCalculatedAt").value("2026-04-16T10:15:30Z"));
    }

    @Test
    @WithMockUser
    @DisplayName("GET /api/briefing renders a BriefingSlot.EclipseSight's LocalDateTime fields in "
            + "the pinned wire format — the seam DailyBriefingResponseJsonTest's hand-built Jackson "
            + "2 mapper cannot prove (CLAUDE.md's two-Jackson-graphs warning)")
    void getBriefing_pinsEclipseSightDateFormat() throws Exception {
        BriefingSlot.EclipseSight eclipse = new BriefingSlot.EclipseSight(
                "LUNAR_ECLIPSE", 8, 241, "WSW",
                LocalDateTime.of(2026, 8, 28, 5, 12), LocalDateTime.of(2026, 8, 28, 3, 33),
                LocalDateTime.of(2026, 8, 28, 6, 52), LocalDateTime.of(2026, 8, 28, 6, 18), null,
                true, false, "DAWN",
                List.of(new BriefingSlot.LightStop("NAUTICAL_DAWN",
                        LocalDateTime.of(2026, 8, 28, 3, 10))));
        BriefingSlot slot = new BriefingSlot("Dunstanburgh",
                LocalDateTime.of(2026, 8, 28, 5, 50), Verdict.GO,
                new BriefingSlot.WeatherConditions(10, java.math.BigDecimal.ZERO, 20000, 60,
                        12.0, 10.0, 1, java.math.BigDecimal.ONE, 0, 0),
                BriefingSlot.TideInfo.NONE, List.of())
                .withEclipse(eclipse);
        BriefingRegion region = new BriefingRegion("Northumberland",
                Verdict.GO, "Clear at 1 of 1 location",
                List.of(), List.of(slot), 12.0, 10.0, 1.0, 1, null, null,
                DisplayVerdict.WORTH_IT, 1);
        BriefingEventSummary eventSummary = new BriefingEventSummary(
                TargetType.SUNRISE, List.of(region), List.of());
        BriefingDay day = new BriefingDay(LocalDate.of(2026, 8, 28), List.of(eventSummary));
        DailyBriefingResponse briefing = new DailyBriefingResponse(
                LocalDateTime.of(2026, 8, 28, 0, 0), "Lunar eclipse before dawn",
                List.of(day), null, null, false, List.of());
        when(briefingService.getCachedBriefingForApi()).thenReturn(briefing);

        String slotPath = "$.days[0].eventSummaries[0].regions[0].slots[0]";
        mockMvc.perform(get("/api/briefing"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.generatedAt").value("2026-08-28T00:00:00"))
                .andExpect(jsonPath(slotPath + ".solarEventTime").value("2026-08-28T05:50:00"))
                .andExpect(jsonPath(slotPath + ".eclipse.maximum").value("2026-08-28T05:12:00"))
                .andExpect(jsonPath(slotPath + ".eclipse.umbraStart").value("2026-08-28T03:33:00"))
                .andExpect(jsonPath(slotPath + ".eclipse.umbraEnd").value("2026-08-28T06:52:00"))
                .andExpect(jsonPath(slotPath + ".eclipse.moonset").value("2026-08-28T06:18:00"))
                .andExpect(jsonPath(slotPath + ".eclipse.stops[0].time").value("2026-08-28T03:10:00"));
    }

    @Test
    @WithMockUser(roles = {"PRO_USER"})
    @DisplayName("GET /api/briefing renders the bigSeas block's LocalDate and LocalDateTime fields in the "
            + "pinned wire format, with enums as names and the unaligned nulls omitted")
    void getBriefing_pinsBigSeasFormat() throws Exception {
        LocalDateTime hw = LocalDateTime.of(2026, 12, 11, 7, 30);
        BigSeasStructure roker = new BigSeasStructure(243L, "Roker Pier", CoastalStructure.PIER, 4.2, 80, 9.5, 90,
                hw, true);
        BigSeasDay aligned = new BigSeasDay(LocalDate.of(2026, 12, 11), hw.minusMinutes(90), hw.plusMinutes(90), hw,
                BigSeasDay.AlignedEvent.SUNRISE, 12L, BigSeasDay.GapSide.AFTER, 4.2, 80, 9.5, List.of(roker), 1,
                false, null, null);
        BigSeasDay unaligned = new BigSeasDay(LocalDate.of(2026, 12, 12), hw.plusDays(1), hw.plusDays(1).plusHours(3),
                hw.plusDays(1).plusHours(1), null, null, null, 3.5, 90, 8.5, List.of(), 0, true,
                LocalDateTime.of(2026, 12, 12, 8, 5), LocalDateTime.of(2026, 12, 12, 15, 40));
        DailyBriefingResponse briefing = new DailyBriefingResponse(
                LocalDateTime.of(2026, 12, 10, 6, 0), "Big seas", List.of(), null, null, false,
                List.of()).withBigSeas(List.of(aligned, unaligned));
        when(briefingService.getCachedBriefingForApi()).thenReturn(briefing);

        mockMvc.perform(get("/api/briefing"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bigSeas[0].date").value("2026-12-11"))
                .andExpect(jsonPath("$.bigSeas[0].windowStart").value("2026-12-11T06:00:00"))
                .andExpect(jsonPath("$.bigSeas[0].windowEnd").value("2026-12-11T09:00:00"))
                .andExpect(jsonPath("$.bigSeas[0].hwTime").value("2026-12-11T07:30:00"))
                .andExpect(jsonPath("$.bigSeas[0].alignedEvent").value("SUNRISE"))
                .andExpect(jsonPath("$.bigSeas[0].gapMinutes").value(12))
                .andExpect(jsonPath("$.bigSeas[0].gapSide").value("AFTER"))
                .andExpect(jsonPath("$.bigSeas[0].structures[0].structure").value("PIER"))
                .andExpect(jsonPath("$.bigSeas[0].structures[0].hwTime").value("2026-12-11T07:30:00"))
                .andExpect(jsonPath("$.bigSeas[0].structures[0].aligned").value(true))
                .andExpect(jsonPath("$.bigSeas[0].otherWindows").value(1))
                .andExpect(jsonPath("$.bigSeas[1].windowStart").value("2026-12-12T07:30:00"))
                .andExpect(jsonPath("$.bigSeas[1].alignedEvent").doesNotExist())
                .andExpect(jsonPath("$.bigSeas[1].gapMinutes").doesNotExist())
                .andExpect(jsonPath("$.bigSeas[1].gapSide").doesNotExist())
                .andExpect(jsonPath("$.bigSeas[0].daylightHighWater").doesNotExist())
                .andExpect(jsonPath("$.bigSeas[0].daylightStart").doesNotExist())
                .andExpect(jsonPath("$.bigSeas[0].daylightEnd").doesNotExist())
                .andExpect(jsonPath("$.bigSeas[1].daylightHighWater").value(true))
                .andExpect(jsonPath("$.bigSeas[1].daylightStart").value("2026-12-12T08:05:00"))
                .andExpect(jsonPath("$.bigSeas[1].daylightEnd").value("2026-12-12T15:40:00"));
    }

    @Test
    @WithMockUser
    @DisplayName("GET /api/briefing omits bigSeas entirely when there is none")
    void getBriefing_omitsBigSeasWhenNull() throws Exception {
        DailyBriefingResponse briefing = new DailyBriefingResponse(
                LocalDateTime.of(2026, 12, 10, 6, 0), "Calm", List.of(), null, null, false,
                List.of());
        when(briefingService.getCachedBriefingForApi()).thenReturn(briefing);

        mockMvc.perform(get("/api/briefing"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bigSeas").doesNotExist());
    }
}
