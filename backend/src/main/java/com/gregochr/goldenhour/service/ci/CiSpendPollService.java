package com.gregochr.goldenhour.service.ci;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.client.ArtifactDownloadException;
import com.gregochr.goldenhour.client.GitHubActionsClient;
import com.gregochr.goldenhour.client.GitHubArtifactDownloader;
import com.gregochr.goldenhour.config.CiSpendProperties;
import com.gregochr.goldenhour.entity.CiSpendRunEntity;
import com.gregochr.goldenhour.entity.SchedulerFireStatus;
import com.gregochr.goldenhour.repository.CiSpendAttemptRepository;
import com.gregochr.goldenhour.repository.CiSpendRunRepository;
import com.gregochr.goldenhour.service.CostCalculator;
import com.gregochr.goldenhour.service.DynamicSchedulerService;
import com.gregochr.goldenhour.service.ExchangeRateService;
import com.gregochr.goldenhour.service.SchedulerFireOutcome;
import com.gregochr.goldenhour.util.SecretRedactor;
import jakarta.annotation.PostConstruct;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.web.client.RestClientResponseException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;

/**
 * Polls GitHub Actions for the token-count artifacts the paid CI prompt-regression suites upload, prices them with
 * {@link CostCalculator} and stores them in {@code ci_spend_run} (docs/engineering/ci-spend-plan.md, C2).
 *
 * <p>Runs on the {@code ci_spend_poll} scheduler row and self-gates on {@code photocast.ci-spend.enabled} plus a
 * token. One poll: reprices {@code UNPRICED} rows whose models now resolve; lists the runs of each suite workflow
 * ({@code prompt-regression.yml}, then {@code real-api-smoke.yml}, sharing the call budget) from the look-back
 * window (no status filter); then, for each attempt {@code 1..run_attempt} with no
 * {@code ci_spend_attempt} row, reads the attempt and its jobs, decides which suites actually ran in <em>that</em>
 * attempt, and for each fetches, validates, prices and stores its artifact in its own {@code REQUIRES_NEW}
 * transaction. An attempt is settled (never read again) once every suite that ran holds a {@code KNOWN} or
 * {@code UNPRICED} row. A {@code UNKNOWN} row (the suite ran but no artifact exists) leaves the attempt unsettled,
 * so a later artifact can replace it; the look-back window and the call budget bound that retrying. An artifact that
 * is rejected (unreadable, too large, or gone: 404 or 410 on its zip) also leaves an {@code UNKNOWN} row, and its
 * attempt is settled after {@link #MAX_REJECTS} rejected polls.
 *
 * <p>An attempt matches only the suites of its own workflow file, and the daily smoke is priced at the Batch rate
 * (a property of the suite, never of the artifact).
 *
 * <p>A suite ran in attempt {@code n} only when its job (exact name) has {@code run_attempt == n} (a job carried
 * over by "Re-run failed jobs" does not count), is not {@code skipped}, and its paid Maven step has a non-null
 * {@code started_at}. A job cancelled while queued or before Maven spent nothing and gets no row.
 *
 * <p>The artifact is attacker-influenced, so everything identifying a run (event, PR number and title, SHA, URL,
 * times, conclusion) comes from the GitHub API, never the file. The poller writes no {@code job_run} and no
 * {@code api_call_log}. The token is never logged; exception text passes through {@link SecretRedactor}, and the
 * blob URL (a signature) is never logged, only its host.
 */
@Component
public class CiSpendPollService {

    private static final Logger LOG = LoggerFactory.getLogger(CiSpendPollService.class);

    /** The scheduler row this job runs on. */
    public static final String JOB_KEY = "ci_spend_poll";

    /** The sky suite's key. */
    public static final String SUITE_SKY = "sky";

    /** The ask suite's key. */
    public static final String SUITE_ASK = "ask";

    /** The daily real-API smoke's key. */
    public static final String SUITE_SMOKE = "smoke";

    /** The workflow file of the sky and ask suites. */
    static final String PROMPT_WORKFLOW_FILE = "prompt-regression.yml";

    /** The workflow file of the daily real-API smoke. */
    static final String SMOKE_WORKFLOW_FILE = "real-api-smoke.yml";

    /** Exact job name of the sky suite (em dash, U+2014). */
    static final String SKY_JOB_NAME = "Prompt regression — sky";

    /** Exact job name of the ask suite (em dash, U+2014). */
    static final String ASK_JOB_NAME = "Prompt regression — ask";

