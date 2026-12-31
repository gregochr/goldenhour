package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.CycleType;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.service.ask.AskReadyPrecompute;
import com.gregochr.goldenhour.service.ask.ReadyQuestion;
import com.gregochr.goldenhour.service.aurora.AuroraForecastRunService;
import com.gregochr.goldenhour.util.ForecastHorizon;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executor;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.IntSupplier;
import java.util.stream.IntStream;

/**
 * Keeps the {@code astro_conditions} table fresh: it scores tonight and the next three nights for every
 * enabled Bortle-enriched location.
 *
 * <p><b>Who runs it (open-meteo-savings-plan S2, design A).</b> On a normal day the afternoon forecast cycle
 * does, through {@link #runForCycle}, after its briefing and before its Ask precompute, reading the forecasts
 * the cycle has just fetched ({@link AstroConditionsService#evaluateAndPersistReusingCycle}). The evening cycle
 * does the same again from its own forecasts, so the night ahead gets fresher scores; it never writes a night it
 * can only partly score ({@link AstroConditionsService#evaluateAndPersistEvening}). The overnight cycle does not
 * score. The scheduled job
 * is the fallback: it fires a little before sunset (V251) and reports {@code SKIPPED} when the cycle has already
 * refreshed every place for all four nights ({@link AstroCycleCoverage}). When tonight and tomorrow night are
 * covered but a later night is not, it fetches and scores only the later nights that are missing. Otherwise it
 * fetches and scores all four, so a cycle that failed, aborted or was skipped does not lose a night. "Run now"
 * always fetches fresh and always runs. {@code running} is held by whichever is scoring, so two never overlap:
 * the button skips, the cycle waits, and a scheduled fire skips another fire but waits (10 minutes at most) for
 * the cycle's scoring.
 *
 * <p>The class makes no Claude call of its own.
 *
 * <p><b>Which nights.</b> {@code max(AuroraForecastRunService.currentNightDate(), today)} and the three
 * days after, where {@code today} is the UK civil date. After nautical dawn that is simply tonight and
 * the next three nights. ⚠️ Between midnight and nautical dawn it deliberately <em>skips the night in
 * progress</em>, which {@code currentNightDate()} alone would pick (the night named yesterday; a
 * night named {@code D} runs from {@code D}'s dusk to {@code D+1}'s dawn, so no calendar date names
 * it — see {@code docs/engineering/aurora-night-selection.md}). The reason is the data, not the
 * rule: {@code OpenMeteoClient.fetchForecastBatch} sends no {@code past_days}, so its hourly array
 * starts at 00:00 UTC today, and {@link AstroConditionsService#coversWholeNight} checks only that
 * the array's last hour reaches the dawn <em>date</em>, never that it starts at dusk. Scoring the
 * running night before dawn would therefore use its post-midnight hours alone and overwrite the
 * complete row the afternoon run wrote with a partial one. So a pre-dawn run (a manual "Run now")
 * rescores the four nights from today's and leaves the running one as the afternoon run scored it.
 * The afternoon cycle and the fallback run in daylight, where both terms agree, and all take "today" from the
 * same clock, so they key the same nights. The evening cycle can run after dusk (in winter tonight is then the
 * running night, and the forecast still holds its hours since dusk) or past UK midnight (then the running night
 * is skipped, as above).
 *
 * <p><b>Rows are upserted, never deleted.</b> {@link AstroConditionsService#evaluateAndPersist}
 * loads the existing row ids for the dates and saves only the (location, date) pairs it rescored, so
 * a pair it rescores is overwritten in place. It deletes nothing: a location disabled, or stripped
 * of its Bortle class, after a run keeps its old row. Readers
 * that must not show such a place (a later phase's snapshot query) exclude those rows themselves;
 * this job does not.
 *
 * <p><b>A failed fetch is invisible to the job.</b> If the Open-Meteo batch fails, the service
 * catches it, logs a WARN, scores nothing and returns 0 with nothing written, exactly as it does when
 * there are no dark-sky locations. The job cannot tell "no locations" from "fetch failed", so it
 * completes the run as 0 scored with a WARN and the previous rows stand. A location-date the service
 * cannot score (no forecast for that place, a truncated night) is skipped the same way.
 *
 * <p><b>Job-run accounting.</b> {@code RunType.WEATHER} with no evaluation model: a non-Claude
 * weather-derived refresh, the run type the {@code job_run} column documents as carrying a null
 * model. {@code succeeded} counts location-dates written. If the service throws (a database failure
 * on the write), {@code failed} counts the nights the run was asked to score, the exception message
 * goes in the run's notes, and the previous rows stand.
 *
 * <p><b>Ask PhotoCast's night answer</b> is versioned on the night's astro generation, which a run changes. A
 * cycle's run dispatches nothing: the cycle's own Ready precompute follows it and answers the night question
 * once. A fallback or "Run now" run that scored something dispatches a precompute of {@link #NIGHT_ONLY}, after
 * the job run is complete, on a background executor ({@link #dispatchReady}). A fallback that scored only later
 * nights dispatches none: Ask reads tonight and tomorrow night alone. The one other exception: a fallback run
 * while today's afternoon or evening cycle, or its precompute, is still to finish leaves the answer to that cycle
 * ({@link AfternoonNightAnswer}),
 * rather than pay twice and risk the two refusing each other. A scheduled run's precompute counts against
 * {@code photocast.ask.ready.max-cycles-per-day}; an administrator's "Run now" is on demand and does not.
 */
