package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Direction;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.MissSide;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.ModelStats;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.ModelStatus;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Moved;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.ToDoubleFunction;
import java.util.stream.Collectors;

/**
 * The Sky Eval overview's per-model figures: each model's row, its before and after on a version, and the
 * monthly cost estimates with the reason for any that is missing.
 */
final class SkyEvalStats {

    /** A model is fresh when its newest completed run finished this many days ago or less. */
    static final long FRESH_DAYS = 21;

    /** Points a model must fall by on HEAD to count as having dropped. */
    static final double DROP_POINTS = -3.0;

    /** Points an individual fixture's in-band share must move by to be listed. */
    static final double MOVED_POINTS = 20.0;

    /** Fewest attempts a fixture needs on each side before its movement is trusted. */
    static final long MOVED_MIN_ATTEMPTS = 3;

    /** Completed scheduled runs pooled for the "last 4 weekly" figures. */
    static final int WEEKLY_RUNS = 4;

    /** Runs on the earlier version a model's "before" pools. */
    static final int BASELINE_RUNS = 2;

    /** Completed manual runs the per-rating cost and time estimate is taken over. */
    static final int ESTIMATE_RUNS = 4;

    private static final double MILLIS_PER_SECOND = 1000.0;

    private final RunCostProfileService runCostProfileService;

    SkyEvalStats(RunCostProfileService runCostProfileService) {
        this.runCostProfileService = runCostProfileService;
    }

    // ---- model rows --------------------------------------------------------------------------------------

    /** One model's row. */
    ModelStats modelStats(SkyEvalHistory.Loaded loaded, EvaluationModel model,
            Map<RunType, EvaluationModel> laneModels, Instant now) {
        List<RunType> lanes = lanesOf(model, laneModels);
        List<SkyRatingEvalRunEntity> completed = loaded.completedNewestFirst(model);
        List<SkyRatingEvalRunEntity> weekly = completed.stream()
                .filter(r -> r.getTriggerSource() == SkyRatingEvalTrigger.SCHEDULED).limit(WEEKLY_RUNS).toList();
        Map<String, SkyEvalHistory.Tally> weeklyPool = loaded.pool(weekly);
        SkyEvalHistory.Tally weeklyTotal = SkyEvalHistory.total(weeklyPool);

        Pair pair = loaded.head.sha() == null ? Pair.EMPTY : pair(loaded, completed, loaded.head.sha());
        ModelStatus status;
        if (!pair.hasAfter()) {
            status = ModelStatus.UNCHECKED;
        } else if (!pair.hasBefore()) {
            status = ModelStatus.NO_BASELINE;
        } else {
            status = pair.deltaPts() <= DROP_POINTS ? ModelStatus.DROPPED : ModelStatus.HELD;
        }

        Instant lastTested = completed.isEmpty() ? null : finishedAt(completed.getFirst());
        boolean fresh = lastTested != null && !lastTested.isBefore(now.minus(Duration.ofDays(FRESH_DAYS)));
        return new ModelStats(model, model.getLabel(), lanes, weeklyTotal.pct(), weeklyTotal.below(),
                weeklyTotal.above(), weeklyTotal.n(), pair.afterPct(), pair.afterRuns(), pair.beforePct(),
                pair.deltaPts(), status, meanCost(loaded, weekly), costPerRating(loaded, completed),
                secondsPerRating(completed), lastTested, fresh, outputTokensPerRating(completed),
                monthlyGbp(loaded, RunType.BATCH_NEAR_TERM, model, laneModels.get(RunType.BATCH_NEAR_TERM)),
                monthlyGbp(loaded, RunType.BATCH_FAR_TERM, model, laneModels.get(RunType.BATCH_FAR_TERM)));
    }

    // ---- monthly cost ------------------------------------------------------------------------------------