    /** Exact name of the sky suite's paid Maven step. */
    static final String SKY_STEP_NAME = "Sky rating and token-count tests";

    /** Exact name of the ask suite's paid Maven step. */
    static final String ASK_STEP_NAME = "Ask regression tests";

    /** Exact job name of the daily smoke. */
    static final String SMOKE_JOB_NAME = "Real API completion smoke";

    /** Exact name of the daily smoke's paid Maven step. */
    static final String SMOKE_STEP_NAME = "Run real-API E2E test";

    /** The most bytes an artifact zip may be, checked against {@code size_in_bytes} and the stream. */
    static final int MAX_ARTIFACT_BYTES = 1024 * 1024;

    /** GitHub's page size for the runs and jobs listings. */
    static final int PAGE_SIZE = 100;

    /** The most pages of runs one poll reads. */
    static final int MAX_RUN_PAGES = 10;

    /** The longest stored pull request title. */
    static final int MAX_TITLE_LENGTH = 300;

    /** How long a completed attempt may stay artifact-less before UNKNOWN is final (listing-lag grace). */
    static final Duration GRACE = Duration.ofHours(1);

    /** Rejected polls after which an attempt with an invalid artifact is settled anyway. */
    static final int MAX_REJECTS = 3;

    private static final String STATUS_COMPLETED = "completed";
    private static final int MAX_LOGGED_MESSAGE = 200;

    /**
     * The suites, each with its workflow file, the exact names that identify its job and paid step, and whether it
     * is priced at the Batch rate. Batch is a property of the suite, fixed here and never read from the artifact: an
     * artifact claiming batch would let a run halve its own price.
     */
    static final Map<String, SuiteSpec> SUITES = Map.of(
            SUITE_SKY, new SuiteSpec(PROMPT_WORKFLOW_FILE, SKY_JOB_NAME, SKY_STEP_NAME, false),
            SUITE_ASK, new SuiteSpec(PROMPT_WORKFLOW_FILE, ASK_JOB_NAME, ASK_STEP_NAME, false),
            SUITE_SMOKE, new SuiteSpec(SMOKE_WORKFLOW_FILE, SMOKE_JOB_NAME, SMOKE_STEP_NAME, true));

    static final List<String> SUITE_ORDER = List.of(SUITE_SKY, SUITE_ASK, SUITE_SMOKE);

    /** Each distinct workflow file, in suite order: listed in turn, sharing the call budget. */
    static final List<String> WORKFLOW_FILES = SUITE_ORDER.stream()
            .map(suite -> SUITES.get(suite).workflowFile()).distinct().toList();

    private final CiSpendProperties properties;
    private final DynamicSchedulerService scheduler;
    private final Clock clock;
    private final CiRunReader runs;
    private final CiSpendStore store;

    /** Guards against overlap: the schedule, Run Now and a reschedule can all call {@link #poll()}. */
    private final AtomicBoolean running = new AtomicBoolean(false);

    /** Rejected-artifact counts per run, attempt and suite; in memory, so a restart only means a few more tries. */
    private final ConcurrentHashMap<String, Integer> rejects = new ConcurrentHashMap<>();

    /**
     * Creates the service.
     *
     * @param client              the GitHub Actions client
     * @param downloader          fetches the signed blob URL without credentials
     * @param reader              validates a downloaded artifact
     * @param properties          CI-spend configuration
     * @param runRepository       the {@code ci_spend_run} store
     * @param attemptRepository   the {@code ci_spend_attempt} store
     * @param costCalculator      the one price table
     * @param exchangeRateService the GBP-per-USD rates
     * @param scheduler           the dynamic scheduler the job registers with
     * @param mapper              a Jackson mapper for the GitHub JSON
     * @param clock               the real clock (the poller is never rewound)
     * @param transactionManager  the transaction manager, for one transaction per stored suite
     */
    public CiSpendPollService(GitHubActionsClient client, GitHubArtifactDownloader downloader,
            CiUsageArtifactReader reader, CiSpendProperties properties, CiSpendRunRepository runRepository,
            CiSpendAttemptRepository attemptRepository, CostCalculator costCalculator,
            ExchangeRateService exchangeRateService, DynamicSchedulerService scheduler, ObjectMapper mapper,
            Clock clock, PlatformTransactionManager transactionManager) {
        this.properties = properties;
        this.scheduler = scheduler;
        this.clock = clock;
        this.runs = new CiRunReader(client, downloader, reader, properties, mapper, clock);
        this.store = new CiSpendStore(runRepository, attemptRepository, costCalculator, exchangeRateService, clock,
                transactionManager);
    }

