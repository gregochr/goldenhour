package com.gregochr.goldenhour.service;

import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.RejectedExecutionException;
import java.util.Optional;
import java.util.Objects;
import java.util.List;
import java.time.ZoneOffset;
import java.time.ZoneId;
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
import com.gregochr.goldenhour.entity.SchedulerFireTrigger;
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
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.argThat;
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
    private static final String CRON = "0 0 2 * * MON";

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

    private final Instant started = Instant.now();

    private final AtomicReference<Instant> now = new AtomicReference<>(NOW);

    private final Clock clock = new Clock() {
        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return now.get();
        }
    };

    private DynamicSchedulerService service;

    private SchedulerJobConfigEntity config;

    @BeforeEach
    void setUp() {
        service = new DynamicSchedulerService(repository, fireLog, taskScheduler, auroraProperties,
                solarTriggers, solarCatchUp, clock);
        config = new SchedulerJobConfigEntity();
        config.setJobKey(KEY);
        config.setScheduleType(ScheduleType.CRON);
        config.setCronExpression(CRON);
        config.setStatus(SchedulerJobStatus.ACTIVE);
        when(repository.findByJobKey(KEY)).thenReturn(Optional.of(config));
    }

    /** A manual fire is queued for the real present: no earlier than this test began, and not in the future. */
    private Instant firedNow() {
        return argThat(at -> at != null && !at.isBefore(started) && !at.isAfter(Instant.now()));
    }

    private List<Runnable> manualRuns() {
        ArgumentCaptor<Runnable> captor = ArgumentCaptor.forClass(Runnable.class);
        verify(taskScheduler, atLeastOnce()).schedule(captor.capture(), firedNow());
        return captor.getAllValues();
    }

    private static CronTrigger weekly() {
        return new CronTrigger(CRON, ScheduleFires.DEFAULT_SCHEDULE_ZONE);
    }

    private Runnable timetabledFire() {
        doReturn(future).when(taskScheduler).schedule(any(Runnable.class), eq(weekly()));
        service.scheduleJob(config);
        ArgumentCaptor<Runnable> captor = ArgumentCaptor.forClass(Runnable.class);
        verify(taskScheduler).schedule(captor.capture(), eq(weekly()));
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
        verify(taskScheduler, times(1)).schedule(any(Runnable.class), firedNow());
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
        verify(taskScheduler, times(2)).schedule(any(Runnable.class), firedNow());
    }

    @Test
    @DisplayName("a manual run whose bookkeeping throws before the job starts frees the job")
    void bookkeepingFailureFreesTheJob() {
        service.registerOneAtATimeJobTarget(KEY, runs::incrementAndGet);
        doThrow(new IllegalStateException("db down")).when(repository).updateLastFireTime(KEY, NOW);
        service.triggerNow(KEY);

        assertThatThrownBy(() -> manualRuns().get(0).run()).hasMessage("db down");

        service.triggerNow(KEY);
        verify(taskScheduler, times(2)).schedule(any(Runnable.class), firedNow());
        assertThat(runs).hasValue(0);
    }

    @Test
    @DisplayName("a manual run the scheduler refuses to queue frees the job")
    void refusedQueueFreesTheJob() {
        service.registerOneAtATimeJobTarget(KEY, runs::incrementAndGet);
        when(taskScheduler.schedule(any(Runnable.class), firedNow()))
                .thenThrow(new RejectedExecutionException("shutting down"))
                .thenReturn(null);

        assertThatThrownBy(() -> service.triggerNow(KEY)).isInstanceOf(RejectedExecutionException.class);

        service.triggerNow(KEY);
        verify(taskScheduler, times(2)).schedule(any(Runnable.class), firedNow());
    }

    @Test
    @DisplayName("a timetabled fire that meets a manual run is recorded SKIPPED, and runs once it has finished")
    void timetabledFireDuringManualRunIsLogged() {
        AtomicReference<Runnable> meanwhile = new AtomicReference<>();
        Instant later = NOW.plusSeconds(90);
        service.registerOneAtATimeJobTarget(KEY, () -> {
            Runnable other = meanwhile.getAndSet(null);
            if (other != null) {
                now.set(later);
                other.run();
            }
            runs.incrementAndGet();
        });
        AtomicLong ids = new AtomicLong(6);
        when(fireLog.save(argThat(Objects::nonNull))).thenAnswer(invocation -> {
            SchedulerFireLogEntity row = invocation.getArgument(0);
            row.setId(ids.incrementAndGet());
            return row;
        });
        Runnable timetabled = timetabledFire();
        meanwhile.set(timetabled);
        service.triggerNow(KEY);

        manualRuns().get(0).run();

        ArgumentCaptor<SchedulerFireLogEntity> rows = ArgumentCaptor.forClass(SchedulerFireLogEntity.class);
        verify(fireLog, times(2)).save(rows.capture());
        assertThat(rows.getAllValues())
                .extracting(SchedulerFireLogEntity::getJobKey, SchedulerFireLogEntity::getTriggerKind,
                        SchedulerFireLogEntity::getFiredAt, SchedulerFireLogEntity::getStatus)
                .containsExactly(
                        tuple(KEY, SchedulerFireTrigger.MANUAL, NOW, SchedulerFireStatus.RUNNING),
                        tuple(KEY, SchedulerFireTrigger.SCHEDULED, later, SchedulerFireStatus.RUNNING));
        verify(fireLog).complete(8L, later, SchedulerFireStatus.SKIPPED, "Already running — skipped", null);
        assertThat(runs).hasValue(1);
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
        verify(taskScheduler).schedule(any(Runnable.class), firedNow());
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
        verify(taskScheduler).schedule(any(Runnable.class), firedNow());
    }
}
