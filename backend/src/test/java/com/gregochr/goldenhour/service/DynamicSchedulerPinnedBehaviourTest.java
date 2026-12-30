package com.gregochr.goldenhour.service;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.config.CiSpendProperties;
import com.gregochr.goldenhour.config.WarningsProperties;
import com.gregochr.goldenhour.entity.ScheduleType;
import com.gregochr.goldenhour.entity.SchedulerFireLogEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.entity.SchedulerJobConfigEntity;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SolarEvent;
import com.gregochr.goldenhour.exception.JobDisabledByConfigException;
import com.gregochr.goldenhour.repository.SchedulerFireLogRepository;
import com.gregochr.goldenhour.repository.SchedulerJobConfigRepository;
import org.assertj.core.groups.Tuple;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.MethodSource;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.scheduling.support.CronTrigger;
import org.springframework.scheduling.support.SimpleTriggerContext;
import org.springframework.test.util.ReflectionTestUtils;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.NoSuchElementException;
import java.util.Optional;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.locks.ReentrantLock;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.tuple;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Pins, call by call, what {@code DynamicSchedulerService} does around a fire, a start-up, a config gate and a
 * schedule change. Every repository, scheduler and future call is written to one journal, so a test states the
 * whole order and the exact arguments.
 */
class DynamicSchedulerPinnedBehaviourTest {

    private static final Instant NOW = Instant.parse("2031-01-06T10:00:00Z");
    private static final String KEY = "tide_refresh";
    private static final String NIGHTLY = ForecastCycleJobs.NIGHTLY_JOB;
    private static final String CRON = "0 0 2 * * MON";

    private final List<String> journal = new CopyOnWriteArrayList<>();
    private final Map<String, SchedulerJobConfigEntity> rows = new HashMap<>();
    private final List<Runnable> scheduled = new ArrayList<>();
    private final Map<String, RuntimeException> failures = new HashMap<>();
    private final Map<String, Integer> updateCounts = new HashMap<>();
    private final List<Object> triggers = new ArrayList<>();
    private int futures;
    private Instant typeChangedAt;
    private Instant zoneChangedAt;

    private final AuroraProperties aurora = new AuroraProperties();
    private final WarningsProperties warnings = new WarningsProperties();
    private final CiSpendProperties ciSpend = new CiSpendProperties();

    private SchedulerJobConfigRepository repository;
    private SchedulerFireLogRepository fireLog;
    private TaskScheduler taskScheduler;
    private SolarCatchUpPolicy solarCatchUp;
    private DynamicSchedulerService service;
    private Logger logger;
    private ListAppender<ILoggingEvent> appender;

    @BeforeEach
    void setUp() {
        repository = mock(SchedulerJobConfigRepository.class, call -> {
            String name = call.getMethod().getName();
            record("repo." + name, call.getArguments());
            return switch (name) {
                case "findByJobKey" -> Optional.ofNullable(rows.get((String) call.getArgument(0)));
                case "findAllByOrderByIdAsc" -> rows.values().stream()
                        .sorted((a, b) -> a.getId().compareTo(b.getId())).toList();
                case "updateScheduleType" -> {
                    typeChangedAt = call.getArgument(4);
                    yield updateCounts.getOrDefault(name, 1);
                }
                case "updateScheduleAndTimeZone" -> {
                    zoneChangedAt = call.getArgument(4);
                    yield updateCounts.getOrDefault(name, 1);
                }
                default -> null;
            };
        });
        fireLog = mock(SchedulerFireLogRepository.class, call -> {
            String name = call.getMethod().getName();
            record("log." + name, call.getArguments());
            if ("save".equals(name)) {
                SchedulerFireLogEntity row = call.getArgument(0);
                row.setId(7L);
                return row;
            }
            return "markOrphans".equals(name) ? 0 : null;
        });
        taskScheduler = mock(TaskScheduler.class, call -> {
            record("scheduler." + call.getMethod().getName(), new Object[0]);
            scheduled.add(call.getArgument(0));
            triggers.add(call.getArgument(1));
            return future(++futures);
        });
        aurora.setEnabled(true);
        solarCatchUp = mock(SolarCatchUpPolicy.class);
        service = serviceOn(taskScheduler, Clock.fixed(NOW, ZoneOffset.UTC));
        logger = (Logger) LoggerFactory.getLogger(DynamicSchedulerService.class);
        logger.setLevel(Level.DEBUG);
        appender = new ListAppender<>();
        appender.start();
        logger.addAppender(appender);
    }

    @AfterEach
    void tearDown() {
        logger.detachAppender(appender);
        logger.setLevel(null);
    }

    // ---------------------------------------------------------------------------------------
    // A fire: order of the fire log, the job, its report and the last-run fields
    // ---------------------------------------------------------------------------------------