@Service
public class AstroConditionsRefreshJob {

    private static final Logger LOG = LoggerFactory.getLogger(AstroConditionsRefreshJob.class);

    /** Scheduler key; matches the {@code scheduler_job_config} row seeded by V170. */
    static final String JOB_KEY = "astro_conditions_refresh";

    /**
     * The one Ready question this job's run makes stale (it is versioned on this run's astro generation).
     * The precompute it dispatches asks this alone: every other question's stored answer is untouched, so
     * the cost is at most one conversation per scope, not a full precompute.
     */
    static final Set<ReadyQuestion> NIGHT_ONLY = Set.of(ReadyQuestion.NIGHT_SKY);

    /** Longest failure message kept in the job run's {@code notes} column (length 500). */
    private static final int MAX_NOTE_LENGTH = 400;

    /** Tonight and the next three, as far as This week reaches. */
    private static final int NIGHTS_SCORED = 4;

    private final AstroConditionsService astroConditionsService;
    private final AuroraForecastRunService nightSelector;
    private final JobRunService jobRunService;
    private final DynamicSchedulerService dynamicSchedulerService;
    private final AskReadyPrecompute askReadyPrecompute;
    private final Executor backgroundExecutor;
    private final Clock clock;
    private final AstroCycleCoverage coverage;

    /** How often a cycle looks again while another run holds {@link #running}. */
    private static final long WAIT_STEP_MILLIS = 200;

    /** How long a scheduled fire waits for the cycle's scoring before it gives up. */
    private static final Duration CYCLE_WAIT = Duration.ofMinutes(10);

    /** The mark {@link #running} carries while a scheduled or manual fire holds it. */
    private static final CompletableFuture<Void> FIRE = new CompletableFuture<>();

    /**
     * Null while no run is in progress. A cycle's run holds a future of its own, completed when it releases, so
     * a scheduled fire can wait for it; a fire holds {@link #FIRE}.
     */
    private final AtomicReference<CompletableFuture<Void>> running = new AtomicReference<>();

    private final AfternoonNightAnswer nightAnswer;
    private final CycleWait cycleWait;

    /** How a scheduled fire waits for the cycle's scoring. */
    @FunctionalInterface
    interface CycleWait {

        /**
         * @param cycleRun completes when the cycle releases the job
         * @return true when it released in time
         */
        boolean await(Future<?> cycleRun);
    }

    /**
     * Creates the job.
     *
     * @param astroConditionsService  the template scorer and persister
     * @param nightSelector           the one owner of "which night is current"
     * @param jobRunService           job-run bookkeeping
     * @param dynamicSchedulerService the DB-backed scheduler this job registers with
     * @param askReadyPrecompute      Ask PhotoCast's Ready precompute, dispatched after a successful run
     * @param clock                   clock resolving "today" on the UK civil calendar
     * @param coverage                what today's forecast cycles have already scored
     * @param nightAnswer             whether a running cycle will answer the night question
     */
    @Autowired
    public AstroConditionsRefreshJob(AstroConditionsService astroConditionsService,
            AuroraForecastRunService nightSelector, JobRunService jobRunService,
            DynamicSchedulerService dynamicSchedulerService, AskReadyPrecompute askReadyPrecompute,
            Clock clock, AstroCycleCoverage coverage, AfternoonNightAnswer nightAnswer) {
        this(astroConditionsService, nightSelector, jobRunService, dynamicSchedulerService,
                askReadyPrecompute, Executors.newVirtualThreadPerTaskExecutor(), clock, coverage, nightAnswer,
                held -> awaitCycle(held, CYCLE_WAIT));
    }

