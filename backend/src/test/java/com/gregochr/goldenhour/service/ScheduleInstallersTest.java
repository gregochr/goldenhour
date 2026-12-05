package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SolarEvent;
import com.gregochr.goldenhour.service.ScheduleInstallers.ScheduleSpec;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.scheduling.support.CronTrigger;

import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link ScheduleInstallers}: each schedule type installs through the right {@link TaskScheduler}
 * method, every refusal carries its exact message, and {@link ScheduleSpec} builds from a row and a change.
 */
@ExtendWith(MockitoExtension.class)
class ScheduleInstallersTest {

    private static final String CRON = "0 0 12 * * *";

    @Mock
    private TaskScheduler taskScheduler;

    @Mock
    private SolarTriggerFactory solarTriggers;

    private ScheduleInstallers installers;

    @BeforeEach
    void setUp() {
        installers = new ScheduleInstallers(taskScheduler, solarTriggers);
    }

    private static ScheduleSpec spec(ScheduleType type, String cron, Long delay, SolarEvent event, Integer offset,
            String zone) {
        return new ScheduleSpec("job", type, cron, delay, event, offset, zone);
    }

    private static ScheduleSpec solar(String cron, SolarEvent event, Integer offset) {
        return spec(ScheduleType.SOLAR_OFFSET, cron, null, event, offset, null);
    }

    @Test
    @DisplayName("a cron installs through schedule with a CronTrigger in the spec's zone")
    void cronInstalls() {
        Runnable wrapped = mock(Runnable.class);

        installers.prepare(spec(ScheduleType.CRON, CRON, null, null, null, "Europe/London")).install(wrapped);

        ArgumentCaptor<CronTrigger> captor = ArgumentCaptor.forClass(CronTrigger.class);
        verify(taskScheduler).schedule(eq(wrapped), captor.capture());
        assertThat(captor.getValue()).isEqualTo(new CronTrigger(CRON, ZoneId.of("Europe/London")));
    }

    @Test
    @DisplayName("a cron with no expression, a blank one or an unparseable one is refused")
    void cronRefusals() {
        assertThatThrownBy(() -> installers.prepare(spec(ScheduleType.CRON, null, null, null, null, null)))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("CRON job has no cron expression");
        assertThatThrownBy(() -> installers.prepare(spec(ScheduleType.CRON, "  ", null, null, null, null)))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("CRON job has no cron expression");
        assertThatThrownBy(() -> installers.prepare(spec(ScheduleType.CRON, "nonsense", null, null, null, null)))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("unparseable cron expression")
                .hasCauseInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(taskScheduler);
    }

    @Test
    @DisplayName("a cron in an unknown zone is refused")
    void cronUnknownZone() {
        assertThatThrownBy(() -> installers.prepare(spec(ScheduleType.CRON, CRON, null, null, null, "Mars/Base")))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("unknown time zone 'Mars/Base'");
    }

    @Test
    @DisplayName("a fixed delay installs through scheduleWithFixedDelay")
    void fixedDelayInstalls() {
        Runnable wrapped = mock(Runnable.class);

        installers.prepare(spec(ScheduleType.FIXED_DELAY, null, 60_000L, null, null, null)).install(wrapped);

        verify(taskScheduler).scheduleWithFixedDelay(wrapped, Duration.ofMillis(60_000));
    }

    @Test
    @DisplayName("a fixed delay that is missing or not positive is refused")
    void fixedDelayRefusals() {
        assertThatThrownBy(() -> installers.prepare(spec(ScheduleType.FIXED_DELAY, null, null, null, null, null)))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("FIXED_DELAY job has no positive delay");
        assertThatThrownBy(() -> installers.prepare(spec(ScheduleType.FIXED_DELAY, null, 0L, null, null, null)))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("FIXED_DELAY job has no positive delay");
    }

    @Test
    @DisplayName("a solar job installs the factory's trigger through schedule")
    void solarInstalls() {
        SolarOffsetTrigger trigger = mock(SolarOffsetTrigger.class);
        when(solarTriggers.create("job", SolarEvent.SUNSET, 250, CRON)).thenReturn(trigger);
        Runnable wrapped = mock(Runnable.class);

        installers.prepare(solar(CRON, SolarEvent.SUNSET, 250)).install(wrapped);

        verify(solarTriggers).create("job", SolarEvent.SUNSET, 250, CRON);
        verify(taskScheduler).schedule(wrapped, trigger);
    }

