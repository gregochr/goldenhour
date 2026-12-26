package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixture;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.CheckDefaults;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.ModelFixture;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.ModelSession;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Run;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.RunFixture;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.Session;
import com.gregochr.goldenhour.model.skyeval.SkyEvalOverview.SessionStatus;
import com.gregochr.goldenhour.model.skyeval.SkyRatingEvalFixtureAggregate;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * The Sky Eval overview's views of the runs themselves: the sessions, the per-fixture grid and misses, and what
 * the Run a check panel opens with.
 */
final class SkyEvalRuns {

    /** Minutes within which a run joins the session of the previous run in its chain. */
    static final long SESSION_GAP_MINUTES = 40;

    /** Completed runs a model's per-fixture "last 4" misses are taken over. */
    static final int FIXTURE_MISS_RUNS = 4;

    /** Completed runs per model whose per-fixture figures are served (the Fixtures tab grid width). */
    static final int GRID_RUNS = 13;

    /** Default repeats offered by the Run a check panel. */
    static final int DEFAULT_CHECK_RUNS = 3;

    // ---- sessions ----------------------------------------------------------------------------------------

    /** The runs grouped into sessions, newest first. */
    List<Session> sessions(SkyEvalHistory.Loaded history) {
        List<SkyRatingEvalRunEntity> oldestFirst = history.runs.stream()
                .sorted(Comparator.comparing(SkyRatingEvalRunEntity::getStartedAt)
                        .thenComparing(SkyRatingEvalRunEntity::getId)).toList();
        Map<String, List<SkyRatingEvalRunEntity>> groups = new LinkedHashMap<>();
        Map<String, SkyRatingEvalRunEntity> lastInChain = new HashMap<>();
        Map<String, String> openGroup = new HashMap<>();
        for (SkyRatingEvalRunEntity run : oldestFirst) {
            String groupKey;
            if (run.getBatchId() != null) {
                groupKey = "batch:" + run.getBatchId();
            } else {
                String chain = run.getTriggerSource() + "|" + SkyEvalHistory.versionOf(run);
                SkyRatingEvalRunEntity previous = lastInChain.get(chain);
                boolean joins = previous != null && !run.getStartedAt()
                        .isAfter(previous.getStartedAt().plusMinutes(SESSION_GAP_MINUTES));
                groupKey = joins ? openGroup.get(chain) : "chain:" + run.getId();
                openGroup.put(chain, groupKey);
                lastInChain.put(chain, run);
            }
            groups.computeIfAbsent(groupKey, k -> new ArrayList<>()).add(run);
        }
        return groups.values().stream().map(g -> session(history, g))
                .sorted(Comparator.comparing(Session::startedAt).reversed().thenComparing(
                        Comparator.comparingLong(Session::id).reversed()))
                .toList();
    }

    private static Session session(SkyEvalHistory.Loaded history, List<SkyRatingEvalRunEntity> runs) {
        SkyRatingEvalRunEntity first = runs.getFirst();
        List<Run> views = runs.stream().map(r -> runView(history, r)).toList();
        SessionStatus status;
        if (runs.stream().anyMatch(r -> r.getStatus() == SkyRatingEvalStatus.RUNNING)) {
            status = SessionStatus.RUNNING;
        } else if (runs.stream().allMatch(r -> r.getStatus() == SkyRatingEvalStatus.FAILED)) {
            status = SessionStatus.FAILED;
        } else {
            status = SessionStatus.DONE;
        }
        Map<EvaluationModel, List<SkyRatingEvalRunEntity>> byModel = runs.stream()
                .collect(Collectors.groupingBy(SkyRatingEvalRunEntity::getModel, LinkedHashMap::new,
                        Collectors.toList()));
        List<ModelSession> models = byModel.entrySet().stream()
                .map(e -> new ModelSession(e.getKey(), e.getValue().size(),
                        SkyEvalHistory.total(history.pool(e.getValue())).pct()))
                .toList();
        return new Session(first.getId(), first.getTriggerSource(), SkyEvalHistory.versionOf(first),
                SkyEvalHistory.toInstant(first.getStartedAt()), status,
                views.stream().mapToDouble(Run::costGbp).sum(), views, models);
    }