    /**
     * Creates the job with its own background executor, for tests.
     *
     * @param astroConditionsService  the template scorer and persister
     * @param nightSelector           the one owner of "which night is current"
     * @param jobRunService           job-run bookkeeping
     * @param dynamicSchedulerService the DB-backed scheduler this job registers with
     * @param askReadyPrecompute      Ask PhotoCast's Ready precompute
     * @param backgroundExecutor      where the precompute runs, off the job's thread
     * @param clock                   clock resolving "today" on the UK civil calendar
     * @param coverage                what today's forecast cycles have already scored
     * @param nightAnswer             whether a running cycle will answer the night question
     * @param cycleWait               how a scheduled fire waits for the cycle's scoring
     */
    AstroConditionsRefreshJob(AstroConditionsService astroConditionsService,
            AuroraForecastRunService nightSelector, JobRunService jobRunService,
            DynamicSchedulerService dynamicSchedulerService, AskReadyPrecompute askReadyPrecompute,
            Executor backgroundExecutor, Clock clock, AstroCycleCoverage coverage, AfternoonNightAnswer nightAnswer,
            CycleWait cycleWait) {
        this.nightAnswer = nightAnswer;
        this.cycleWait = cycleWait;
        this.coverage = coverage;
        this.astroConditionsService = astroConditionsService;
        this.nightSelector = nightSelector;
        this.jobRunService = jobRunService;
        this.dynamicSchedulerService = dynamicSchedulerService;
        this.askReadyPrecompute = askReadyPrecompute;
        this.backgroundExecutor = backgroundExecutor;
        this.clock = clock;
    }

    /**
     * Registers the job with the dynamic scheduler. Manual-aware, so the Scheduler screen's
     * "Run now" is recorded on the job run as a manual trigger.
     */
    @PostConstruct
    void registerJob() {
        dynamicSchedulerService.registerManualAwareJobTarget(JOB_KEY, this::run);
    }

    /**
     * Runs one refresh unless one is already running. A scheduled fire that finds a cycle scoring waits
     * for it, then looks again at whether it is still needed.
     *
     * @param manual true when fired by an administrator rather than by the schedule
     */
    public void run(boolean manual) {
        if (!acquire(manual)) {
            LOG.info("Astro conditions refresh already running — skipping concurrent trigger");
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Already running — skipped");
            return;
        }
        try {
            OpenMeteoSource.ASTRO.run(() -> fireRun(manual));
        } finally {
            running.set(null);
        }
    }

    private boolean acquire(boolean manual) {
        if (running.compareAndSet(null, FIRE)) {
            return true;
        }
        CompletableFuture<Void> holder = running.get();
        if (holder == null) {
            return running.compareAndSet(null, FIRE);
        }
        return !manual && holder != FIRE && cycleWait.await(holder) && running.compareAndSet(null, FIRE);
    }

    /**
     * @param cycleRun completes when the cycle releases the job
     * @param limit    how long to wait
     * @return true when it released in time
     */
    static boolean awaitCycle(Future<?> cycleRun, Duration limit) {
        try {
            cycleRun.get(limit.toMillis(), TimeUnit.MILLISECONDS);
            return true;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return false;
        } catch (ExecutionException | TimeoutException e) {
            LOG.warn("Astro conditions refresh: gave up waiting for the cycle's scoring: {}", e.toString());
            return false;
        }
    }

    /**
     * Scores the nights from a cycle's own forecasts, waiting first if a run is already in progress.
     * Dispatches no Ask precompute: the cycle's own follows. The caller binds the Open-Meteo source.
     *
     * @param pipelineRunId the cycle, stored on the job run
     * @param cycleType     the cycle: the evening one leaves a night it can only partly score as it was
     * @return the location-nights scored, 0 when nothing was
     * @throws InterruptedException if interrupted while waiting for the other run
     */
    public int runForCycle(long pipelineRunId, CycleType cycleType) throws InterruptedException {
        CompletableFuture<Void> mine = new CompletableFuture<>();
        while (!running.compareAndSet(null, mine)) {
            Thread.sleep(WAIT_STEP_MILLIS);
        }
        try {
            List<LocalDate> dates = nights();
            JobRunEntity jobRun = jobRunService.startRun(RunType.WEATHER, false, null, null, pipelineRunId);
            IntSupplier evaluate = cycleType == CycleType.EVENING
                    ? () -> astroConditionsService.evaluateAndPersistEvening(dates)
                    : () -> astroConditionsService.evaluateAndPersistReusingCycle(dates);
            return score(dates, jobRun, evaluate);
        } finally {
            running.set(null);
            mine.complete(null);
        }
    }

    /**
     * Re-answers Ask's night question after scores that landed once the cycle's precompute had already run.
     */
    public void refreshNightAnswer() {
        dispatchReady(false);
    }

