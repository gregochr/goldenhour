package com.gregochr.goldenhour.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.config.ServedBriefingJsonConfig;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.LocationEntity;
import com.gregochr.goldenhour.entity.LocationType;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.TargetType;
import com.gregochr.goldenhour.model.BriefingDay;
import com.gregochr.goldenhour.model.BriefingEvaluationResult;
import com.gregochr.goldenhour.model.BriefingEventSummary;
import com.gregochr.goldenhour.model.BriefingRegion;
import com.gregochr.goldenhour.model.BriefingSlot;
import com.gregochr.goldenhour.model.DailyBriefingResponse;
import com.gregochr.goldenhour.model.DisplayVerdict;
import com.gregochr.goldenhour.model.HotTopic;
import com.gregochr.goldenhour.model.SeasonalWindow;
import com.gregochr.goldenhour.model.Verdict;
import com.gregochr.goldenhour.repository.DailyBriefingCacheRepository;
import com.gregochr.goldenhour.service.evaluation.BluebellGlossService;
import com.gregochr.goldenhour.service.evaluation.BriefingGlossService;
import com.gregochr.goldenhour.util.CapturedLog;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.springframework.boot.autoconfigure.AutoConfigurations;
import org.springframework.boot.jackson.autoconfigure.JacksonAutoConfiguration;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.test.util.ReflectionTestUtils;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletionException;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Pins what {@link BriefingService} serves and how it shares one served build: the served JSON for each kind of
 * build, the memo's edges, the shared flight under many callers, the simulated-eclipse overlay, the two bulk
 * resolvers a build reads through, and the log lines of the paths around them.
 */
class BriefingServiceServingPinTest {

    private static final Instant NOW = Instant.parse("2026-10-28T12:00:00Z");
    private static final LocalDate TODAY = LocalDate.of(2026, 10, 28);
    private static final LocalDateTime GENERATED = LocalDateTime.of(2026, 10, 28, 12, 0);
    private static final long WAIT_SECONDS = 10;
    private static final String LOGGER = "com.gregochr.goldenhour.service.BriefingService";

    /** A clock the test can set. */
    private static final class SettableClock extends Clock {
        private volatile Instant now = NOW;

        @Override
        public ZoneId getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(ZoneId zone) {
            return Clock.fixed(now, zone);
        }

        @Override
        public Instant instant() {
            return now;
        }
    }

    private final SettableClock clock = new SettableClock();
    private final List<Thread> threads = new ArrayList<>();
    private LocationService locationService;
    private JobRunService jobRunService;
    private DailyBriefingCacheRepository repository;
    private BriefingHierarchyBuilder hierarchyBuilder;
    private BriefingSlotBuilder slotBuilder;
    private BriefingAuroraSummaryBuilder auroraSummaryBuilder;
    private HotTopicAggregator hotTopicAggregator;
    private EvaluationViewService evaluationViewService;
    private BriefingRegionEvaluationRollup rollup;
    private EclipseSightAssembler eclipse;
    private ServedBriefingAssembler assembler;
    private ServedBriefingEpoch epoch;
    private BriefingService service;

    @BeforeEach
    void setUp() {
        locationService = mock(LocationService.class);
        jobRunService = mock(JobRunService.class);
        repository = mock(DailyBriefingCacheRepository.class);
        hierarchyBuilder = mock(BriefingHierarchyBuilder.class);
        slotBuilder = mock(BriefingSlotBuilder.class);
        auroraSummaryBuilder = mock(BriefingAuroraSummaryBuilder.class);
        hotTopicAggregator = mock(HotTopicAggregator.class);
        evaluationViewService = mock(EvaluationViewService.class);
        rollup = mock(BriefingRegionEvaluationRollup.class);
        eclipse = mock(EclipseSightAssembler.class);
        assembler = mock(ServedBriefingAssembler.class);
        epoch = mock(ServedBriefingEpoch.class);
        service = newService();
    }

