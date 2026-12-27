package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixture;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Version;
import com.gregochr.goldenhour.model.skyeval.SkyRatingEvalFirstSeen;
import com.gregochr.goldenhour.model.skyeval.SkyRatingEvalFixtureAggregate;
import com.gregochr.goldenhour.repository.SkyRatingEvalResultRepository;
import com.gregochr.goldenhour.repository.SkyRatingEvalRunRepository;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneOffset;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * The Sky Eval overview's reads for one request, and what follows from them alone: which runs completed, the
 * versions, the pooled tallies and each run's cost in pounds.
 */
final class SkyEvalHistory {

    /** Length of the abbreviated sha. */
    static final int SHORT_SHA_LENGTH = 7;

    private static final double PERCENT = 100.0;
    private static final double MICRO = 1_000_000.0;

    private final SkyRatingEvalRunRepository runRepository;
    private final SkyRatingEvalResultRepository resultRepository;
    private final GitInfoService gitInfoService;
    private final ExchangeRateService exchangeRateService;

    SkyEvalHistory(SkyRatingEvalRunRepository runRepository, SkyRatingEvalResultRepository resultRepository,
            GitInfoService gitInfoService, ExchangeRateService exchangeRateService) {
        this.runRepository = runRepository;
        this.resultRepository = resultRepository;
        this.gitInfoService = gitInfoService;
        this.exchangeRateService = exchangeRateService;
    }

    /**
     * Reads the runs, their per-fixture aggregates, the first-seen times and the running build.
     *
     * @param now the request's instant, the date of a running build nothing else dates
     * @return what was read
     */
    Loaded load(Instant now) {
        List<SkyRatingEvalRunEntity> runs = runRepository.findTop500ByOrderByRunTimestampDesc();
        Set<String> current = SkyRatingEvalFixtures.ALL.stream().map(SkyRatingEvalFixture::name)
                .collect(Collectors.toSet());
        Map<Long, Map<String, SkyRatingEvalFixtureAggregate>> aggregates = new HashMap<>();
        if (!runs.isEmpty()) {
            List<Long> ids = runs.stream().map(SkyRatingEvalRunEntity::getId).toList();
            for (SkyRatingEvalFixtureAggregate agg : resultRepository.aggregateByRunAndFixture(ids)) {
                if (current.contains(agg.fixtureName())) {
                    aggregates.computeIfAbsent(agg.runId(), k -> new HashMap<>()).put(agg.fixtureName(), agg);
                }
            }
        }
        Map<String, LocalDateTime> firstSeen = resultRepository.firstSeenByFixture().stream()
                .collect(Collectors.toMap(SkyRatingEvalFirstSeen::fixtureName,
                        SkyRatingEvalFirstSeen::firstRunAt, (a, b) -> a));

        String headSha = blankToNull(gitInfoService.getCommitHash());
        Instant headDate = toInstant(gitInfoService.getCommitDate());
        Version head = headSha == null ? new Version(null, null, null, null)
                : new Version(headSha, shortSha(headSha), blankToNull(gitInfoService.getCommitMessage()), headDate);

        Loaded loaded = new Loaded(runs, aggregates, firstSeen, head, exchangeRateService::getRate);
        loaded.versions.putAll(versionInfo(runs, head, now));
        return loaded;
    }

    private static Map<String, VersionInfo> versionInfo(List<SkyRatingEvalRunEntity> runs, Version head,
            Instant now) {
        Map<String, VersionInfo> out = new HashMap<>();
        // oldest first so a later (newer) run's message and date win
        List<SkyRatingEvalRunEntity> oldestFirst = runs.stream()
                .sorted(Comparator.comparing(SkyRatingEvalRunEntity::getStartedAt)).toList();
        for (SkyRatingEvalRunEntity run : oldestFirst) {
            String sha = versionOf(run);
            if (sha != null) {
                out.put(sha, fromRun(sha, run, out.get(sha)));
            }
        }
        if (head.sha() != null) {
            out.put(head.sha(), fromBuild(head, out.get(head.sha()), now));
        }
        return out;
    }

    /** A run's own date and message; an earlier run's where it has none, else its run time for the date. */
    private static VersionInfo fromRun(String sha, SkyRatingEvalRunEntity run, VersionInfo existing) {
        Instant firstRun = toInstant(run.getRunTimestamp());
        Instant committed = committedAt(toInstant(run.getGitCommitDate()), existing, firstRun);
        String message = blankToNull(run.getGitCommitMessage());
        return new VersionInfo(sha, message != null || existing == null ? message : existing.message, committed);
    }

    /** The running build's date and message; the runs' where it has none, else now for the date. */
    private static VersionInfo fromBuild(Version head, VersionInfo seen, Instant now) {
        Instant committed = committedAt(head.committedAt(), seen, now);
        String message = head.message() != null || seen == null ? head.message() : seen.message;
        return new VersionInfo(head.sha(), message, committed);
    }

