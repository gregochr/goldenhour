package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SolarEvent;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link ScheduleFires}: the next fire of each schedule type, the fires listed in a window and the
 * cron zone resolver.
 */
@ExtendWith(MockitoExtension.class)
class ScheduleFiresTest {

    private static final Instant NOW = Instant.parse("2026-11-02T09:26:00Z");
    private static final Instant END = Instant.parse("2026-11-03T00:00:00Z");

    @Mock
    private SolarTriggerFactory solarTriggers;

    @Mock
    private SolarOffsetTrigger trigger;

    private ScheduleFires fires;

    @BeforeEach
    void setUp() {
        fires = new ScheduleFires(solarTriggers, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    private static SchedulerJobConfigEntity.SchedulerJobConfigEntityBuilder job(ScheduleType type) {
        return SchedulerJobConfigEntity.builder().jobKey("job").displayName("Job").scheduleType(type)
                .updatedAt(NOW);
    }

    private static SolarOffsetTrigger.Next next(Instant at, boolean fallback) {
        return new SolarOffsetTrigger.Next(at, null, fallback, null);
    }

    private SchedulerJobConfigEntity solar() {
        return job(ScheduleType.SOLAR_OFFSET).solarEvent(SolarEvent.SUNSET).solarOffsetMinutes(250)
                .cronExpression("0 0 12 * * *").build();
    }

    @Test
    @DisplayName("a cron's next fire is read in its own zone from the clock")
    void cronNextFire() {
        SchedulerJobConfigEntity london = job(ScheduleType.CRON).cronExpression("0 30 15 * * *")
                .timeZone("Europe/London").build();

        assertThat(fires.nextFireTime(london)).isEqualTo(Instant.parse("2026-11-02T15:30:00Z"));
    }

    @Test
    @DisplayName("an unparseable cron or unknown zone has no next fire")
    void badCronNextFire() {
        assertThat(fires.nextFireTime(job(ScheduleType.CRON).cronExpression("not a cron").build())).isNull();
        assertThat(fires.nextFireTime(job(ScheduleType.CRON).cronExpression("0 0 6 * * *")
                .timeZone("Mars/Base").build())).isNull();
    }

    @Test
    @DisplayName("a cron that never fires again has no next fire")
    void exhaustedCronNextFire() {
        assertThat(fires.nextFireTime(job(ScheduleType.CRON).cronExpression("0 0 0 30 2 *").build())).isNull();
    }

    @Test
    @DisplayName("a fixed-delay job fires its delay after the last completion, or its initial delay from now")
    void fixedDelayNextFire() {
        SchedulerJobConfigEntity ran = job(ScheduleType.FIXED_DELAY).fixedDelayMs(60_000L)
                .lastCompletionTime(Instant.parse("2026-11-02T09:00:00Z")).build();
        SchedulerJobConfigEntity fresh = job(ScheduleType.FIXED_DELAY).fixedDelayMs(60_000L)
                .initialDelayMs(5_000L).build();
        SchedulerJobConfigEntity noInitial = job(ScheduleType.FIXED_DELAY).fixedDelayMs(60_000L).build();

        assertThat(fires.nextFireTime(ran)).isEqualTo(Instant.parse("2026-11-02T09:01:00Z"));
        assertThat(fires.nextFireTime(fresh)).isEqualTo(NOW.plusMillis(5_000));
        assertThat(fires.nextFireTime(noInitial)).isEqualTo(NOW.plusMillis(60_000));
    }

    @Test
    @DisplayName("a schedule missing its cron, delay or solar fields, or of no type, has no next fire")
    void incompleteNextFire() {
        assertThat(fires.nextFireTime(job(ScheduleType.CRON).build())).isNull();
        assertThat(fires.nextFireTime(job(ScheduleType.FIXED_DELAY).build())).isNull();
        assertThat(fires.nextFireTime(job(ScheduleType.SOLAR_OFFSET).solarOffsetMinutes(10).build())).isNull();
        assertThat(fires.nextFireTime(job(ScheduleType.SOLAR_OFFSET).solarEvent(SolarEvent.SUNSET).build()))
                .isNull();
        assertThat(fires.nextFireTime(job(null).build())).isNull();
    }

    @Test
    @DisplayName("a solar job's next fire is the trigger's own")
    void solarNextFire() {
        Instant at = Instant.parse("2026-11-02T12:10:00Z");
        when(solarTriggers.create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *")).thenReturn(trigger);
        when(trigger.nextAfter(NOW, null)).thenReturn(next(at, false));

        assertThat(fires.nextFireTime(solar())).isEqualTo(at);
        verify(solarTriggers).create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *");
    }

    @Test
    @DisplayName("a solar job whose trigger cannot be built has no next fire")
    void solarNextFireBroken() {
        when(solarTriggers.create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *"))
                .thenThrow(new IllegalArgumentException("bad cron"));

        assertThat(fires.nextFireTime(solar())).isNull();
        verify(solarTriggers).create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *");
    }

    @Test
    @DisplayName("a cron's fires stop at the end of the window")
    void cronFiresInWindow() {
        SchedulerJobConfigEntity twice = job(ScheduleType.CRON).cronExpression("0 0 6,18,20 * * *").build();

        assertThat(fires.fires(twice, NOW, END)).containsExactly(
                new DynamicSchedulerService.ScheduledFire(Instant.parse("2026-11-02T18:00:00Z"), false),
                new DynamicSchedulerService.ScheduledFire(Instant.parse("2026-11-02T20:00:00Z"), false));
    }

    @Test
    @DisplayName("a cron that fires every second is capped at the listing maximum")
    void cronFiresCapped() {
        SchedulerJobConfigEntity everySecond = job(ScheduleType.CRON).cronExpression("* * * * * *").build();

        assertThat(fires.fires(everySecond, NOW, END)).hasSize(DynamicSchedulerService.MAX_FIRES_LISTED);
    }

    @Test
    @DisplayName("a cron with no further fire in the window lists none")
    void cronFiresExhausted() {
        SchedulerJobConfigEntity never = job(ScheduleType.CRON).cronExpression("0 0 0 30 2 *").build();

        assertThat(fires.fires(never, NOW, END)).isEmpty();
    }

    @Test
    @DisplayName("an unparseable cron or unknown zone lists no fires rather than failing")
    void unreadableCronFires() {
        assertThat(fires.fires(job(ScheduleType.CRON).cronExpression("nonsense").build(), NOW, END)).isEmpty();
        assertThat(fires.fires(job(ScheduleType.CRON).cronExpression("0 0 6 * * *").timeZone("Mars/Base").build(),
                NOW, END)).isEmpty();
    }

    @Test
    @DisplayName("fixed-delay, incomplete and typeless schedules list no fires")
    void nonListableFires() {
        assertThat(fires.fires(job(ScheduleType.FIXED_DELAY).fixedDelayMs(60_000L).build(), NOW, END)).isEmpty();
        assertThat(fires.fires(job(ScheduleType.CRON).build(), NOW, END)).isEmpty();
        assertThat(fires.fires(job(ScheduleType.SOLAR_OFFSET).solarEvent(SolarEvent.SUNSET).build(), NOW, END))
                .isEmpty();
        assertThat(fires.fires(job(ScheduleType.SOLAR_OFFSET).solarOffsetMinutes(10).build(), NOW, END)).isEmpty();
        assertThat(fires.fires(job(null).build(), NOW, END)).isEmpty();
    }

    @Test
    @DisplayName("a solar job lists the trigger's fires with their fallback flag, stopping at the window end")
    void solarFiresInWindow() {
        Instant first = Instant.parse("2026-11-02T12:10:00Z");
        Instant second = Instant.parse("2026-11-02T13:10:00Z");
        when(solarTriggers.create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *")).thenReturn(trigger);
        when(trigger.nextAfter(NOW, null)).thenReturn(next(first, false));
        when(trigger.nextAfter(first, null)).thenReturn(next(second, true));
        when(trigger.nextAfter(second, null)).thenReturn(next(END.plusSeconds(1), false));

        assertThat(fires.fires(solar(), NOW, END)).containsExactly(
                new DynamicSchedulerService.ScheduledFire(first, false),
                new DynamicSchedulerService.ScheduledFire(second, true));
        verify(solarTriggers).create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *");
    }

    @Test
    @DisplayName("a solar trigger that does not advance ends the list")
    void solarFiresNonAdvancing() {
        when(solarTriggers.create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *")).thenReturn(trigger);
        when(trigger.nextAfter(NOW, null)).thenReturn(next(NOW, false));

        assertThat(fires.fires(solar(), NOW, END)).isEmpty();
        verify(solarTriggers).create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *");
    }

    @Test
    @DisplayName("a solar trigger that always advances is capped at the listing maximum")
    void solarFiresCapped() {
        when(solarTriggers.create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *")).thenReturn(trigger);
        when(trigger.nextAfter(any(Instant.class), eq(null)))
                .thenAnswer(inv -> next(((Instant) inv.getArgument(0)).plusSeconds(1), false));

        List<DynamicSchedulerService.ScheduledFire> listed = fires.fires(solar(), NOW, END);
        verify(solarTriggers).create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *");

        assertThat(listed).hasSize(DynamicSchedulerService.MAX_FIRES_LISTED);
    }

    @Test
    @DisplayName("a solar job whose trigger cannot be built lists no fires")
    void solarFiresBroken() {
        when(solarTriggers.create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *"))
                .thenThrow(new IllegalArgumentException("bad cron"));

        assertThat(fires.fires(solar(), NOW, END)).isEmpty();
        verify(solarTriggers).create("job", SolarEvent.SUNSET, 250, "0 0 12 * * *");
    }

    @Test
    @DisplayName("the cron zone is UTC unless the row names one, and an unknown zone is refused")
    void cronZoneResolver() {
        assertThat(ScheduleFires.cronZone((String) null)).isEqualTo(ZoneOffset.UTC);
        assertThat(ScheduleFires.cronZone(" ")).isEqualTo(ScheduleFires.DEFAULT_SCHEDULE_ZONE);
        assertThat(ScheduleFires.cronZone(" Europe/London ")).isEqualTo(ZoneId.of("Europe/London"));
        assertThat(ScheduleFires.cronZone(job(ScheduleType.CRON).timeZone("Europe/London").build()))
                .isEqualTo(ZoneId.of("Europe/London"));
        assertThatThrownBy(() -> ScheduleFires.cronZone("Mars/Base"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("unknown time zone 'Mars/Base'");
    }
}
