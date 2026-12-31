package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.config.AuroraProperties;
import com.gregochr.goldenhour.service.ask.AskReadyPrecompute;
import com.gregochr.goldenhour.service.ask.ReadyQuestion;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.solarutils.SolarCalculator;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InOrder;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executor;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Consumer;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.inOrder;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link AstroConditionsRefreshJob}. The night selector is the real
 * {@link AuroraForecastRunService} over the real solar-utils calculator and a fixed clock, so the
 * two nights asserted are the ones the production rule picks at that instant, not a stubbed date.
 */
@ExtendWith(MockitoExtension.class)
class AstroConditionsRefreshJobTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 10, 11);
    private static final LocalDate YESTERDAY = TODAY.minusDays(1);
    /** Tonight and tomorrow night, then the two after. */
    private static final List<LocalDate> NEAR = List.of(TODAY, TODAY.plusDays(1));
    private static final List<LocalDate> NIGHTS = fourFrom(TODAY);

    @Mock
    private AstroConditionsService astroConditionsService;

    @Mock
    private JobRunService jobRunService;

    @Mock
    private DynamicSchedulerService dynamicSchedulerService;

    @Mock
    private AskReadyPrecompute askReadyPrecompute;

    @Mock
    private AstroCycleCoverage coverage;

    private final SolarCalculator sun = new SolarCalculator();
    private JobRunEntity jobRun;
    private AfternoonNightAnswer nightAnswer;
    private AstroConditionsRefreshJob.CycleWait cycleWait = held -> {
        throw new AssertionError("nothing should wait here");
    };

    @BeforeEach
    void setUp() {
        jobRun = JobRunEntity.builder().id(91L).build();
    }

    private static List<LocalDate> fourFrom(LocalDate first) {
        return List.of(first, first.plusDays(1), first.plusDays(2), first.plusDays(3));
    }

    private AuroraForecastRunService selectorAt(Instant instant) {
        return new AuroraForecastRunService(null, null, null, null, null, new AuroraProperties(),
                com.gregochr.goldenhour.service.aurora.TestNightWindows.over(sun),
                mock(AuroraStateCache.class), null, Clock.fixed(instant, ZoneOffset.UTC));
    }

    private AstroConditionsRefreshJob jobAt(Instant instant) {
        return jobAt(instant, Runnable::run);
    }

    /** The job with the given executor standing in for the background one the precompute runs on. */
    private AstroConditionsRefreshJob jobAt(Instant instant, Executor executor) {
        return new AstroConditionsRefreshJob(astroConditionsService, selectorAt(instant), jobRunService,
                dynamicSchedulerService, askReadyPrecompute, executor, Clock.fixed(instant, ZoneOffset.UTC),
                coverage, nightAnswer(), cycleWait);
    }

    /** One holder per test, over the mocked coverage. */
    private AfternoonNightAnswer nightAnswer() {
        if (nightAnswer == null) {
            nightAnswer = new AfternoonNightAnswer(coverage);
        }
        return nightAnswer;
    }

    /** Nautical dawn on {@link #TODAY}: the instant the selector itself says the small-hours night ends. */
    private Instant nauticalDawn() {
        return selectorAt(Instant.parse("2026-10-11T01:00:00Z")).currentNight().endsAt();
    }

    private void stubRun(boolean manual) {
        when(jobRunService.startRun(RunType.WEATHER, manual, null)).thenReturn(jobRun);
    }

    @Test
    @DisplayName("registers a manual-aware target under the key V170 seeds, and it runs this job")
    void registerJob_registersUnderTheSeededKey() {
        AstroConditionsRefreshJob job = jobAt(Instant.parse("2026-10-11T15:30:00Z"));
        job.registerJob();

        // The literal is asserted, not JOB_KEY: the key is the join to the scheduler_job_config row
        // V170 seeds, and a schedule whose key matches no target fires silently forever.
        ArgumentCaptor<Consumer<Boolean>> target = ArgumentCaptor.captor();
        verify(dynamicSchedulerService)
                .registerManualAwareJobTarget(eq("astro_conditions_refresh"), target.capture());

        stubRun(true);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(4);
        target.getValue().accept(true);

        // The manual flag reaches the job run: the Scheduler screen's Run now is recorded as manual.
        verify(jobRunService).startRun(RunType.WEATHER, true, null);
    }

    @Test
    @DisplayName("the job's Open-Meteo calls count to astro")
    void callsCountToAstro() {
        stubRun(false);
        List<OpenMeteoSource> seen = new java.util.ArrayList<>();
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenAnswer(call -> {
            seen.add(OpenMeteoSource.current());
            return 0;
        });

        jobAt(Instant.parse("2026-10-11T15:30:00Z")).run(false);

        assertThat(seen).containsExactly(OpenMeteoSource.ASTRO);
    }

    @Test
    @DisplayName("in the afternoon the nights are tonight and the next three")
    void afternoon_scoresFourNights() {
        stubRun(false);
        List<LocalDate> expected = NIGHTS;
        when(astroConditionsService.evaluateAndPersist(expected)).thenReturn(526);

        jobAt(Instant.parse("2026-10-11T15:30:00Z")).run(false);

        verify(astroConditionsService).evaluateAndPersist(expected);
        verify(jobRunService).completeRun(jobRun, 526, 0, expected);
    }

    @Test
    @DisplayName("after midnight and before dawn the running night is skipped, not rescored")
    void smallHours_skipsTheRunningNight() {
        stubRun(true);
        List<LocalDate> expected = NIGHTS;
        when(astroConditionsService.evaluateAndPersist(expected)).thenReturn(3);

        // 01:00 UTC on the 11th. currentNightDate() alone says the 10th (its dawn has not happened),
        // but the batch forecast starts at 00:00 UTC today, so the 10th would be scored on its
        // post-midnight hours only and overwrite the afternoon run's complete row.
        jobAt(Instant.parse("2026-10-11T01:00:00Z")).run(true);

        verify(astroConditionsService).evaluateAndPersist(expected);
        verify(astroConditionsService, never()).evaluateAndPersist(fourFrom(YESTERDAY));
    }

    @Test
    @DisplayName("the max holds across nautical dawn: the nights do not flip at the boundary")
    void nauticalDawn_doesNotChangeTheNights() {
        Instant dawn = nauticalDawn();
        List<LocalDate> expected = NIGHTS;
        when(jobRunService.startRun(RunType.WEATHER, false, null)).thenReturn(jobRun);
        when(astroConditionsService.evaluateAndPersist(expected)).thenReturn(1);

        // A second before dawn the selector still names yesterday's night; at dawn it names today's.
        assertThat(selectorAt(dawn.minusSeconds(1)).currentNightDate()).isEqualTo(YESTERDAY);
        assertThat(selectorAt(dawn).currentNightDate()).isEqualTo(TODAY);

        jobAt(dawn.minusSeconds(1)).run(false);
        jobAt(dawn).run(false);

        verify(astroConditionsService, times(2)).evaluateAndPersist(expected);
    }

    @Test
    @DisplayName("just after UK midnight in BST the UK date leads the selector, and the later one wins")
    void bstJustAfterUkMidnight_usesTheUkCivilDate() {
        stubRun(false);
        LocalDate tomorrow = TODAY.plusDays(1);
        List<LocalDate> expected = fourFrom(tomorrow);
        when(astroConditionsService.evaluateAndPersist(expected)).thenReturn(2);

        // 23:30 UTC on the 11th is 00:30 BST on the 12th: the selector (UTC date, after dawn) says the
        // 11th; the UK civil date is the 12th, and the 11th's night is the one in progress.
        Instant instant = Instant.parse("2026-10-11T23:30:00Z");
        assertThat(selectorAt(instant).currentNightDate()).isEqualTo(TODAY);

        jobAt(instant).run(false);

        verify(astroConditionsService).evaluateAndPersist(expected);
    }

    @Test
    @DisplayName("a service failure fails the run, records the reason and rethrows nothing")
    void serviceThrows_failsTheRunAndKeepsPreviousRows() {
        stubRun(false);
        List<LocalDate> dates = NIGHTS;
        when(astroConditionsService.evaluateAndPersist(dates))
                .thenThrow(new IllegalStateException("database unavailable"));

        jobAt(Instant.parse("2026-10-11T15:30:00Z")).run(false);

        assertThat(jobRun.getNotes()).isEqualTo("database unavailable");
        verify(jobRunService).completeRun(jobRun, 0, 4, dates);
    }

    @Test
    @DisplayName("an exception with no message and an over-long one both fit the notes column")
    void failureNotes_areBoundedAndNeverNull() {
        List<LocalDate> dates = NIGHTS;
        when(jobRunService.startRun(RunType.WEATHER, false, null)).thenReturn(jobRun);
        doThrow(new IllegalStateException("x".repeat(900))).when(astroConditionsService)
                .evaluateAndPersist(dates);
        jobAt(Instant.parse("2026-10-11T15:30:00Z")).run(false);
        assertThat(jobRun.getNotes()).hasSize(400);

        JobRunEntity second = JobRunEntity.builder().id(92L).build();
        when(jobRunService.startRun(RunType.WEATHER, false, null)).thenReturn(second);
        doThrow(new IllegalStateException()).when(astroConditionsService).evaluateAndPersist(dates);
        jobAt(Instant.parse("2026-10-11T15:30:00Z")).run(false);
        assertThat(second.getNotes()).isEqualTo("null");
    }

    @Test
    @DisplayName("a run that scores nothing still completes cleanly, with zero written")
    void nothingScored_completesWithZero() {
        stubRun(false);
        List<LocalDate> dates = NIGHTS;
        when(astroConditionsService.evaluateAndPersist(dates)).thenReturn(0);

        jobAt(Instant.parse("2026-10-11T15:30:00Z")).run(false);

        verify(jobRunService).completeRun(jobRun, 0, 0, dates);
    }

    @Test
    @DisplayName("a trigger that arrives while a run is in progress is skipped, and the guard resets")
    void concurrentTrigger_isSkippedAndGuardReleases() throws Exception {
        stubRun(false);
        List<LocalDate> dates = NIGHTS;
        CountDownLatch inside = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger calls = new AtomicInteger();
        when(astroConditionsService.evaluateAndPersist(dates)).thenAnswer(inv -> {
            calls.incrementAndGet();
            inside.countDown();
            release.await(5, TimeUnit.SECONDS);
            return 2;
        });
        AstroConditionsRefreshJob job = jobAt(Instant.parse("2026-10-11T15:30:00Z"));

        Thread first = new Thread(() -> job.run(false));
        first.start();
        assertThat(inside.await(5, TimeUnit.SECONDS)).isTrue();

        job.run(false);

        release.countDown();
        first.join(5000);
        assertThat(calls.get()).isEqualTo(1);
        verify(jobRunService, times(1)).startRun(RunType.WEATHER, false, null);

        // The guard is released once the first run ends, so the next scheduled fire is not skipped.
        job.run(false);
        assertThat(calls.get()).isEqualTo(2);
    }

    @Test
    @DisplayName("the guard is released even when the run fails")
    void failedRun_releasesTheGuard() {
        when(jobRunService.startRun(RunType.WEATHER, false, null)).thenReturn(jobRun);
        List<LocalDate> dates = NIGHTS;
        when(astroConditionsService.evaluateAndPersist(dates))
                .thenThrow(new IllegalStateException("boom")).thenReturn(1);
        AstroConditionsRefreshJob job = jobAt(Instant.parse("2026-10-11T15:30:00Z"));

        job.run(false);
        job.run(false);

        verify(astroConditionsService, times(2)).evaluateAndPersist(dates);
    }

    @Test
    @DisplayName("construction alone touches nothing: no job run, no scoring")
    void construction_doesNothing() {
        jobAt(Instant.parse("2026-10-11T15:30:00Z"));

        verifyNoInteractions(astroConditionsService, jobRunService, dynamicSchedulerService,
                askReadyPrecompute);
    }

    // -- the Ready precompute that follows a successful run (ask-night plan section 2.0 (3)) ------------------

    private static final Instant AFTERNOON = Instant.parse("2026-10-11T15:30:00Z");
    /** The only question the dispatched precompute may carry: the one the astro run makes stale. */
    private static final Set<ReadyQuestion> NIGHT_ONLY = Set.of(ReadyQuestion.NIGHT_SKY);

    @Test
    @DisplayName("a scheduled run that scored something dispatches the COUNTED precompute, after the job run "
            + "is complete")
    void scheduledSuccess_dispatchesTheCountedPrecomputeAfterTheRun() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(526);
        when(askReadyPrecompute.precompute(null, NIGHT_ONLY)).thenReturn(new AskReadyPrecompute.Result(14, 3, 0, null));

        jobAt(AFTERNOON).run(false);

        InOrder order = inOrder(jobRunService, askReadyPrecompute);
        order.verify(jobRunService).completeRun(jobRun, 526, 0, NIGHTS);
        order.verify(askReadyPrecompute).precompute(null, NIGHT_ONLY);
        verify(askReadyPrecompute, never()).precomputeOnDemand(NIGHT_ONLY);
    }

    @Test
    @DisplayName("a manual run takes the on-demand route the admin endpoint takes: not counted against the "
            + "per-day ceiling")
    void manualSuccess_dispatchesTheOnDemandPrecompute() {
        stubRun(true);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(3);
        when(askReadyPrecompute.precomputeOnDemand(NIGHT_ONLY))
                .thenReturn(new AskReadyPrecompute.Result(1, 0, 0, null));

        jobAt(AFTERNOON).run(true);

        verify(askReadyPrecompute).precomputeOnDemand(NIGHT_ONLY);
        verify(askReadyPrecompute, never()).precompute(null, NIGHT_ONLY);
    }

    @Test
    @DisplayName("a run that scored nothing wrote no new generation, so nothing is dispatched")
    void nothingScored_dispatchesNothing() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(0);

        jobAt(AFTERNOON).run(false);

        verifyNoInteractions(askReadyPrecompute);
    }

    @Test
    @DisplayName("a run that threw dispatches nothing")
    void failedRun_dispatchesNothing() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenThrow(new IllegalStateException("boom"));

        jobAt(AFTERNOON).run(false);

        verifyNoInteractions(askReadyPrecompute);
    }

    @Test
    @DisplayName("the precompute is queued, never run on the job's own thread: the run returns before it starts")
    void dispatch_isQueuedOffTheJobsThread() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(2);
        when(askReadyPrecompute.precompute(null, NIGHT_ONLY)).thenReturn(new AskReadyPrecompute.Result(1, 0, 0, null));
        List<Runnable> queued = new ArrayList<>();

        jobAt(AFTERNOON, queued::add).run(false);

        assertThat(queued).hasSize(1);
        verifyNoInteractions(askReadyPrecompute);
        queued.getFirst().run();
        verify(askReadyPrecompute).precompute(null, NIGHT_ONLY);
    }

    @Test
    @DisplayName("a precompute that is refused (Ask off, a simulation, no fresh briefing) is logged, not thrown")
    void refusedPrecompute_isHarmless() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(2);
        when(askReadyPrecompute.precompute(null, NIGHT_ONLY))
                .thenReturn(new AskReadyPrecompute.Result(0, 0, 0, "Ask is switched off"));

        jobAt(AFTERNOON).run(false);

        verify(askReadyPrecompute).precompute(null, NIGHT_ONLY);
        verify(jobRunService).completeRun(jobRun, 2, 0, NIGHTS);
    }

    @Test
    @DisplayName("an exception inside the precompute never reaches the job, and the job's guard is released")
    void precomputeThrows_neverReachesTheJob() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(2);
        when(askReadyPrecompute.precompute(null, NIGHT_ONLY)).thenThrow(new IllegalStateException("model down"));
        AstroConditionsRefreshJob job = jobAt(AFTERNOON);

        job.run(false);
        job.run(false);

        verify(jobRunService, times(2)).startRun(RunType.WEATHER, false, null);
        verify(jobRunService, times(2)).completeRun(jobRun, 2, 0, NIGHTS);
        verify(jobRunService, never()).completeRun(jobRun, 0, 4, NIGHTS);
    }

    @Test
    @DisplayName("the dispatch carries NIGHT_SKY and nothing else, on both routes, never the unfiltered precompute")
    void dispatch_carriesOnlyTheNightQuestion() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(2);
        jobAt(AFTERNOON).run(false);
        ArgumentCaptor<Set<ReadyQuestion>> scheduled = ArgumentCaptor.captor();
        verify(askReadyPrecompute).precompute(eq(null), scheduled.capture());
        assertThat(scheduled.getValue()).containsExactly(ReadyQuestion.NIGHT_SKY);

        stubRun(true);
        jobAt(AFTERNOON).run(true);
        ArgumentCaptor<Set<ReadyQuestion>> manual = ArgumentCaptor.captor();
        verify(askReadyPrecompute).precomputeOnDemand(manual.capture());
        assertThat(manual.getValue()).containsExactly(ReadyQuestion.NIGHT_SKY);
        verify(askReadyPrecompute, never()).precompute(null);
        verify(askReadyPrecompute, never()).precomputeOnDemand();
    }

    @Test
    @DisplayName("an executor that refuses the work is logged and the run still ends complete, not failed")
    void executorRejects_runStillComplete() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(2);
        Executor rejecting = task -> {
            throw new RejectedExecutionException("shut down");
        };

        jobAt(AFTERNOON, rejecting).run(false);

        verify(jobRunService).completeRun(jobRun, 2, 0, NIGHTS);
        verify(jobRunService, never()).completeRun(jobRun, 0, 4, NIGHTS);
        verifyNoInteractions(askReadyPrecompute);
    }

    @Test
    @DisplayName("a scored run reports SUCCEEDED with the count, and the Ask precompute adds no report of its own")
    void reports_scoredRun() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(526);
        when(askReadyPrecompute.precompute(null, NIGHT_ONLY)).thenReturn(new AskReadyPrecompute.Result(14, 3, 0, null));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> jobAt(AFTERNOON).run(false));

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SUCCEEDED);
        assertThat(report.summary()).isEqualTo("526 location-nights scored");
    }

    @Test
    @DisplayName("a run that scored nothing reports FAILED rather than a quiet success")
    void reports_nothingScored() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(0);

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> jobAt(AFTERNOON).run(false));

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("Nothing scored: no dark-sky locations, or the forecast fetch failed");
    }

    @Test
    @DisplayName("a swallowed service failure reports FAILED with the reason")
    void reports_swallowedFailure() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS))
                .thenThrow(new IllegalStateException("database unavailable"));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> jobAt(AFTERNOON).run(false));

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.FAILED);
        assertThat(report.summary()).isEqualTo("Refresh failed: database unavailable");
    }

    @Test
    @DisplayName("a trigger while a run holds the guard reports SKIPPED")
    void reports_concurrentTriggerSkipped() throws Exception {
        AstroConditionsRefreshJob job = jobAt(AFTERNOON);
        java.lang.reflect.Field running = AstroConditionsRefreshJob.class.getDeclaredField("running");
        running.setAccessible(true);
        java.lang.reflect.Field fire = AstroConditionsRefreshJob.class.getDeclaredField("FIRE");
        fire.setAccessible(true);
        @SuppressWarnings("unchecked")
        java.util.concurrent.atomic.AtomicReference<Object> holder =
                (java.util.concurrent.atomic.AtomicReference<Object>) running.get(job);
        holder.set(fire.get(null));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> job.run(false));

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Already running — skipped");
        verifyNoInteractions(jobRunService, astroConditionsService);
    }

    // ── The cycle and the fallback (open-meteo-savings-plan S2) ──────────────

    private static final Long CYCLE = 77L;

    @Test
    @DisplayName("a cycle's run scores from the held forecasts under the cycle's job run and asks nothing")
    void cycleRunReusesAndAsksNothing() throws Exception {
        when(jobRunService.startRun(RunType.WEATHER, false, null, null, CYCLE)).thenReturn(jobRun);
        when(astroConditionsService.evaluateAndPersistReusingCycle(NIGHTS)).thenReturn(6);

        int scored = jobAt(AFTERNOON).runForCycle(CYCLE, CycleType.INTRADAY);

        assertThat(scored).isEqualTo(6);
        verify(jobRunService).completeRun(jobRun, 6, 0, NIGHTS);
        verify(astroConditionsService, never()).evaluateAndPersist(NIGHTS);
        verifyNoInteractions(askReadyPrecompute, coverage);
    }

    @Test
    @DisplayName("the cycle and the fallback key the same nights, in British Summer Time too")
    void cycleKeysTheSameNights() throws Exception {
        // 23:30 UTC on 14 June is 00:30 BST on 15 June: the UK date leads.
        Instant summer = Instant.parse("2027-06-14T23:30:00Z");
        List<LocalDate> nights = fourFrom(LocalDate.of(2027, 6, 15));
        when(jobRunService.startRun(RunType.WEATHER, false, null, null, CYCLE)).thenReturn(jobRun);
        stubRun(false);

        jobAt(summer).runForCycle(CYCLE, CycleType.INTRADAY);
        jobAt(summer).run(false);

        verify(astroConditionsService).evaluateAndPersistReusingCycle(nights);
        verify(astroConditionsService).evaluateAndPersist(nights);
    }

    @Test
    @DisplayName("a cycle's run that fails records the failure and returns 0 without throwing")
    void cycleRunFailureIsContained() throws Exception {
        when(jobRunService.startRun(RunType.WEATHER, false, null, null, CYCLE)).thenReturn(jobRun);
        when(astroConditionsService.evaluateAndPersistReusingCycle(NIGHTS))
                .thenThrow(new IllegalStateException("database unavailable"));

        assertThat(jobAt(AFTERNOON).runForCycle(CYCLE, CycleType.INTRADAY)).isZero();

        verify(jobRunService).completeRun(jobRun, 0, 4, NIGHTS);
    }

    private void assertEveningNights(Instant instant, LocalDate first) throws InterruptedException {
        List<LocalDate> nights = fourFrom(first);
        when(jobRunService.startRun(RunType.WEATHER, false, null, null, CYCLE)).thenReturn(jobRun);
        when(astroConditionsService.evaluateAndPersistEvening(nights)).thenReturn(4);

        assertThat(jobAt(instant).runForCycle(CYCLE, CycleType.EVENING)).isEqualTo(4);

        verify(astroConditionsService).evaluateAndPersistEvening(nights);
        verify(astroConditionsService, never()).evaluateAndPersistReusingCycle(nights);
        verifyNoInteractions(askReadyPrecompute);
    }

    @Test
    @DisplayName("evening, before dusk in midsummer: tonight and the next three")
    void eveningMidsummer() throws Exception {
        // 21:00 BST on 15 June.
        assertEveningNights(Instant.parse("2026-06-15T20:00:00Z"), LocalDate.of(2026, 6, 15));
    }

    @Test
    @DisplayName("evening, after dusk in winter: tonight, though it is under way")
    void eveningWinterAfterDusk() throws Exception {
        assertEveningNights(Instant.parse("2025-12-29T21:00:00Z"), LocalDate.of(2025, 12, 29));
    }

    @Test
    @DisplayName("evening run ending after UK midnight in BST skips the running night")
    void eveningPastUkMidnightInSummer() throws Exception {
        // 23:30 UTC on 15 June is 00:30 BST on 16 June.
        assertEveningNights(Instant.parse("2026-06-15T23:30:00Z"), LocalDate.of(2026, 6, 16));
    }

    @Test
    @DisplayName("evening run ending after UTC midnight skips the running night")
    void eveningPastUtcMidnight() throws Exception {
        assertEveningNights(Instant.parse("2025-12-30T00:30:00Z"), LocalDate.of(2025, 12, 30));
    }

    @Test
    @DisplayName("the fallback stands down when the cycle has scored all four nights: no run, no fetch, no answer")
    void fallbackSkipsAfterAGoodCycle() {
        when(coverage.refreshedByCycle(NIGHTS)).thenReturn(Optional.of(526));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> jobAt(AFTERNOON).run(false));

        assertThat(report.status()).isEqualTo(SchedulerFireStatus.SKIPPED);
        assertThat(report.summary()).isEqualTo("Already scored by the afternoon cycle (526 location-nights)");
        verifyNoInteractions(jobRunService, astroConditionsService, askReadyPrecompute);
    }

    @Test
    @DisplayName("Run now scores fresh even when the cycle has already scored")
    void runNowAlwaysRuns() {
        stubRun(true);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(4);

        jobAt(AFTERNOON).run(true);

        verify(astroConditionsService).evaluateAndPersist(NIGHTS);
        verify(coverage, never()).refreshedByCycle(NIGHTS);
        verify(askReadyPrecompute).precomputeOnDemand(AstroConditionsRefreshJob.NIGHT_ONLY);
    }

    @Test
    @DisplayName("a fallback while the afternoon cycle is still running leaves the night answer to that cycle")
    void fallbackLeavesTheAnswerToARunningCycle() {
        when(coverage.cycleStillRunning()).thenReturn(true);
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(4);

        jobAt(AFTERNOON).run(false);

        verify(jobRunService).completeRun(jobRun, 4, 0, NIGHTS);
        verifyNoInteractions(askReadyPrecompute);
    }

    @Test
    @DisplayName("a cycle's run waits for a fallback in progress, so the two never overlap")
    void cycleWaitsForTheFallback() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger inside = new AtomicInteger();
        AtomicInteger most = new AtomicInteger();
        stubRun(false);
        when(jobRunService.startRun(RunType.WEATHER, false, null, null, CYCLE)).thenReturn(jobRun);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenAnswer(call -> {
            most.accumulateAndGet(inside.incrementAndGet(), Math::max);
            entered.countDown();
            release.await(5, TimeUnit.SECONDS);
            inside.decrementAndGet();
            return 4;
        });
        when(astroConditionsService.evaluateAndPersistReusingCycle(NIGHTS)).thenAnswer(call -> {
            most.accumulateAndGet(inside.incrementAndGet(), Math::max);
            inside.decrementAndGet();
            return 4;
        });
        AstroConditionsRefreshJob job = jobAt(AFTERNOON);
        Thread fallback = new Thread(() -> job.run(false));
        fallback.start();
        assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();
        AtomicInteger cycleScored = new AtomicInteger(-1);
        Thread cycle = new Thread(() -> {
            try {
                cycleScored.set(job.runForCycle(CYCLE, CycleType.INTRADAY));
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        cycle.start();
        cycle.join(500);
        assertThat(cycle.isAlive()).isTrue();
        verify(astroConditionsService, never()).evaluateAndPersistReusingCycle(NIGHTS);

        release.countDown();
        cycle.join(5000);
        fallback.join(5000);

        assertThat(cycleScored.get()).isEqualTo(4);
        assertThat(most.get()).isEqualTo(1);
    }

    // ── The fallback around the end of the cycle ─────────────────────────────

    @Test
    @DisplayName("a fallback between the run's end and the cycle's precompute leaves the answer to the cycle")
    void fallbackWhileFollowUpPendingDefers() {
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(2);
        nightAnswer().followUpPending();

        jobAt(AFTERNOON).run(false);

        verifyNoInteractions(askReadyPrecompute);
        assertThat(nightAnswer().followUpEnded()).isTrue();
    }

    @Test
    @DisplayName("Run now asks on demand even while the cycle's follow-up is pending")
    void runNowStillAsksWhilePending() {
        stubRun(true);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(2);
        when(askReadyPrecompute.precomputeOnDemand(NIGHT_ONLY))
                .thenReturn(new AskReadyPrecompute.Result(1, 0, 0, null));
        nightAnswer().followUpPending();

        jobAt(AFTERNOON).run(true);

        verify(askReadyPrecompute).precomputeOnDemand(NIGHT_ONLY);
    }

    /** Runs a cycle's scoring on its own thread and holds it until the returned latch is opened. */
    private CountDownLatch holdCycle(AstroConditionsRefreshJob job, List<Thread> threads) throws Exception {
        CountDownLatch inside = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        when(jobRunService.startRun(RunType.WEATHER, false, null, null, CYCLE)).thenReturn(jobRun);
        when(astroConditionsService.evaluateAndPersistReusingCycle(NIGHTS)).thenAnswer(inv -> {
            inside.countDown();
            release.await(5, TimeUnit.SECONDS);
            return 2;
        });
        Thread cycle = new Thread(() -> {
            try {
                job.runForCycle(CYCLE, CycleType.INTRADAY);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            }
        });
        threads.add(cycle);
        cycle.start();
        assertThat(inside.await(5, TimeUnit.SECONDS)).isTrue();
        return release;
    }

    @Test
    @DisplayName("a scheduled fire that finds the cycle scoring waits for it, then stands down")
    void scheduledFireWaitsForTheCycleThenSkips() throws Exception {
        List<Thread> threads = new ArrayList<>();
        CountDownLatch[] release = new CountDownLatch[1];
        cycleWait = held -> {
            release[0].countDown();
            return AstroConditionsRefreshJob.awaitCycle(held, Duration.ofSeconds(5));
        };
        AstroConditionsRefreshJob job = jobAt(AFTERNOON);
        release[0] = holdCycle(job, threads);
        when(coverage.refreshedByCycle(NIGHTS)).thenReturn(Optional.of(2));

        SchedulerFireOutcome.Report report = SchedulerFireOutcome.capture(() -> job.run(false));
        threads.getFirst().join(5000);

        assertThat(report.summary()).isEqualTo("Already scored by the afternoon cycle (2 location-nights)");
        verify(astroConditionsService, never()).evaluateAndPersist(NIGHTS);
    }

    @Test
    @DisplayName("a scheduled fire that waited and finds the night still uncovered scores it")
    void scheduledFireWaitsThenScoresWhatIsMissing() throws Exception {
        List<Thread> threads = new ArrayList<>();
        CountDownLatch[] release = new CountDownLatch[1];
        cycleWait = held -> {
            release[0].countDown();
            return AstroConditionsRefreshJob.awaitCycle(held, Duration.ofSeconds(5));
        };
        AstroConditionsRefreshJob job = jobAt(AFTERNOON);
        release[0] = holdCycle(job, threads);
        stubRun(false);

        job.run(false);
        threads.getFirst().join(5000);

        verify(astroConditionsService).evaluateAndPersist(NIGHTS);
    }

    @Test
    @DisplayName("a scheduled fire that gives up waiting skips; Run now and a second fire never wait")
    void boundedWaitAndNoWaitForOthers() throws Exception {
        List<Thread> threads = new ArrayList<>();
        AtomicInteger waits = new AtomicInteger();
        cycleWait = held -> {
            waits.incrementAndGet();
            return false;
        };
        AstroConditionsRefreshJob job = jobAt(AFTERNOON);
        CountDownLatch release = holdCycle(job, threads);

        SchedulerFireOutcome.Report scheduled = SchedulerFireOutcome.capture(() -> job.run(false));
        SchedulerFireOutcome.Report manual = SchedulerFireOutcome.capture(() -> job.run(true));
        release.countDown();
        threads.getFirst().join(5000);

        assertThat(scheduled.summary()).isEqualTo("Already running — skipped");
        assertThat(manual.summary()).isEqualTo("Already running — skipped");
        assertThat(waits.get()).isEqualTo(1);
    }

    @Test
    @DisplayName("the wait is true on release and false on timeout, failure or interrupt")
    void awaitCycleOutcomes() {
        CompletableFuture<Void> done = CompletableFuture.completedFuture(null);
        assertThat(AstroConditionsRefreshJob.awaitCycle(done, Duration.ofSeconds(1))).isTrue();
        assertThat(AstroConditionsRefreshJob.awaitCycle(new CompletableFuture<>(), Duration.ofMillis(1))).isFalse();
        assertThat(AstroConditionsRefreshJob.awaitCycle(
                CompletableFuture.failedFuture(new IllegalStateException("boom")), Duration.ofSeconds(1))).isFalse();
        Thread.currentThread().interrupt();
        assertThat(AstroConditionsRefreshJob.awaitCycle(new CompletableFuture<>(), Duration.ofSeconds(1))).isFalse();
        assertThat(Thread.interrupted()).isTrue();
    }

    // ── Four nights ──────────────────────────────────────────────────────────

    @Test
    @DisplayName("an afternoon run leaves tonight and tomorrow night stored for the following morning")
    void afternoonRunCoversTheNextMorningsTwoNights() throws Exception {
        when(jobRunService.startRun(RunType.WEATHER, false, null, null, CYCLE)).thenReturn(jobRun);

        jobAt(AFTERNOON).runForCycle(CYCLE, CycleType.INTRADAY);

        ArgumentCaptor<List<LocalDate>> scored = ArgumentCaptor.captor();
        verify(astroConditionsService).evaluateAndPersistReusingCycle(scored.capture());
        assertThat(scored.getValue()).contains(TODAY.plusDays(1), TODAY.plusDays(2));
    }

    /** Stubs what the cycle has refreshed: every one of the four nights, then those listed as covered. */
    private void cycleCovered(boolean near, boolean third, boolean fourth) {
        when(coverage.refreshedByCycle(NIGHTS)).thenReturn(Optional.empty());
        when(coverage.refreshedByCycle(NEAR)).thenReturn(near ? Optional.of(4) : Optional.empty());
        if (near) {
            when(coverage.refreshedByCycle(List.of(TODAY.plusDays(2))))
                    .thenReturn(third ? Optional.of(2) : Optional.empty());
            when(coverage.refreshedByCycle(List.of(TODAY.plusDays(3))))
                    .thenReturn(fourth ? Optional.of(2) : Optional.empty());
        }
    }

    @Test
    @DisplayName("with tonight and tomorrow covered, only the missing later night is scored and Ask is not asked")
    void fallbackScoresOnlyTheMissingLaterNight() {
        cycleCovered(true, true, false);
        stubRun(false);
        List<LocalDate> fourth = List.of(TODAY.plusDays(3));
        when(astroConditionsService.evaluateAndPersist(fourth)).thenReturn(2);

        jobAt(AFTERNOON).run(false);

        verify(astroConditionsService).evaluateAndPersist(fourth);
        verify(jobRunService).completeRun(jobRun, 2, 0, fourth);
        verifyNoInteractions(askReadyPrecompute);
    }

    @Test
    @DisplayName("both later nights missing are scored together, with no answer owed to a running cycle")
    void fallbackScoresBothMissingLaterNights() {
        cycleCovered(true, false, false);
        stubRun(false);
        List<LocalDate> later = List.of(TODAY.plusDays(2), TODAY.plusDays(3));
        when(astroConditionsService.evaluateAndPersist(later)).thenReturn(4);
        nightAnswer().followUpPending();

        jobAt(AFTERNOON).run(false);

        verify(astroConditionsService).evaluateAndPersist(later);
        verifyNoInteractions(askReadyPrecompute);
        assertThat(nightAnswer().followUpEnded()).isFalse();
    }

    @Test
    @DisplayName("with tonight or tomorrow uncovered the fallback scores all four and asks")
    void fallbackScoresAllFourWhenANearNightIsMissing() {
        cycleCovered(false, false, false);
        stubRun(false);
        when(astroConditionsService.evaluateAndPersist(NIGHTS)).thenReturn(8);
        when(askReadyPrecompute.precompute(null, NIGHT_ONLY))
                .thenReturn(new AskReadyPrecompute.Result(1, 0, 0, null));

        jobAt(AFTERNOON).run(false);

        verify(astroConditionsService).evaluateAndPersist(NIGHTS);
        verify(askReadyPrecompute).precompute(null, NIGHT_ONLY);
    }
}