    /** One scheduled or manual fire: the fallback stands down when the cycle has done the work. */
    private void fireRun(boolean manual) {
        List<LocalDate> all = nights();
        if (!manual) {
            Optional<Integer> done = coverage.refreshedByCycle(all);
            if (done.isPresent()) {
                String reason = "Already scored by the afternoon cycle ("
                        + SchedulerFireOutcome.count(done.get(), "location-night", "location-nights") + ")";
                LOG.info("Astro conditions refresh: {}", reason);
                SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, reason);
                return;
            }
        }
        List<LocalDate> dates = manual ? all : unscoredNights(all);
        // False when only nights after tomorrow are being scored: Ask never reads them.
        boolean askReadsThese = dates.contains(all.getFirst());
        JobRunEntity jobRun = jobRunService.startRun(RunType.WEATHER, manual, null);
        if (score(dates, jobRun, () -> astroConditionsService.evaluateAndPersist(dates)) > 0 && askReadsThese) {
            if (!manual && nightAnswer.deferToCycle()) {
                LOG.info("Astro conditions refresh: a forecast cycle has not finished; its Ask precompute"
                        + " will answer the night question");
            } else {
                dispatchReady(manual);
            }
        }
    }

    /**
     * What a scheduled fire still has to score: only the later nights that are missing when the cycle has
     * covered tonight and tomorrow night, else every night.
     */
    private List<LocalDate> unscoredNights(List<LocalDate> all) {
        List<LocalDate> near = all.subList(0, AstroConditionsService.NEAR_NIGHTS);
        if (coverage.refreshedByCycle(near).isEmpty()) {
            return all;
        }
        return all.subList(AstroConditionsService.NEAR_NIGHTS, all.size()).stream()
                .filter(night -> coverage.refreshedByCycle(List.of(night)).isEmpty())
                .toList();
    }

    /**
     * Never the running night: the batch forecast starts at UTC today, so before dawn that night would be
     * scored on its post-midnight hours alone (see the class Javadoc).
     */
    private List<LocalDate> nights() {
        LocalDate night = max(nightSelector.currentNightDate(), ForecastHorizon.today(clock));
        return IntStream.range(0, NIGHTS_SCORED).mapToObj(night::plusDays).toList();
    }

    /**
     * Hands Ask PhotoCast's Ready precompute to the background executor, after the job run is complete.
     * Must never throw: the run that calls it is already complete. A failure to queue the work and an exception
     * inside it are each logged and stop there. The precompute returns a refusal rather than throwing (Ask off, a
     * simulation, no fresh briefing, another precompute running, the day's ceiling), which is logged at INFO.
     *
     * @param manual true for an administrator's run, which takes the route the admin endpoint takes
     *               and is not counted against the per-day ceiling; false for the schedule, which is
     */
    private void dispatchReady(boolean manual) {
        try {
            backgroundExecutor.execute(() -> {
                try {
                    AskReadyPrecompute.Result result = manual ? askReadyPrecompute.precomputeOnDemand(NIGHT_ONLY)
                            : askReadyPrecompute.precompute(null, NIGHT_ONLY);
                    LOG.info("Astro conditions refresh: Ask Ready precompute {}",
                            result.wasRefused() ? "refused: " + result.refusal()
                                    : "wrote " + result.written() + ", skipped " + result.skipped()
                                            + ", failed " + result.failed());
                } catch (RuntimeException e) {
                    LOG.warn("Astro conditions refresh: the Ask Ready precompute raised an exception —"
                            + " logged and ignored (the run is already complete): {}", e.toString());
                }
            });
        } catch (RuntimeException e) {
            LOG.warn("Astro conditions refresh: the Ask Ready precompute could not be dispatched —"
                    + " logged and ignored (the run is already complete): {}", e.toString());
        }
    }

    private static LocalDate max(LocalDate a, LocalDate b) {
        return a.isAfter(b) ? a : b;
    }

    private int score(List<LocalDate> dates, JobRunEntity jobRun, IntSupplier evaluate) {
        try {
            int scored = evaluate.getAsInt();
            jobRunService.completeRun(jobRun, scored, 0, dates);
            LOG.info("Astro conditions refresh complete — {} location-date(s) scored for {}", scored, dates);
            if (scored == 0) {
                LOG.warn("Astro conditions refresh scored nothing for {} — no dark-sky locations, or the"
                        + " forecast was missing or incomplete and the previous rows were kept", dates);
                SchedulerFireOutcome.report(SchedulerFireStatus.FAILED,
                        "Nothing scored: no dark-sky locations, or the forecast fetch failed");
            } else {
                SchedulerFireOutcome.report(SchedulerFireStatus.SUCCEEDED,
                        SchedulerFireOutcome.count(scored, "location-night", "location-nights") + " scored");
            }
            return scored;
        } catch (Exception e) {
            LOG.error("Astro conditions refresh failed — previous rows kept: {}", e.getMessage(), e);
            String message = String.valueOf(e.getMessage());
            jobRun.setNotes(message.length() > MAX_NOTE_LENGTH
                    ? message.substring(0, MAX_NOTE_LENGTH) : message);
            jobRunService.completeRun(jobRun, 0, dates.size(), dates);
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED, "Refresh failed: " + message);
            return 0;
        }
    }
}