    @Test
    @DisplayName("the solar offset bounds 0 and the maximum are accepted")
    void solarOffsetBoundsAccepted() {
        when(solarTriggers.create("job", SolarEvent.SUNRISE, 0, CRON)).thenReturn(mock(SolarOffsetTrigger.class));
        when(solarTriggers.create("job", SolarEvent.SUNRISE, ScheduleInstallers.MAX_SOLAR_OFFSET_MINUTES, CRON))
                .thenReturn(mock(SolarOffsetTrigger.class));

        assertThat(installers.prepare(solar(CRON, SolarEvent.SUNRISE, 0))).isNotNull();
        assertThat(installers.prepare(solar(CRON, SolarEvent.SUNRISE, ScheduleInstallers.MAX_SOLAR_OFFSET_MINUTES)))
                .isNotNull();
        verify(solarTriggers).create("job", SolarEvent.SUNRISE, 0, CRON);
        verify(solarTriggers).create("job", SolarEvent.SUNRISE, ScheduleInstallers.MAX_SOLAR_OFFSET_MINUTES, CRON);
    }

    @Test
    @DisplayName("a solar job is refused for a missing event or offset, an offset out of range, or a bad fallback")
    void solarRefusals() {
        assertThatThrownBy(() -> installers.prepare(solar(CRON, null, 250)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("SOLAR_OFFSET job needs a solar event and an offset");
        assertThatThrownBy(() -> installers.prepare(solar(CRON, SolarEvent.SUNSET, null)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("SOLAR_OFFSET job needs a solar event and an offset");
        assertThatThrownBy(() -> installers.prepare(solar(CRON, SolarEvent.SUNSET, -1)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("solar offset must be 0..720 minutes, got -1");
        assertThatThrownBy(() -> installers.prepare(solar(CRON, SolarEvent.SUNSET, 721)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("solar offset must be 0..720 minutes, got 721");
        assertThatThrownBy(() -> installers.prepare(solar(null, SolarEvent.SUNSET, 250)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("SOLAR_OFFSET job needs a stored cron expression as its fallback");
        assertThatThrownBy(() -> installers.prepare(solar(" ", SolarEvent.SUNSET, 250)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("SOLAR_OFFSET job needs a stored cron expression as its fallback");
        assertThatThrownBy(() -> installers.prepare(solar("nonsense", SolarEvent.SUNSET, 250)))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("SOLAR_OFFSET job's fallback cron expression is unparseable")
                .hasCauseInstanceOf(IllegalArgumentException.class);
        verifyNoInteractions(solarTriggers, taskScheduler);
    }

    @Test
    @DisplayName("an unrecognised (null) schedule type is refused")
    void unrecognisedType() {
        assertThatThrownBy(() -> installers.prepare(spec(null, CRON, null, null, null, null)))
                .isInstanceOf(IllegalArgumentException.class).hasMessage("unrecognised schedule type");
    }

    @Test
    @DisplayName("a spec is read from a row and replaces only the cron, delay and zone")
    void specFromRowAndWithSchedule() {
        SchedulerJobConfigEntity config = SchedulerJobConfigEntity.builder().jobKey("job").displayName("Job")
                .scheduleType(ScheduleType.SOLAR_OFFSET).cronExpression(CRON).fixedDelayMs(5L)
                .solarEvent(SolarEvent.SUNRISE).solarOffsetMinutes(90).timeZone("Europe/London")
                .updatedAt(Instant.EPOCH).build();

        ScheduleSpec read = ScheduleSpec.of(config);

        assertThat(read).isEqualTo(new ScheduleSpec("job", ScheduleType.SOLAR_OFFSET, CRON, 5L, SolarEvent.SUNRISE,
                90, "Europe/London"));
        assertThat(read.withSchedule("0 0 6 * * *", 9L, null)).isEqualTo(new ScheduleSpec("job",
                ScheduleType.SOLAR_OFFSET, "0 0 6 * * *", 9L, SolarEvent.SUNRISE, 90, null));
    }
}