    /** Registers the job with the dynamic scheduler. */
    @PostConstruct
    void registerJob() {
        scheduler.registerJobTarget(JOB_KEY, this::poll);
    }

    /**
     * The scheduler's target: one poll, unless the feature is off or a poll is already running.
     */
    public void poll() {
        if (!properties.isActive()) {
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED,
                    "CI spend polling is switched off or has no GitHub token");
            return;
        }
        if (!running.compareAndSet(false, true)) {
            LOG.warn("CI spend poll skipped: a poll is already running");
            SchedulerFireOutcome.report(SchedulerFireStatus.SKIPPED, "Already running, skipped");
            return;
        }
        try {
            runPoll();
        } finally {
            running.set(false);
        }
    }

    private void runPoll() {
        Poll poll = new Poll(properties.getMaxCallsPerPoll());
        try {
            store.repriceUnpriced(() -> poll.repriced++);
            for (CiRunReader.WorkflowRun run : runs.listRuns(poll.budget)) {
                processRun(run, poll);
            }
            finish(poll, false);
        } catch (CiRunReader.BudgetExhausted e) {
            finish(poll, true);
        } catch (RuntimeException e) {
            String why = describe(e);
            LOG.warn("CI spend poll ended early: {}", why);
            SchedulerFireOutcome.report(SchedulerFireStatus.FAILED, summary(poll, "ended early: " + why));
        }
    }

    private void finish(Poll poll, boolean budgetHit) {
        String note = budgetHit ? "stopped at the call budget, the next poll resumes" : null;
        String summary = summary(poll, note);
        LOG.info("CI spend poll: {}", summary);
        SchedulerFireOutcome.report(poll.invalid > 0 ? SchedulerFireStatus.PARTIAL : SchedulerFireStatus.SUCCEEDED,
                summary);
    }

    private static String summary(Poll poll, String note) {
        String text = poll.stored + " stored, " + poll.upgraded + " upgraded, " + poll.repriced + " repriced, "
                + poll.invalid + " rejected, " + poll.budget.calls() + " calls" + (note == null ? "" : ", " + note);
        return text.length() > MAX_LOGGED_MESSAGE ? text.substring(0, MAX_LOGGED_MESSAGE) : text;
    }

    private void processRun(CiRunReader.WorkflowRun workflowRun, Poll poll) {
        JsonNode run = workflowRun.run();
        long runId = run.path("id").asLong();
        int latestAttempt = Math.max(1, run.path("run_attempt").asInt(1));
        for (int attempt = 1; attempt <= latestAttempt; attempt++) {
            if (store.isSettled(runId, attempt)) {
                continue;
            }
            processAttempt(runId, attempt, workflowRun.workflowFile(), poll);
        }
    }

    private void processAttempt(long runId, int attempt, String workflowFile, Poll poll) {
        JsonNode attemptJson = runs.attempt(runId, attempt, poll.budget);
        if (!STATUS_COMPLETED.equals(attemptJson.path("status").asText())) {
            return;
        }
        Map<String, CiRunReader.RanJob> ran = runs.ranJobs(runId, attempt, workflowFile, poll.budget);
        if (ran.isEmpty()) {
            store.settle(runId, attempt, "");
            return;
        }
        Supplier<CiRunReader.Identity> identity = runs.identity(attemptJson, runId, attempt, poll.budget);
        boolean aged = isAged(attemptJson);
        boolean allSettled = true;
        for (Map.Entry<String, CiRunReader.RanJob> e : ran.entrySet()) {
            String suite = e.getKey();
            CiSpendStore.Outcome outcome = handleSuite(runId, attempt, suite, e.getValue(), identity, poll);
            allSettled &= isFinished(outcome, aged, runId, attempt, suite);
        }
        if (allSettled) {
            store.settle(runId, attempt, String.join(",", ran.keySet()));
            ran.keySet().forEach(suite -> rejects.remove(rejectKey(runId, attempt, suite)));
        }
    }

    /**
     * Whether a suite needs no further poll: it is stored, or it is still unknown and the attempt is aged, or its
     * artifact has been rejected {@link #MAX_REJECTS} times (which is warned about here).
     */
    private boolean isFinished(CiSpendStore.Outcome outcome, boolean aged, long runId, int attempt, String suite) {
        if (outcome != CiSpendStore.Outcome.INVALID) {
            return outcome == CiSpendStore.Outcome.SETTLED || aged;
        }
        if (rejects.getOrDefault(rejectKey(runId, attempt, suite), 0) < MAX_REJECTS) {
            return false;
        }
        LOG.warn("CI usage artifact for run {} attempt {} suite {} rejected {} times; settling without it",
                runId, attempt, suite, MAX_REJECTS);
        return true;
    }

    /** Whether the attempt was last updated more than {@link #GRACE} ago (a missing time counts as old). */
    private boolean isAged(JsonNode attemptJson) {
        Instant updated = CiRunReader.instant(attemptJson, "updated_at");
        return updated == null || updated.plus(GRACE).isBefore(clock.instant());
    }

    private static String rejectKey(long runId, int attempt, String suite) {
        return runId + "/" + attempt + "/" + suite;
    }

    // ---- one suite --------------------------------------------------------------------------------------------

    private CiSpendStore.Outcome handleSuite(long runId, int attempt, String suite, CiRunReader.RanJob job,
            Supplier<CiRunReader.Identity> identity, Poll poll) {
        Optional<CiSpendRunEntity> existing = store.find(runId, attempt, suite);
        if (existing.isPresent() && !CiSpendRunEntity.STATE_UNKNOWN.equals(existing.get().getUsageState())) {
            return CiSpendStore.Outcome.SETTLED;
        }
        JsonNode artifact = runs.findArtifact(runId, attempt, suite, poll.budget);
        if (artifact == null) {
            if (existing.isEmpty()) {
                store(runId, attempt, suite, job, identity.get(), null, poll);
            }
            return CiSpendStore.Outcome.UNKNOWN;
        }
        CiUsageArtifactReader.Usage usage;
        try {
            if (artifact.path("size_in_bytes").asLong() > MAX_ARTIFACT_BYTES) {
                throw new InvalidArtifactException("the artifact is larger than " + MAX_ARTIFACT_BYTES + " bytes");
            }
            usage = runs.fetchUsage(runId, attempt, suite, artifact.path("id").asLong(), poll.budget);
        } catch (InvalidArtifactException | ArtifactDownloadException e) {
            reject(runId, attempt, suite, e.getMessage(), poll);
            // An UNKNOWN row, so a run whose cost could not be read is not mistaken for one that never spent.
            if (existing.isEmpty()) {
                store(runId, attempt, suite, job, identity.get(), null, poll);
            }
            return CiSpendStore.Outcome.INVALID;
        }
        return store(runId, attempt, suite, job, identity.get(), usage, poll);
    }

    /** Stores one suite and counts what was written. */
    private CiSpendStore.Outcome store(long runId, int attempt, String suite, CiRunReader.RanJob job,
            CiRunReader.Identity identity, CiUsageArtifactReader.Usage usage, Poll poll) {
        CiSpendStore.WriteResult result = store.store(runId, attempt, suite, job, identity, usage);
        if (result.wrote() == CiSpendStore.Wrote.INSERT) {
            poll.stored++;
        } else if (result.wrote() == CiSpendStore.Wrote.UPGRADE) {
            poll.upgraded++;
        }
        return result.outcome();
    }

    private void reject(long runId, int attempt, String suite, String reason, Poll poll) {
        LOG.warn("CI usage artifact rejected: run {} attempt {} suite {}: {}", runId, attempt, suite, reason);
        poll.invalid++;
        rejects.merge(rejectKey(runId, attempt, suite), 1, Integer::sum);
    }

    // ---- small helpers ----------------------------------------------------------------------------------------

    private static String describe(RuntimeException e) {
        if (e instanceof RestClientResponseException r) {
            return "HTTP " + r.getStatusCode().value();
        }
        String message = e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage();
        String clean = SecretRedactor.redactKeys(message).replaceAll("[\\r\\n]+", " ");
        return CiRunReader.truncate(clean, MAX_LOGGED_MESSAGE);
    }

    // ---- value types ------------------------------------------------------------------------------------------

    /** How one suite is found in its workflow, and whether it is priced at the Batch rate. */
    record SuiteSpec(String workflowFile, String jobName, String stepName, boolean batch) {
    }

    /** One poll's call budget and tallies. */
    private static final class Poll {
        private final CiRunReader.CallBudget budget;
        private int stored;
        private int upgraded;
        private int repriced;
        private int invalid;

        Poll(int maxCalls) {
            this.budget = new CiRunReader.CallBudget(maxCalls);
        }
    }
}