    /** Null, never zero, when any input is missing. The lane's own model needs no eval: both ratios are 1. */
    private Double monthlyGbp(SkyEvalHistory.Loaded loaded, RunType lane, EvaluationModel model,
            EvaluationModel laneModel) {
        Optional<RunCostProfileService.LaneBasis> basis = runCostProfileService.laneBasis(lane, laneModel);
        if (basis.isEmpty()) {
            return null;
        }
        if (model == laneModel) {
            return runCostProfileService.monthlyGbp(basis.get(), model, 1.0, 1.0);
        }
        return tokenRatios(loaded, model, laneModel)
                .map(r -> runCostProfileService.monthlyGbp(basis.get(), model, r.prompt(), r.output()))
                .orElse(null);
    }

    /**
     * A model's prompt and output tokens per billed attempt over another's, both pooled over their completed
     * runs on one version and fixture set both have. A set of every fixture is preferred whatever its version,
     * so a quick one-fixture check never replaces a full comparison; then the newest version, then the set run
     * most recently.
     */
    private static Optional<TokenRatios> tokenRatios(SkyEvalHistory.Loaded loaded, EvaluationModel model,
            EvaluationModel base) {
        Map<RunSet, List<SkyRatingEvalRunEntity>> mine = measuredRuns(loaded, model);
        Map<RunSet, List<SkyRatingEvalRunEntity>> theirs = measuredRuns(loaded, base);
        Optional<RunSet> shared = mine.keySet().stream().filter(theirs::containsKey)
                .max(Comparator.<RunSet, Boolean>comparing(k -> k.fixtureNames() == null)
                        .thenComparing(k -> loaded.versions.get(k.version()).committedAt())
                        .thenComparing(k -> newestStart(mine.get(k), theirs.get(k))));
        if (shared.isEmpty()) {
            return Optional.empty();
        }
        PerRating a = perRating(mine.get(shared.get()));
        PerRating b = perRating(theirs.get(shared.get()));
        if (b.prompt() <= 0.0 || b.output() <= 0.0 || a.prompt() <= 0.0 || a.output() <= 0.0) {
            return Optional.empty();
        }
        return Optional.of(new TokenRatios(a.prompt() / b.prompt(), a.output() / b.output()));
    }

    private static Map<RunSet, List<SkyRatingEvalRunEntity>> measuredRuns(SkyEvalHistory.Loaded loaded,
            EvaluationModel model) {
        return loaded.completedNewestFirst(model).stream()
                .filter(r -> SkyEvalHistory.versionOf(r) != null && measured(r))
                .collect(Collectors.groupingBy(r -> new RunSet(SkyEvalHistory.versionOf(r), r.getFixtureNames()),
                        LinkedHashMap::new, Collectors.toList()));
    }

    /** Whether the run has the V239 columns filled. */
    private static boolean measured(SkyRatingEvalRunEntity run) {
        return run.getPromptTokens() != null && run.getBilledAttempts() != null && run.getBilledAttempts() > 0;
    }

    private static LocalDateTime newestStart(List<SkyRatingEvalRunEntity> a, List<SkyRatingEvalRunEntity> b) {
        LocalDateTime first = a.getFirst().getStartedAt();
        LocalDateTime second = b.getFirst().getStartedAt();
        return first.isAfter(second) ? first : second;
    }

    private static PerRating perRating(List<SkyRatingEvalRunEntity> runs) {
        long attempts = runs.stream().mapToLong(SkyRatingEvalRunEntity::getBilledAttempts).sum();
        double prompt = runs.stream().mapToLong(SkyRatingEvalRunEntity::getPromptTokens).sum();
        double output = runs.stream().mapToLong(SkyRatingEvalRunEntity::getOutputTokens).sum();
        return new PerRating(prompt / attempts, output / attempts);
    }

    private static Double outputTokensPerRating(List<SkyRatingEvalRunEntity> completed) {
        List<SkyRatingEvalRunEntity> runs = completed.stream()
                .filter(SkyEvalStats::measured).limit(ESTIMATE_RUNS).toList();
        return runs.isEmpty() ? null : perRating(runs).output();
    }

