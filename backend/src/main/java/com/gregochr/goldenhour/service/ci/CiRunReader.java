package com.gregochr.goldenhour.service.ci;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.gregochr.goldenhour.client.ArtifactDownloadException;
import com.gregochr.goldenhour.client.GitHubActionsClient;
import com.gregochr.goldenhour.client.GitHubArtifactDownloader;
import com.gregochr.goldenhour.config.CiSpendProperties;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.client.RestClientResponseException;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;

/**
 * Everything {@link CiSpendPollService} reads from GitHub: the runs listing, one attempt and its jobs, a suite's
 * artifact and the run's identity. Every request is paid for from the poll's {@link CallBudget} before it is made.
 * It writes nothing.
 */
final class CiRunReader {

    private static final String EVENT_PULL_REQUEST = "pull_request";
    private static final String CONCLUSION_SKIPPED = "skipped";
    private static final int HTTP_NOT_FOUND = 404;
    private static final int HTTP_GONE = 410;
    private static final int HTTP_UNPROCESSABLE = 422;

    private final GitHubActionsClient client;
    private final GitHubArtifactDownloader downloader;
    private final CiUsageArtifactReader reader;
    private final CiSpendProperties properties;
    private final ObjectMapper mapper;
    private final Clock clock;

    CiRunReader(GitHubActionsClient client, GitHubArtifactDownloader downloader, CiUsageArtifactReader reader,
            CiSpendProperties properties, ObjectMapper mapper, Clock clock) {
        this.client = client;
        this.downloader = downloader;
        this.reader = reader;
        this.properties = properties;
        this.mapper = mapper;
        this.clock = clock;
    }

    /** The runs of every suite workflow created inside the look-back window, in workflow then listing order. */
    List<WorkflowRun> listRuns(CallBudget budget) {
        LocalDate since = LocalDate.now(clock.withZone(ZoneOffset.UTC)).minusDays(properties.getLookbackDays());
        String created = ">=" + since;
        List<WorkflowRun> runs = new ArrayList<>();
        for (String workflowFile : CiSpendPollService.WORKFLOW_FILES) {
            for (int page = 1; page <= CiSpendPollService.MAX_RUN_PAGES; page++) {
                budget.spend();
                JsonNode root = parse(client.listWorkflowRuns(properties.owner(), properties.repoName(),
                        workflowFile, created, CiSpendPollService.PAGE_SIZE, page));
                JsonNode items = root.path("workflow_runs");
                items.forEach(item -> runs.add(new WorkflowRun(item, workflowFile)));
                if (items.size() < CiSpendPollService.PAGE_SIZE) {
                    break;
                }
            }
        }
        return runs;
    }

    /** One attempt of a run. */
    JsonNode attempt(long runId, int attempt, CallBudget budget) {
        budget.spend();
        return parse(client.getRunAttempt(properties.owner(), properties.repoName(), runId, attempt));
    }

    /**
     * The suites that ran in this attempt, each with its job, in suite order. An attempt matches only the suites of its
     * own workflow file.
     */
    Map<String, RanJob> ranJobs(long runId, int attempt, String workflowFile, CallBudget budget) {
        budget.spend();
        JsonNode jobs = parse(client.listAttemptJobs(properties.owner(), properties.repoName(), runId, attempt,
                CiSpendPollService.PAGE_SIZE)).path("jobs");
        Map<String, RanJob> ran = new LinkedHashMap<>();
        for (String suite : CiSpendPollService.SUITE_ORDER) {
            CiSpendPollService.SuiteSpec spec = CiSpendPollService.SUITES.get(suite);
            if (!workflowFile.equals(spec.workflowFile())) {
                continue;
            }
            RanJob job = ranJob(jobs, spec, attempt);
            if (job != null) {
                ran.put(suite, job);
            }
        }
        return ran;
    }

