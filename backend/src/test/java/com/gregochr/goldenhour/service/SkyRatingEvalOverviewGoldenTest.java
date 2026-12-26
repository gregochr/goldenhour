package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.skyeval.SkyRatingEvalFirstSeen;
import com.gregochr.goldenhour.model.skyeval.SkyRatingEvalFixtureAggregate;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * Golden outcomes of the Sky Eval overview: the JSON through the API's Jackson 3 mapper (indented, so that a
 * change reads as a diff; the values and their order are as served), every collaborator call
 * in order with its arguments, and every log line with its level and logger.
 */
class SkyRatingEvalOverviewGoldenTest {

    private static final String OLD = "0ld5ha0000000000000000000000000000000001";
    private static final String HEAD = "a91b0e2c4d5e6f708192a3b4c5d6e7f801234567";

    @Test
    @DisplayName("no runs, no build version, no job")
    void noRuns() throws IOException {
        assertGolden("empty", new SkyEvalOverviewWorld().run().text());
    }

    @Test
    @DisplayName("one run, started 23:30 UTC in British summer time, priced at its UTC date")
    void oneRun() throws IOException {
        SkyEvalOverviewWorld world = new SkyEvalOverviewWorld();
        world.headSha = HEAD;
        world.rateRecorded = true;
        SkyRatingEvalRunEntity run = world.add(EvaluationModel.HAIKU, SkyRatingEvalTrigger.MANUAL,
                SkyRatingEvalStatus.COMPLETED, LocalDateTime.of(2031, 7, 1, 23, 30), HEAD);
        run.setCostMicroDollars(1_234_567L);
        run.setTotalRuns(3);
        run.setDurationMs(1_000L);
        world.result(run, 0, 3, 2, 1, 0);

        assertGolden("one-run", world.run().text());
    }

    @Test
    @DisplayName("ties in every order, the three-point and twenty-point edges, and how a version's date is chosen")
    void edges() throws IOException {
        SkyEvalOverviewWorld world = new SkyEvalOverviewWorld();
        world.headSha = HEAD;
        world.headDate = null;
        world.lanes.put(RunType.BATCH_FAR_TERM, EvaluationModel.SONNET_55);
        world.previous.put(RunType.BATCH_NEAR_TERM, EvaluationModel.OPUS);
        LocalDateTime when = LocalDateTime.of(2031, 10, 28, 9, 0);
        // same start, same cost, two models with the same weekly share: id and ordinal settle the order
        for (EvaluationModel model : List.of(EvaluationModel.OPUS, EvaluationModel.HAIKU)) {
            SkyRatingEvalRunEntity before = world.add(model, SkyRatingEvalTrigger.SCHEDULED,
                    SkyRatingEvalStatus.COMPLETED, when, OLD);
            before.setGitCommitMessage("kept message");
            SkyRatingEvalRunEntity after = world.add(model, SkyRatingEvalTrigger.SCHEDULED,
                    SkyRatingEvalStatus.COMPLETED, when.plusDays(1), HEAD);
            world.result(before, 3, 100, 100, 0, 0);
            world.result(before, 1, 5, 5, 0, 0);
            world.result(before, 2, 5, 4, 1, 0);
            world.result(after, 3, 100, 97, 3, 0);
            world.result(after, 1, 5, 4, 0, 1);
            world.result(after, 2, 5, 3, 1, 1);
        }
        // a later run of the old version with no message and its own commit date
        SkyRatingEvalRunEntity redated = world.add(EvaluationModel.HAIKU, SkyRatingEvalTrigger.MANUAL,
                SkyRatingEvalStatus.FAILED, when.plusMinutes(40), OLD);
        redated.setGitCommitDate(LocalDateTime.of(2031, 10, 20, 9, 0));
        redated.setGitCommitMessage("  ");

        assertGolden("edges", world.run().text());
    }

