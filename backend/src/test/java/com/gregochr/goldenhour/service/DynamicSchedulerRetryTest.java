package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.repository.SchedulerFireLogRepository;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.scheduling.TaskScheduler;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * The scheduler's support for a cycle retry: the one-shot {@code scheduleRetry}, the {@code RETRY} trigger it
 * records, and the two read-only checks a retry's guards use.
 */
@ExtendWith(MockitoExtension.class)
class DynamicSchedulerRetryTest {

    private static final Instant NOW = Instant.parse("2026-11-30T21:00:00Z");
    private static final long LOG_ID = 9L;

    @Mock
    private SchedulerJobConfigRepository repository;

    @Mock
    private SchedulerFireLogRepository fireLog;

    @Mock
    private TaskScheduler taskScheduler;

    @Mock
    private AuroraProperties auroraProperties;

    @Mock
    private SolarTriggerFactory solarTriggers;

    @Mock
    private SolarCatchUpPolicy solarCatchUp;

    private DynamicSchedulerService service;

    @BeforeEach
    void setUp() {
        service = new DynamicSchedulerService(repository, fireLog, taskScheduler, auroraProperties,
                solarTriggers, solarCatchUp, Clock.fixed(NOW, ZoneOffset.UTC));
    }

    @Test
    @DisplayName("scheduleRetry hands the scheduler a one-shot at the pinned instant that logs a RETRY fire")
    void scheduleRetry_schedulesAOneShotLoggedAsRetry() {
        SchedulerFireLogEntity saved = new SchedulerFireLogEntity();
        saved.setId(LOG_ID);
        ArgumentCaptor<SchedulerFireLogEntity> row = ArgumentCaptor.forClass(SchedulerFireLogEntity.class);
        when(fireLog.save(row.capture())).thenReturn(saved);
        AtomicReference<SchedulerFireTrigger> seen = new AtomicReference<>();
        Instant at = Instant.parse("2026-11-30T21:16:00Z");

        service.scheduleRetry(ForecastCycleJobs.EVENING_JOB, at, () -> {
            seen.set(SchedulerFireOutcome.currentTrigger());
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "guard tripped");
        });

        ArgumentCaptor<Runnable> run = ArgumentCaptor.forClass(Runnable.class);
        ArgumentCaptor<Instant> when = ArgumentCaptor.forClass(Instant.class);
        verify(taskScheduler).schedule(run.capture(), when.capture());
        assertThat(when.getValue()).isEqualTo(at);

        run.getValue().run();

        assertThat(row.getValue().getJobKey()).isEqualTo(ForecastCycleJobs.EVENING_JOB);
        assertThat(row.getValue().getTriggerKind()).isEqualTo(SchedulerFireTrigger.RETRY);
        assertThat(seen.get()).isEqualTo(SchedulerFireTrigger.RETRY);
        verify(fireLog).complete(LOG_ID, NOW, SchedulerFireStatus.SKIPPED, "guard tripped", null);
    }

    @Test
    @DisplayName("isJobActive is true only for an ACTIVE row")
    void isJobActive_trueOnlyWhenActive() {
        when(repository.findByJobKey("a")).thenReturn(Optional.of(cron("a", "0 0 21 * * *",
                SchedulerJobStatus.ACTIVE)));
        when(repository.findByJobKey("b")).thenReturn(Optional.of(cron("b", "0 0 21 * * *",
                SchedulerJobStatus.PAUSED)));
        when(repository.findByJobKey("c")).thenReturn(Optional.empty());

        assertThat(service.isJobActive("a")).isTrue();
        assertThat(service.isJobActive("b")).isFalse();
        assertThat(service.isJobActive("c")).isFalse();
    }

    @Test
    @DisplayName("isJobActive is false when the row cannot be read")
    void isJobActive_falseOnFailure() {
        when(repository.findByJobKey("a")).thenThrow(new IllegalStateException("db down"));

        assertThat(service.isJobActive("a")).isFalse();
    }

    @Test
    @DisplayName("otherCycleJobDueWithin names another cycle whose next fire is inside the window")
    void otherCycleJobDueWithin_namesAClashingCycle() {
        when(repository.findByJobKey(ForecastCycleJobs.NIGHTLY_JOB)).thenReturn(Optional.of(
                cron(ForecastCycleJobs.NIGHTLY_JOB, "0 30 4 * * *", SchedulerJobStatus.ACTIVE)));
        when(repository.findByJobKey(ForecastCycleJobs.INTRADAY_JOB)).thenReturn(Optional.of(
                cron(ForecastCycleJobs.INTRADAY_JOB, "0 30 21 * * *", SchedulerJobStatus.ACTIVE)));

        assertThat(service.otherCycleJobDueWithin(ForecastCycleJobs.EVENING_JOB, Duration.ofMinutes(60)))
                .contains(ForecastCycleJobs.INTRADAY_JOB);
    }

    @Test
    @DisplayName("otherCycleJobDueWithin is empty when the others are paused, missing or beyond the window")
    void otherCycleJobDueWithin_emptyWhenNoneClash() {
        when(repository.findByJobKey(ForecastCycleJobs.NIGHTLY_JOB)).thenReturn(Optional.empty());
        when(repository.findByJobKey(ForecastCycleJobs.INTRADAY_JOB)).thenReturn(Optional.of(
                cron(ForecastCycleJobs.INTRADAY_JOB, "0 30 21 * * *", SchedulerJobStatus.PAUSED)));

        assertThat(service.otherCycleJobDueWithin(ForecastCycleJobs.EVENING_JOB, Duration.ofMinutes(60))).isEmpty();
    }

    @Test
    @DisplayName("otherCycleJobDueWithin leaves out the named job even when it is due, and respects the window")
    void otherCycleJobDueWithin_skipsSelfAndHonoursTheWindow() {
        when(repository.findByJobKey(ForecastCycleJobs.NIGHTLY_JOB)).thenReturn(Optional.of(
                cron(ForecastCycleJobs.NIGHTLY_JOB, "0 30 4 * * *", SchedulerJobStatus.ACTIVE)));
        when(repository.findByJobKey(ForecastCycleJobs.EVENING_JOB)).thenReturn(Optional.of(
                cron(ForecastCycleJobs.EVENING_JOB, "0 30 21 * * *", SchedulerJobStatus.ACTIVE)));

        assertThat(service.otherCycleJobDueWithin(ForecastCycleJobs.INTRADAY_JOB, Duration.ofMinutes(20))).isEmpty();
        assertThat(service.otherCycleJobDueWithin(ForecastCycleJobs.INTRADAY_JOB, Duration.ofMinutes(45)))
                .contains(ForecastCycleJobs.EVENING_JOB);
    }

    @Test
    @DisplayName("otherCycleJobDueWithin is not fooled by the asking job being the only one due")
    void otherCycleJobDueWithin_askingJobDueDoesNotCount() {
        when(repository.findByJobKey(ForecastCycleJobs.NIGHTLY_JOB)).thenReturn(Optional.empty());
        when(repository.findByJobKey(ForecastCycleJobs.INTRADAY_JOB)).thenReturn(Optional.empty());

        assertThat(service.otherCycleJobDueWithin(ForecastCycleJobs.EVENING_JOB, Duration.ofHours(48))).isEmpty();
    }

    private static SchedulerJobConfigEntity cron(String key, String cron, SchedulerJobStatus status) {
        return SchedulerJobConfigEntity.builder()
                .id(1L)
                .jobKey(key)
                .displayName(key)
                .scheduleType(ScheduleType.CRON)
                .cronExpression(cron)
                .status(status)
                .build();
    }
}