    /** The suite's job when it ran in this attempt, with its start time, or null. */
    private static RanJob ranJob(JsonNode jobs, CiSpendPollService.SuiteSpec spec, int attempt) {
        for (JsonNode job : jobs) {
            if (!spec.jobName().equals(job.path("name").asText())
                    || job.path("run_attempt").asInt(-1) != attempt
                    || CONCLUSION_SKIPPED.equals(job.path("conclusion").asText())) {
                continue;
            }
            for (JsonNode step : job.path("steps")) {
                Instant stepStart = instant(step, "started_at");
                if (spec.stepName().equals(step.path("name").asText()) && stepStart != null) {
                    Instant jobStart = instant(job, "started_at");
                    return new RanJob(job, jobStart != null ? jobStart : stepStart);
                }
            }
        }
        return null;
    }

    /** The newest non-expired artifact with the exact name, or null when none exists or all have expired. */
    JsonNode findArtifact(long runId, int attempt, String suite, CallBudget budget) {
        String name = "prompt-regression-usage-" + suite + "-" + attempt;
        budget.spend();
        JsonNode artifacts = parse(client.listRunArtifacts(properties.owner(), properties.repoName(), runId, name,
                CiSpendPollService.PAGE_SIZE)).path("artifacts");
        JsonNode best = null;
        for (JsonNode a : artifacts) {
            if (name.equals(a.path("name").asText()) && !a.path("expired").asBoolean(false)
                    && (best == null || a.path("id").asLong() > best.path("id").asLong())) {
                best = a;
            }
        }
        return best;
    }

    /**
     * Follows the artifact's redirect, downloads the zip and validates it. A 404 or 410 from either request means
     * this one artifact is gone, so it is refused like an unreadable file; every other error status is thrown on.
     */
    CiUsageArtifactReader.Usage fetchUsage(long runId, int attempt, String suite, long artifactId,
            CallBudget budget) throws InvalidArtifactException, ArtifactDownloadException {
        try {
            return reader.read(downloadZip(artifactId, budget), suite, runId, attempt);
        } catch (RestClientResponseException e) {
            int status = e.getStatusCode().value();
            if (status == HTTP_NOT_FOUND || status == HTTP_GONE) {
                throw new InvalidArtifactException("the artifact is gone (HTTP " + status + ")");
            }
            throw e;
        }
    }

    private byte[] downloadZip(long artifactId, CallBudget budget)
            throws InvalidArtifactException, ArtifactDownloadException {
        budget.spend();
        ResponseEntity<Void> redirect = client.getArtifactZip(properties.owner(), properties.repoName(), artifactId);
        String location = redirect.getHeaders().getFirst(HttpHeaders.LOCATION);
        if (!redirect.getStatusCode().is3xxRedirection() || location == null) {
            throw new InvalidArtifactException("GitHub gave no redirect to the artifact");
        }
        budget.spend();
        return downloader.download(location, CiSpendPollService.MAX_ARTIFACT_BYTES);
    }

    /** The run's identity, looked up the first time it is asked for and then kept. */
    Supplier<Identity> identity(JsonNode attemptJson, long runId, int attempt, CallBudget budget) {
        return new IdentityMemo(attemptJson, runId, attempt, budget);
    }

    /** What GitHub says identifies the run, built lazily so a suite that needs no write costs no extra call. */
    private final class IdentityMemo implements Supplier<Identity> {
        private final JsonNode attemptJson;
        private final long runId;
        private final int attempt;
        private final CallBudget budget;
        private Identity memo;

        IdentityMemo(JsonNode attemptJson, long runId, int attempt, CallBudget budget) {
            this.attemptJson = attemptJson;
            this.runId = runId;
            this.attempt = attempt;
            this.budget = budget;
        }

        @Override
        public Identity get() {
            if (memo == null) {
                memo = identityOf(attemptJson, runId, attempt, budget);
            }
            return memo;
        }
    }

