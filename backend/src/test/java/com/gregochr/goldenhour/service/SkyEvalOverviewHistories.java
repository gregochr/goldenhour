package com.gregochr.goldenhour.service;

import com.gregochr.goldenhour.entity.EvaluationModel;
import com.gregochr.goldenhour.entity.RunType;
import com.gregochr.goldenhour.entity.SchedulerJobStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalRunEntity;
import com.gregochr.goldenhour.entity.SkyRatingEvalStatus;
import com.gregochr.goldenhour.entity.SkyRatingEvalTrigger;
import com.gregochr.goldenhour.eval.SkyRatingEvalFixtures;
import com.gregochr.goldenhour.model.skyeval.SkyRatingEvalFirstSeen;

import java.time.Instant;
import java.time.LocalDateTime;
import java.util.Random;

/**
 * Seeded Sky Eval histories: few distinct times, hashes, models and counts, so ties, session edges, version
 * changes, missing values and threshold boundaries all turn up often.
 */
final class SkyEvalOverviewHistories {

    private static final EvaluationModel[] MODELS = {
        EvaluationModel.HAIKU, EvaluationModel.SONNET_55, EvaluationModel.OPUS, EvaluationModel.HAIKU_55,
        EvaluationModel.SONNET};
    private static final String[] SHAS = {
        "aaaaaaaaaaaa", "bbbbbbbbbbbb", "cccccccccccc", "dddd", "eeeeeee", "", "  ", null};
    private static final int[] MINUTE_STEPS = {0, 0, 1, 39, 40, 41, 60, 300, 1440, 10080};
    private static final String[] CRONS = {
        "0 0 3 * * MON", "0 30 1 * * SUN", "0 0 99 * * MON", "0 0 3 * * MON-FRI", " 0 15 23 ? * 0 ", null};
    private static final String[] ZONES = {null, "", "Europe/London", "America/New_York", "Not/AZone"};
    private static final String[] NOWS = {
        "2031-11-02T12:00:00Z", "2031-03-29T23:59:00Z", "2031-03-30T01:30:00Z", "2031-10-25T23:59:00Z",
        "2031-10-26T01:30:00Z", "2031-07-06T02:00:00Z"};

    private SkyEvalOverviewHistories() {
    }

    static SkyEvalOverviewWorld seeded(long seed) {
        Random random = new Random(seed);
        SkyEvalOverviewWorld world = new SkyEvalOverviewWorld();
        world.now = Instant.parse(pick(random, NOWS));
        head(random, world);
        lanes(random, world);
        schedule(random, world);
        costs(random, world);
        int count = random.nextInt(8) == 0 ? random.nextInt(2) : 2 + random.nextInt(random.nextInt(40) + 1);
        LocalDateTime time = LocalDateTime.ofInstant(world.now, java.time.ZoneOffset.UTC)
                .minusDays(random.nextInt(45));
        for (int i = 0; i < count; i++) {
            time = time.minusMinutes(MINUTE_STEPS[random.nextInt(MINUTE_STEPS.length)]);
            run(random, world, time);
        }
        for (int i = 0; i < random.nextInt(4); i++) {
            world.firstSeen.add(new SkyRatingEvalFirstSeen(fixture(random.nextInt(4)), time.minusDays(i)));
        }
        return world;
    }

    private static void head(Random random, SkyEvalOverviewWorld world) {
        world.headSha = random.nextInt(6) == 0 ? pick(random, new String[] {null, " "}) : SHAS[random.nextInt(3)];
        world.headDate = random.nextBoolean() ? null
                : LocalDateTime.of(2031, 10, 1 + random.nextInt(31), random.nextInt(3), 0);
        world.headMessage = pick(random, new String[] {null, "", " head message ", "Head"});
    }

    private static void lanes(Random random, SkyEvalOverviewWorld world) {
        for (RunType lane : new RunType[] {RunType.BATCH_NEAR_TERM, RunType.BATCH_FAR_TERM}) {
            world.lanes.put(lane, MODELS[random.nextInt(random.nextBoolean() ? 2 : MODELS.length)]);
            if (random.nextBoolean()) {
                world.previous.put(lane, MODELS[random.nextInt(MODELS.length)]);
            }
        }
    }