    /** One sentence per missing monthly figure's cause, naming what would fill it. */
    List<String> monthlyNotes(Map<RunType, EvaluationModel> laneModels, List<ModelStats> stats) {
        if (runCostProfileService.readFailed()) {
            return List.of("No monthly figures: the cost figures could not be read just now.");
        }
        if (runCostProfileService.gbpPerUsd().isEmpty()) {
            return List.of("No monthly figures: no exchange rate has been recorded yet.");
        }
        List<String> notes = new ArrayList<>();
        for (Map.Entry<RunType, EvaluationModel> lane : laneModels.entrySet()) {
            boolean near = lane.getKey() == RunType.BATCH_NEAR_TERM;
            String name = near ? "Near-term" : "Far-term";
            EvaluationModel base = lane.getValue();
            if (runCostProfileService.laneBasis(lane.getKey(), base).isEmpty()) {
                notes.add("No " + name + " figures: " + base.getLabel() + " has no " + name
                        + " sky forecast calls in the last " + RunCostProfileService.WINDOW_DAYS + " days.");
                continue;
            }
            List<String> missing = stats.stream()
                    .filter(s -> (near ? s.nearTermMonthlyGbp() : s.farTermMonthlyGbp()) == null)
                    .map(ModelStats::label).toList();
            if (!missing.isEmpty()) {
                notes.add("No " + name + " figure for " + joined(missing) + ": run "
                        + (missing.size() == 1 ? "it" : "them") + " in the same check as " + base.getLabel()
                        + ".");
            }
        }
        return notes;
    }

    /** "A", "A and B", "A, B and C". */
    private static String joined(List<String> names) {
        int last = names.size() - 1;
        return last == 0 ? names.getFirst()
                : String.join(", ", names.subList(0, last)) + " and " + names.get(last);
    }

    private static Double meanCost(SkyEvalHistory.Loaded loaded, List<SkyRatingEvalRunEntity> runs) {
        if (runs.isEmpty()) {
            return null;
        }
        return runs.stream().mapToDouble(loaded::costGbp).average().orElse(0.0);
    }

    private static List<SkyRatingEvalRunEntity> estimateRuns(List<SkyRatingEvalRunEntity> completed) {
        return completed.stream()
                .filter(r -> r.getTriggerSource() == SkyRatingEvalTrigger.MANUAL && r.getBatchId() == null
                        && r.getTotalRuns() > 0 && r.getDurationMs() != null)
                .limit(ESTIMATE_RUNS).toList();
    }

    private static Double costPerRating(SkyEvalHistory.Loaded loaded, List<SkyRatingEvalRunEntity> completed) {
        return overEstimateRatings(completed, runs -> runs.stream().mapToDouble(loaded::costGbp).sum());
    }

    private static Double secondsPerRating(List<SkyRatingEvalRunEntity> completed) {
        return overEstimateRatings(completed,
                runs -> runs.stream().mapToLong(SkyRatingEvalRunEntity::getDurationMs).sum() / MILLIS_PER_SECOND);
    }

    /** A total over the estimate runs, per rating they made; null, with nothing totalled, when they made none. */
    private static Double overEstimateRatings(List<SkyRatingEvalRunEntity> completed,
            ToDoubleFunction<List<SkyRatingEvalRunEntity>> total) {
        List<SkyRatingEvalRunEntity> runs = estimateRuns(completed);
        long ratings = runs.stream().mapToLong(SkyRatingEvalRunEntity::getTotalRuns).sum();
        if (ratings == 0) {
            return null;
        }
        return total.applyAsDouble(runs) / ratings;
    }

    /** The lanes a model serves. */
    static List<RunType> lanesOf(EvaluationModel model, Map<RunType, EvaluationModel> laneModels) {
        return laneModels.entrySet().stream().filter(e -> e.getValue() == model).map(Map.Entry::getKey).toList();
    }

    private static Instant finishedAt(SkyRatingEvalRunEntity run) {
        return SkyEvalHistory.toInstant(run.getCompletedAt() != null ? run.getCompletedAt() : run.getStartedAt());
    }