    private Identity identityOf(JsonNode attemptJson, long runId, int attempt, CallBudget budget) {
        String event = text(attemptJson, "event");
        String sha = text(attemptJson, "head_sha");
        boolean pullRequest = EVENT_PULL_REQUEST.equals(event);
        Integer prNumber = null;
        JsonNode prs = attemptJson.path("pull_requests");
        // Only a pull_request run has a PR: GitHub also fills pull_requests for a workflow_dispatch on an open PR's
        // branch, and a schedule has none.
        if (pullRequest) {
            if (prs.isArray() && !prs.isEmpty() && prs.get(0).path("number").asInt() > 0) {
                prNumber = prs.get(0).path("number").asInt();
            } else if (sha != null) {
                prNumber = pullNumberForCommit(sha, budget);
            }
        }
        String title = pullRequest
                ? truncate(text(attemptJson, "display_title"), CiSpendPollService.MAX_TITLE_LENGTH)
                : null;
        String url = "https://github.com/" + properties.getRepository() + "/actions/runs/" + runId + "/attempts/"
                + attempt;
        return new Identity(event, sha, prNumber, title, url);
    }

    private Integer pullNumberForCommit(String sha, CallBudget budget) {
        budget.spend();
        try {
            JsonNode pulls = parse(client.listCommitPulls(properties.owner(), properties.repoName(), sha));
            if (pulls.isArray() && !pulls.isEmpty() && pulls.get(0).path("number").asInt() > 0) {
                return pulls.get(0).path("number").asInt();
            }
            return null;
        } catch (RestClientResponseException e) {
            if (e.getStatusCode().value() == HTTP_NOT_FOUND || e.getStatusCode().value() == HTTP_UNPROCESSABLE) {
                return null;
            }
            throw e;
        }
    }

    private JsonNode parse(String body) {
        try {
            return mapper.readTree(body);
        } catch (JsonProcessingException | IllegalArgumentException e) {
            throw new PollAbort("GitHub returned a body that is not JSON");
        }
    }

    /** The field as an instant, or null when it is absent, blank or not an instant. */
    static Instant instant(JsonNode node, String field) {
        String value = node.path(field).asText(null);
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return Instant.parse(value);
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    /** The field when it is a JSON string, else null. */
    static String text(JsonNode node, String field) {
        JsonNode value = node.path(field);
        return value.isTextual() ? value.asText() : null;
    }

    /** The value cut to at most {@code max} characters, never splitting a surrogate pair. */
    static String truncate(String value, int max) {
        if (value == null || value.length() <= max) {
            return value;
        }
        int end = Character.isHighSurrogate(value.charAt(max - 1)) ? max - 1 : max;
        return value.substring(0, end);
    }

    /** One listed run, with the workflow file it was listed under. */
    record WorkflowRun(JsonNode run, String workflowFile) {
    }

    /** A suite's job that ran, and when it started. */
    record RanJob(JsonNode job, Instant startedAt) {
    }

    /** What GitHub says identifies a run. */
    record Identity(String event, String headSha, Integer prNumber, String prTitle, String htmlUrl) {
    }

    /** One poll's GitHub call budget. */
    static final class CallBudget {
        private final int maxCalls;
        private int calls;

        CallBudget(int maxCalls) {
            this.maxCalls = maxCalls;
        }

        void spend() {
            if (calls >= maxCalls) {
                throw new BudgetExhausted();
            }
            calls++;
        }

        int calls() {
            return calls;
        }
    }

    /** Thrown when the call budget is spent; ends the poll cleanly. */
    static final class BudgetExhausted extends RuntimeException {
        private static final long serialVersionUID = 1L;

        BudgetExhausted() {
            super("call budget reached", null, false, false);
        }
    }

    /** Thrown when GitHub's answer cannot be used at all; ends the poll with a warning. */
    private static final class PollAbort extends RuntimeException {
        private static final long serialVersionUID = 1L;

        PollAbort(String message) {
            super(message);
        }
    }
}
