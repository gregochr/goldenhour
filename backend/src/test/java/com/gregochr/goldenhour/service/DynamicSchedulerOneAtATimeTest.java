package com.gregochr.goldenhour.service;

import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.RejectedExecutionException;
import java.util.Optional;
import java.util.List;
import java.time.ZoneOffset;
import java.time.Instant;
import java.time.Clock;

import org.springframework.scheduling.support.CronTrigger;
import org.springframework.scheduling.TaskScheduler;
import org.slf4j.LoggerFactory;
import org.mockito.junit.jupiter.MockitoExtension;
import org.mockito.Mock;
import org.mockito.ArgumentCaptor;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.BeforeEach;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import com.gregochr.goldenhour.repository.SchedulerFireLogRepository;
import com.gregochr.goldenhour.exception.RunInProgressException;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.config.AuroraProperties;
import ch.qos.logback.core.read.ListAppender;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.Level;

import static org.mockito.Mockito.when;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.doReturn;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.ArgumentMatchers.any;
import static org.assertj.core.api.Assertions.tuple;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.assertThat;

/**
 * A job registered to run one at a time: {@code triggerNow} refuses a second manual run, and a timetabled fire that
 * meets one in flight is recorded as skipped rather than lost.
 */
@ExtendWith(MockitoExtension.class)
class DynamicSchedulerOneAtATimeTest {

    private static final Instant NOW = Instant.parse("2026-12-25T10:00:00Z");
    private static final String KEY = "sky_rating_eval";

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

    @Mock
    private ScheduledFuture<?> future;

    private final AtomicInteger runs = new AtomicInteger();

    private DynamicSchedulerService service;

    private SchedulerJobConfigEntity config;

    @BeforeEach
    void setUp() {
        service = new DynamicSchedulerService(repository, fireLog, taskScheduler, auroraProperties,
                solarTriggers, solarCatchUp, Clock.fixed(NOW, ZoneOffset.UTC));
        config = new SchedulerJobConfigEntity();
        config.setJobKey(KEY);
        config.setScheduleType(ScheduleType.CRON);
        config.setCronExpression("0 0 2 * * MON");
        config.setStatus(SchedulerJobStatus.ACTIVE);
        when(repository.findByJobKey(KEY)).thenReturn(Optional.of(config));
    }

    private List<Runnable> manualRuns() {
        ArgumentCaptor<Runnable> captor = ArgumentCaptor.forClass(Runnable.class);
        verify(taskScheduler, atLeastOnce()).schedule(captor.capture(), any(Instant.class));
        return captor.getAllValues();
    }

    private Runnable timetabledFire() {
        doReturn(future).when(taskScheduler).schedule(any(Runnable.class), any(CronTrigger.class));
        service.scheduleJob(config);
        ArgumentCaptor<Runnable> captor = ArgumentCaptor.forClass(Runnable.class);
        verify(taskScheduler).schedule(captor.capture(), any(CronTrigger.class));
        return captor.getValue();
    }

    @Test
    @DisplayName("a second Run now is refused while the first has not finished, and allowed once it has")
    void secondManualRunIsRefused() {
        service.registerOneAtATimeJobTarget(KEY, runs::incrementAndGet);

        service.triggerNow(KEY);

        assertThatThrownBy(() -> service.triggerNow(KEY))
                .isInstanceOf(RunInProgressException.class)
                .hasMessage("This job is already running. Wait for it to finish.");
        verify(taskScheduler, times(1)).schedule(any(Runnable.class), any(Instant.class));
        manualRuns().get(0).run();
        assertThat(runs).hasValue(1);

        service.triggerNow(KEY);
        manualRuns().get(1).run();
        assertThat(runs).hasValue(2);
    }

    @Test
    @DisplayName("a manual run that throws, even an Error, frees the job")
    void failedRunFreesTheJob() {
        service.registerOneAtATimeJobTarget(KEY, () -> {
            throw new AssertionError("boom");
        });
        service.triggerNow(KEY);

        assertThatThrownBy(() -> manualRuns().get(0).run()).isInstanceOf(AssertionError.class);

        service.triggerNow(KEY);
        verify(taskScheduler, times(2)).schedule(any(Runnable.class), any(Instant.class));
    }