    @AfterEach
    void stopThreads() {
        threads.forEach(Thread::interrupt);
    }

    private BriefingService newService() {
        return new BriefingService(locationService, mock(BriefingWeatherLoader.class), jobRunService, repository,
                new ObjectMapper().findAndRegisterModules(), mock(BriefingHeadlineGenerator.class),
                mock(BriefingGlossService.class), mock(BluebellGlossService.class), auroraSummaryBuilder,
                hierarchyBuilder, slotBuilder, mock(ApplicationEventPublisher.class), hotTopicAggregator,
                evaluationViewService, mock(SeasonalWindow.class), mock(NlcClarityService.class),
                mock(MeteorClarityService.class), mock(SurgeCurveService.class), clock,
                mock(MarineWaveRefreshService.class), mock(BriefingRegionSnapshotService.class), assembler,
                rollup, eclipse, epoch);
    }

    private static BriefingSlot slot(String name) {
        return new BriefingSlot(name, LocalDateTime.of(2026, 10, 28, 6, 30), Verdict.GO, null,
                BriefingSlot.TideInfo.NONE, List.of());
    }

    private static BriefingDay day(LocalDate date, TargetType... types) {
        List<BriefingEventSummary> events = new ArrayList<>();
        for (TargetType type : types) {
            BriefingRegion region = new BriefingRegion("Northumberland", Verdict.GO, "Clear.", List.of(),
                    List.of(slot("Bamburgh")), null, null, null, null, null, null, DisplayVerdict.WORTH_IT, 0);
            events.add(new BriefingEventSummary(type, List.of(region), List.of(slot("Orphan"))));
        }
        return new BriefingDay(date, events);
    }

    private static HotTopic topic() {
        return new HotTopic("DUST", "Dust", "d", TODAY, 2, null, List.of(), null, null);
    }

    private static BriefingSlot.EclipseSight sight() {
        return new BriefingSlot.EclipseSight("LUNAR_ECLIPSE", 8, 241, "WSW",
                LocalDateTime.of(2026, 10, 28, 5, 12), LocalDateTime.of(2026, 10, 28, 4, 33),
                LocalDateTime.of(2026, 10, 28, 6, 52), null, null, false, false, "DAWN", List.of());
    }

    private void simulateEclipse() {
        when(eclipse.isSimulationActiveForLunarEclipse()).thenReturn(true);
        when(eclipse.simulatedSightFor(TODAY, TargetType.SUNRISE)).thenReturn(sight());
    }

    private static BriefingService.BriefingBuild build(String headline, List<BriefingDay> days, int ok, int bad) {
        return new BriefingService.BriefingBuild(JobRunEntity.builder().id(9L).build(), List.of(TODAY), days,
                headline, null, null, List.of(), List.of("BLUEBELL"), ok, bad, "CLOSED", 5L);
    }

    private static DailyBriefingResponse response(String headline) {
        return new DailyBriefingResponse(GENERATED, headline, List.of(), null, null, false, List.of(), List.of());
    }

    private void cache(DailyBriefingResponse response) {
        current().set(response);
    }

    /** Matches only the briefing in the cache at the time of the call, so a wrong source gets no answer. */
    private DailyBriefingResponse cached() {
        return argThat(arg -> arg != null && arg == current().get());
    }

    @SuppressWarnings("unchecked")
    private AtomicReference<DailyBriefingResponse> current() {
        return (AtomicReference<DailyBriefingResponse>) ReflectionTestUtils.getField(service, "cache");
    }

    /** Makes the assembler answer each call with a new response naming the headline it was given. */
    private AtomicInteger countAssemblies() {
        AtomicInteger calls = new AtomicInteger();
        when(assembler.assembleForPlan(cached(), eq(0.0))).thenAnswer(inv -> {
            DailyBriefingResponse source = inv.getArgument(0);
            return response(source.headline() + "#" + calls.incrementAndGet());
        });
        return calls;
    }