    private static void schedule(Random random, SkyEvalOverviewWorld world) {
        if (random.nextInt(5) > 0) {
            world.cron(pick(random, CRONS),
                    random.nextInt(4) == 0 ? SchedulerJobStatus.PAUSED : SchedulerJobStatus.ACTIVE,
                    pick(random, ZONES));
        }
    }

    private static void costs(Random random, SkyEvalOverviewWorld world) {
        world.rateRecorded = random.nextInt(5) > 0;
        world.readFailed = random.nextInt(12) == 0;
        world.exchangeFails = random.nextInt(40) == 0;
        for (RunType lane : new RunType[] {RunType.BATCH_NEAR_TERM, RunType.BATCH_FAR_TERM}) {
            if (random.nextInt(5) > 0) {
                world.bases.put(lane, new RunCostProfileService.LaneBasis(1000, 200, 0, 3000,
                        lane == RunType.BATCH_NEAR_TERM ? 100 : 250));
            }
        }
    }

    private static void run(Random random, SkyEvalOverviewWorld world, LocalDateTime time) {
        int status = random.nextInt(12);
        SkyRatingEvalRunEntity run = world.add(MODELS[random.nextInt(2 + random.nextInt(MODELS.length - 1))],
                random.nextBoolean() ? SkyRatingEvalTrigger.SCHEDULED : SkyRatingEvalTrigger.MANUAL,
                status == 0 ? SkyRatingEvalStatus.RUNNING
                        : status == 1 ? SkyRatingEvalStatus.FAILED : SkyRatingEvalStatus.COMPLETED,
                time, SHAS[random.nextInt(random.nextBoolean() ? 3 : SHAS.length)]);
        describe(random, run, time);
        measure(random, run);
        int fixtures = random.nextInt(10) == 0 ? 0 : 1 + random.nextInt(4);
        for (int f = 0; f < fixtures; f++) {
            long attempts = new long[] {0, 2, 3, 3, 5, 8, 10, 100}[random.nextInt(8)];
            long inBand = attempts - Math.min(attempts, random.nextBoolean() ? 0 : random.nextInt(6));
            long below = random.nextInt((int) (attempts - inBand) + 1);
            long above = random.nextInt((int) (attempts - inBand - below) + 1);
            world.result(run, f, attempts, inBand, below, above);
        }
        if (random.nextInt(15) == 0) {
            world.aggregates.add(new com.gregochr.goldenhour.model.skyeval.SkyRatingEvalFixtureAggregate(
                    run.getId(), "retired", 4L, 1L, 3L, 0L, 4L, 4L, 1, 1));
        }
    }

    private static void describe(Random random, SkyRatingEvalRunEntity run, LocalDateTime time) {
        run.setRunTimestamp(time.plusMinutes(random.nextInt(3) - 1L));
        if (random.nextBoolean()) {
            run.setCompletedAt(time.plusMinutes(random.nextInt(30)));
        }
        if (random.nextBoolean()) {
            run.setGitCommitDate(LocalDateTime.of(2031, 10, 1 + random.nextInt(4), 0, 0));
        }
        run.setGitCommitMessage(pick(random, new String[] {null, "", " one ", "two"}));
        run.setBatchId(random.nextInt(6) == 0 ? "batch_" + random.nextInt(3) : null);
        run.setDurationMs(random.nextInt(4) == 0 ? null : 1000L * random.nextInt(500));
        run.setErrorMessage(random.nextInt(8) == 0 ? "boom" : null);
    }

    private static void measure(Random random, SkyRatingEvalRunEntity run) {
        run.setTotalRuns(random.nextInt(4) == 0 ? 0 : 1 + random.nextInt(80));
        run.setCostMicroDollars(random.nextInt(3_000_000));
        run.setRunsPerFixture(random.nextInt(9));
        run.setFixtureCount(random.nextInt(5));
        run.setFixtureNames(pick(random, new String[] {null, null, "a", "b"}));
        if (random.nextInt(3) > 0) {
            int billed = random.nextInt(8) == 0 ? 0 : 1 + random.nextInt(30);
            run.setBilledAttempts(billed);
            run.setPromptTokens((long) random.nextInt(6) * billed * 1000);
            run.setOutputTokens((long) random.nextInt(6) * billed * 100 + random.nextInt(7));
        }
    }

    private static String fixture(int index) {
        return SkyRatingEvalFixtures.ALL.get(index).name();
    }

    private static String pick(Random random, String[] values) {
        return values[random.nextInt(values.length)];
    }
}