    @Test
    @DisplayName("a manual run whose bookkeeping throws before the job starts frees the job")
    void bookkeepingFailureFreesTheJob() {
        service.registerOneAtATimeJobTarget(KEY, runs::incrementAndGet);
        doThrow(new IllegalStateException("db down")).when(repository).updateLastFireTime(KEY, NOW);
        service.triggerNow(KEY);

        assertThatThrownBy(() -> manualRuns().get(0).run()).hasMessage("db down");

        service.triggerNow(KEY);
        verify(taskScheduler, times(2)).schedule(any(Runnable.class), any(Instant.class));
        assertThat(runs).hasValue(0);
    }

    @Test
    @DisplayName("a manual run the scheduler refuses to queue frees the job")
    void refusedQueueFreesTheJob() {
        service.registerOneAtATimeJobTarget(KEY, runs::incrementAndGet);
        when(taskScheduler.schedule(any(Runnable.class), any(Instant.class)))
                .thenThrow(new RejectedExecutionException("shutting down"))
                .thenReturn(null);

        assertThatThrownBy(() -> service.triggerNow(KEY)).isInstanceOf(RejectedExecutionException.class);

        service.triggerNow(KEY);
        verify(taskScheduler, times(2)).schedule(any(Runnable.class), any(Instant.class));
    }

    @Test
    @DisplayName("a timetabled fire that meets a manual run is recorded SKIPPED, and runs once it has finished")
    void timetabledFireDuringManualRunIsLogged() {
        service.registerOneAtATimeJobTarget(KEY, runs::incrementAndGet);
        SchedulerFireLogEntity saved = new SchedulerFireLogEntity();
        saved.setId(7L);
        when(fireLog.save(any(SchedulerFireLogEntity.class))).thenReturn(saved);
        Runnable timetabled = timetabledFire();
        service.triggerNow(KEY);

        timetabled.run();

        assertThat(runs).hasValue(0);
        verify(fireLog).complete(7L, NOW, SchedulerFireStatus.SKIPPED, "Already running — skipped", null);
        manualRuns().get(0).run();
        timetabled.run();
        assertThat(runs).hasValue(2);
    }

    @Test
    @DisplayName("a timetabled run that throws frees the job")
    void failedTimetabledFireFreesTheJob() {
        service.registerOneAtATimeJobTarget(KEY, () -> {
            throw new IllegalStateException("boom");
        });
        Runnable timetabled = timetabledFire();

        assertThatThrownBy(timetabled::run).hasMessage("boom");

        service.triggerNow(KEY);
        verify(taskScheduler).schedule(any(Runnable.class), any(Instant.class));
    }

    @Test
    @DisplayName("a skipped timetabled fire is logged as a warning naming the job")
    void skippedTimetabledFireIsWarned() {
        Logger logger = (Logger) LoggerFactory.getLogger(OneAtATimeTarget.class);
        ListAppender<ILoggingEvent> appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
        try {
            service.registerOneAtATimeJobTarget(KEY, runs::incrementAndGet);
            Runnable timetabled = timetabledFire();
            service.triggerNow(KEY);

            timetabled.run();

            assertThat(appender.list)
                    .extracting(ILoggingEvent::getLevel, ILoggingEvent::getFormattedMessage)
                    .containsExactly(tuple(Level.WARN,
                            "Timetabled fire of job 'sky_rating_eval' skipped: a run is already going"));
        } finally {
            logger.detachAppender(appender);
        }
    }

    @Test
    @DisplayName("Run now is refused while the timetabled fire is running")
    void manualRunDuringTimetabledFireIsRefused() {
        AtomicInteger refusals = new AtomicInteger();
        service.registerOneAtATimeJobTarget(KEY, () -> {
            assertThatThrownBy(() -> service.triggerNow(KEY)).isInstanceOf(RunInProgressException.class);
            refusals.incrementAndGet();
        });

        timetabledFire().run();

        assertThat(refusals).hasValue(1);
        service.triggerNow(KEY);
        verify(taskScheduler).schedule(any(Runnable.class), any(Instant.class));
    }
}
