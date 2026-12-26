package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.config.CiSpendProperties;
import com.gregochr.goldenhour.config.WarningsProperties;
import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SolarEvent;
import com.gregochr.goldenhour.repository.SchedulerFireLogRepository;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.scheduling.support.CronTrigger;
import org.springframework.scheduling.support.SimpleTriggerContext;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.withSettings;

/**
 * A scheduler service over an in-memory job table and a recording task scheduler, for tests of changes that
 * overlap or fail. Any repository or task-scheduler call can be held on a latch or made to throw.
 */
final class DynamicSchedulerWorld {

    static final Instant NOW = Instant.parse("2031-01-06T10:00:00Z");
    static final String CRON = "0 0 2 * * MON";
    static final String JOB = ForecastCycleJobs.NIGHTLY_JOB;
    static final String OTHER = ForecastCycleJobs.INTRADAY_JOB;
    private static final long WAIT_SECONDS = 10;

    /** A schedule handed to the task scheduler. */
    static final class Armed {

        private final Runnable task;
        private final Object when;
        private final AtomicBoolean cancelled = new AtomicBoolean();

        private Armed(Runnable task, Object when) {
            this.task = task;
            this.when = when;
        }

        Runnable task() {
            return task;
        }
    }

    final Map<String, SchedulerJobConfigEntity> rows = new ConcurrentHashMap<>();
    final List<Armed> armed = new CopyOnWriteArrayList<>();
    final List<String> fireLog = new CopyOnWriteArrayList<>();
    final AuroraProperties aurora = new AuroraProperties();
    final SolarCatchUpPolicy solarCatchUp = mock(SolarCatchUpPolicy.class);
    final DynamicSchedulerService service;

    private final AtomicInteger calls = new AtomicInteger();
    private volatile Thread watched;
    private volatile int holdAt;
    private volatile int failAt;
    private final Deque<String> failNames = new ArrayDeque<>();
    final CountDownLatch held = new CountDownLatch(1);
    final CountDownLatch release = new CountDownLatch(1);

    DynamicSchedulerWorld() {
        aurora.setEnabled(true);
        SchedulerJobConfigRepository repository = mock(SchedulerJobConfigRepository.class,
                withSettings().stubOnly().defaultAnswer(call -> {
                    // A read is answered first and held afterwards, so a held reader carries what it read before.
                    String name = call.getMethod().getName();
                    if ("findByJobKey".equals(name)) {
                        Optional<SchedulerJobConfigEntity> found = Optional.ofNullable(
                                rows.get((String) call.getArgument(0))).map(DynamicSchedulerWorld::copy);
                        point(name);
                        return found;
                    }
                    if ("findAllByOrderByIdAsc".equals(name)) {
                        List<SchedulerJobConfigEntity> all = rows.values().stream()
                                .sorted((a, b) -> a.getId().compareTo(b.getId()))
                                .map(DynamicSchedulerWorld::copy).toList();
                        point(name);
                        return all;
                    }
                    point(name);
                    return switch (name) {
                        case "save" -> save(call.getArgument(0));
                        case "updateScheduleType" -> update(call.getArgument(0), row -> {
                            row.setScheduleTypeRaw(call.getArgument(1));
                            row.setSolarEventRaw(call.getArgument(2));
                            row.setSolarOffsetMinutes(call.getArgument(3));
                        });
                        case "updateScheduleAndTimeZone" -> update(call.getArgument(0), row -> {
                            row.setCronExpression(call.getArgument(1));
                            row.setFixedDelayMs(call.getArgument(2));
                            row.setTimeZone(call.getArgument(3));
                        });
                        case "updateLastFireTime" -> stamp(call.getArgument(0),
                                row -> row.setLastFireTime(call.getArgument(1)));
                        case "updateLastCompletionTime" -> stamp(call.getArgument(0),
                                row -> row.setLastCompletionTime(call.getArgument(1)));
                        default -> 1;
                    };
                }));
        SchedulerFireLogRepository log = mock(SchedulerFireLogRepository.class,
                withSettings().stubOnly().defaultAnswer(call -> {
                    if ("save".equals(call.getMethod().getName())) {
                        SchedulerFireLogEntity row = call.getArgument(0);
                        row.setId(1L);
                        fireLog.add("start " + row.getJobKey() + " " + row.getTriggerKind());
                        return row;
                    }
                    if ("complete".equals(call.getMethod().getName())) {
                        fireLog.add("end " + call.getArgument(2) + " " + call.getArgument(3));
                    }
                    return 0;
                }));
        TaskScheduler scheduler = mock(TaskScheduler.class, withSettings().stubOnly().defaultAnswer(call -> {
            point(call.getMethod().getName());
            Armed entry = new Armed(call.getArgument(0), call.getArgument(1));
            armed.add(entry);
            return mock(ScheduledFuture.class, withSettings().stubOnly().defaultAnswer(on -> {
                if ("cancel".equals(on.getMethod().getName())) {
                    entry.cancelled.set(true);
                    return true;
                }
                return null;
            }));
        }));
        service = new DynamicSchedulerService(repository, log, scheduler, aurora, new WarningsProperties(),
                new CiSpendProperties(),
                new SolarTriggerFactory(new SolarService(), new SolarReferencePoint("54.776", "-1.575")),
                solarCatchUp, Clock.fixed(NOW, ZoneOffset.UTC));
        service.registerJobTarget(JOB, () -> { });
        service.registerJobTarget(OTHER, () -> { });
    }

