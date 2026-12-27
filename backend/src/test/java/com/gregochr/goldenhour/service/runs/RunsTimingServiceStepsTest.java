package com.gregochr.goldenhour.service.runs;

import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SolarEvent;
import com.gregochr.goldenhour.model.runs.NoteTone;
import com.gregochr.goldenhour.model.runs.RunDeepKind;
import com.gregochr.goldenhour.model.runs.RunDeepStatus;
import com.gregochr.goldenhour.model.runs.RunDeepType;
import com.gregochr.goldenhour.model.runs.RunTimingResponse;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.ForecastCycleJobs;
import com.gregochr.goldenhour.service.SolarReferencePoint;
import com.gregochr.goldenhour.service.SolarService;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Exact-value tests for each named step of {@link RunsTimingService#timing}: range and measure resolution, the type
 * medians, the without-link count, the per-run sunsets and the ready-by facts. The sun is a mock with fixed answers
 * so every expected instant is written out, never computed. "Today" is Monday 2 November 2026.
 */
class RunsTimingServiceStepsTest {

    private static final LocalDate TODAY = LocalDate.parse("2026-11-02");
    private static final double LAT = 54.776;
    private static final double LON = -1.575;
    private static final String DAY_A = "2026-10-10T13:00:00Z";
    private static final String DAY_B = "2026-10-25T13:00:00Z";
    private static final Instant BEFORE_DAY = Instant.parse("2026-11-01T23:59:59Z");
    private static final Instant DAY_END = Instant.parse("2026-11-03T00:00:00Z");
    private static final Instant NIGHT_START = Instant.parse("2026-11-02T01:00:00Z");
    private static final LocalDateTime SUNRISE = LocalDateTime.parse("2026-11-02T07:00:00");

    private RunsTimingService service;
    private List<DeepRun> rows;
    private RunsLoader loader;
    private SolarService solar;
    private SchedulerJobConfigRepository configs;
    private DynamicSchedulerService scheduler;

    @BeforeEach
    void setUp() {
        loader = mock(RunsLoader.class);
        RunsBounds bounds = mock(RunsBounds.class);
        when(bounds.today()).thenReturn(TODAY);
        SolarReferencePoint point = mock(SolarReferencePoint.class);
        when(point.lat()).thenReturn(LAT);
        when(point.lon()).thenReturn(LON);
        solar = mock(SolarService.class);
        when(solar.sunriseUtc(LAT, LON, TODAY)).thenReturn(SUNRISE);
        when(solar.sunsetUtc(LAT, LON, TODAY)).thenReturn(LocalDateTime.parse("2026-11-02T16:00:00"));
        when(solar.sunsetUtc(LAT, LON, LocalDate.parse("2026-10-10")))
                .thenReturn(LocalDateTime.parse("2026-10-10T16:30:00"));
        when(solar.sunsetUtc(LAT, LON, LocalDate.parse("2026-10-25")))
                .thenReturn(LocalDateTime.parse("2026-10-25T16:00:00"));
        configs = mock(SchedulerJobConfigRepository.class);
        scheduler = mock(DynamicSchedulerService.class);
        service = new RunsTimingService(loader, bounds, solar, point, configs, scheduler);
        rows = new ArrayList<>();
    }

    private void stubLoad(int days) {
        Instant from = ForecastHorizon.ukDayStartUtc(TODAY.minusDays(days - 1L)).toInstant(ZoneOffset.UTC);
        Instant to = ForecastHorizon.ukDayStartUtc(TODAY.plusDays(1)).toInstant(ZoneOffset.UTC);
        when(loader.load(eq(from), eq(to)))
                .thenAnswer(i -> new RunsLoader.LoadedRuns(rows, new RunFx(List.of(), null)));
    }

    private void add(RunDeepType type, String start, long seconds, Instant answersReady) {
        Instant at = Instant.parse(start);
        rows.add(new DeepRun((type.isCycle() ? "cycle-" : "job-") + rows.size(),
                type.isCycle() ? RunDeepKind.CYCLE : RunDeepKind.JOB, type, null, null, type.label(), null, at,
                at.plusSeconds(seconds), seconds, 0L, true, 0, RunDeepStatus.DONE, null, NoteTone.INFO, 1L, null,
                null, null, null, answersReady, null, false));
    }

    private SchedulerJobConfigEntity cron(String key) {
        return SchedulerJobConfigEntity.builder().jobKey(key).displayName(key).scheduleType(ScheduleType.CRON)
                .cronExpression("0 0 1 * * *").timeZone("Europe/London").build();
    }

    // ── Range ─────────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a missing range is 30 days and each allowed range is served as asked")
    void rangeResolution() {
        stubLoad(30);
        stubLoad(60);
        stubLoad(120);

        assertThat(service.timing("AFTERNOON", null, null).rangeDays()).isEqualTo(30);
        assertThat(service.timing("AFTERNOON", 60, null).rangeDays()).isEqualTo(60);
        assertThat(service.timing("AFTERNOON", 120, null).rangeDays()).isEqualTo(120);
    }

    @Test
    @DisplayName("a range outside 30, 60 and 120 is refused with the allowed list in the message, before any load")
    void rangeRefused() {
        assertThatThrownBy(() -> service.timing("AFTERNOON", 90, null)).isInstanceOf(RunsRequestException.class)
                .hasMessage("days must be one of [30, 60, 120]");
        assertThatThrownBy(() -> service.timing("AFTERNOON", 0, null)).isInstanceOf(RunsRequestException.class)
                .hasMessage("days must be one of [30, 60, 120]");
        verifyNoInteractions(loader);
    }

    // ── Measure ───────────────────────────────────────────────────────────────

    @Test
    @DisplayName("a missing or blank measure is cycle; ready is trimmed and lower-cased")
    void measureResolution() {
        stubLoad(30);

        assertThat(service.timing("OVERNIGHT", 30, null).measure()).isEqualTo("cycle");
        assertThat(service.timing("OVERNIGHT", 30, "   ").measure()).isEqualTo("cycle");
        assertThat(service.timing("OVERNIGHT", 30, " CYCLE ").measure()).isEqualTo("cycle");
        assertThat(service.timing("OVERNIGHT", 30, " Ready ").measure()).isEqualTo("ready");
    }

    @Test
    @DisplayName("an unknown measure and ready on a non-cycle type are refused with their own messages")
    void measureRefused() {
        assertThatThrownBy(() -> service.timing("OVERNIGHT", 30, "fast")).isInstanceOf(RunsRequestException.class)
                .hasMessage("measure must be cycle or ready");
        assertThatThrownBy(() -> service.timing("SKY_EVAL", 30, "ready")).isInstanceOf(RunsRequestException.class)
                .hasMessage("measure=ready applies only to the cycle types");
        verifyNoInteractions(loader);
    }

    // ── Type medians ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("type medians list the six timing types in order, a median where there are runs and null elsewhere")
    void typeMediansOrderAndValues() {
        stubLoad(30);
        add(RunDeepType.EVENING, DAY_B, 100, null);
        add(RunDeepType.EVENING, DAY_B, 300, null);
        add(RunDeepType.ASK_READY, DAY_A, 50, null);

        RunTimingResponse r = service.timing("AFTERNOON", 30, null);

        assertThat(r.typeMedians()).containsOnlyKeys("OVERNIGHT", "AFTERNOON", "EVENING", "ASK_READY", "BRIEFING",
                "SKY_EVAL");
        assertThat(r.typeMedians().keySet()).containsExactly("OVERNIGHT", "AFTERNOON", "EVENING", "ASK_READY",
                "BRIEFING", "SKY_EVAL");
        assertThat(r.typeMedians().get("EVENING")).isEqualTo(200L);
        assertThat(r.typeMedians().get("ASK_READY")).isEqualTo(50L);
        assertThat(r.typeMedians().get("OVERNIGHT")).isNull();
    }

    @Test
    @DisplayName("type medians are always the cycle measure, even when the ready measure is asked for")
    void typeMediansIgnoreMeasure() {
        stubLoad(30);
        add(RunDeepType.EVENING, DAY_B, 100, Instant.parse(DAY_B).plusSeconds(900));

        assertThat(service.timing("EVENING", 30, "ready").typeMedians().get("EVENING")).isEqualTo(100L);
    }

    // ── Without answers link ──────────────────────────────────────────────────

    @Test
    @DisplayName("without-link counts the measurable cycles with no answers link, only under the ready measure")
    void withoutAnswersLink() {
        stubLoad(30);
        add(RunDeepType.EVENING, DAY_A, 100, Instant.parse(DAY_A).plusSeconds(500));
        add(RunDeepType.EVENING, DAY_B, 200, null);
        add(RunDeepType.EVENING, DAY_B, 300, null);

        assertThat(service.timing("EVENING", 30, "ready").withoutAnswersLink()).isEqualTo(2);
        assertThat(service.timing("EVENING", 30, "cycle").withoutAnswersLink()).isZero();
        assertThat(service.timing("OVERNIGHT", 30, "ready").withoutAnswersLink()).isZero();
    }

    // ── Run sunsets ───────────────────────────────────────────────────────────

    @Test
    @DisplayName("each run carries its UK day's sunset, asked of the sun once per day however many runs share it")
    void runSunsetsAskedOncePerDay() {
        stubLoad(30);
        LocalDate dayA = LocalDate.parse("2026-10-10");
        LocalDate dayB = LocalDate.parse("2026-10-25");
        add(RunDeepType.EVENING, DAY_A, 100, null);
        add(RunDeepType.EVENING, "2026-10-10T14:00:00Z", 110, null);
        add(RunDeepType.EVENING, DAY_B, 120, null);

        RunTimingResponse r = service.timing("EVENING", 30, null);

        assertThat(r.runs()).extracting(RunTimingResponse.TimingRun::sunsetAt).containsExactly(
                Instant.parse("2026-10-10T16:30:00Z"), Instant.parse("2026-10-10T16:30:00Z"),
                Instant.parse("2026-10-25T16:00:00Z"));
        verify(solar, times(1)).sunsetUtc(LAT, LON, dayA);
        verify(solar, times(1)).sunsetUtc(LAT, LON, dayB);
    }

    @Test
    @DisplayName("with no runs the sun is never asked for a sunset")
    void noRunsNoSunsets() {
        stubLoad(30);

        assertThat(service.timing("EVENING", 30, null).runs()).isEmpty();
        verify(solar, never()).sunsetUtc(LAT, LON, TODAY);
    }

    // ── Ready-by ──────────────────────────────────────────────────────────────

    @Test
    @DisplayName("the types with no fixed-time card serve no ready-by facts and never touch the scheduler")
    void readyByNoneForOtherTypes() {
        stubLoad(30);
        add(RunDeepType.BRIEFING, DAY_B, 100, null);

        RunTimingResponse r = service.timing("BRIEFING", 30, null);

        assertThat(r.startsAt()).isNull();
        assertThat(r.typicalReadyAt()).isNull();
        assertThat(r.p90ReadyAt()).isNull();
        assertThat(r.worstReadyAt()).isNull();
        assertThat(r.readyBasis()).isNull();
        assertThat(r.sunriseToday()).isNull();
        assertThat(r.slackAtP90Minutes()).isNull();
        verifyNoInteractions(scheduler);
        verify(solar, never()).sunriseUtc(LAT, LON, TODAY);
    }

    @Test
    @DisplayName("a single linked run gives a typical and worst time, no 9-in-10 and so no slack, with sunrise")
    void overnightSingleRunNoP90() {
        stubLoad(30);
        SchedulerJobConfigEntity nightly = cron(ForecastCycleJobs.NIGHTLY_JOB);
        when(configs.findByJobKey(ForecastCycleJobs.NIGHTLY_JOB)).thenReturn(Optional.of(nightly));
        when(scheduler.firesBetween(eq(nightly), eq(BEFORE_DAY), eq(DAY_END))).thenReturn(List.of(NIGHT_START));
        add(RunDeepType.OVERNIGHT, DAY_B, 100, Instant.parse(DAY_B).plusSeconds(600));

        RunTimingResponse r = service.timing("OVERNIGHT", 30, null);

        assertThat(r.readyBasis()).isEqualTo("ready");
        assertThat(r.startsAt()).isEqualTo(NIGHT_START);
        assertThat(r.typicalReadyAt()).isEqualTo(Instant.parse("2026-11-02T01:10:00Z"));
        assertThat(r.p90ReadyAt()).isNull();
        assertThat(r.worstReadyAt()).isEqualTo(Instant.parse("2026-11-02T01:10:00Z"));
        assertThat(r.sunriseToday()).isEqualTo(Instant.parse("2026-11-02T07:00:00Z"));
        assertThat(r.slackAtP90Minutes()).isNull();
    }

    @Test
    @DisplayName("two linked runs give the 9-in-10 time and the minutes of slack before sunrise")
    void overnightSlack() {
        stubLoad(30);
        SchedulerJobConfigEntity nightly = cron(ForecastCycleJobs.NIGHTLY_JOB);
        when(configs.findByJobKey(ForecastCycleJobs.NIGHTLY_JOB)).thenReturn(Optional.of(nightly));
        when(scheduler.firesBetween(eq(nightly), eq(BEFORE_DAY), eq(DAY_END))).thenReturn(List.of(NIGHT_START));
        add(RunDeepType.OVERNIGHT, DAY_A, 100, Instant.parse(DAY_A).plusSeconds(600));
        add(RunDeepType.OVERNIGHT, DAY_B, 100, Instant.parse(DAY_B).plusSeconds(1200));

        RunTimingResponse r = service.timing("OVERNIGHT", 30, null);

        assertThat(r.typicalReadyAt()).isEqualTo(Instant.parse("2026-11-02T01:15:00Z"));
        assertThat(r.p90ReadyAt()).isEqualTo(Instant.parse("2026-11-02T01:20:00Z"));
        assertThat(r.worstReadyAt()).isEqualTo(Instant.parse("2026-11-02T01:20:00Z"));
        assertThat(r.slackAtP90Minutes()).isEqualTo(340L);
    }

    @Test
    @DisplayName("with no linked runs the basis is cycle and the cycle durations give the times")
    void basisFallsBackToCycle() {
        stubLoad(30);
        SchedulerJobConfigEntity evening = cron(ForecastCycleJobs.EVENING_JOB);
        when(configs.findByJobKey(ForecastCycleJobs.EVENING_JOB)).thenReturn(Optional.of(evening));
        Instant start = Instant.parse("2026-11-02T20:00:00Z");
        when(scheduler.firesBetween(eq(evening), eq(BEFORE_DAY), eq(DAY_END))).thenReturn(List.of(start));
        add(RunDeepType.EVENING, DAY_A, 300, null);
        add(RunDeepType.EVENING, DAY_B, 900, null);

        RunTimingResponse r = service.timing("EVENING", 30, null);

        assertThat(r.readyBasis()).isEqualTo("cycle");
        assertThat(r.typicalReadyAt()).isEqualTo(Instant.parse("2026-11-02T20:10:00Z"));
        assertThat(r.p90ReadyAt()).isEqualTo(Instant.parse("2026-11-02T20:15:00Z"));
        assertThat(r.worstReadyAt()).isEqualTo(Instant.parse("2026-11-02T20:15:00Z"));
        assertThat(r.sunriseToday()).isNull();
        assertThat(r.slackAtP90Minutes()).isNull();
        verify(solar, never()).sunriseUtc(LAT, LON, TODAY);
    }

    @Test
    @DisplayName("with no job config there is no start, no times, but the Overnight sunrise is still served")
    void overnightNoConfig() {
        stubLoad(30);
        when(configs.findByJobKey(ForecastCycleJobs.NIGHTLY_JOB)).thenReturn(Optional.empty());
        add(RunDeepType.OVERNIGHT, DAY_B, 100, null);

        RunTimingResponse r = service.timing("OVERNIGHT", 30, null);

        assertThat(r.readyBasis()).isEqualTo("cycle");
        assertThat(r.startsAt()).isNull();
        assertThat(r.typicalReadyAt()).isNull();
        assertThat(r.p90ReadyAt()).isNull();
        assertThat(r.worstReadyAt()).isNull();
        assertThat(r.sunriseToday()).isEqualTo(Instant.parse("2026-11-02T07:00:00Z"));
        assertThat(r.slackAtP90Minutes()).isNull();
        verifyNoInteractions(scheduler);
    }

    @Test
    @DisplayName("a start with no history at all serves the start and basis cycle but no times")
    void startWithNoHistory() {
        stubLoad(30);
        SchedulerJobConfigEntity evening = cron(ForecastCycleJobs.EVENING_JOB);
        when(configs.findByJobKey(ForecastCycleJobs.EVENING_JOB)).thenReturn(Optional.of(evening));
        Instant start = Instant.parse("2026-11-02T20:00:00Z");
        when(scheduler.firesBetween(eq(evening), eq(BEFORE_DAY), eq(DAY_END))).thenReturn(List.of(start));

        RunTimingResponse r = service.timing("EVENING", 30, null);

        assertThat(r.readyBasis()).isEqualTo("cycle");
        assertThat(r.startsAt()).isEqualTo(start);
        assertThat(r.typicalReadyAt()).isNull();
        assertThat(r.p90ReadyAt()).isNull();
        assertThat(r.worstReadyAt()).isNull();
    }

    @Test
    @DisplayName("the Afternoon type reads its solar trigger and today's sunset and has no ready-by facts")
    void afternoonFactsOnly() {
        stubLoad(30);
        when(solar.sunsetUtc(LAT, LON, TODAY)).thenReturn(LocalDateTime.parse("2026-11-02T16:05:00"));
        when(configs.findByJobKey(ForecastCycleJobs.INTRADAY_JOB)).thenReturn(Optional.of(
                SchedulerJobConfigEntity.builder().jobKey(ForecastCycleJobs.INTRADAY_JOB)
                        .displayName("intraday").scheduleType(ScheduleType.SOLAR_OFFSET)
                        .solarEvent(SolarEvent.SUNSET).solarOffsetMinutes(-90).timeZone("Europe/London").build()));

        RunTimingResponse r = service.timing("AFTERNOON", 30, null);

        assertThat(r.trigger().solarEvent()).isEqualTo("SUNSET");
        assertThat(r.trigger().offsetMinutes()).isEqualTo(-90);
        assertThat(r.todaySunset()).isEqualTo(Instant.parse("2026-11-02T16:05:00Z"));
        assertThat(r.startsAt()).isNull();
        assertThat(r.readyBasis()).isNull();
        verifyNoInteractions(scheduler);
    }
}