    @Test
    @DisplayName("which shared fixture set prices a model, and rows no query should return")
    void ratioTiesAndOddRows() throws IOException {
        SkyEvalOverviewWorld world = new SkyEvalOverviewWorld();
        world.headSha = HEAD;
        world.rateRecorded = true;
        world.bases.put(RunType.BATCH_NEAR_TERM, new RunCostProfileService.LaneBasis(1_000, 200, 400, 4_000, 100));
        LocalDateTime when = LocalDateTime.of(2031, 10, 28, 9, 0);
        // set "a" holds the newest run, but it is the other model's; set "b" holds the lane model's newest
        measured(world, EvaluationModel.OPUS, when.plusHours(1), "a", 3_000, 300);
        measured(world, EvaluationModel.SONNET_55, when.plusHours(3), "a", 1_000, 100);
        measured(world, EvaluationModel.OPUS, when.plusHours(2), "b", 7_000, 700);
        SkyRatingEvalRunEntity last = measured(world, EvaluationModel.SONNET_55, when, "b", 1_000, 100);
        world.aggregates.add(new SkyRatingEvalFixtureAggregate(last.getId(),
                SkyRatingEvalFixtures.ALL.get(0).name(), 2L, 0L, 0L, 0L, 0L, 5L, null, null));
        String fixture = SkyRatingEvalFixtures.ALL.get(1).name();
        world.firstSeen.add(new SkyRatingEvalFirstSeen(fixture, when));
        world.firstSeen.add(new SkyRatingEvalFirstSeen(fixture, when.minusDays(1)));

        assertGolden("ratio-ties", world.run().text());
    }

    private static SkyRatingEvalRunEntity measured(SkyEvalOverviewWorld world, EvaluationModel model,
            LocalDateTime start, String fixtureNames, long promptPer, long outputPer) {
        SkyRatingEvalRunEntity run = world.add(model, SkyRatingEvalTrigger.MANUAL, SkyRatingEvalStatus.COMPLETED,
                start, HEAD);
        run.setFixtureNames(fixtureNames);
        run.setBilledAttempts(8);
        run.setPromptTokens(8 * promptPer);
        run.setOutputTokens(8 * outputPer);
        return run;
    }

    @Test
    @DisplayName("the weekly label over both clock changes, a paused job and crons that cannot be shown")
    void schedules() throws IOException {
        StringBuilder all = new StringBuilder();
        String[][] jobs = {{"0 30 1 * * SUN", null}, {"0 30 1 * * SUN", "Europe/London"},
            {"0 15 23 * * 6", "America/New_York"}, {"0 0 99 * * MON", null}, {"0 0 3 * * MON", "Not/AZone"},
            {"0 0 3 * * MON-FRI", null}, {null, null}};
        for (String now : List.of("2031-03-29T12:00:00Z", "2031-10-25T12:00:00Z")) {
            for (String[] job : jobs) {
                SkyEvalOverviewWorld world = new SkyEvalOverviewWorld();
                world.now = Instant.parse(now);
                world.cron(job[0], SchedulerJobStatus.ACTIVE, job[1]);
                all.append(world.run().text());
            }
        }
        SkyEvalOverviewWorld paused = new SkyEvalOverviewWorld();
        paused.cron("0 0 3 * * MON", SchedulerJobStatus.PAUSED, null);
        all.append(paused.run().text());

        assertGolden("schedules", all.toString());
    }

    @ParameterizedTest
    @ValueSource(longs = {23, 83, 96, 127, 134, 172, 244, 281})
    @DisplayName("a generated history of many runs, models and versions")
    void generated(long seed) throws IOException {
        assertGolden("seed-" + seed, SkyEvalOverviewHistories.seeded(seed).run().text());
    }

    private static void assertGolden(String name, String actual) throws IOException {
        try (InputStream in = SkyRatingEvalOverviewGoldenTest.class
                .getResourceAsStream("/skyeval/overview/" + name + ".txt")) {
            assertThat(in).as("golden file " + name).isNotNull();
            assertThat(actual).isEqualTo(new String(in.readAllBytes(), StandardCharsets.UTF_8));
        }
    }
}