    /** Adds a CRON job row. */
    SchedulerJobConfigEntity add(String key, SchedulerJobStatus status) {
        SchedulerJobConfigEntity row = SchedulerJobConfigEntity.builder().id(rows.size() + 1L).jobKey(key)
                .displayName(key).scheduleType(ScheduleType.CRON).cronExpression(CRON).status(status).build();
        rows.put(key, row);
        return row;
    }

    /** Holds the given thread at its {@code n}th call from now on. */
    void holdAt(Thread thread, int n) {
        watched = thread;
        holdAt = n;
        calls.set(0);
    }

    /** Fails the current thread's {@code n}th call from now on. */
    void failAt(int n) {
        watched = Thread.currentThread();
        failAt = n;
        calls.set(0);
    }

    /** Fails the current thread's next call of the first name, then its next call of the second, and so on. */
    void failOn(String... names) {
        watched = Thread.currentThread();
        failNames.addAll(List.of(names));
    }

    /** How many calls the current thread makes while {@code action} runs. */
    int count(Runnable action) {
        watched = Thread.currentThread();
        calls.set(0);
        action.run();
        return calls.get();
    }

    /** Stops holding, failing and counting. */
    void calm() {
        watched = null;
        holdAt = 0;
        failAt = 0;
        failNames.clear();
    }

    private void point(String name) {
        if (Thread.currentThread() != watched) {
            return;
        }
        if (name.equals(failNames.peek())) {
            failNames.poll();
            throw new IllegalStateException(name + " failed");
        }
        int n = calls.incrementAndGet();
        if (n == failAt) {
            throw new IllegalStateException("call " + n + " failed");
        }
        if (n == holdAt) {
            held.countDown();
            await(release);
        }
    }

