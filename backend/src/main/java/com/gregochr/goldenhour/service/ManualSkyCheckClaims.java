package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixture;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.exception.RunInProgressException;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/**
 * The manual sky-rating checks that are running now, so that the same one is not paid for twice. A check is one
 * model, a repeat count and a set of fixtures.
 *
 * <p>Held in memory only (the app runs as one instance): a {@code RUNNING} row left behind by a restart claims
 * nothing. The weekly run takes no claim, so it neither blocks a manual check nor is blocked by one.
 */
final class ManualSkyCheckClaims {

    /**
     * What makes two checks the same one.
     *
     * @param model          the model scored with
     * @param runsPerFixture repeats per fixture
     * @param fixtures       the names of the fixtures scored
     */
    record Check(EvaluationModel model, int runsPerFixture, Set<String> fixtures) {
        // All three on purpose: overlapping checks with different settings are a deliberate choice.
    }

    private final Set<Check> running = new HashSet<>();
    private final Map<Long, Check> byRunId = new HashMap<>();

    /**
     * Claims one check per model, all or none, then creates each one's run and ties the claim to it. A start that
     * fails leaves nothing claimed.
     *
     * @param models         the models asked for
     * @param runsPerFixture repeats per fixture
     * @param fixtureNames   the fixtures, or null for all of them
     * @param starter        creates the run for one model
     * @return the started runs, in model order
     * @throws RunInProgressException if any of the checks is running, naming each such model; nothing is started
     * @throws IllegalArgumentException if {@code fixtureNames} is empty or names an unknown fixture
     */
    List<SkyRatingEvalRunEntity> start(List<EvaluationModel> models, int runsPerFixture, List<String> fixtureNames,
            Function<EvaluationModel, SkyRatingEvalRunEntity> starter) {
        List<Check> claimed = claim(models, runsPerFixture, fixtureNames);
        boolean started = false;
        try {
            List<SkyRatingEvalRunEntity> runs = new ArrayList<>();
            for (Check check : claimed) {
                SkyRatingEvalRunEntity run = starter.apply(check.model());
                attach(run.getId(), check);
                runs.add(run);
            }
            started = true;
            return runs;
        } finally {
            if (!started) {
                release(claimed);
            }
        }
    }

    private synchronized List<Check> claim(List<EvaluationModel> models, int runsPerFixture,
            List<String> fixtureNames) {
        Set<String> fixtures = (fixtureNames == null
                ? SkyRatingEvalFixtures.ALL : SkyRatingEvalFixtures.select(fixtureNames)).stream()
                .map(SkyRatingEvalFixture::name)
                .collect(Collectors.toUnmodifiableSet());
        List<Check> wanted = models.stream().map(m -> new Check(m, runsPerFixture, fixtures)).toList();
        List<String> busy = wanted.stream().filter(running::contains).map(c -> c.model().name()).toList();
        if (!busy.isEmpty()) {
            throw new RunInProgressException("A check of " + String.join(" and ", busy)
                    + " with the same runs and fixtures is already running. Wait for it to finish.");
        }
        running.addAll(wanted);
        return wanted;
    }

    private synchronized void attach(Long runId, Check check) {
        byRunId.put(runId, check);
    }

    private synchronized void release(List<Check> checks) {
        running.removeAll(checks);
        byRunId.values().removeAll(checks);
    }

    /**
     * Gives up the check a run was carrying out. A run that claimed nothing is ignored.
     *
     * @param runId the run's id
     */
    synchronized void releaseRun(Long runId) {
        Check check = byRunId.remove(runId);
        if (check != null) {
            running.remove(check);
        }
    }
}