    static Stream<Arguments> fires() {
        return Stream.of(
                Arguments.of("success", (Runnable) () -> { }, "SUCCEEDED, null, null"),
                Arguments.of("partial report", (Runnable) () -> SchedulerFireOutcome.report(
                        SchedulerFireStatus.PARTIAL, "2 of 3"), "PARTIAL, 2 of 3, null"),
                Arguments.of("skip report", (Runnable) () -> SchedulerFireOutcome.report(
                        SchedulerFireStatus.SKIPPED, "off"), "SKIPPED, off, null"),
                Arguments.of("link", (Runnable) () -> SchedulerFireOutcome.linkPipelineRun(4L),
                        "SUCCEEDED, null, 4"),
                Arguments.of("interrupted", (Runnable) () -> Thread.currentThread().interrupt(),
                        "SUCCEEDED, null, null"));
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("fires")
    @DisplayName("a fire writes start, last fire, the job, last completion, then the outcome")
    void fire_order(String name, Runnable body, String outcome) {
        Runnable fire = scheduled(() -> {
            journal.add("job");
            body.run();
        });

        fire.run();
        boolean interrupted = Thread.interrupted();

        assertThat(interrupted).isEqualTo("interrupted".equals(name));
        assertThat(journal).containsExactly(
                "log.save(" + KEY + " RUNNING SCHEDULED " + NOW + ")",
                "repo.updateLastFireTime(" + KEY + ", " + NOW + ")",
                "job",
                "repo.updateLastCompletionTime(" + KEY + ", " + NOW + ")",
                "log.complete(7, " + NOW + ", " + outcome + ")");
    }

    @Test
    @DisplayName("a fire on an already interrupted thread runs, is recorded and stays interrupted")
    void fire_onInterruptedThread() {
        Runnable fire = scheduled(() -> journal.add("job"));
        Thread.currentThread().interrupt();

        fire.run();

        assertThat(Thread.interrupted()).isTrue();
        assertThat(journal).contains("job").last()
                .isEqualTo("log.complete(7, " + NOW + ", SUCCEEDED, null, null)");
    }

    @Test
    @DisplayName("the fire-log row and the last-fire field share the fire's own time; later times are read later")
    void fire_times() {
        DynamicSchedulerService ticking = serviceOn(taskScheduler, new TickingClock());
        ticking.registerJobTarget(KEY, () -> { });
        ticking.scheduleJob(row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        journal.clear();

        scheduled.getFirst().run();

        assertThat(journal).containsExactly(
                "log.save(" + KEY + " RUNNING SCHEDULED " + NOW + ")",
                "repo.updateLastFireTime(" + KEY + ", " + NOW + ")",
                "repo.updateLastCompletionTime(" + KEY + ", " + NOW.plusSeconds(1) + ")",
                "log.complete(7, " + NOW.plusSeconds(2) + ", SUCCEEDED, null, null)");
    }

    @Test
    @DisplayName("completing a fire that has no log row reads no clock")
    void fire_noLogRow_readsNoExtraClock() {
        TickingClock clock = new TickingClock();
        DynamicSchedulerService ticking = serviceOn(taskScheduler, clock);
        ticking.registerJobTarget(KEY, () -> { });
        ticking.scheduleJob(row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        failures.put("log.save", new IllegalStateException("db"));
        int before = clock.reads;

        scheduled.getFirst().run();

        assertThat(clock.reads - before).isEqualTo(2);
    }

    static Stream<Throwable> thrown() {
        return Stream.of(new IllegalStateException("upstream"), new AssertionError("broken"));
    }

    @ParameterizedTest
    @MethodSource("thrown")
    @DisplayName("an exception or an Error is recorded FAILED after the last-run field and rethrown")
    void fire_thrown(Throwable boom) {
        Runnable fire = scheduled(() -> {
            SchedulerFireOutcome.report(SchedulerFireStatus.PARTIAL, "half");
            sneak(boom);
        });

        assertThatThrownBy(fire::run).isSameAs(boom);

        assertThat(journal).containsExactly(
                "log.save(" + KEY + " RUNNING SCHEDULED " + NOW + ")",
                "repo.updateLastFireTime(" + KEY + ", " + NOW + ")",
                "repo.updateLastCompletionTime(" + KEY + ", " + NOW + ")",
                "log.complete(7, " + NOW + ", FAILED, " + boom.getClass().getSimpleName() + ": "
                        + boom.getMessage() + ", null)");
    }

    @Test
    @DisplayName("a failed last-fire write skips the job but still completes the row FAILED")
    void fire_lastFireWriteFails() {
        Runnable fire = scheduled(() -> journal.add("job"));
        failures.put("repo.updateLastFireTime", new IllegalStateException("db"));

        assertThatThrownBy(fire::run).hasMessage("db");

        assertThat(journal).doesNotContain("job").last()
                .isEqualTo("log.complete(7, " + NOW + ", FAILED, IllegalStateException: db, null)");
    }

    @Test
    @DisplayName("a failed last-completion write still completes the row, then throws")
    void fire_lastCompletionWriteFails() {
        Runnable fire = scheduled(() -> { });
        failures.put("repo.updateLastCompletionTime", new IllegalStateException("db"));

        assertThatThrownBy(fire::run).hasMessage("db");

        assertThat(journal).last().isEqualTo("log.complete(7, " + NOW + ", SUCCEEDED, null, null)");
    }

    @Test
    @DisplayName("a fire log that cannot be started: WARN, the job runs, nothing is completed")
    void fire_logCannotStart() {
        Runnable fire = scheduled(() -> journal.add("job"));
        failures.put("log.save", new IllegalStateException("db\ndown"));

        fire.run();

        assertThat(journal).contains("job").noneMatch(line -> line.startsWith("log.complete"));
        assertThat(logged()).containsExactly(tuple(Level.WARN, "Could not record the start of a fire of job '" + KEY
                + "'; the job runs unlogged: java.lang.IllegalStateException: db_down"));
    }

    @Test
    @DisplayName("a fire log that cannot be completed: WARN and nothing is thrown")
    void fire_logCannotComplete() {
        Runnable fire = scheduled(() -> { });
        failures.put("log.complete", new IllegalStateException("db down"));

        fire.run();

        assertThat(logged()).containsExactly(tuple(Level.WARN, "Could not record the end of a fire of job '" + KEY
                + "': java.lang.IllegalStateException: db down"));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "log.save | Could not record the start of a fire of job 'tide_refresh'; the job runs unlogged: ",
            "log.complete | Could not record the end of a fire of job 'tide_refresh': ",
            "log.markOrphans | Could not sweep orphaned scheduler fires; startup continues: ",
    })
    @DisplayName("a line break in the job key or in an error never reaches a WARN line")
    void warnLines_stripLineBreaks(String failing, String start) {
        String key = "tide\nrefresh";
        service.registerJobTarget(key, () -> { });
        service.scheduleJob(row(1, key, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        appender.list.clear();
        failures.put(failing, new IllegalStateException("db\ndown"));

        if ("log.markOrphans".equals(failing)) {
            service.sweepOrphanedFires();
        } else {
            scheduled.getFirst().run();
        }

        assertThat(logged()).containsExactly(tuple(Level.WARN, start + " java.lang.IllegalStateException: db_down"));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "ACTIVE | Disabled job 'tide_refresh' — config gate aurora.enabled is not satisfied (a switch is off "
                    + "or a required key such as an API key is missing)",
            "DISABLED_BY_CONFIG | Re-enabled job 'tide_refresh' as ACTIVE — aurora.enabled=true",
    })
    @DisplayName("a line break in the job key never reaches the config-gate lines")
    void gateLines_stripLineBreaks(SchedulerJobStatus status, String line) {
        switchGate("aurora.enabled", status == SchedulerJobStatus.DISABLED_BY_CONFIG);
        SchedulerJobConfigEntity config = row(1, "tide\nrefresh", ScheduleType.CRON, status);
        config.setConfigSource("aurora.enabled");
        rows.put(config.getJobKey(), config);

        service.initSchedules();

        assertThat(logged()).contains(tuple(Level.INFO, line));
    }

    @ParameterizedTest
    @CsvSource({"199, 199", "200, 200", "201, 200"})
    @DisplayName("a summary is cut at exactly 200 characters")
    void summary_boundary(int length, int stored) {
        Runnable fire = scheduled(() -> SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED,
                "x".repeat(length)));

        fire.run();

        assertThat(journal).last()
                .isEqualTo("log.complete(7, " + NOW + ", SUCCEEDED, " + "x".repeat(stored) + ", null)");
    }

    @Test
    @DisplayName("a pause, an edit and a switch arriving while a job fires are not undone by the fire")
    void changesDuringAFire() {
        rows.put(NIGHTLY, row(1, NIGHTLY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        service.registerJobTarget(NIGHTLY, () -> {
            service.updateSchedule(NIGHTLY, "0 0 3 * * *", null);
            service.switchScheduleType(NIGHTLY, ScheduleType.CRON, null, null);
            service.pause(NIGHTLY);
            service.resume(NIGHTLY);
        });
        service.scheduleJob(rows.get(NIGHTLY));
        journal.clear();

        scheduled.getFirst().run();

        assertThat(journal.getLast()).isEqualTo("log.complete(7, " + NOW + ", SUCCEEDED, null, null)");
        assertThat(journal).filteredOn(line -> line.startsWith("repo.save")).hasSize(3);
        assertThat(rows.get(NIGHTLY).getCronExpression()).isEqualTo("0 0 3 * * *");
        assertThat(rows.get(NIGHTLY).getStatus()).isEqualTo(SchedulerJobStatus.ACTIVE);
    }

    // ---------------------------------------------------------------------------------------
    // Start-up
    // ---------------------------------------------------------------------------------------

    @Test
    @DisplayName("the orphan sweep runs before any job is read or scheduled")
    void startUp_sweepFirst() {
        rows.put(KEY, row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        service.registerJobTarget(KEY, () -> { });

        service.initSchedules();

        assertThat(journal).containsExactly("log.markOrphans(" + NOW + ", Interrupted by a restart)",
                "repo.findAllByOrderByIdAsc()", "repo.findByJobKey(" + KEY + ")", "scheduler.schedule()");
    }

    @Test
    @DisplayName("a failed sweep is a WARN and the start-up goes on")
    void startUp_sweepFails() {
        failures.put("log.markOrphans", new IllegalStateException("db down"));

        service.initSchedules();

        assertThat(logged()).containsExactly(
                tuple(Level.WARN, "Could not sweep orphaned scheduler fires; startup continues: "
                        + "java.lang.IllegalStateException: db down"),
                tuple(Level.INFO, "Dynamic scheduler initialised — 0 job(s) configured, 0 failed to schedule"));
    }

    static Stream<Arguments> gates() {
        List<Arguments> cases = new ArrayList<>();
        String[] sources = {"aurora.enabled", "photocast.warnings.enabled", "photocast.ci-spend.enabled"};
        for (String source : sources) {
            cases.add(Arguments.of(source, false, SchedulerJobStatus.ACTIVE, null,
                    SchedulerJobStatus.DISABLED_BY_CONFIG));
            cases.add(Arguments.of(source, false, SchedulerJobStatus.PAUSED, null,
                    SchedulerJobStatus.DISABLED_BY_CONFIG));
            cases.add(Arguments.of(source, false, SchedulerJobStatus.DISABLED_BY_CONFIG, null,
                    SchedulerJobStatus.DISABLED_BY_CONFIG));
            cases.add(Arguments.of(source, true, SchedulerJobStatus.ACTIVE, null, SchedulerJobStatus.ACTIVE));
            cases.add(Arguments.of(source, true, SchedulerJobStatus.PAUSED, null, SchedulerJobStatus.PAUSED));
            cases.add(Arguments.of(source, true, SchedulerJobStatus.DISABLED_BY_CONFIG, null,
                    SchedulerJobStatus.ACTIVE));
            cases.add(Arguments.of(source, true, SchedulerJobStatus.DISABLED_BY_CONFIG, SchedulerJobStatus.PAUSED,
                    SchedulerJobStatus.PAUSED));
        }
        return cases.stream();
    }

    @ParameterizedTest
    @MethodSource("gates")
    @DisplayName("each config source, on and off, from each stored status")
    void startUp_gates(String source, boolean on, SchedulerJobStatus status, SchedulerJobStatus before,
            SchedulerJobStatus expected) {
        switchGate(source, on);
        SchedulerJobConfigEntity config = row(1, KEY, ScheduleType.CRON, status);
        config.setConfigSource(source);
        config.setStatusBeforeConfigDisable(before);
        config.setUpdatedAt(Instant.EPOCH);
        rows.put(KEY, config);
        service.registerJobTarget(KEY, () -> { });
        Instant earliest = Instant.now();

        service.initSchedules();

        boolean changed = expected != status;
        boolean disabled = changed && expected == SchedulerJobStatus.DISABLED_BY_CONFIG;
        assertThat(config.getStatus()).isEqualTo(expected);
        assertThat(config.getStatusBeforeConfigDisable()).isEqualTo(disabled ? status : null);
        assertThat(journal).filteredOn(line -> line.startsWith("repo.save")).hasSize(changed ? 1 : 0);
        assertThat(journal.contains("scheduler.schedule()")).isEqualTo(expected == SchedulerJobStatus.ACTIVE);
        if (changed) {
            assertThat(config.getUpdatedAt()).isBetween(earliest, Instant.now());
        }
        if (disabled) {
            assertThat(logged()).contains(tuple(Level.INFO, "Disabled job '" + KEY + "' — config gate " + source
                    + " is not satisfied (a switch is off or a required key such as an API key is missing)"));
        } else if (changed) {
            assertThat(logged()).contains(tuple(Level.INFO,
                    "Re-enabled job '" + KEY + "' as " + expected + " — " + source + "=true"));
        }
    }

    @Test
    @DisplayName("a catch-up that fails is logged and does not count the row as failed to schedule")
    void startUp_catchUpFails() {
        SchedulerJobConfigEntity solar = row(1, NIGHTLY, ScheduleType.SOLAR_OFFSET, SchedulerJobStatus.ACTIVE);
        solar.setSolarEvent(SolarEvent.SUNRISE);
        solar.setSolarOffsetMinutes(255);
        rows.put(NIGHTLY, solar);
        service.registerJobTarget(NIGHTLY, () -> { });
        when(solarCatchUp.reasonToRun(solar)).thenThrow(new IllegalStateException("db"));
        appender.list.clear();

        service.initSchedules();

        assertThat(logged()).contains(
                tuple(Level.ERROR, "Catch-up check for solar job '" + NIGHTLY
                        + "' failed; its normal schedule is unaffected"),
                tuple(Level.INFO, "Dynamic scheduler initialised — 1 job(s) configured, 0 failed to schedule"));
    }

    @Test
    @DisplayName("a failed gate save leaves no gate log line and no schedule, and is counted as failed")
    void startUp_gateSaveFails() {
        switchGate("aurora.enabled", false);
        SchedulerJobConfigEntity config = row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE);
        config.setConfigSource("aurora.enabled");
        rows.put(KEY, config);
        failures.put("repo.save", new IllegalStateException("db"));
        service.registerJobTarget(KEY, () -> { });

        service.initSchedules();

        assertThat(logged()).containsExactly(
                tuple(Level.DEBUG, "Registered job target for key: " + KEY),
                tuple(Level.ERROR, "Could not schedule job '" + KEY
                        + "' — it stays unscheduled; other jobs are unaffected"),
                tuple(Level.INFO, "Dynamic scheduler initialised — 1 job(s) configured, 1 failed to schedule"));
    }

    // ---------------------------------------------------------------------------------------
    // Refusals for a job that is off
    // ---------------------------------------------------------------------------------------

    @ParameterizedTest
    @CsvSource({"pause", "resume", "trigger"})
    @DisplayName("an action on a job that is off throws, writing and scheduling nothing")
    void off_isRefused(String action) {
        SchedulerJobConfigEntity config = row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.DISABLED_BY_CONFIG);
        config.setConfigSource("aurora.enabled");
        rows.put(KEY, config);

        assertThatThrownBy(() -> act(action))
                .isExactlyInstanceOf(JobDisabledByConfigException.class)
                .hasMessage("Job '" + KEY + "' is disabled by config (aurora.enabled)");

        assertThat(journal).containsExactly("repo.findByJobKey(" + KEY + ")");
    }

    @Test
    @DisplayName("pause saves the row before it cancels the live schedule, so a failed save changes nothing")
    void pause_savesThenCancels() {
        rows.put(KEY, row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        service.registerJobTarget(KEY, () -> { });
        service.scheduleJob(rows.get(KEY));
        journal.clear();

        service.pause(KEY);

        assertThat(journal).containsExactly("repo.findByJobKey(" + KEY + ")", "repo.save(" + KEY + " PAUSED)",
                "future1.cancel(false)", "repo.updateScheduleChangedAt(" + KEY + ", " + NOW + ")");
    }

    @Test
    @DisplayName("a refused pause of a job switched off by config leaves its live schedule alone")
    void pause_offKeepsSchedule() {
        rows.put(KEY, row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        service.registerJobTarget(KEY, () -> { });
        service.scheduleJob(rows.get(KEY));
        rows.get(KEY).setStatus(SchedulerJobStatus.DISABLED_BY_CONFIG);
        journal.clear();

        assertThatThrownBy(() -> service.pause(KEY)).isExactlyInstanceOf(JobDisabledByConfigException.class);

        assertThat(journal).containsExactly("repo.findByJobKey(" + KEY + ")");
    }

    @ParameterizedTest
    @CsvSource({"update", "switch"})
    @DisplayName("an edit and a type switch stamp the time they were made")
    void changes_stampUpdatedAt(String action) {
        SchedulerJobConfigEntity config = row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.PAUSED);
        config.setUpdatedAt(Instant.EPOCH);
        rows.put(KEY, config);
        Instant earliest = Instant.now();

        act(action);

        Instant stamped = "update".equals(action) ? config.getUpdatedAt() : typeChangedAt;
        assertThat(stamped).isBetween(earliest, Instant.now());
    }

    @ParameterizedTest
    @CsvSource({"pause", "resume", "trigger", "update", "switch"})
    @DisplayName("an unknown job is a NoSuchElementException from every action")
    void unknownJob(String action) {
        assertThatThrownBy(() -> act(action))
                .isExactlyInstanceOf(NoSuchElementException.class)
                .hasMessage("No value present");

        assertThat(journal).containsExactly("repo.findByJobKey(" + KEY + ")");
    }

    @Test
    @DisplayName("an edit or switch of a job that is off is stored but not installed")
    void off_editAndSwitchStoreOnly() {
        rows.put(NIGHTLY, row(1, NIGHTLY, ScheduleType.CRON, SchedulerJobStatus.DISABLED_BY_CONFIG));
        service.registerJobTarget(NIGHTLY, () -> { });

        service.updateSchedule(NIGHTLY, "0 0 3 * * *", null);
        service.switchScheduleType(NIGHTLY, ScheduleType.CRON, null, null);

        assertThat(journal).noneMatch(line -> line.startsWith("scheduler."));
        assertThat(journal).filteredOn(line -> line.startsWith("repo.save")).hasSize(1);
    }

    // ---------------------------------------------------------------------------------------
    // Schedule changes: each type to each other, boundaries, which error wins, what is left
    // ---------------------------------------------------------------------------------------

    @ParameterizedTest
    @CsvSource({
            "CRON, SOLAR_OFFSET, SUNSET, 90, SUNSET, 90",
            "SOLAR_OFFSET, CRON, SUNSET, 90, null, null",
            "SOLAR_OFFSET, SOLAR_OFFSET, SUNRISE, 0, SUNRISE, 0",
            "CRON, CRON, SUNRISE, 5, null, null",
            "FIXED_DELAY, CRON, SUNRISE, 5, null, null",
            "FIXED_DELAY, SOLAR_OFFSET, SUNRISE, 720, SUNRISE, 720",
    })
    @DisplayName("each schedule type switched to each other")
    void switch_everyPair(ScheduleType from, ScheduleType to, SolarEvent event, int offset, String storedEvent,
            String storedOffset) {
        SchedulerJobConfigEntity config = row(1, NIGHTLY, from, SchedulerJobStatus.PAUSED);
        config.setSolarEvent(SolarEvent.SUNRISE);
        config.setSolarOffsetMinutes(1);
        rows.put(NIGHTLY, config);

        service.switchScheduleType(NIGHTLY, to, event, offset);

        assertThat(journal).filteredOn(line -> line.startsWith("repo.updateScheduleType")).singleElement()
                .asString().startsWith("repo.updateScheduleType(1, " + to + ", " + storedEvent + ", "
                        + storedOffset + ", ");
        assertThat(logged()).containsExactly(tuple(Level.INFO, "Switched schedule type for '" + NIGHTLY + "' to " + to
                + " (event=" + storedEvent + ", offset=" + storedOffset + "min); cron kept as " + CRON));
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', nullValues = "null", value = {
            "FIXED_DELAY | tide_refresh | null | null | A job can only be switched to CRON or SOLAR_OFFSET, "
                    + "not FIXED_DELAY",
            "null | tide_refresh | null | null | A job can only be switched to CRON or SOLAR_OFFSET, not null",
            "SOLAR_OFFSET | tide_refresh | null | null | Job 'tide_refresh' may not be switched to SOLAR_OFFSET; "
                    + "only the two forecast cycle jobs and the astro conditions job may",
            "SOLAR_OFFSET | nightly | null | 5 | SOLAR_OFFSET job needs a solar event and an offset",
            "SOLAR_OFFSET | nightly | SUNSET | null | SOLAR_OFFSET job needs a solar event and an offset",
            "SOLAR_OFFSET | nightly | SUNSET | -1 | solar offset must be 0..720 minutes, got -1",
            "SOLAR_OFFSET | nightly | SUNSET | 721 | solar offset must be 0..720 minutes, got 721",
    })
    @DisplayName("a refused switch says why and changes nothing")
    void switch_refused(ScheduleType to, String key, SolarEvent event, Integer offset, String message) {
        String jobKey = "nightly".equals(key) ? NIGHTLY : key;
        rows.put(jobKey, row(1, jobKey, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));

        assertThatThrownBy(() -> service.switchScheduleType(jobKey, to, event, offset))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage(message);

        assertThat(journal).containsExactly("repo.findByJobKey(" + jobKey + ")");
    }

    @Test
    @DisplayName("a switch installs the new trigger in the job's own cron zone")
    void switch_keepsTheZone() {
        SchedulerJobConfigEntity config = row(1, NIGHTLY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE);
        config.setTimeZone("Europe/London");
        rows.put(NIGHTLY, config);
        service.registerJobTarget(NIGHTLY, () -> { });

        service.switchScheduleType(NIGHTLY, ScheduleType.CRON, null, null);

        CronTrigger installed = (CronTrigger) triggers.getFirst();
        Instant summer = Instant.parse("2031-06-02T00:00:00Z");
        assertThat(installed.nextExecution(new SimpleTriggerContext(Clock.fixed(summer, ZoneOffset.UTC))))
                .isEqualTo(Instant.parse("2031-06-02T01:00:00Z"));
    }

    @Test
    @DisplayName("a switch that writes no row throws, and does not stamp or install")
    void switch_notWritten() {
        rows.put(NIGHTLY, row(1, NIGHTLY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        updateCounts.put("updateScheduleType", 0);

        assertThatThrownBy(() -> service.switchScheduleType(NIGHTLY, ScheduleType.CRON, null, null))
                .isExactlyInstanceOf(IllegalStateException.class)
                .hasMessage("Job '" + NIGHTLY + "' schedule type was not updated");

        assertThat(journal).containsExactly("repo.findByJobKey(" + NIGHTLY + ")",
                "repo.updateScheduleType(1, CRON, null, null, " + typeChangedAt + ")");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', nullValues = "null", value = {
            "CRON | bad | null | null | Invalid cron expression: bad",
            "SOLAR_OFFSET | bad | null | null | Invalid cron expression: bad",
            "FIXED_DELAY | null | 9999 | null | Fixed delay must be at least 10000ms, got: 9999",
            "FIXED_DELAY | null | 604800001 | null | Fixed delay must be at most 604800000ms, got: 604800001",
            "FIXED_DELAY | bad | 9999 | null | Fixed delay must be at least 10000ms, got: 9999",
            "FIXED_DELAY | null | 9999 | UTC | A time zone can only be set on a CRON job",
            "SOLAR_OFFSET | bad | null | UTC | A time zone can only be set on a CRON job",
            "CRON | bad | null | Mars | timeZone must be Europe/London or UTC, got 'Mars'",
            "CRON | null | null | utc | timeZone must be Europe/London or UTC, got 'utc'",
            "null | bad | 1 | Mars | Job 'tide_refresh' has a schedule type this version does not recognise "
                    + "('WEEKLY'); its schedule cannot be changed here",
    })
    @DisplayName("a refused edit says why, the first fault winning, and changes nothing")
    void update_refused(ScheduleType type, String cron, Long delay, String zone, String message) {
        SchedulerJobConfigEntity config = row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE);
        config.setScheduleTypeRaw(type == null ? "WEEKLY" : type.name());
        rows.put(KEY, config);
        DynamicSchedulerService.ZoneChange change =
                zone == null ? null : new DynamicSchedulerService.ZoneChange(zone);

        assertThatThrownBy(() -> service.updateSchedule(KEY, cron, delay, change))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage(message);

        assertThat(journal).containsExactly("repo.findByJobKey(" + KEY + ")");
        assertThat(config.getCronExpression()).isEqualTo(CRON);
    }

    @ParameterizedTest
    @CsvSource({"10000", "604800000"})
    @DisplayName("the delay limits themselves are accepted")
    void update_delayLimits(long delay) {
        SchedulerJobConfigEntity config = row(1, KEY, ScheduleType.FIXED_DELAY, SchedulerJobStatus.PAUSED);
        rows.put(KEY, config);

        service.updateSchedule(KEY, null, delay);

        assertThat(config.getFixedDelayMs()).isEqualTo(delay);
    }

    @ParameterizedTest
    @CsvSource(nullValues = "null", value = {"null, null", "'', null", "'  ', null", "' UTC ', null",
            "' Europe/London ', Europe/London"})
    @DisplayName("accepted zones are normalised")
    void zones(String given, String expected) {
        assertThat(DynamicSchedulerService.normaliseScheduleZone(given)).isEqualTo(expected);
    }

    @Test
    @DisplayName("a refused zone is sanitised in the message")
    void zone_sanitised() {
        assertThatThrownBy(() -> DynamicSchedulerService.normaliseScheduleZone("a\nb"))
                .hasMessage("timeZone must be Europe/London or UTC, got 'a_b'");
    }

    @Test
    @DisplayName("an invalid cron keeps the parser's own exception as its cause")
    void update_cronCause() {
        rows.put(KEY, row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));

        assertThatThrownBy(() -> service.updateSchedule(KEY, "bad", null))
                .hasMessage("Invalid cron expression: bad")
                .hasCauseExactlyInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("a refused zone is quoted as it was sent")
    void zone_quotedAsSent() {
        assertThatThrownBy(() -> DynamicSchedulerService.normaliseScheduleZone(" Europe/Paris "))
                .hasMessage("timeZone must be Europe/London or UTC, got ' Europe/Paris '");
    }

    @Test
    @DisplayName("a zone change that writes no row throws before the stamp and the reload")
    void update_zoneNotWritten() {
        rows.put(KEY, row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        updateCounts.put("updateScheduleAndTimeZone", 0);

        assertThatThrownBy(() -> service.updateSchedule(KEY, null, null,
                new DynamicSchedulerService.ZoneChange("Europe/London")))
                .isExactlyInstanceOf(IllegalStateException.class)
                .hasMessage("Job '" + KEY + "' schedule was not updated");

        assertThat(journal).containsExactly("repo.findByJobKey(" + KEY + ")",
                "repo.updateScheduleAndTimeZone(1, " + CRON + ", 60000, Europe/London, " + zoneChangedAt + ")");
    }

    @Test
    @DisplayName("a failed save keeps the old schedule: no stamp, no install, no cancel")
    void update_saveFails() {
        rows.put(KEY, row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        service.registerJobTarget(KEY, () -> { });
        service.scheduleJob(rows.get(KEY));
        journal.clear();
        failures.put("repo.save", new IllegalStateException("db"));

        assertThatThrownBy(() -> service.updateSchedule(KEY, "0 0 3 * * *", null)).hasMessage("db");

        assertThat(journal).containsExactly("repo.findByJobKey(" + KEY + ")", "repo.save(" + KEY + " ACTIVE)");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', nullValues = "null", value = {
            "CRON | bad | 1 | Invalid cron expression: bad",
            "FIXED_DELAY | bad | 9999 | Fixed delay must be at least 10000ms, got: 9999",
            "CRON | null | null | CRON job has no cron expression",
            "FIXED_DELAY | null | null | FIXED_DELAY job has no positive delay",
    })
    @DisplayName("validateSchedule applies the edit rules before building the trigger")
    void validate_messages(ScheduleType type, String cron, Long delay, String message) {
        assertThatThrownBy(() -> service.validateSchedule(KEY, type, cron, delay, null, null, "Mars"))
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage(message);

        assertThat(journal).isEmpty();
    }

    @ParameterizedTest
    @CsvSource({
            "2031-03-30T12:00:00Z, 0 59 22 * * *, true",
            "2031-03-30T12:00:00Z, 0 0 23 * * *, false",
            "2031-10-26T12:00:00Z, 0 59 23 * * *, true",
            "2031-10-26T12:00:00Z, 0 0 0 * * *, false",
    })
    @DisplayName("London clock changes: tonight ends at 23:59 UK, in winter and in summer")
    void firesLaterTodayUk_clockChanges(Instant now, String cron, boolean tonight) {
        DynamicSchedulerService at = serviceOn(taskScheduler, Clock.fixed(now, ZoneOffset.UTC));
        SchedulerJobConfigEntity config = row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE);
        config.setCronExpression(cron);
        rows.put(KEY, config);

        assertThat(at.firesLaterTodayUk(KEY)).isEqualTo(tonight);
    }

    // ---------------------------------------------------------------------------------------
    // The schedule lock
    // ---------------------------------------------------------------------------------------

    @Test
    @DisplayName("a second install waits while the first is between scheduling and recording its future")
    void install_isLocked() throws Exception {
        CountDownLatch firstInside = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        CountDownLatch secondInside = new CountDownLatch(1);
        AtomicInteger calls = new AtomicInteger();
        TaskScheduler slow = mock(TaskScheduler.class, call -> {
            int number = calls.incrementAndGet();
            if (number == 1) {
                firstInside.countDown();
                assertThat(release.await(10, TimeUnit.SECONDS)).isTrue();
            } else {
                secondInside.countDown();
            }
            return future(number);
        });
        DynamicSchedulerService locked = serviceOn(slow, Clock.fixed(NOW, ZoneOffset.UTC));
        locked.registerJobTarget(KEY, () -> { });
        SchedulerJobConfigEntity config = row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE);
        Thread first = new Thread(() -> locked.scheduleJob(config));
        Thread second = new Thread(() -> locked.scheduleJob(config));
        ReentrantLock lock = (ReentrantLock) ReflectionTestUtils.getField(locked, "scheduleLock");

        first.start();
        assertThat(firstInside.await(10, TimeUnit.SECONDS)).isTrue();
        second.start();
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (!lock.hasQueuedThread(second) && secondInside.getCount() > 0 && System.nanoTime() < deadline) {
            Thread.onSpinWait();
        }
        boolean queued = lock.hasQueuedThread(second);
        release.countDown();
        first.join(10_000);
        second.join(10_000);

        assertThat(queued).isTrue();
        assertThat(journal).containsExactly("future1.cancel(false)");
    }

    // ---------------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------------

    private void act(String action) {
        switch (action) {
            case "pause" -> service.pause(KEY);
            case "resume" -> service.resume(KEY);
            case "trigger" -> service.triggerNow(KEY);
            case "update" -> service.updateSchedule(KEY, CRON, null);
            default -> service.switchScheduleType(KEY, ScheduleType.CRON, null, null);
        }
    }

    private void switchGate(String source, boolean on) {
        aurora.setEnabled("aurora.enabled".equals(source) == on);
        warnings.setEnabled("photocast.warnings.enabled".equals(source) && on);
        warnings.setApiKey("key");
        ciSpend.setEnabled("photocast.ci-spend.enabled".equals(source) && on);
        ciSpend.setGithubToken("token");
    }

    private Runnable scheduled(Runnable body) {
        service.registerJobTarget(KEY, body);
        service.scheduleJob(row(1, KEY, ScheduleType.CRON, SchedulerJobStatus.ACTIVE));
        journal.clear();
        appender.list.clear();
        return scheduled.getFirst();
    }

    private static SchedulerJobConfigEntity row(long id, String key, ScheduleType type, SchedulerJobStatus status) {
        return SchedulerJobConfigEntity.builder().id(id).jobKey(key).displayName(key).scheduleType(type)
                .cronExpression(CRON).fixedDelayMs(60_000L).status(status).build();
    }

    private DynamicSchedulerService serviceOn(TaskScheduler scheduler, Clock clock) {
        return new DynamicSchedulerService(repository, fireLog, scheduler, aurora, warnings, ciSpend,
                new SolarTriggerFactory(new SolarService(), new SolarReferencePoint("54.776", "-1.575")),
                solarCatchUp, clock);
    }

    /** Moves on one second at every read. */
    private static final class TickingClock extends Clock {

        private int reads;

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
            return NOW.plusSeconds(reads++);
        }
    }

    private List<Tuple> logged() {
        return appender.list.stream().map(e -> tuple(e.getLevel(), e.getFormattedMessage())).toList();
    }

    private void record(String call, Object[] args) {
        List<String> shown = new ArrayList<>();
        for (Object arg : args) {
            if (arg instanceof SchedulerFireLogEntity row) {
                shown.add(row.getJobKey() + " " + row.getStatus() + " " + row.getTriggerKind() + " "
                        + row.getFiredAt());
            } else if (arg instanceof SchedulerJobConfigEntity row) {
                shown.add(row.getJobKey() + " " + row.getStatus());
            } else {
                shown.add(String.valueOf(arg));
            }
        }
        journal.add(call + "(" + String.join(", ", shown) + ")");
        RuntimeException failure = failures.get(call);
        if (failure != null) {
            throw failure;
        }
    }

    private ScheduledFuture<?> future(int number) {
        return mock(ScheduledFuture.class, call -> {
            if ("cancel".equals(call.getMethod().getName())) {
                journal.add("future" + number + ".cancel(" + call.getArgument(0) + ")");
                return true;
            }
            return null;
        });
    }

    private static <T extends Throwable> void sneak(Throwable boom) throws T {
        @SuppressWarnings("unchecked")
        T typed = (T) boom;
        throw typed;
    }
}