    static void await(CountDownLatch latch) {
        try {
            if (!latch.await(WAIT_SECONDS, TimeUnit.SECONDS)) {
                throw new AssertionError("latch never opened");
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new AssertionError(e);
        }
    }

    /** As the real whole-entity save: the columns that are {@code updatable = false} are never written. */
    private SchedulerJobConfigEntity save(SchedulerJobConfigEntity given) {
        SchedulerJobConfigEntity stored = copy(given);
        SchedulerJobConfigEntity before = rows.get(given.getJobKey());
        stored.setScheduleTypeRaw(before.getScheduleTypeRaw());
        stored.setSolarEventRaw(before.getSolarEventRaw());
        stored.setSolarOffsetMinutes(before.getSolarOffsetMinutes());
        stored.setTimeZone(before.getTimeZone());
        stored.setLastFireTime(before.getLastFireTime());
        stored.setLastCompletionTime(before.getLastCompletionTime());
        rows.put(given.getJobKey(), stored);
        return given;
    }

    private int stamp(String key, java.util.function.Consumer<SchedulerJobConfigEntity> write) {
        SchedulerJobConfigEntity row = rows.get(key);
        return row == null ? 0 : update(row.getId(), write);
    }

    private int update(Long id, java.util.function.Consumer<SchedulerJobConfigEntity> write) {
        for (SchedulerJobConfigEntity row : rows.values()) {
            if (row.getId().equals(id)) {
                SchedulerJobConfigEntity changed = copy(row);
                write.accept(changed);
                rows.put(changed.getJobKey(), changed);
                return 1;
            }
        }
        return 0;
    }

    private static SchedulerJobConfigEntity copy(SchedulerJobConfigEntity c) {
        return new SchedulerJobConfigEntity(c.getId(), c.getJobKey(), c.getDisplayName(), c.getDescription(),
                c.getScheduleTypeRaw(), c.getSolarEventRaw(), c.getSolarOffsetMinutes(), c.getCronExpression(),
                c.getTimeZone(), c.getFixedDelayMs(), c.getInitialDelayMs(), c.getStatus(), c.getLastFireTime(),
                c.getLastCompletionTime(), c.getScheduleChangedAt(), c.getConfigSource(),
                c.getStatusBeforeConfigDisable(), c.getUpdatedAt());
    }

    /** The stored status and schedule of a job. */
    String stored(String key) {
        SchedulerJobConfigEntity row = rows.get(key);
        return row.getStatus() + " " + row.getStatusBeforeConfigDisable() + " " + describe(row.getScheduleType(),
                row.getCronExpression(), row.getTimeZone(), row.getSolarEvent(), row.getSolarOffsetMinutes());
    }

    /** The recurring schedules that are still armed, whatever job they belong to. */
    List<String> live() {
        return armed.stream()
                .filter(entry -> !entry.cancelled.get() && !(entry.when instanceof Instant))
                .map(DynamicSchedulerWorld::describe)
                .toList();
    }

    /** What an ACTIVE row should have armed; empty for any other status. */
    List<String> expected(String key) {
        SchedulerJobConfigEntity row = rows.get(key);
        if (row.getStatus() != SchedulerJobStatus.ACTIVE) {
            return List.of();
        }
        return List.of(describe(row.getScheduleType(), row.getCronExpression(), row.getTimeZone(),
                row.getSolarEvent(), row.getSolarOffsetMinutes()));
    }

    private static String describe(Armed entry) {
        if (entry.when instanceof CronTrigger cron) {
            Instant next = cron.nextExecution(new SimpleTriggerContext(Clock.fixed(Instant.parse(
                    "2031-06-01T00:00:00Z"), ZoneOffset.UTC)));
            return "CRON " + cron.getExpression() + " next " + next;
        }
        if (entry.when instanceof SolarOffsetTrigger solar) {
            return "SOLAR " + solar.event() + " " + solar.offsetMinutes();
        }
        return "DELAY " + ((Duration) entry.when).toMillis();
    }

    private static String describe(ScheduleType type, String cron, String zone, SolarEvent event, Integer offset) {
        if (type == ScheduleType.SOLAR_OFFSET) {
            return "SOLAR " + event + " " + offset;
        }
        Instant next = new CronTrigger(cron, ScheduleFires.cronZone(zone))
                .nextExecution(new SimpleTriggerContext(Clock.fixed(Instant.parse("2031-06-01T00:00:00Z"),
                        ZoneOffset.UTC)));
        return "CRON " + cron + " next " + next;
    }
}