    /**
     * A model's before and after on one version. After is every completed run of the model on the version; before
     * is its last {@value #BASELINE_RUNS} completed runs on the most recent earlier version it ran on. Both are
     * pooled over the fixtures both sides scored; with no before, after is pooled over all its fixtures.
     */
    Pair pair(SkyEvalHistory.Loaded loaded, List<SkyRatingEvalRunEntity> completedNewestFirst, String sha) {
        List<SkyRatingEvalRunEntity> after = completedNewestFirst.stream()
                .filter(r -> sha.equals(SkyEvalHistory.versionOf(r))).toList();
        if (after.isEmpty()) {
            return Pair.EMPTY;
        }
        Map<String, SkyEvalHistory.Tally> afterPool = loaded.pool(after);
        Instant shaTime = loaded.versions.get(sha).committedAt();
        Optional<String> earlier = completedNewestFirst.stream().map(SkyEvalHistory::versionOf)
                .filter(v -> v != null && !v.equals(sha) && loaded.versions.get(v).committedAt().isBefore(shaTime))
                .max(Comparator.comparing(v -> loaded.versions.get(v).committedAt()));
        if (earlier.isEmpty()) {
            return new Pair(true, false, SkyEvalHistory.total(afterPool).pct(), null, null, after.size(), List.of());
        }
        List<SkyRatingEvalRunEntity> before = completedNewestFirst.stream()
                .filter(r -> earlier.get().equals(SkyEvalHistory.versionOf(r))).limit(BASELINE_RUNS).toList();
        Map<String, SkyEvalHistory.Tally> beforePool = loaded.pool(before);
        Set<String> common = new LinkedHashSet<>(afterPool.keySet());
        common.retainAll(beforePool.keySet());
        if (common.isEmpty()) {
            return new Pair(true, false, SkyEvalHistory.total(afterPool).pct(), null, null, after.size(), List.of());
        }
        Double afterPct = SkyEvalHistory.total(afterPool, common).pct();
        Double beforePct = SkyEvalHistory.total(beforePool, common).pct();
        return new Pair(true, true, afterPct, beforePct, afterPct - beforePct, after.size(),
                moved(common, beforePool, afterPool));
    }

    private static List<Moved> moved(Set<String> common, Map<String, SkyEvalHistory.Tally> before,
            Map<String, SkyEvalHistory.Tally> after) {
        List<Moved> moved = new ArrayList<>();
        for (String fixture : common) {
            SkyEvalHistory.Tally b = before.get(fixture);
            SkyEvalHistory.Tally a = after.get(fixture);
            if (b.n() < MOVED_MIN_ATTEMPTS || a.n() < MOVED_MIN_ATTEMPTS) {
                continue;
            }
            double beforePct = b.pct();
            double afterPct = a.pct();
            if (Math.abs(afterPct - beforePct) < MOVED_POINTS) {
                continue;
            }
            moved.add(new Moved(fixture, beforePct, afterPct,
                    afterPct > beforePct ? Direction.BETTER : Direction.WORSE, dominantSide(a)));
        }
        moved.sort(Comparator.comparingDouble((Moved m) -> Math.abs(m.afterPct() - m.beforePct())).reversed()
                .thenComparing(Moved::fixture));
        return moved;
    }

    /** The side most of the misses fall on, or null with none or a tie. */
    private static MissSide dominantSide(SkyEvalHistory.Tally tally) {
        if (tally.below() > tally.above()) {
            return MissSide.BELOW;
        }
        return tally.above() > tally.below() ? MissSide.ABOVE : null;
    }

    /** A version and the fixtures a run scored (null = every fixture). */
    private record RunSet(String version, String fixtureNames) {
    }

    /** Average prompt and output tokens per billed attempt. */
    private record PerRating(double prompt, double output) {
    }

    /** One model's tokens per rating over another's. */
    private record TokenRatios(double prompt, double output) {
    }

    /** Before and after for one model on one version. */
    record Pair(boolean hasAfter, boolean hasBefore, Double afterPct, Double beforePct, Double deltaPts,
            int afterRuns, List<Moved> moved) {
        static final Pair EMPTY = new Pair(false, false, null, null, null, 0, List.of());
    }
}