    // ── golden JSON ──────────────────────────────────────────────────────────────

    private static JsonMapper apiMapper() {
        AtomicReference<JsonMapper> mapper = new AtomicReference<>();
        new ApplicationContextRunner()
                .withConfiguration(AutoConfigurations.of(JacksonAutoConfiguration.class))
                .withUserConfiguration(ServedBriefingJsonConfig.class)
                .run(context -> mapper.set(context.getBean(JsonMapper.class)));
        return mapper.get();
    }

    private static String golden(String name) throws IOException {
        try (InputStream in = BriefingServiceServingPinTest.class
                .getResourceAsStream("/briefing-served-golden/" + name + ".json")) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8).strip();
        }
    }

    private void publish(String state) {
        List<BriefingDay> days = List.of(day(TODAY, TargetType.SUNRISE, TargetType.SUNSET));
        if (state.equals("healthy") || state.equals("stale")) {
            service.publishBuild(build("Good", days, 2, 0));
        }
        if (state.equals("stale") || state.equals("partial")) {
            service.publishBuild(build("Poor", days, 0, 2));
        }
        if (state.equals("empty")) {
            service.publishBuild(build("Nothing", List.of(), 0, 0));
        }
    }

    @ParameterizedTest(name = "{0}, simulated eclipse {1}")
    @CsvSource({"healthy, false", "healthy, true", "stale, false", "stale, true", "partial, false",
        "partial, true", "empty, false", "empty, true", "never-built, false", "never-built, true"})
    @DisplayName("the served briefing keeps its JSON, field order included, through the API's Jackson 3 mapper")
    void servedJson(String state, boolean simulated) throws IOException {
        when(hotTopicAggregator.getHotTopics(TODAY, PlanHorizon.lastPlanDate(TODAY))).thenReturn(List.of(topic()));
        if (simulated) {
            simulateEclipse();
        }
        publish(state);
        DailyBriefingResponse overlaid = service.getCachedBriefing();
        when(assembler.assembleForPlan(overlaid, 0.0)).thenReturn(overlaid);

        String json = apiMapper().writeValueAsString(service.getCachedBriefingForApi());

        String name = state + (simulated && !state.equals("empty") && !state.equals("never-built") ? "-eclipse" : "");
        assertThat(json).isEqualTo(golden(name));
    }

    // ── the memo's edges ─────────────────────────────────────────────────────────

    @ParameterizedTest(name = "age {0} ns: {1} assemblies")
    @CsvSource({"29999999999, 1", "30000000000, 2", "30000000001, 2", "0, 1", "-1, 2"})
    @DisplayName("the memo is reused just under 30 s and not at or over it")
    void memoAgeBoundary(long nanos, int assemblies) {
        AtomicInteger calls = countAssemblies();
        cache(response("a"));
        service.getCachedBriefingForApi();
        clock.now = NOW.plusNanos(nanos);
        service.getCachedBriefingForApi();

        assertThat(calls).hasValue(assemblies);
    }

    @Test
    @DisplayName("the memo's age is counted from when its build started, not when it finished")
    void memoAgeCountsFromTheStartOfTheBuild() {
        AtomicInteger calls = new AtomicInteger();
        when(assembler.assembleForPlan(cached(), eq(0.0))).thenAnswer(inv -> {
            calls.incrementAndGet();
            clock.now = clock.now.plusSeconds(20);
            return response("slow");
        });
        cache(response("a"));
        service.getCachedBriefingForApi();
        clock.now = NOW.plusSeconds(30);
        service.getCachedBriefingForApi();

        assertThat(calls).hasValue(2);
    }

    @ParameterizedTest(name = "{0} then {1}: {2} assemblies")
    @CsvSource({
        "2026-07-10T22:59:50Z, 2026-07-10T23:00:10Z, 2",
        "2026-07-10T23:59:50Z, 2026-07-11T00:00:10Z, 1",
        "2026-12-10T23:59:50Z, 2026-12-11T00:00:10Z, 2",
        "2027-03-28T00:59:50Z, 2027-03-28T01:00:10Z, 1",
        "2026-10-25T00:59:50Z, 2026-10-25T01:00:10Z, 1",
        "2027-03-27T23:59:50Z, 2027-03-28T00:00:10Z, 2",
        "2026-10-24T22:59:50Z, 2026-10-24T23:00:10Z, 2"})
    @DisplayName("the memo's day is the UK civil date, across midnight and both clock changes")
    void memoDayIsTheUkDate(Instant first, Instant second, int assemblies) {
        AtomicInteger calls = countAssemblies();
        cache(response("a"));
        clock.now = first;
        service.getCachedBriefingForApi();
        clock.now = second;
        service.getCachedBriefingForApi();

        assertThat(calls).hasValue(assemblies);
    }

    @Test
    @DisplayName("a build that crosses UK midnight is stored under the day it started on")
    void buildCrossingMidnightIsStoredUnderItsStartDay() {
        AtomicInteger calls = new AtomicInteger();
        when(assembler.assembleForPlan(cached(), eq(0.0))).thenAnswer(inv -> {
            clock.now = Instant.parse("2026-12-11T00:00:05Z");
            return response("n" + calls.incrementAndGet());
        });
        cache(response("a"));
        clock.now = Instant.parse("2026-12-10T23:59:59Z");
        service.getCachedBriefingForApi();
        service.getCachedBriefingForApi();

        assertThat(calls).hasValue(2);
    }

    @Test
    @DisplayName("the epoch is read before the cached briefing, so a rebuild landing between them is picked up")
    void epochIsReadBeforeTheCache() {
        AtomicInteger calls = countAssemblies();
        DailyBriefingResponse replacement = response("new");
        AtomicBoolean swapped = new AtomicBoolean();
        cache(response("old"));
        when(epoch.current()).thenAnswer(inv -> {
            if (swapped.compareAndSet(false, true)) {
                cache(replacement);
            }
            return 0L;
        });

        DailyBriefingResponse first = service.getCachedBriefingForApi();
        DailyBriefingResponse second = service.getCachedBriefingForApi();

        assertThat(first.headline()).isEqualTo("new#1");
        assertThat(second).isSameAs(first);
        assertThat(calls).hasValue(1);
    }

    @Test
    @DisplayName("at one epoch an older source's build finishing last replaces the newer memo, which rebuilds")
    void olderSourceFinishingLastReplacesTheMemoAtOneEpoch() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger calls = new AtomicInteger();
        when(assembler.assembleForPlan(cached(), eq(0.0))).thenAnswer(inv -> {
            int n = calls.incrementAndGet();
            if (n == 1) {
                entered.countDown();
                release.await(WAIT_SECONDS, TimeUnit.SECONDS);
            }
            return response("n" + n);
        });
        cache(response("old"));
        FutureTask<DailyBriefingResponse> older = start(service::getCachedBriefingForApi);
        assertThat(entered.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
        cache(response("new"));
        service.getCachedBriefingForApi();
        release.countDown();
        older.get(WAIT_SECONDS, TimeUnit.SECONDS);

        assertThat(service.getCachedBriefingForApi().headline()).isEqualTo("n3");
    }

    @Test
    @DisplayName("an empty (null) result is memoised like any other, over an older one")
    void nullResultIsMemoised() {
        cache(response("a"));
        when(assembler.assembleForPlan(cached(), eq(0.0))).thenReturn(response("first"), (DailyBriefingResponse) null);
        service.getCachedBriefingForApi();
        clock.now = NOW.plusSeconds(31);

        assertThat(service.getCachedBriefingForApi()).isNull();
        assertThat(service.getCachedBriefingForApi()).isNull();
        verify(assembler, times(2)).assembleForPlan(current().get(), 0.0);
    }

    @Test
    @DisplayName("the configured coverage ratio is handed to the assembler")
    void coverageRatioIsHandedOn() {
        ReflectionTestUtils.setField(service, "minCoverageRatio", 0.75);
        DailyBriefingResponse cached = response("a");
        DailyBriefingResponse built = response("b");
        cache(cached);
        when(assembler.assembleForPlan(cached, 0.75)).thenReturn(built);

        assertThat(service.getCachedBriefingForApi()).isSameAs(built);
    }

    // ── the shared flight ────────────────────────────────────────────────────────

    private <T> FutureTask<T> start(java.util.concurrent.Callable<T> call) {
        FutureTask<T> task = new FutureTask<>(call);
        Thread thread = new Thread(task, "briefing-pin-" + threads.size());
        threads.add(thread);
        thread.start();
        return task;
    }

    private void awaitParked(int fromThread) {
        await().atMost(WAIT_SECONDS, TimeUnit.SECONDS).until(() -> threads.subList(fromThread, threads.size())
                .stream().allMatch(t -> t.getState() == Thread.State.WAITING));
    }

    private CountDownLatch holdBuild(AtomicInteger calls, CountDownLatch entered, Error error) {
        CountDownLatch release = new CountDownLatch(1);
        when(assembler.assembleForPlan(cached(), eq(0.0))).thenAnswer(inv -> {
            int n = calls.incrementAndGet();
            entered.countDown();
            release.await(WAIT_SECONDS, TimeUnit.SECONDS);
            if (error != null && n == 1) {
                throw error;
            }
            return response("n" + n);
        });
        cache(response("a"));
        return release;
    }

    @Test
    @DisplayName("twenty callers at once share one build and get the same object")
    void twentyCallersShareOneBuild() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = holdBuild(calls, entered, null);
        List<FutureTask<DailyBriefingResponse>> callers = new ArrayList<>();
        callers.add(start(service::getCachedBriefingForApi));
        assertThat(entered.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
        for (int i = 1; i < 20; i++) {
            callers.add(start(service::getCachedBriefingForApi));
        }
        awaitParked(1);
        release.countDown();

        DailyBriefingResponse built = callers.getFirst().get(WAIT_SECONDS, TimeUnit.SECONDS);
        for (FutureTask<DailyBriefingResponse> caller : callers) {
            assertThat(caller.get(WAIT_SECONDS, TimeUnit.SECONDS)).isSameAs(built);
        }
        assertThat(calls).hasValue(1);
    }

    @Test
    @DisplayName("an Error reaches the builder itself and every joiner wrapped; the next call builds again")
    void errorReachesEveryCaller() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        CountDownLatch entered = new CountDownLatch(1);
        AssertionError boom = new AssertionError("broken");
        CountDownLatch release = holdBuild(calls, entered, boom);
        FutureTask<DailyBriefingResponse> owner = start(service::getCachedBriefingForApi);
        assertThat(entered.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
        List<FutureTask<DailyBriefingResponse>> joiners = new ArrayList<>();
        for (int i = 0; i < 3; i++) {
            joiners.add(start(service::getCachedBriefingForApi));
        }
        awaitParked(1);
        release.countDown();

        assertThatThrownBy(() -> owner.get(WAIT_SECONDS, TimeUnit.SECONDS))
                .isInstanceOf(ExecutionException.class).extracting(Throwable::getCause).isSameAs(boom);
        for (FutureTask<DailyBriefingResponse> joiner : joiners) {
            assertThatThrownBy(() -> joiner.get(WAIT_SECONDS, TimeUnit.SECONDS)).cause()
                    .isExactlyInstanceOf(CompletionException.class)
                    .hasMessage("java.lang.AssertionError: broken").cause().isSameAs(boom);
        }
        assertThat(service.getCachedBriefingForApi().headline()).isEqualTo("n2");
    }

    @Test
    @DisplayName("an interrupted joiner still waits for the shared result and keeps its interrupt flag")
    void interruptedJoinerStillGetsTheResult() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = holdBuild(calls, entered, null);
        FutureTask<DailyBriefingResponse> owner = start(service::getCachedBriefingForApi);
        assertThat(entered.await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
        AtomicBoolean flag = new AtomicBoolean();
        FutureTask<DailyBriefingResponse> joiner = start(() -> {
            DailyBriefingResponse result = service.getCachedBriefingForApi();
            flag.set(Thread.currentThread().isInterrupted());
            return result;
        });
        awaitParked(1);
        threads.getLast().interrupt();
        awaitParked(1);
        release.countDown();

        assertThat(joiner.get(WAIT_SECONDS, TimeUnit.SECONDS)).isSameAs(owner.get(WAIT_SECONDS, TimeUnit.SECONDS));
        assertThat(flag).isTrue();
        assertThat(calls).hasValue(1);
    }

    @Test
    @DisplayName("an older build finishing does not take the newer build out of flight: a third caller joins it")
    void olderBuildFinishingLeavesTheNewerFlight() throws Exception {
        AtomicInteger calls = new AtomicInteger();
        CountDownLatch[] entered = {new CountDownLatch(1), new CountDownLatch(1)};
        CountDownLatch[] release = {new CountDownLatch(1), new CountDownLatch(1)};
        when(assembler.assembleForPlan(cached(), eq(0.0))).thenAnswer(inv -> {
            int n = calls.incrementAndGet();
            if (n <= 2) {
                entered[n - 1].countDown();
                release[n - 1].await(WAIT_SECONDS, TimeUnit.SECONDS);
            }
            return response("n" + n);
        });
        cache(response("a"));
        FutureTask<DailyBriefingResponse> older = start(service::getCachedBriefingForApi);
        assertThat(entered[0].await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
        when(epoch.current()).thenReturn(1L);
        FutureTask<DailyBriefingResponse> newer = start(service::getCachedBriefingForApi);
        assertThat(entered[1].await(WAIT_SECONDS, TimeUnit.SECONDS)).isTrue();
        release[0].countDown();
        older.get(WAIT_SECONDS, TimeUnit.SECONDS);
        FutureTask<DailyBriefingResponse> third = start(service::getCachedBriefingForApi);
        await().atMost(WAIT_SECONDS, TimeUnit.SECONDS)
                .until(() -> third.isDone() || threads.getLast().getState() == Thread.State.WAITING);
        release[1].countDown();

        assertThat(third.get(WAIT_SECONDS, TimeUnit.SECONDS)).isSameAs(newer.get(WAIT_SECONDS, TimeUnit.SECONDS));
        assertThat(calls).hasValue(2);
    }

    // ── the simulated eclipse ────────────────────────────────────────────────────

    @Test
    @DisplayName("with the simulation off the cached object itself is served and no sight is asked for")
    void simulationOff_servesTheCachedObject() {
        DailyBriefingResponse cached = response("a");
        cache(cached);

        assertThat(service.getCachedBriefing()).isSameAs(cached);
        verify(eclipse, never()).simulatedSightFor(TODAY, TargetType.SUNRISE);
    }

    @Test
    @DisplayName("with the simulation on, one sight is asked for per day and event, in order, even after aurora fails")
    void simulationOn_asksPerDayAndEventInOrder() {
        simulateEclipse();
        when(auroraSummaryBuilder.buildAuroraTonightCached()).thenThrow(new IllegalStateException("aurora down"));
        cache(new DailyBriefingResponse(GENERATED, "a", List.of(day(TODAY, TargetType.SUNRISE, TargetType.SUNSET),
                day(TODAY.plusDays(1), TargetType.SUNRISE)), null, null, false, List.of(), List.of()));

        try (CapturedLog log = new CapturedLog(BriefingService.class)) {
            DailyBriefingResponse served = service.getCachedBriefing();

            assertThat(served.days().getFirst().eventSummaries().getFirst().regions().getFirst().slots().getFirst()
                    .eclipse()).isEqualTo(sight());
            assertThat(served.days().get(1).eventSummaries().getFirst().unregioned().getFirst().eclipse()).isNull();
            assertThat(log.lines()).containsExactly(LOGGER
                    + " WARN Aurora overlay failed — returning briefing without live aurora: aurora down");
        }
        InOrder order = inOrder(eclipse);
        order.verify(eclipse).isSimulationActiveForLunarEclipse();
        order.verify(eclipse).simulatedSightFor(TODAY, TargetType.SUNRISE);
        order.verify(eclipse).simulatedSightFor(TODAY, TargetType.SUNSET);
        order.verify(eclipse).simulatedSightFor(TODAY.plusDays(1), TargetType.SUNRISE);
        order.verifyNoMoreInteractions();
    }

    @Test
    @DisplayName("a failing eclipse overlay is not caught")
    void eclipseFailurePropagates() {
        cache(response("a"));
        IllegalStateException boom = new IllegalStateException("eclipse down");
        when(eclipse.isSimulationActiveForLunarEclipse()).thenThrow(boom);

        assertThatThrownBy(() -> service.getCachedBriefing()).isSameAs(boom);
    }

    // ── the build's bulk resolvers ───────────────────────────────────────────────

    /** Runs one build whose hierarchy is {@code days} and returns the resolvers the rollup was handed. */
    private Object[] resolversFor(List<BriefingDay> days) {
        LocationEntity location = LocationEntity.builder().id(1L).name("Bamburgh")
                .locationType(Set.of(LocationType.LANDSCAPE)).build();
        when(locationService.findAllEnabled()).thenReturn(List.of(location));
        JobRunEntity run = JobRunEntity.builder().id(9L).runType(RunType.BRIEFING).build();
        when(jobRunService.startRun(eq(RunType.BRIEFING), eq(false), isNull())).thenReturn(run);
        List<LocalDate> dates = BriefingService.briefingDates(TODAY);
        when(slotBuilder.snapshotFor(List.of(location), dates)).thenReturn(mock(TideExtremeSnapshot.class));
        when(hierarchyBuilder.buildDays(List.of(), List.of(location), dates)).thenReturn(days);
        ArgumentCaptor<RegionScoreResolver> scores = ArgumentCaptor.forClass(RegionScoreResolver.class);
        ArgumentCaptor<TriagedByBatchResolver> triaged = ArgumentCaptor.forClass(TriagedByBatchResolver.class);
        when(rollup.enrich(eq(days), scores.capture(), triaged.capture())).thenReturn(days);

        service.refreshBriefing();

        return new Object[] {scores.getValue(), triaged.getValue()};
    }

    @Test
    @DisplayName("a build loads scores then triage once each, over the first to last day and the events present")
    void resolversLoadOnceAndAnswerByRegionDateAndEvent() {
        LocalDate last = TODAY.plusDays(2);
        List<BriefingDay> days = List.of(day(TODAY, TargetType.SUNSET), day(TODAY.plusDays(1)),
                day(last, TargetType.SUNSET));
        Set<TargetType> types = EnumSet.of(TargetType.SUNSET);
        BriefingEvaluationResult rated = mock(BriefingEvaluationResult.class);
        String key = "Northumberland|2026-10-28|SUNSET";
        when(evaluationViewService.getScoresForEnrichmentBulk(TODAY, last, types))
                .thenReturn(Map.of(key, Map.of("Bamburgh", rated)));
        when(evaluationViewService.getTriagedByBatchLocationNamesBulk(TODAY, last, types))
                .thenReturn(Map.of(key, Set.of("Craster")));

        Object[] resolvers = resolversFor(days);

        RegionScoreResolver scores = (RegionScoreResolver) resolvers[0];
        TriagedByBatchResolver triaged = (TriagedByBatchResolver) resolvers[1];
        assertThat(scores.resolve("Northumberland", TODAY, TargetType.SUNSET))
                .containsOnly(Map.entry("Bamburgh", rated));
        assertThat(triaged.resolve("Northumberland", TODAY, TargetType.SUNSET)).containsExactly("Craster");
        assertThat(scores.resolve("Northumberland", last, TargetType.SUNSET)).isEmpty();
        assertThat(triaged.resolve("Northumberland", TODAY, TargetType.SUNRISE)).isEmpty();
        assertThat(triaged.resolve("Elsewhere", TODAY, TargetType.SUNSET)).isEmpty();
        InOrder order = inOrder(evaluationViewService);
        order.verify(evaluationViewService).getScoresForEnrichmentBulk(TODAY, last, types);
        order.verify(evaluationViewService).getTriagedByBatchLocationNamesBulk(TODAY, last, types);
        order.verifyNoMoreInteractions();
    }

    @ParameterizedTest(name = "days with no events: {0}")
    @CsvSource({"0", "2"})
    @DisplayName("with no days, or days with no events, nothing is loaded and both resolvers answer empty")
    void resolversLoadNothingForNoEvents(int count) {
        List<BriefingDay> days = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            days.add(day(TODAY.plusDays(i)));
        }

        Object[] resolvers = resolversFor(days);

        assertThat(((RegionScoreResolver) resolvers[0]).resolve("Northumberland", TODAY, TargetType.SUNSET)).isEmpty();
        assertThat(((TriagedByBatchResolver) resolvers[1]).resolve("Northumberland", TODAY, TargetType.SUNSET))
                .isEmpty();
        verifyNoInteractions(evaluationViewService);
    }

    // ── start-up and persistence log lines ───────────────────────────────────────

    @Test
    @DisplayName("a stored briefing that cannot be read, and a save that fails, are each one warning")
    void storedBriefingFailuresAreLogged() {
        com.gregochr.goldenhour.entity.DailyBriefingCacheEntity entity =
                new com.gregochr.goldenhour.entity.DailyBriefingCacheEntity();
        entity.setGeneratedAt(GENERATED);
        entity.setPayload("not json");
        when(repository.findById(1)).thenReturn(java.util.Optional.of(entity));
        doThrow(new IllegalStateException("disk")).when(repository)
                .save(argThat(saved -> saved.getId() == 1));

        try (CapturedLog log = new CapturedLog(BriefingService.class)) {
            service.loadPersistedBriefing();
            service.publishBuild(build("Good", List.of(), 1, 0));

            assertThat(log.lines()).hasSize(3);
            assertThat(log.lines().get(0)).startsWith(LOGGER
                    + " WARN Could not deserialize persisted briefing — will regenerate on next scheduled run | ");
            assertThat(log.lines().get(1)).isEqualTo(LOGGER + " WARN Could not persist briefing to DB — in-memory "
                    + "cache still updated | java.lang.IllegalStateException: disk");
            assertThat(log.lines().get(2)).isEqualTo(LOGGER + " INFO Briefing complete: 1/1 succeeded, 0 failed, "
                    + "stale=false, circuit=CLOSED, duration=5ms");
        }
        assertThat(service.getCachedDays()).isEmpty();
        verify(repository, times(1)).save(argThat(saved -> saved.getId() == 1));
    }

    @Test
    @DisplayName("an exception out of a shared build keeps its type and message for the caller")
    void exceptionKeepsTypeAndMessage() {
        cache(response("a"));
        when(assembler.assembleForPlan(cached(), eq(0.0)))
                .thenThrow(new IllegalArgumentException("no such thing"));

        assertThatThrownBy(() -> service.getCachedBriefingForApi())
                .isExactlyInstanceOf(IllegalArgumentException.class).hasMessage("no such thing");
    }
}