    private static Run runView(SkyEvalHistory.Loaded history, SkyRatingEvalRunEntity run) {
        SkyEvalHistory.Tally t = SkyEvalHistory.total(history.pool(List.of(run)));
        Double progress = null;
        long expected = (long) run.getRunsPerFixture() * run.getFixtureCount();
        if (run.getStatus() == SkyRatingEvalStatus.RUNNING && run.getBatchId() == null && expected > 0) {
            progress = Math.min(1.0, (double) t.n() / expected);
        }
        return new Run(run.getId(), run.getModel(), SkyEvalHistory.toInstant(run.getStartedAt()),
                run.getFixtureCount(), run.getRunsPerFixture(), t.n(), t.inBand(), t.below(), t.above(), t.pct(),
                history.costGbp(run), run.getDurationMs(), run.getStatus(), run.getErrorMessage(), progress);
    }

    /** What the Run a check panel opens with. */
    CheckDefaults checkDefaults(SkyEvalHistory.Loaded history, Map<RunType, EvaluationModel> laneModels,
            List<Session> sessions) {
        List<String> missed = List.of();
        Optional<Session> latest = sessions.stream().filter(s -> s.status() == SessionStatus.DONE).findFirst();
        if (latest.isPresent()) {
            Set<String> names = new LinkedHashSet<>();
            for (Run run : latest.get().runs()) {
                Map<String, SkyRatingEvalFixtureAggregate> byFixture = history.aggregates.get(run.id());
                if (byFixture != null) {
                    byFixture.values().stream().filter(a -> a.below() + a.above() > 0)
                            .forEach(a -> names.add(a.fixtureName()));
                }
            }
            missed = SkyRatingEvalFixtures.ALL.stream().map(SkyRatingEvalFixture::name)
                    .filter(names::contains).toList();
        }
        return new CheckDefaults(laneModels.values().stream().distinct().toList(), DEFAULT_CHECK_RUNS, missed);
    }

    /** Per run and fixture figures for each model's newest completed runs. */
    List<RunFixture> runFixtures(SkyEvalHistory.Loaded history, List<EvaluationModel> models) {
        Set<SkyRatingEvalRunEntity> chosen = new LinkedHashSet<>();
        for (EvaluationModel model : models) {
            chosen.addAll(history.completedNewestFirst(model).stream().limit(GRID_RUNS).toList());
        }
        List<RunFixture> out = new ArrayList<>();
        chosen.stream().sorted(Comparator.comparing(SkyRatingEvalRunEntity::getStartedAt)
                .thenComparing(SkyRatingEvalRunEntity::getId)).forEach(run -> {
                    Map<String, SkyRatingEvalFixtureAggregate> byFixture = history.aggregates.get(run.getId());
                    if (byFixture == null) {
                        return;
                    }
                    for (SkyRatingEvalFixture f : SkyRatingEvalFixtures.ALL) {
                        SkyRatingEvalFixtureAggregate a = byFixture.get(f.name());
                        if (a != null) {
                            Double mean = a.ratedCount() == 0 || a.ratingSum() == null ? null
                                    : (double) a.ratingSum() / a.ratedCount();
                            out.add(new RunFixture(run.getId(), f.name(), a.attempts(), a.inBand(), a.below(),
                                    a.above(), mean, a.minRating(), a.maxRating()));
                        }
                    }
                });
        return out;
    }

    /** Per model and fixture figures over the model's newest completed runs. */
    List<ModelFixture> modelFixtures(SkyEvalHistory.Loaded history, List<EvaluationModel> models) {
        List<ModelFixture> out = new ArrayList<>();
        for (EvaluationModel model : models) {
            Map<String, SkyEvalHistory.Tally> pool = history.pool(
                    history.completedNewestFirst(model).stream().limit(FIXTURE_MISS_RUNS).toList());
            for (SkyRatingEvalFixture f : SkyRatingEvalFixtures.ALL) {
                SkyEvalHistory.Tally t = pool.get(f.name());
                if (t != null && t.n() > 0) {
                    out.add(new ModelFixture(model, f.name(), t.below() + t.above(), t.pct()));
                }
            }
        }
        return out;
    }
}