    private static Instant committedAt(Instant own, VersionInfo known, Instant otherwise) {
        if (own != null) {
            return own;
        }
        return known != null ? known.committedAt : otherwise;
    }

    static String versionOf(SkyRatingEvalRunEntity run) {
        return blankToNull(run.getGitCommitHash());
    }

    private static String shortSha(String sha) {
        return sha.length() > SHORT_SHA_LENGTH ? sha.substring(0, SHORT_SHA_LENGTH) : sha;
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    static Instant toInstant(LocalDateTime utc) {
        return utc == null ? null : utc.toInstant(ZoneOffset.UTC);
    }

    /** Sums a pool over every fixture in it. */
    static Tally total(Map<String, Tally> pool) {
        return pool.values().stream().reduce(Tally.ZERO, Tally::plus);
    }

    /** Sums a pool over the named fixtures only. */
    static Tally total(Map<String, Tally> pool, Set<String> only) {
        return pool.entrySet().stream().filter(e -> only.contains(e.getKey())).map(Map.Entry::getValue)
                .reduce(Tally.ZERO, Tally::plus);
    }

    /** Everything one request reads, so each query runs once. */
    static final class Loaded {
        final List<SkyRatingEvalRunEntity> runs;
        final Map<Long, Map<String, SkyRatingEvalFixtureAggregate>> aggregates;
        final Map<String, LocalDateTime> firstSeen;
        final Version head;
        final Map<String, VersionInfo> versions = new HashMap<>();
        private final Map<LocalDate, Double> rates = new HashMap<>();
        private final Function<LocalDate, Double> rateOn;

        private Loaded(List<SkyRatingEvalRunEntity> runs,
                Map<Long, Map<String, SkyRatingEvalFixtureAggregate>> aggregates,
                Map<String, LocalDateTime> firstSeen, Version head, Function<LocalDate, Double> rateOn) {
            this.runs = runs;
            this.aggregates = aggregates;
            this.firstSeen = firstSeen;
            this.head = head;
            this.rateOn = rateOn;
        }

        /** A model's completed runs, newest start first and then highest id first. */
        List<SkyRatingEvalRunEntity> completedNewestFirst(EvaluationModel model) {
            return runs.stream()
                    .filter(r -> r.getModel() == model && r.getStatus() == SkyRatingEvalStatus.COMPLETED)
                    .sorted(Comparator.comparing(SkyRatingEvalRunEntity::getStartedAt).reversed()
                            .thenComparing(Comparator.comparing(SkyRatingEvalRunEntity::getId).reversed()))
                    .toList();
        }

        /** A run's cost in pounds at the exchange rate of its start date, read once per date. */
        double costGbp(SkyRatingEvalRunEntity run) {
            LocalDate date = run.getStartedAt().toLocalDate();
            double rate = rates.computeIfAbsent(date, rateOn);
            return run.getCostMicroDollars() / MICRO * rate;
        }

        /** Sums the runs' per-fixture tallies (current fixtures only). */
        Map<String, Tally> pool(List<SkyRatingEvalRunEntity> chosen) {
            Map<String, Tally> out = new LinkedHashMap<>();
            for (SkyRatingEvalRunEntity run : chosen) {
                Map<String, SkyRatingEvalFixtureAggregate> byFixture = aggregates.get(run.getId());
                if (byFixture == null) {
                    continue;
                }
                byFixture.forEach((fixture, a) -> out.merge(fixture,
                        new Tally(a.attempts(), a.inBand(), a.below(), a.above()), Tally::plus));
            }
            out.values().removeIf(t -> t.n == 0);
            return out;
        }

        /** Every version on a run or running now, newest first. */
        List<Version> versionsServed() {
            return versions.keySet().stream()
                    .sorted(Comparator.comparing((String v) -> versions.get(v).committedAt).reversed()
                            .thenComparing(Comparator.naturalOrder()))
                    .map(this::versionServed).toList();
        }

        /** One version as served: the build's own commit instant wins for the running version. */
        Version versionServed(String sha) {
            VersionInfo info = versions.get(sha);
            Instant committed = sha.equals(head.sha()) ? head.committedAt() : info.committedAt;
            return new Version(sha, shortSha(sha), info.message, committed == null ? info.committedAt : committed);
        }
    }

    /** Attempts and outcomes for some set of results. */
    record Tally(long n, long inBand, long below, long above) {
        static final Tally ZERO = new Tally(0, 0, 0, 0);

        Tally plus(Tally o) {
            return new Tally(n + o.n, inBand + o.inBand, below + o.below, above + o.above);
        }

        /** In band over attempts as a percentage, or null with no attempts. */
        Double pct() {
            return n == 0 ? null : inBand * PERCENT / n;
        }
    }

    /** A version's date and message, as best the runs and the build know them. */
    record VersionInfo(String sha, String message, Instant committedAt) {
    }
}
