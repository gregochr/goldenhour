package com.gregochr.goldenhour.service.ask;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.JobRunEntity;
import com.gregochr.goldenhour.entity.RegionEntity;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.repository.JobRunRepository;
import com.gregochr.goldenhour.repository.RegionRepository;
import com.gregochr.goldenhour.service.HotTopicSimulationService;
import com.gregochr.goldenhour.service.JobRunService;
import com.gregochr.goldenhour.service.ModelSelectionService;
import com.gregochr.goldenhour.service.aurora.AuroraStateCache;
import com.gregochr.goldenhour.util.ForecastHorizon;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.EnumSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * The Ready precompute (plan §2.4): one user-less answer per scope and {@link ReadyQuestion}, written
 * to {@code ask_ready_answer}. {@link AskReadyServing} reads them back; the two share only the store
 * and the snapshot builder, and split from the single {@code AskReadyService} for that reason.
 *
 * <p>Dispatched by {@code PipelineOrchestrator} <b>after</b> a cycle's run is finished (never inside
 * it: a run held RUNNING forces every later tail settle to {@code RESETS_ONLY}) and by the admin
 * endpoint on demand. Scopes are every enabled region and {@code ALL}; questions are the
 * catalogue's available ones; each is one engine run, one at a time, with no user, billed to one
 * {@code ASK_READY} job run per precompute.
 * <ul>
 *   <li><b>Refused as a whole</b> when Ask is off, a simulation is active (hot topic or aurora),
 *       another precompute is running, the briefing is missing, last-known-good or has no build
 *       time, or &mdash; for a scheduled run only &mdash; {@code photocast.ask.ready.max-cycles-per-day}
 *       scheduled {@code ASK_READY} runs have already started since UK midnight. That count is a
 *       query on {@code job_run}, so it is durable across a restart and needs no table of its own.
 *       An admin's on-demand run is a person's decision, as the dry-run is: it is not counted
 *       against the ceiling and not stopped by it, so a lever pressed locally cannot lock the
 *       nightly out.</li>
 *   <li><b>Checked again at the last moment</b>: before every question the flag, the simulations and
 *       the deadline are asked again, and after the engine returns the simulation is asked once more
 *       before anything is written, so an answer built while a simulation switched on is dropped.</li>
 *   <li><b>One question's failure does not stop the rest</b>: a FAILED run, a "can't" on a pick question
 *       (on an events question it is a skip), an exception, a validator
 *       discard or an answer that breaks the question's own rules is logged and counted;
 *       the exception is the accounting latch, which refuses every later call too, so it stops the
 *       run.</li>
 *   <li><b>A deadline of {@link #PRECOMPUTE_DEADLINE}</b>, checked between questions: an overrun
 *       stops cleanly and the remaining questions count as skipped.</li>
 *   <li>Nothing the model returns is stored unless it is the kind of answer the question wants
 *       ({@link ReadyQuestion#violation}).</li>
 * </ul>
 */
@Service
public class AskReadyPrecompute {

    private static final Logger LOG = LoggerFactory.getLogger(AskReadyPrecompute.class);

    /** The longest a precompute may run before it stops between questions. */
    public static final Duration PRECOMPUTE_DEADLINE = Duration.ofMinutes(5);

    private final AskProperties properties;
    private final ModelSelectionService modelSelection;
    private final AskSnapshotBuilder snapshotBuilder;
    private final AskEngine engine;
    private final RegionRepository regionRepository;
    private final AskReadyStore store;
    private final JobRunService jobRunService;
    private final JobRunRepository jobRunRepository;
    private final HotTopicSimulationService hotTopicSimulation;
    private final AuroraStateCache auroraStateCache;
    private final Clock clock;
    private final Duration deadline;

    /** Marks an engine call that threw (already counted); never a real run. */
    private static final AskRun ENGINE_THREW = AskRun.failed("the engine threw", 0, false, List.of());

    /** Held for the whole of a precompute, so there is only ever one engine run at a time. */
    private final AtomicBoolean running = new AtomicBoolean();

    /**
     * Creates the service.
     *
     * @param properties         the Ask settings (the flag, the per-day cycle ceiling)
     * @param modelSelection     the {@code ASK_READY} model row, read once per precompute
     * @param snapshotBuilder    builds the snapshot answers are written against
     * @param engine             the one active engine: the stub or Claude
     * @param regionRepository   the enabled regions, which are the scopes
     * @param store              the {@code ask_ready_answer} table
     * @param jobRunService      starts and completes the {@code ASK_READY} run
     * @param jobRunRepository   counts the day's scheduled runs against the ceiling
     * @param hotTopicSimulation the hot topic simulation switch
     * @param auroraStateCache   the aurora state, whose simulated data marks an aurora simulation
     * @param clock              the application clock: the UK day, the deadline
     */
    @Autowired
    public AskReadyPrecompute(AskProperties properties, ModelSelectionService modelSelection,
            AskSnapshotBuilder snapshotBuilder,
            AskEngine engine, RegionRepository regionRepository, AskReadyStore store,
            JobRunService jobRunService, JobRunRepository jobRunRepository,
            HotTopicSimulationService hotTopicSimulation, AuroraStateCache auroraStateCache,
            Clock clock) {
        this(properties, modelSelection, snapshotBuilder, engine, regionRepository, store, jobRunService,
                jobRunRepository, hotTopicSimulation, auroraStateCache, clock,
                PRECOMPUTE_DEADLINE);
    }

    /**
     * Creates the service with its own deadline, for tests.
     *
     * @param properties         the Ask settings
     * @param modelSelection     the {@code ASK_READY} model row
     * @param snapshotBuilder    builds the snapshot
     * @param engine             the one active engine
     * @param regionRepository   the enabled regions
     * @param store              the table
     * @param jobRunService      starts and completes the run
     * @param jobRunRepository   counts the day's runs
     * @param hotTopicSimulation the hot topic simulation switch
     * @param auroraStateCache   the aurora state
     * @param clock              the clock
     * @param deadline           how long a precompute may run
     */
    AskReadyPrecompute(AskProperties properties, ModelSelectionService modelSelection,
            AskSnapshotBuilder snapshotBuilder, AskEngine engine,
            RegionRepository regionRepository, AskReadyStore store, JobRunService jobRunService,
            JobRunRepository jobRunRepository, HotTopicSimulationService hotTopicSimulation,
            AuroraStateCache auroraStateCache, Clock clock, Duration deadline) {
        this.properties = properties;
        this.modelSelection = modelSelection;
        this.snapshotBuilder = snapshotBuilder;
        this.engine = engine;
        this.regionRepository = regionRepository;
        this.store = store;
        this.jobRunService = jobRunService;
        this.jobRunRepository = jobRunRepository;
        this.hotTopicSimulation = hotTopicSimulation;
        this.auroraStateCache = auroraStateCache;
        this.clock = clock;
        this.deadline = deadline;
    }

    /**
     * What a precompute did.
     *
     * @param written the answers stored
     * @param skipped the questions not run: not available for the scope, nothing to show, or left
     *                when the deadline or a stop came
     * @param failed  the questions tried that stored nothing because they failed
     * @param refusal why the whole precompute did not run, or null when it ran
     */
    public record Result(int written, int skipped, int failed, String refusal) {

        static Result refused(String reason) {
            return new Result(0, 0, 0, reason);
        }

        /**
         * Whether the whole precompute was refused.
         *
         * @return true when nothing ran
         */
        public boolean wasRefused() {
            return refusal != null;
        }
    }

    // -- precompute -------------------------------------------------------------------------

    /**
     * The scheduled precompute, dispatched after a pipeline cycle's run is finished. Counts against
     * the per-day ceiling.
     *
     * @param pipelineRunId the cycle that triggered it, stored on each answer
     * @return what it did; never throws for a refusal
     */
    public Result precompute(Long pipelineRunId) {
        return run(pipelineRunId, false, EnumSet.allOf(ReadyQuestion.class));
    }

    /**
     * A scheduled precompute of only some questions: the astro job's, which re-answers just the night
     * question its own run has made stale. Everything else is as {@link #precompute(Long)}: counted
     * against the per-day ceiling, one {@code ASK_READY} job run, one precompute at a time and refused
     * while another runs. Only the listed questions are asked and written: no other question's stored
     * row is read, rewritten or counted as skipped.
     *
     * @param pipelineRunId the run that triggered it, or null when none did
     * @param only          the questions to run; none at all runs nothing
     * @return what it did; never throws for a refusal
     */
    public Result precompute(Long pipelineRunId, Set<ReadyQuestion> only) {
        return run(pipelineRunId, false, only);
    }

    /**
     * An on-demand precompute: the admin endpoint, the owner's lever after a manual briefing rebuild
     * and the only way to get Ready answers locally. Runs on the calling thread. Not counted against
     * the per-day ceiling.
     *
     * @return what it did
     */
    public Result precomputeOnDemand() {
        return run(null, true, EnumSet.allOf(ReadyQuestion.class));
    }

    /**
     * {@link #precomputeOnDemand()} of only some questions: an administrator's lever on the astro job,
     * not counted against the per-day ceiling.
     *
     * @param only the questions to run
     * @return what it did
     */
    public Result precomputeOnDemand(Set<ReadyQuestion> only) {
        return run(null, true, only);
    }

    private Result run(Long pipelineRunId, boolean manual, Set<ReadyQuestion> only) {
        if (!properties.isEnabled()) {
            return Result.refused("Ask is switched off");
        }
        if (simulationActive()) {
            return Result.refused("a simulation is active");
        }
        if (!running.compareAndSet(false, true)) {
            return Result.refused("a precompute is already running");
        }
        try {
            return runExclusively(pipelineRunId, manual, only);
        } finally {
            running.set(false);
        }
    }

    private Result runExclusively(Long pipelineRunId, boolean manual, Set<ReadyQuestion> only) {
        LocalDate today = ForecastHorizon.today(clock);
        if (!manual) {
            long cycles = jobRunRepository.countByRunTypeAndTriggeredManuallyAndStartedAtGreaterThanEqual(
                    RunType.ASK_READY, false, ForecastHorizon.ukDayStartUtc(today));
            if (cycles >= properties.getReady().getMaxCyclesPerDay()) {
                LOG.info("[ASK] Ready precompute skipped: {} scheduled runs already started today "
                        + "(ceiling {})", cycles, properties.getReady().getMaxCyclesPerDay());
                return Result.refused("the daily ceiling of "
                        + properties.getReady().getMaxCyclesPerDay() + " precomputes is reached");
            }
        }
        Optional<AskSnapshot> built = snapshotBuilder.build();
        if (built.isEmpty()) {
            return Result.refused("no briefing has been built");
        }
        AskSnapshot snapshot = built.get();
        if (snapshot.briefingStale()) {
            return Result.refused("the briefing is last-known-good, not fresh");
        }
        if (snapshot.generatedAt() == null) {
            return Result.refused("the briefing has no build time");
        }

        // A precompute a cycle dispatched carries the cycle's id on its run, so Runs can show it under the
        // cycle; the astro job's own precompute and an admin's have none.
        // The model is read once here: the run records it and every conversation in the run is pinned to
        // it, so a switch on Run Config mid-run cannot make the run's label disagree with its calls.
        EvaluationModel model = modelSelection.getActiveModel(RunType.ASK_READY);
        JobRunEntity job = pipelineRunId == null
                ? jobRunService.startRun(RunType.ASK_READY, manual, model)
                : jobRunService.startRun(RunType.ASK_READY, manual, model, null, pipelineRunId);
        Counts counts = new Counts();
        try {
            work(snapshot, job.getId(), model, pipelineRunId, counts, only);
        } finally {
            complete(job, counts);
        }
        LOG.info("[ASK] Ready precompute finished: {} written, {} skipped, {} failed (job run {})",
                counts.written, counts.skipped, counts.failed, job.getId());
        return new Result(counts.written, counts.skipped, counts.failed, null);
    }

    /** The mutable tally of one precompute, so a stop keeps whatever was counted before it. */
    private static final class Counts {
        private int written;
        private int skipped;
        private int failed;
    }

    /** One (scope, question) to run. */
    private record Task(AskScope scope, ReadyQuestion question, ReadyQuestion.Offer offer) {
    }

    private void work(AskSnapshot snapshot, long jobRunId, EvaluationModel model, Long pipelineRunId, Counts counts,
            Set<ReadyQuestion> only) {
        List<Task> tasks = new ArrayList<>();
        for (AskScope scope : scopes()) {
            for (ReadyQuestion question : ReadyQuestion.values()) {
                if (!only.contains(question)) {
                    continue;
                }
                Optional<ReadyQuestion.Offer> offer = question.offer(snapshot, scope);
                if (offer.isPresent()) {
                    tasks.add(new Task(scope, question, offer.get()));
                } else {
                    counts.skipped++;
                }
            }
        }
        Instant stopAt = clock.instant().plus(deadline);
        for (int i = 0; i < tasks.size(); i++) {
            String stop = stopReason(stopAt);
            if (stop != null) {
                LOG.warn("[ASK] Ready precompute stopping before question {} of {}: {}", i + 1,
                        tasks.size(), stop);
                counts.skipped += tasks.size() - i;
                return;
            }
            if (!runOne(tasks.get(i), snapshot, jobRunId, model, pipelineRunId, counts)) {
                counts.skipped += tasks.size() - i - 1;
                return;
            }
        }
    }

    /** Why the precompute must not start another question, or null when it may. */
    private String stopReason(Instant stopAt) {
        if (!properties.isEnabled()) {
            return "Ask was switched off";
        }
        if (simulationActive()) {
            return "a simulation became active";
        }
        if (!clock.instant().isBefore(stopAt)) {
            return "the " + deadline.toMinutes() + "-minute deadline passed";
        }
        return null;
    }

    /**
     * Runs one question and stores its answer.
     *
     * @return false when the whole precompute must stop (accounting is unavailable), true otherwise
     */
    private boolean runOne(Task task, AskSnapshot snapshot, long jobRunId, EvaluationModel model,
            Long pipelineRunId, Counts counts) {
        String label = task.scope().key() + "/" + task.question();
        AskRun run = callEngine(task, snapshot, jobRunId, model, label, counts);
        if (run == ENGINE_THREW) {
            return true;
        }
        if (run.accountingUnavailable()) {
            LOG.error("[ASK] Ready precompute stopping: a model call's cost could not be recorded");
            counts.failed++;
            return false;
        }
        AskOutcome outcome = run.outcome();
        if (!outcomeUsable(task, run, outcome, label, counts)) {
            return true;
        }
        AskAnswer answer = relevantPart(task, outcome.answer(), label);
        if (!storable(task, answer, snapshot, label, counts)) {
            return true;
        }
        writeAnswer(task, answer, snapshot, pipelineRunId, model, label, counts);
        return true;
    }

    /** The engine run; {@link #ENGINE_THREW} (counted failed) if it threw, and a null return stays null. */
    private AskRun callEngine(Task task, AskSnapshot snapshot, long jobRunId, EvaluationModel model,
            String label, Counts counts) {
        AskQuestion question = AskQuestion.of(task.offer().text(), task.offer().contextWindowId(),
                task.scope(), "plan");
        try {
            return engine.run(question, snapshot, AskUserContext.userLess(),
                    AskRunOptions.ready(jobRunId, task.question(), task.offer(), model));
        } catch (RuntimeException e) {
            LOG.warn("[ASK] Ready {} threw: {}", label, e.toString());
            counts.failed++;
            return ENGINE_THREW;
        }
    }

    /** Whether the outcome is an answer worth judging; counts and logs the three ways it is not. */
    private boolean outcomeUsable(Task task, AskRun run, AskOutcome outcome, String label, Counts counts) {
        if (outcome.status() == AskOutcome.Status.CANT && outcome.answer() != null && !outcome.personal()
                && !task.question().picks()) {
            // An events question is asked every time and stored only when it finds something: a "can't"
            // is "nothing to show", like an OK answer with no events, not a lost answer.
            LOG.info("[ASK] Ready {} found nothing to show (CANT: {}); not stored", label,
                    outcome.answer().missing());
            counts.skipped++;
            return false;
        }
        if (outcome.status() != AskOutcome.Status.OK || outcome.answer() == null || outcome.personal()) {
            LOG.warn("[ASK] Ready {} produced no answer: {} {}", label, outcome.status(),
                    noAnswerDetail(run, outcome));
            counts.failed++;
            return false;
        }
        if (ReadyRelevance.dropsWarning(task.question(), outcome.answer())) {
            LOG.warn("[ASK] Ready {} discarded: it carries a warned event the question would drop", label);
            counts.failed++;
            return false;
        }
        return true;
    }

    /** The run's reason, else the answer's "missing" text, else empty. */
    private static String noAnswerDetail(AskRun run, AskOutcome outcome) {
        if (run.reason() != null) {
            return run.reason();
        }
        return outcome.answer() == null || outcome.answer().missing() == null ? "" : outcome.answer().missing();
    }

    /** Removes what the question does not admit from the answer, logging any removal. */
    private AskAnswer relevantPart(Task task, AskAnswer original, String label) {
        // The model is not trusted to keep to its question: events and picks the question does not
        // admit are removed before anything is judged or stored (the same predicate the serve re-applies).
        AskAnswer answer = ReadyRelevance.relevantPart(task.question(), original);
        if (answer.events().size() < original.events().size()
                || answer.picks().size() < original.picks().size()) {
            LOG.info("[ASK] Ready {} had events or picks it may not carry; they were removed", label);
        }
        return answer;
    }

    /** Whether the relevant part may be stored: counts and logs each way it may not. */
    private boolean storable(Task task, AskAnswer answer, AskSnapshot snapshot, String label, Counts counts) {
        if (!task.question().picks() && answer.picks().isEmpty() && answer.events().isEmpty()) {
            // An events question may honestly find nothing, or nothing relevant once the irrelevant
            // events are removed: there is no card to show, and a "no snow" summary cannot be verified
            // against the prose, so no row (a SNOW_TOPS answer that only found an aurora lands here). A
            // pick question that returns nothing is not honest (the offer said a pick existed): it
            // falls through to the violation check and counts as a failure.
            LOG.info("[ASK] Ready {} found nothing to show; not stored", label);
            counts.skipped++;
            return false;
        }
        Optional<String> violation = ReadyRelevance.violation(task.question(), answer, task.offer(), snapshot,
                task.scope());
        if (violation.isPresent()) {
            LOG.warn("[ASK] Ready {} discarded: {}", label, violation.get());
            counts.failed++;
            return false;
        }
        if (simulationActive()) {
            LOG.warn("[ASK] Ready {} discarded: a simulation became active while it ran", label);
            counts.skipped++;
            return false;
        }
        return true;
    }

    /** Writes the answer, counting it written, or failed when the store throws. */
    private void writeAnswer(Task task, AskAnswer answer, AskSnapshot snapshot, Long pipelineRunId,
            EvaluationModel model, String label, Counts counts) {
        try {
            store.upsert(new AskReadyStore.Write(task.scope().key(), task.question(), task.offer(), answer,
                    snapshot.generatedAt(), pipelineRunId,
                    task.question().nightVersion(snapshot, task.offer()).orElse(null), model));
            counts.written++;
        } catch (RuntimeException e) {
            LOG.warn("[ASK] Ready {} could not be stored: {}", label, e.toString());
            counts.failed++;
        }
    }

    /** Every region, then each enabled region alone: built from the entities already read. */
    private List<AskScope> scopes() {
        List<AskScope> scopes = new ArrayList<>();
        scopes.add(AskScope.ALL);
        for (RegionEntity region : regionRepository.findAllByEnabledTrueOrderByNameAsc()) {
            scopes.add(AskScope.of(List.of(region.getId()), List.of(region.getName())));
        }
        return scopes;
    }

    private void complete(JobRunEntity job, Counts counts) {
        try {
            job.setLocationsProcessed(counts.written + counts.failed);
            jobRunService.completeRun(job, counts.written, counts.failed);
        } catch (RuntimeException e) {
            LOG.error("[ASK] Could not complete the ASK_READY job run {}: {}", job.getId(),
                    e.getMessage());
        }
    }

    private boolean simulationActive() {
        return AskSimulation.active(hotTopicSimulation, auroraStateCache);
    }
}
